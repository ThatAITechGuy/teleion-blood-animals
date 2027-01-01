"""Validate configurations and record the evidence behind a local selection."""
from dataclasses import dataclass
from copy import deepcopy
import hashlib
import json
import math
import operator

COMPARE={'<':operator.lt, '<=':operator.le, '>':operator.gt, '>=':operator.ge,
         '==':operator.eq, '!=':operator.ne}


@dataclass(frozen=True)
class NodeParameter:
    name: str
    kind: str
    default: object
    low: float | None=None
    high: float | None=None
    choices: tuple=()
    unit: str=''
    step: float | None=None

    def clamp(self,value):
        if self.kind=='boolean':
            if not isinstance(value,bool):
                raise ValueError(self.name+' needs a boolean')
            return value
        if isinstance(value,float) and not math.isfinite(value):
            raise ValueError(self.name+' needs a finite value')
        if self.kind=='choice':
            if not any(type(value) is type(v) and value==v for v in self.choices):
                raise ValueError('Unknown option for '+self.name)
            return value
        if self.kind not in ('integer_range','float_range') or type(value) not in (float,int):
            raise ValueError('Invalid numeric option for '+self.name)
        if self.low is None or self.high is None or self.low>self.high:
            raise ValueError('Invalid interval for '+self.name)
        q=round(value) if self.kind=='integer_range' else float(value)
        return min(max(q,self.low),self.high)


class ParameterBounds:
    def __init__(self,axes,rules):
        self.axes=axes
        self.rules=tuple(rules)

    def validate_constraints(self,cell):
        if self.axes.keys()!=cell.keys():
            raise ValueError('Incomplete or unknown settings')
        for name,axis in self.axes.items():
            if axis.clamp(cell[name])!=cell[name]:
                raise ValueError('Setting outside declared interval for '+name)
        for rule in self.rules:
            check=COMPARE[rule['op']]
            if not check(cell[rule['lhs']],cell[rule['rhs']]):
                raise ValueError('Incompatible settings for '+rule['id'])

    def resolve(self,overrides=None):
        values={name:p.default for name,p in self.axes.items()}
        for name,value in (overrides or {}).items():
            values[name]=self.axes[name].clamp(value)
        self.validate_constraints(values)
        return values


class NodeGrid:
    def __init__(self,spec):
        self.spec=deepcopy(spec)
        self.axes={name:NodeParameter(name,**p) for name,p in spec['axes'].items()}
        self.bounds=ParameterBounds(self.axes,spec['constraints'])
        self.ledger_states=tuple(spec['ledger_states'])
        self.ledger_transitions=spec['ledger_transitions']
        self.behavior_transitions=spec['behavior_transitions']
        self.bounds.resolve()

    def cell(self,overrides=None):
        return self.bounds.resolve(overrides)

    def cell_id(self,cell):
        self.bounds.validate_constraints(cell)
        value=[self.spec['schema_id'],self.spec['generation'],cell]
        payload=json.dumps(value,allow_nan=False,sort_keys=True,separators=(',',':')).encode()
        return hashlib.sha256(payload).hexdigest()

    def can_transition_behavior(self,current,target):
        return target in self.behavior_transitions.get(current,())

    def expand_if_saturated(self,cell):
        """Return a separate proposed grid. The active limits remain unchanged."""
        self.bounds.validate_constraints(cell)
        proposal=deepcopy(self.spec)
        policy=proposal['expansion_policy']
        changes=[]
        for name,p in self.axes.items():
            if p.kind not in ('float_range','integer_range'):
                continue
            width=p.high-p.low
            margin=width*policy['saturation_margin_fraction']
            delta=width*(policy['growth_factor']-1)
            if delta<=0:
                continue
            if p.kind=='integer_range':
                delta=math.ceil(delta)
            interval=proposal['axes'][name]
            if cell[name]-p.low<=margin:
                interval['low']-=delta
            elif p.high-cell[name]<=margin:
                interval['high']+=delta
            else:
                continue
            changes.append(name)
        if changes:
            proposal['generation']+=1
        return NodeGrid(proposal),changes


class GridLedger:
    def __init__(self,grid):
        self.grid=grid
        self.rows={}

    def register(self,cell,regime):
        key=self.grid.cell_id(cell)
        first=self.grid.ledger_states[0]
        if key in self.rows and self.rows[key]['regime']!=regime:
            raise ValueError('A registered selection cannot change its purpose')
        self.rows.setdefault(key,dict(cell_id=key,regime=regime,cell=deepcopy(cell),state=first,
                                      history=[first],metrics={}))
        return key

    def advance(self,cell_id,target_state,metrics=None):
        row=self.rows[cell_id]
        if target_state not in self.grid.ledger_transitions[row['state']]:
            raise ValueError(f"Invalid transition from {row['state']} to {target_state}")
        if metrics:
            json.dumps(metrics,allow_nan=False)
            row['metrics'].update(deepcopy(metrics))
        row['history'].append(target_state)
        row['state']=target_state
        return deepcopy(row)

    def to_records(self):
        return [deepcopy(self.rows[key]) for key in sorted(self.rows)]
