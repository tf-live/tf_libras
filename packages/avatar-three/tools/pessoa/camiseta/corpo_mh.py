"""Corpo humano completo (MakeHuman, CC0) nas medidas do nosso modelo."""
from caminhos import OBRA,PESSOA
import numpy as np,json,struct
D=OBRA+'/mh/'
def obj():
    V=[];F=[];g=None;G=[]
    for l in open(D+'base.obj'):
        if l[:2]=='v ': V.append([float(x) for x in l.split()[1:4]])
        elif l[:2]=='g ': g=l.split()[1]
        elif l[:2]=='f ':
            p=[int(x.split('/')[0])-1 for x in l.split()[1:]]; F.append(p);G.append(g)
    return np.array(V),F,np.array(G)
def alvo(n,V,k):
    for l in open(D+n):
        if l[:1] in '#\n': continue
        i,x,y,z=l.split(); V[int(i)]+=k*np.array([float(x),float(y),float(z)])
def corpo(musculo=.25):
    V,F,G=obj(); alvo('caucasian-male-young.target',V,1.); alvo('universal-male-young-averagemuscle-averageweight.target',V,1-musculo); alvo('universal-male-young-maxmuscle-averageweight.target',V,musculo)
    s=json.load(open(D+'default.mhskel')); J={k:V[v].mean(0)*.1 for k,v in s['joints'].items()}; W=json.load(open(D+'default_weights.mhw'))['weights']
    return V*.1,F,G,s,J,W
def vrm(arq=OBRA+'/novo.vrm'):
    b=open(arq,'rb').read();n=struct.unpack('<I',b[12:16])[0];g=json.loads(b[20:20+n]);bn=b[28+n:]
    def acc(i):
        a=g['accessors'][i];v=g['bufferViews'][a['bufferView']];t={5121:np.uint8,5123:np.uint16,5125:np.uint32,5126:np.float32}[a['componentType']];c={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']];o=v.get('byteOffset',0)+a.get('byteOffset',0);st=v.get('byteStride')
        if st and st!=c*t().itemsize: return np.stack([np.frombuffer(bn,t,c,o+k*st) for k in range(a['count'])])
        return np.frombuffer(bn,t,a['count']*c,o).reshape(a['count'],c)
    return g,acc
def ossos_vrm(g,acc):
    sk=g['skins'][0]; IB=acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1); return {g['nodes'][j]['name']:np.linalg.inv(M)[:3,3] for j,M in zip(sk['joints'],IB)}
if __name__=='__main__':
    V,F,G,s,J,W=corpo(); g,acc=vrm(); O=ossos_vrm(g,acc)
    c=V[np.unique(np.concatenate([np.array(f) for f,q in zip(F,G) if q=='body']))]; print('altura MH',c[:,1].min().round(3),c[:,1].max().round(3))
    for b in ['spine01','clavicle.L','shoulder01.L','upperarm01.L','upperarm02.L','lowerarm01.L','lowerarm02.L','wrist.L','finger3-1.L','neck01','head']:
        print(f"{b:14s} MH {J[s['bones'][b]['head']].round(4)}  VRM {O[b].round(4)}")
    d=lambda A,a,b:np.linalg.norm(A(a)-A(b)); mh=lambda b:J[s['bones'][b]['head']]; vr=lambda b:O[b]
    for a,b in [('upperarm01.L','lowerarm01.L'),('lowerarm01.L','wrist.L'),('clavicle.L','upperarm01.L'),('upperarm01.L','upperarm01.R'),('spine05','neck01'),('wrist.L','finger3-1.L')]: print(a,b,d(mh,a,b).round(4),d(vr,a,b).round(4))
