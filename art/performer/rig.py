"""Fit the hand mesh and rig to the keyboard scale."""
from pathlib import Path
import gzip
import json
import struct
import numpy as np
from scipy.sparse import csr_matrix, diags
import trimesh

ROOT = Path(__file__).resolve().parents[2]
data = np.load(ROOT / '.work/mesh/baked3.npz')
v = data['v']*[-1,-1,1]
f = data['f']
tag = data['group']
mesh = trimesh.Trimesh(v,f,process=False)
edges = mesh.edges
degree = np.bincount(edges[:,0])
adjacency = csr_matrix((np.ones(len(edges)),edges.T), shape=(len(v),len(v)))
smooth = diags(1/degree) @ adjacency

# Each chain starts at the knuckle. Its last point is the center of the pad.
chain = np.array([
    [[-29,-10,-36],[-62.7,-18.6,-68.2],[-75.3,-23.3,-90.8],[-85.5,-25.1,-102.8]],
    [[-33.9,3.2,-100.4],[-45.0,.7,-141.6],[-51.1,-7.1,-167],[-52.9,-10.9,-181.6]],
    [[-10.8,4.4,-102.5],[-14.1,1.5,-149.1],[-17.3,-7.8,-179.9],[-18.2,-12.8,-196.6]],
    [[11.3,1.1,-98.8],[13.6,-2.6,-146.1],[12.9,-13.2,-170],[12,-19,-186.1]],
    [[31.3,-4.5,-90.8],[43.8,-10.9,-128.7],[48.3,-15.9,-145.7],[50.6,-19.4,-159.3]]
])
def gauss(value):
    return np.exp(-np.square(value))

def ramp(t):
    a = np.clip(t,0,1)
    return a*a*(3-2*a)

def average(a,n=3):
    for _ in range(n):
        a = .39*a+.61*(smooth@a)
    return a

def membership(which):
    return np.bincount(f[tag==which].ravel(),minlength=len(v))/degree

def blur_features():
    norm = mesh.vertex_normals
    x,y,z = v.T
    back = ramp((norm[:,1]+.04)*1.4)
    palm_region = ramp((z+107)/30)*ramp((65-z)/40)
    veins = np.zeros(len(v))
    # Gentle extensor relief from the wrist to each metacarpal head.
    height = np.zeros(len(v))
    for i,j in enumerate(chain[1:]):
        t = z / j[0,2]
        offset = j[0,0]*(.43+.56*t) + np.sin(t*6+i)*1.52
        width = 4.13 + .73*np.sin(t*4.4+i)
        height += gauss((x-offset)/width)*(1.16+.2*np.cos(2*i))*gauss((z+54+i*5)/55)
        height -= gauss((x-offset-7.3)/5.8)*.4*gauss((z+68)/42)
        height += 2.33*gauss((x-j[0,0])/8.4)*gauss((z-j[0,2]+3)/9.65)
        center = offset + 8.75 - 3.1*t + np.sin(z*.134+i)*1.83
        veins += gauss((x-center)/1.95)*palm_region*gauss((z+24+i*19)/61)
    center=13-8.3*np.sin(z*.094)+z*.28+1.14*np.sin(z*.23)
    veins+=gauss((x-center)/1.65)*palm_region
    height += veins*.15
    # Two shallow creases where the wrist flexes.
    for k in (0,1):
        u=z-9*k+.006*x*x+.67*np.sin(x*.31)
        height -= .36*gauss(u/1.29)
    # Model a slight rise at the finger joints.
    joints = np.zeros(len(v))
    for c in chain:
        for p in c[:3]:
            delta = v - p
            joints += gauss(delta[:,0]/10.9)*gauss(delta[:,2]/6.8)*gauss(delta[:,1]/22.5)
    height += 1.08*joints
    height *= back
    return v + norm*average(height,1)[:,None], np.column_stack((
        average(membership(10),1), veins*back, joints, back
    )).clip(0,1)

