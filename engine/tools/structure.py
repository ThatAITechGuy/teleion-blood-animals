"""Bake paired load-bearing forms, sockets and the arch below each eye."""
from __future__ import annotations
import json
import numpy as np
import fast_simplification
from skimage.measure import marching_cubes
from .envelope import ellipsoid, segment, SIDES
from .settings import configure, encode, digest, file_hash, ROOT


def smooth(a,b,k):
    return np.minimum(a,b)-np.maximum(0,k-np.abs(a-b))**2/(4*k)


def generate(profile,spec,cfg):
    skull=spec['frame']=='skull'
    if skull:
        w,h,d=profile['skull']
        top=np.array(profile['neck']['origin'])
        nose=profile['nose']
        scale=np.array([w,h,d])
        nasal=abs(nose['center'][2])
    else:
        x,y,z=profile['hind'][0]
        scale=np.array([x/(1-cfg['noseWidth']),profile['spine'][0]-y,profile['torso'][-1]['radii'][2]])
        w=scale[0]
        top=np.array([0,y,z])
        nasal=scale[2]
    pitch=w/cfg['resolution']
    margin=w*cfg['padding']
    bottom=-scale-margin
    bottom[2]=-nasal-margin
    upper=scale+margin
    coords=[v.astype('f') for v in np.ogrid[tuple(slice(a,b,pitch) for a,b in zip(bottom,upper))]]
    field=np.inf
    def at(q,side):
        point=scale*q[:len(scale)]
        point[0]*=side
        if skull and q[2]<0:
            point[2]=nasal*q[2]/2
        return point
    for kind,sides in [('ellipses',[1]),('paired',SIDES)]:
        for center,radius in spec.get(kind,[]):
            for side in sides:
                field=smooth(field,ellipsoid(coords,at(center,side),scale*radius),cfg['blend']*w)
    for branch in spec.get('branches',[]):
        for side in (SIDES if any(r[0] for r in branch) else [1]):
            for a,b in zip(branch,branch[1:]):
                field=smooth(field,segment(coords,at(a,side),at(b,side),a[-1]*w,b[-1]*w,0),cfg['blend']*w)
    if 'cuts' in spec and skull:
        root=at([0,0,-1],1)
        tip=at([0,0,-1],1)
        tip[1:]=nose['center'][1:]
        tip[1]+=cfg['noseFloor']*h
        tip[2]+=nose['radii'][2]+cfg['noseFloor']*d
        root[1]=tip[1]*cfg['noseWidth']
        a=w*cfg['noseWidth']
        b=min((a+nose['radii'][0])/2,a)
        field=smooth(field,segment(coords,root,tip,a,b,0),cfg['blend']*w)
        eye=profile['eyes']
        for side in SIDES:
            pivot=np.array(eye['pivot'])
            pivot[0]*=side
            pivot[0]-=side*eye['width']*cfg['orbitDepth']
            pivot[1]+=h*cfg['orbitShift']
            shape=ellipsoid(coords,pivot,np.array(cfg['orbitScale'])*eye['width'])
            field=-smooth(-field,shape,cfg['cut']*w)
    for kind,sides in [('cuts',[1]),('pairedCuts',SIDES)]:
        for center,radius in spec.get(kind,[]):
            for side in sides:
                shape=ellipsoid(coords,at(center,side),scale*radius)
                field=-smooth(-field,shape,cfg['cut']*w)
    if any(np.min(np.take(field,[0,-1],axis=j))<=0 for j in range(len(scale))):
        raise ValueError('Sampling domain too tight for '+spec['frame'])
    pts,faces,_,_=marching_cubes(field,0,spacing=(pitch,)*len(scale),allow_degenerate=False)
    points,tri=fast_simplification.simplify(pts.astype('d')+top+bottom,faces.astype('i'),
                                           target_count=min(spec['triangles'],len(faces)))
    if len(points)>np.iinfo('uint16').max:raise ValueError('Reduce the resolution')
    a,b,c=points[tri].transpose(1,0,2)
    signed=np.cross(b-a,c-a)
    if (signed*a).sum()<0: tri=tri[:,::-1]
    return points.astype('<f4'),tri.astype('<u2')


def main():
    _,settings=configure('profiles','forms')
    cfg=settings['forms']
    rows=[];chunks=[]
    for key,profile in settings['profiles'].items():
        for name,spec in cfg['shapes'].items():
            points,tri=generate(profile,spec,cfg)
            rows.append([key,name,len(points),len(tri)])
            blob=points.tobytes()+tri.tobytes()
            chunks.append(blob+b'\x00'*(-len(blob)%4))
        print(key, sum(row[-1] for row in rows if row[0]==key),flush=True)
    meta=encode(rows)
    meta+=b' '*(-len(meta)%4)
    output=ROOT/'assets'/'forms.bin'
    output.write_bytes(np.array([len(meta)],dtype='<u4').tobytes()+meta+b''.join(chunks))
    (ROOT/'assets'/'forms.json').write_text(json.dumps({'source':digest(settings),'sha256':file_hash(output)},indent=2)+'\n')


if __name__=='__main__':main()
