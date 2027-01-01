"""Resolve declarative scalar settings before running a study or building an asset."""
from pathlib import Path
from hashlib import sha256
from functools import lru_cache
import json
import os
import unicodedata

from .grid import NodeGrid

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get('FIELDWORK_DATA', ROOT / '.private')).resolve()
CFG = ROOT / 'config'


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def encode(obj):
    return json.dumps(obj, allow_nan=False, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()


def digest(obj):
    return sha256(encode(obj)).hexdigest()


def file_hash(path):
    import hashlib
    with Path(path).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def normalized(s):
    text = unicodedata.normalize('NFKC', s)
    return ' '.join(''.join(c for c in text if not unicodedata.category(c).startswith('C')).split()).casefold()


def checked_path(root, relative):
    root = Path(root).resolve()
    name = (root / relative).resolve()
    if not name.is_relative_to(root) or name == root:
        raise ValueError('Expected an input within the chosen directory')
    return name


@lru_cache
def configure(*names):
    grid = read(CFG / 'grid.json')
    bounds = grid.pop('bounds', {})
    sources = {name: read(CFG / f'{name}.json') for name in names}
    def emit(prefix, record):
        for key, val in record.items():
            address = f'{prefix}.{key}'
            if isinstance(val, dict):
                emit(address, val)
            elif type(val) in (int, float):
                if address in bounds:
                    lo, hi, unit = bounds[address]
                    axis = dict(kind='integer_range' if type(val) is int else 'float_range',
                                low=lo, high=hi, unit=unit, default=val)
                else:
                    axis = dict(kind='choice', choices=[val], default=val)
                grid['axes'][address] = axis
    for name, spec in sources.items():
        emit(name, spec)
    grid['constraints'] = [r for r in grid['constraints'] if r['lhs'] in grid['axes'] or r['rhs'] in grid['axes']]
    resolver = NodeGrid(grid)
    for key, value in resolver.cell().items():
        if value != resolver.axes[key].default:
            raise ValueError(f'Value outside its axis for {key}')
    return resolver, sources