def skin():
    # Slot zero is the palm. Slot 16 is the forearm.
    weights = np.zeros((len(v),17))
    groups = [(23,22,21),(19,16,3),(18,15,4),(17,14,5),(13,12,11)]
    nail = membership(10)
    nearest = np.argmin(np.linalg.norm(v[:,None,:]-chain[None,:,-1,:],axis=2),axis=1)
    for i,(c,sections) in enumerate(zip(chain,groups)):
        start = i*3+1
        for j,gs in enumerate(sections):
            weights[:,start+j] = membership(gs)
        weights[:,start+2] += nail*(nearest==i)
        axis = c[1]-c[0]
        axis /= np.linalg.norm(axis)
        depth = (v-c[0])@axis
        radial = np.linalg.norm(v-c[0]-depth[:,None]*axis[None,:], axis=1)
        band = 22.5 if i==0 else 15.5
        w = ramp((depth+13)/24)*ramp((band+3-radial)/7)*ramp((31-depth)/15)
        weights[:,start] += w*membership(24)
    weights[:,16] = ramp((v[:,2]+12)/48)
    weights[:,0] = np.maximum(0,1-weights.sum(axis=1))
    weights = average(weights,25)
    ids = np.argsort(weights,axis=1)[:,-4:][:,::-1].copy()
    ww = np.take_along_axis(weights, ids, axis=1)
    return ids,ww/ww.sum(axis=1,keepdims=True)


def pad_samples(points, ids, weights, scale):
    # The support points let the contact solver put the actual pad against
    # the sloping key surface at different angles of the last joint.
    samples = []
    for i, finger in enumerate(chain * scale):
        axis = finger[3]-finger[2]
        axis /= np.linalg.norm(axis)
        p = points[(ids[:,0] == (i+1)*3) & (weights[:,0]>.98)] - finger[3]
        p = p[(p@axis > -5.7) & (np.linalg.norm(p,axis=1)<12.8)]
        count = 320
        t = np.arange(count)+.5
        a = 2.39996323*t
        z = 2*t/count-1
        r = np.sqrt(1-z*z)
        dirs = np.stack((np.cos(a)*r,np.sin(a)*r,z))
        # The nail side of the tip must never be a bearing surface.
        keep = (dirs.T@axis > -.23) & (dirs[1]<.36)
        selected = np.unique(np.argmax(p@dirs[:,keep], axis=0))
        samples.append(p[selected].round(2).ravel().tolist())
    return samples


def write():
    pos, features = blur_features()
    ids, weights = skin()
    scale = np.array([1.008, .965, .964])
    pos *= scale
    arm = ramp((v[:,2]-11)/67)
    pos[:,0] *= 1+.15*arm
    pos[:,1] -= 6.1*arm
    pos[:,1] *= 1+.12*arm
    pos[:,2] += arm*26
    normals = trimesh.Trimesh(pos,f,process=False).vertex_normals
    raw = struct.pack('<II',len(pos),f.size)
    raw += pos.astype('<f4').tobytes()+normals.astype('<f4').tobytes()
    raw += ids.astype('u1').tobytes()+weights.astype('<f4').tobytes()
    raw += np.rint(features*255).astype('u1').tobytes()+f.astype('<u2').tobytes()
    (ROOT/'public/stage/hand.dat').write_bytes(gzip.compress(raw,mtime=0))
    # The solver uses the same bone lengths as the skinned surface.
    target = ROOT/'packages/motion/src/data'
    target.mkdir(exist_ok=True)
    (target/'rig.json').write_text('[\n  '+',\n  '.join(json.dumps(c.tolist())
        for c in (chain*scale).round(4))+'\n]\n')
    pads = pad_samples(pos, ids, weights, scale)
    (target/'pads.json').write_text('[\n  '+',\n  '.join(json.dumps(p,separators=(',',':'))
        for p in pads)+'\n]\n')
    print(len(pos),"hand vertices",len(f),"triangles",[len(p)//3 for p in pads],"contact points")

write()
