"""One surface per profile. Bake rest shape, attachment weights and tissue properties."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import numpy as np
import fast_simplification
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components
from skimage.measure import marching_cubes
from .settings import ROOT, configure, encode, digest, file_hash

SIDES = (-1, 1)
LIMBS = ('fore', 'hind')
DIM = len('xyz')


def ramp(t, lo, hi):
    u = np.clip((t-lo)/(hi-lo), 0, 1)
    return u*u*(3-2*u)


def mirror(point, sign):
    return np.array([sign*point[0], *point[1:]])


def ellipsoid(p, center, radii):
    return (np.sqrt(sum(((v-a)/r)**2 for v,a,r in zip(p,center,radii)))-1)*min(radii)


def projection(p, a, b):
    d = np.subtract(b,a)
    if not np.dot(d,d):
        raise ValueError('Zero length link')
    return np.clip(sum((x-y)*z for x,y,z in zip(p,a,d))/np.dot(d,d), 0, 1)


def segment(p, a, b, start, end, curve):
    u = projection(p,a,b)
    return np.sqrt(sum((x-y-z*u)**2 for x,y,z in zip(p,a,np.subtract(b,a))))-start-(end-start)*u-curve*np.sin(np.pi*u)


def ears(point, origin, side, e, m):
    # Flattened pinna with a rolled edge. The hollow center remains closed.
    x,y,z = point
    a, b = np.add(origin, mirror(e['root'],side)), np.add(origin,mirror(e['tip'],side))
    h = np.clip((y-a[1])/(b[1]-a[1]),0,1)
    edge = side*(x-a[0]-(b[0]-a[0])*h)
    w = e['rootWidth']+(e['tipWidth']-e['rootWidth'])*h+e['convexity']*np.sin(np.pi*h)
    basin = np.exp(-m['earParabola']*(edge/w)**2)*np.sin(np.pi*h)
    depth = z-a[2]-(b[2]-a[2])*h-e['tilt']*edge-e['basin']*basin
    return np.sqrt(edge**2+((y-a[1])-(b[1]-a[1])*h)**2+(depth/e['depth'])**2)-w


def shapes(p, s, m):
    x,y,z = p
    for part in s['torso']:
        yield 'spine', ellipsoid(p,part['center'],part['radii']), m['bodyBlend']
    neck = s['neck']
    o = np.array(neck['origin'])
    yield 'collar', segment(p,neck['base'],o,neck['rootWidth'],neck['throatWidth'],neck['crest']),m['collarBlend']
    yield 'head', ellipsoid(p,o,s['skull']),m['skinBlend']
    for part in s['face']:
        yield 'head', ellipsoid(p,o+part['center'],part['radii']),m['faceBlend']
    for i,side in enumerate(SIDES):
        for part in s['cheeks']:
            yield 'head',ellipsoid(p,o+mirror(part['center'],side),part['radii']),m['faceBlend']
        yield f'ear{i}',ears(p,o,side,s['ears'],m),m['edgeBlend']
    for a, name in enumerate(LIMBS):
        for j,side in enumerate(SIDES):
            points = [mirror(v,side) for v in s[name]]
            key = 'limb'+str(a*len(SIDES)+j)
            for k,(u,v,w) in enumerate(zip(points,points[1:],s['widths'][name])):
                blend = s['fold']['blend'] if name == 'hind' and k == 0 else m['jointBlend']
                yield key+str(k),segment(p,u,v,*w),blend
            pad = s['pads']
            ankle = points[-1]
            r = pad['radius']
            back, length = pad['rear'],pad['length']
            h = m['padHeight']*r
            yield key+'3',ellipsoid(p,ankle+[0,h-r,(back-length)/2],[pad['width'],h,(back+length)/2]),m['edgeBlend']
            for toe in np.arange(pad['digits'])-(pad['digits']-1)/2:
                ht = m['toeHeight']*r
                toeZ = length*(1-m['rollOff']*(toe/(pad['digits']/2))**2)
                delta = [toe*pad['spread'], ht-r, -toeZ]
                radii = [pad['spread']*m['toeWidth'],ht,length*m['toeLength']]
                yield key+'3',ellipsoid(p,ankle+delta,radii),m['footBlend']
    t = s['tail']
    if t['length']:
        a = t['base']
        q = np.clip((z-a[2])/t['length'],0,1)
        r = t['rootWidth']*(1-q)+t['tipWidth']*q+t['fullness']*np.sin(np.pi*q**t['peak'])
        yield 'brush',np.sqrt(x*x+(y-a[1])**2+(z-a[2]-t['length']*q)**2)-r,m['skinBlend']


def surface(s, m):
    start = s['neck']['origin']
    span = max(obj['radii'][0] for obj in s['torso'])+m['padding']
    height = start[1]+s['ears']['tip'][1]+s['ears']['tipWidth']
    low = np.array([-span,-m['padding'],start[2]+s['nose']['center'][2]-m['padding']])
    high = np.array([span, height+m['padding'], max(s['tail']['base'][2]+s['tail']['length'],max(o['center'][2]+o['radii'][2] for o in s['torso']))+m['padding']])
    p = np.ogrid[tuple(slice(a,b,m['pitch']) for a,b in zip(low,high))]
    field = np.inf
    for name, d, k in shapes([axis.astype('f') for axis in p],s,m):
        field = np.minimum(field,d)-np.maximum(0,k-np.abs(field-d))**2/(4*k)
    if any(np.min(np.take(field,[0,-1],axis=j))<=0 for j in range(DIM)):
        raise ValueError('Shape touches the sampling domain')
    v,f,_,_ = marching_cubes(field,0,spacing=(m['pitch'],)*DIM,allow_degenerate=False)
    original = v.astype('d')+low, f.astype('i')
    for v,f in (fast_simplification.simplify(*original,target_count=m['budget']),original):
        directed = np.vstack([f[:,[i,(i+1)%DIM]] for i in range(DIM)])
        edges,mult = np.unique(np.sort(directed,axis=1),axis=0,return_counts=True)
        euler = len(v)-len(edges)+len(f)
        if np.all(mult==2) and euler==2 and len(np.unique(directed,axis=0))==len(directed):
            break
        print('Candidate failed topology checks, retaining full surface',flush=True)
    else:
        raise ValueError(f'Mesh has holes, a bridge or multiple shells. Euler = {euler}')
    def matrix(weights):
        g = coo_matrix((weights,edges.T),shape=(len(v),len(v))).tocsr()
        g = g+g.T
        return diags(1/g.sum(axis=1).A1)@g
    avg = matrix(np.ones(len(edges)))
    if connected_components(avg)[0]!=1:
        raise ValueError('Disconnected skin')
    v += m['relax']*(avg@v-v)
    # Flatten only the orbital bed under the moving aperture. An unmodified
    # skull makes a flat projected iris wrap around the junction of two
    # primitives. Use the same tangent frame for both sides of the skull.
    e = s['eyes']
    for side in SIDES:
        origin = np.add(s['neck']['origin'],mirror(e['pivot'],side))
        normal = np.array([side*np.sin(e['angle']),0,-np.cos(e['angle'])])
        tangent = np.array([side*np.cos(e['angle']),0,np.sin(e['angle'])])
        local = (v-origin)/e['width']
        u,d = local@tangent,local@normal
        h = local[:,1]-e['tilt']*u
        q = np.hypot(u,h/(e['aspect']+m['socketCore']-1))
        amount = ramp(q,m['socketEdge'],m['socketCore'])*ramp(np.abs(d),m['socketDepth']*2,m['socketDepth'])
        depth = e['rise']/e['width']-m['socketSet']*(u*u+h*h)+m['socketRise']*h
        v += ((depth-d)*amount*e['width'])[:,None]*normal
    a,b,c = v[f].transpose(1,0,2)
    normal = np.cross(b-a,c-a)
    if np.min(np.linalg.norm(normal,axis=1)) < m['minimumArea']:
        raise ValueError('Degenerate triangle')
    if (normal*a).sum()<0:
        f = f[:,::-1]
    weighted = matrix(np.linalg.norm(v[edges[:,0]]-v[edges[:,1]],axis=1)**(-m['inversePower']))
    return v,f,avg,weighted


def bake(key,s,inputs):
    m,tissue = inputs['mesh'],inputs['tissue']
    v,f,avg,weighted = surface(s,m)
    x,y,z = v.T
    distances = {}
    for name,d,_ in shapes(v.T,s,m):
        distances[name] = np.minimum(distances.get(name,np.inf),d)
    names = list(distances)
    w = np.exp(-np.stack(list(distances.values()),1)/m['weightRadius'])
    w /= w.sum(1,keepdims=True)
    preserve = ramp(y,m['footLock']*s['fore'][0][1],m['footTransition']*s['fore'][0][1])[:,None]
    tight = w.copy()
    for _ in range(m['extremityPasses']):
        tight = (tight+avg@tight)/2
    for _ in range(m['smoothPasses']):
        w = (w+weighted@w)/2
    w = w*preserve+tight*(1-preserve)
    grouped = dict(zip(names,w.T))
    # Smooth the adductor fold along each leg. Diffusing only in 3-D
    # distance makes the belly follow both knees when the thigh folds.
    hip, knee = s['hind'][:2]
    crook = s['fold']
    width = hip[0]*crook['margin']
    along = ramp(z, knee[2]-hip[0], knee[2])*ramp(y, hip[1], knee[1])
    outside = ramp(np.abs(x), hip[0]-width, hip[0]+width)
    for i, side in enumerate(SIDES):
        name = f'limb{len(SIDES)+i}0'
        moving = grouped[name]
        trunk = grouped['spine']
        both = moving+trunk
        limit = (moving > 0) & (trunk > 0)
        # Restrict transfer to the inside of the crease. Preserve total
        # influence and use the closer rest surface as a soft separator.
        diff = distances[name]-distances['spine']
        ratio = ramp(crook['blend'], -crook['blend'], diff)
        amount = along*crook['retain']*(1-outside)*limit*(side*x>0)
        change = amount*(both*ratio-moving)
        grouped[name] = moving+change
        grouped['spine'] = trunk-change
    neck = s['neck']
    origin = neck['origin']
    e = s['ears']
    earQ = (y-origin[1]-e['root'][1])/(e['tip'][1]-e['root'][1])
    ears = np.array([grouped[f'ear{i}'] for i in range(len(SIDES))])
    # A single rigid skull frame under the eyelids and whisker roots. Let
    # only the pinnae move above this zone. No separate facial shell.
    rigid = ramp(z,origin[2]+m['headBlend'],origin[2]+m['headLock'])
    rigid *= ramp(y,origin[1]-s['skull'][1]*2,origin[1]-s['skull'][1])
    earFactor = ramp(earQ,-m['earLock'],m['earReach'])
    for name in names:
        if name.startswith('ear'):
            continue
        grouped[name] = grouped[name]*(1-rigid)
    for i in range(len(SIDES)):
        name = f'ear{i}'
        base = grouped[name]
        grouped['head'] += base*(1-earFactor)*(1-rigid)
        grouped[name] = base*earFactor
    grouped['head'] += rigid*(1-ears.sum(0)*earFactor)
    softness = (grouped['spine']*np.where(y<s['fore'][0][1],tissue['belly'],tissue['trunk']) +
        grouped['collar']*tissue['collar']+grouped['head']*(tissue['cheek']*(1-rigid)+tissue['muzzle']*rigid)+
        sum(values for name,values in grouped.items() if name.startswith('ear'))*tissue['ear'])
    for name,values in grouped.items():
        if name.startswith('limb'):
            softness += values*tissue[('upper','lower','wrist','toe')[int(name[-1])]]
    if 'brush' in grouped:
        softness += grouped['brush']*tissue['tail']
    soft = np.clip((softness+avg@softness)/2,0,1)
    pin = tissue['pinMax']-(tissue['pinMax']-tissue['pinMin'])*soft
    thick = tissue['fatMin']+(tissue['fatMax']-tissue['fatMin'])*soft
    def unfold(group, prefix, q, count):
        band = grouped.pop(group)
        for i in range(count+1):
            grouped[prefix+str(i)] = band*np.maximum(0,1-np.abs(q*count-i))
    size = m['torsoSpan']
    unfold('spine','axis',np.clip((z+size)/(2*size),0,1),m['bodyCount'])
    unfold('collar','neck',projection(v.T,neck['base'],origin),m['neckCount'])
    tail = s['tail']
    tailCount = 0
    if tail['length']:
        tailCount = max(m['minTailCount'],round(m['tailCount']*min(1,tail['length'])))
        unfold('brush','tail',np.clip((z-tail['base'][2])/tail['length'],0,1),tailCount)
    weights = np.stack(list(grouped.values()),1)
    if not np.allclose(weights.sum(1),1):
        raise ValueError('Non-conservative partition')
    order = np.argsort(-weights,kind='stable')[:,:m['influences']]
    values = np.take_along_axis(weights,order,axis=1)
    values /= values.sum(1,keepdims=True)
    if len(v)>np.iinfo('uint16').max or len(grouped)>np.iinfo('uint8').max:
        raise ValueError('Geometry exceeds storage budget')
    arrays = {'positions':v.astype('<f4'),'pin':pin.astype('<f4'),'thickness':thick.astype('<f4'),
              'weights':values.astype('<f4'),'triangles':f.astype('<u2'),'indices':order.astype('u1')}
    desc = dict(version=1,id=key,drivers=list(grouped),vertices=len(v),triangles=len(f),influences=m['influences'],
                tailCount=tailCount,files=[(k,a.dtype.str,a.size) for k,a in arrays.items()],source=digest([s,inputs]))
    raw = encode(desc)
    header = raw+b' '*((-len(raw))%np.dtype('float32').itemsize)
    blob = np.array([len(header)],dtype='<u4').tobytes()+header+b''.join(a.tobytes() for a in arrays.values())
    out = ROOT/'assets'/(key+'.mesh')
    out.write_bytes(blob)
    return dict(vertices=len(v), faces=len(f), min_pin=float(pin.min()), max_pin=float(pin.max()),
                max_fat=float(thick.max()),drivers=len(grouped),sha256=file_hash(out),source=desc['source'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ids',nargs='*')
    args = parser.parse_args()
    _, config = configure('material','profiles')
    rows = {}
    for key in args.ids or config['profiles']:
        s = config['profiles'][key]
        try:
            rows[key] = bake(key,s,config['material'])
        except Exception as error:
            print(key, str(error), flush=True)
            continue
        print(key,rows[key]['vertices'],rows[key]['faces'],rows[key]['drivers'],flush=True)
    if len(rows)!=len(args.ids or config['profiles']):
        raise ValueError('One or more builds failed')
    if not args.ids:
        (ROOT/'assets'/'index.json').write_text(json.dumps(rows,indent=2)+'\n')


if __name__ == '__main__':
    main()
