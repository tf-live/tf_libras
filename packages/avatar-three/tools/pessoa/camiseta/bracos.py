"""Os dois braços de pele na pose do quadro, no espaço do tronco."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np
import anatomia as An
from corpo_mh import vrm
from pose import pecas
G=np.pi/180;smooth=An.smooth
W_T=.7133;CORTE=.7473;MAO=.7360;JUNTA=.7392   # a pele do braço acaba em CORTE, por cima da mão, que começa em MAO
EIXO=np.array([1.3636,.0197])
_g,_a=vrm(OBRA+'/obra/longo.vrm'); _p=[p for m in _g['meshes'] for p in m['primitives'] if _g['materials'][p['material']]['name']=='Skin'][0]; _P=_a(_p['attributes']['POSITION']).astype(float); _P=_P[(_P[:,0]>.722)&(_P[:,0]<.765)&(_P[:,1]>1.2)]
_y,_z=(_P[:,2]-EIXO[1])*100,-(_P[:,1]-EIXO[0])*100; _al=np.arctan2(_z,_y); _r=np.hypot(_y,_z)
def raio_mao(x,al):
    """Raio da mão (cm) na altura x da pose T, em cada ângulo da supinação."""
    d=(_al[None]-al[:,None]+np.pi)%(2*np.pi)-np.pi; w=np.exp(-(d/.085)**2)*np.exp(-((_P[:,0]-x)/.0013)[None]**2)+1e-14; return (w*_r).sum(1)/w.sum(1)
class Bracos:
    def __init__(s,nl=An.NL,nc=An.NC):
        s.nl,s.nc=nl,nc; An.FIM=(CORTE-W_T)*100; s.s=An.linhas(nl); s.al=np.arange(nc)/nc*2*np.pi; s.xa=s.s-An.LU; s.F=An.faces(nl,nc); L=np.nonzero(s.xa>An.LA-3.2)[0]; s.L=L; xt=W_T+(s.xa[L]-An.LA)/100; s.rm=np.stack([raio_mao(max(x,JUNTA),s.al)+.010-.060*smooth(.7388,.7468,x) for x in xt]); s.wm=smooth(An.LA-1.6,An.LA+(JUNTA-W_T)*100,s.xa[L]); s.cache={}
        q=np.arange(nl*(nc+1)).reshape(nl,nc+1); s.F1=np.concatenate([np.stack([q[:-1,:-1],q[1:,1:],q[1:,:-1]],-1).reshape(-1,3),np.stack([q[:-1,:-1],q[:-1,1:],q[1:,1:]],-1).reshape(-1,3)]); s.uv=np.stack([np.tile(np.arange(nc+1)/nc,nl),np.repeat((s.s-An.X0)/(s.s[-1]-An.X0),nc+1)],1)
    def local(s,teta):
        k=round(teta,1)
        if k not in s.cache: s.cache[k]=An.malha(float(k),s.nl,s.nc)[0]
        P=s.cache[k].copy(); t=k*G; f=np.array([np.cos(t),0,np.sin(t)]); zf=np.array([-np.sin(t),0,np.cos(t)]); E=np.array([An.LU,0,0])
        for i,l in enumerate(s.L):
            q=P[l]-E; y,z=q[:,1],q@zf; r=np.hypot(y,z); a=np.arctan2(z,y); r=r*(1-s.wm[i])+np.interp(a%(2*np.pi),s.al,s.rm[i],period=2*np.pi)*s.wm[i]; P[l]=E+(q@f)[:,None]*f+(r*np.cos(a))[:,None]*[0,1,0]+(r*np.sin(a))[:,None]*zf
        return P
    def lado(s,r,l):
        sg=1. if l=='L' else -1.; m=np.array([sg,1,1.]); p=pecas(r,sg); S,E,W=p['S'],p['E'],p['W']; f=p['RA'][:,0]; yA,zA=p['RA'][:,1],p['RA'][:,2]; H=r['mao'][:3,:3].copy()
        if sg<0: D=np.diag([-1.,1,1]); H=D@H@D
        b=H[:,0]; v=np.cross(f,b); c=f@b; n=np.linalg.norm(v); ang=np.arctan2(n,c); eixo=v/n if n>1e-6 else np.array([0,1.,0])
        def R(a): K=np.array([[0,-eixo[2],eixo[1]],[eixo[2],0,-eixo[0]],[-eixo[1],eixo[0],0]]); return np.eye(3)+np.sin(a)*K+(1-np.cos(a))*K@K
        t=R(ang).T@H@np.array([0,0,1.]); phi=np.degrees(np.arctan2(t@zA,t@yA)); phi=phi+360 if phi<-85 else phi; teta=p['dobra']; P=An.torce(s.local(teta),s.s,round(teta,1),phi); X=S+(P/100)@p['RU'].T
        # corrige o arredondamento da dobra e leva o punho exato ao lugar
        w=smooth(0,An.LA,s.xa)[:,None,None]; W2=S+p['RU']@(np.array([An.LU,0,0])+An.LA*np.array([np.cos(round(teta,1)*G),0,np.sin(round(teta,1)*G)]))/100; X=X+(W-W2)*w
        k=smooth(An.LA-3.8,An.LA+1.9,s.xa)
        for i in np.nonzero(k>0)[0]: X[i]=W+(X[i]-W)@R(ang*k[i]).T
        s.info=dict(dobra=teta,palma=phi,punho=np.degrees(ang)); return X*m
    def costura(s,A): A=A.reshape(s.nl,s.nc,-1); return np.concatenate([A,A[:,:1]],1).reshape(s.nl*(s.nc+1),-1)
    def malha(s,pose):
        """Pontos, normais e faces dos dois braços; a coluna da costura vem repetida, para a textura fechar sem risco."""
        from rast import normais
        V=[];N=[];F=[];I={}
        for i,l in enumerate('LR'): X=s.lado(pose[l],l).reshape(-1,3); f=s.F if l=='L' else s.F[:,::-1]; n=normais(X,f); V.append(s.costura(X)); N.append(s.costura(n)); F.append((s.F1 if l=='L' else s.F1[:,::-1])+i*len(V[0])); I[l]=s.info
        s.ult=I; return np.vstack(V),np.vstack(N),np.vstack(F)
