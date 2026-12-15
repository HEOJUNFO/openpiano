"""Pack the instrument geometry and keyboard layout for the web player."""
from pathlib import Path
import gzip
import json
import struct

import numpy as np
from keyboard import keys

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "stage" / "upright"


def arr(prop,n,what,dtype):
    a = np.empty(n*len(prop), dtype)
    prop.foreach_get(what,a)
    return a.reshape(-1,n)


def write_geometry(parts):
    OUT.mkdir(parents=True, exist_ok=True)
    pos, ids, indices = [], [], []
    start = 0
    for name, ob in parts.items():
        mesh = ob.data
        mesh.calc_loop_triangles()
        v = arr(mesh.vertices,3,"co",np.float32)
        p = np.stack((v[:,0],v[:,2],-v[:,1]),axis=1)*1000
        f = arr(mesh.loop_triangles,3,"vertices",np.int32)
        idx = np.zeros((len(p), 2), np.uint8)
        if 'key' in mesh.attributes:
            for j,attr in enumerate(['key','motion']):
                idx[:,j] = arr(mesh.attributes[attr].data,1,'value',np.int32).ravel()
            if name == 'Keys':
                idx[:,1] = 4
        elif name == 'Cabinet':
            # The strings and pins stay behind the moving parts.
            # Their light and color are in the Cycles textures.
            far = (p[f,2].max(1)<-399) & (np.ptp(p[f],axis=1).max(1)<58)
            f = f[(~far) & (abs(p[f]).max((1,2))<1450)]
        elif name == 'Rails':
            f = f[(p[f,2].max(1)>-338)|(p[f,1].max(1)>292)]
        picked, inverse = np.unique(f.ravel(), return_inverse=True)
        pos.append(np.rint(p[picked]*16).astype('<i2'))
        ids.append(idx[picked])
        indices.append(inverse.astype('<u4') + start)
        start += len(picked)
    pos, ids, indices = map(np.concatenate, (pos,ids,indices))
    print("Web mesh",len(pos),len(indices)//3,flush=True)
    delta=np.diff(indices.astype(np.int64),prepend=0)
    assert np.max(np.abs(delta)) < 2**31
    raw=struct.pack('<II',len(pos),len(indices))
    raw+=pos.T.tobytes()+ids.T.tobytes()+delta.astype('<i4').tobytes()
    (OUT / "piano.dat").write_bytes(gzip.compress(raw,compresslevel=6,mtime=0))
    path = ROOT / "packages" / "motion" / "src" / "data"
    path.mkdir(exist_ok=True,parents=True)
    (path / "keys.json").write_text('[\n  ' + ',\n  '.join(json.dumps(k) for k in keys())+'\n]\n')
