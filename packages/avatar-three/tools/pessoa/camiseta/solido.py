"""Corpo sólido em peças rígidas (tronco, braço, antebraço) para o pano encostar: distância com sinal em grade.
Tudo no espaço do nosso modelo (m), com o braço na pose do MakeHuman (45 graus)."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np
from scipy.spatial import cKDTree
from corpo_mh import corpo
from rast import normais
K=.9735;DES=np.array([0,.7965,-.0011])
def malha(musculo=.25):
    V,F,G,s,J,W=corpo(musculo); P=V*K+DES; T=[]
    for f,g in zip(F,G):
        if g!='body': continue
        T.append(f[:3])
        if len(f)==4: T.append([f[0],f[2],f[3]])
    j=lambda b:J[s['bones'][b]['head']]*K+DES
    return P,np.array(T),j,W
def amostra(P,T,passo=.0022):
    a,b,c=P[T[:,0]],P[T[:,1]],P[T[:,2]]; N=normais(P,T); L=np.maximum.reduce([np.linalg.norm(b-a,axis=1),np.linalg.norm(c-b,axis=1),np.linalg.norm(a-c,axis=1)]); n=np.clip(np.ceil(L/passo).astype(int),1,14); X=[];M=[]
    for k in np.unique(n):
        q=n==k; I=[(i/k,j_/k) for i in range(k+1) for j_ in range(k+1-i)]
        for u,v in I: X.append(a[q]*(1-u-v)+b[q]*u+c[q]*v); M.append(N[T[q,0]]*(1-u-v)+N[T[q,1]]*u+N[T[q,2]]*v)
    X=np.concatenate(X);M=np.concatenate(M); return X,M/np.linalg.norm(M,axis=1,keepdims=True)
def sdf(q,t,X,N,k=6):
    d,i=t.query(q,k=k,workers=2); w=1/np.maximum(d,4e-4)**2; w/=w.sum(1,keepdims=True); p=(X[i]*w[...,None]).sum(1); n=(N[i]*w[...,None]).sum(1); n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9); s=((q-p)*n).sum(1); return np.where(s>=0,d[:,0],-d[:,0])
def smin(a,b,k): h=np.clip(.5+.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
def smax(a,b,k): return -smin(-a,-b,k)
def quadro(eixo,dobra): x=eixo/np.linalg.norm(eixo); h=dobra-x*(dobra@x); h/=np.linalg.norm(h); y=-h; return np.stack([x,y,np.cross(x,y)],1)  # colunas x,y,z
def elipsoide(q,c,r):  # aproximação boa perto da superfície
    p=(q-c)/r; k0=np.linalg.norm(p,axis=-1); k1=np.linalg.norm(p/r,axis=-1); return np.where(k1>1e-9,k0*(k0-1)/np.maximum(k1,1e-9),-min(r))
def capsula(q,a,b,ra,rb=None):
    rb=ra if rb is None else rb; ab=b-a; t=np.clip(((q-a)@ab)/(ab@ab),0,1); return np.linalg.norm(q-a-t[...,None]*ab,axis=-1)-(ra+(rb-ra)*t)
def grade(lo,hi,h): n=np.ceil((np.array(hi)-lo)/h).astype(int)+1; ax=[lo[i]+h*np.arange(n[i]) for i in range(3)]; return n,np.stack(np.meshgrid(*ax,indexing='ij'),-1).reshape(-1,3)
def faz():
    P,T,j,W=malha(); X,N=amostra(P,T); t=cKDTree(X); print('amostras',len(X)); full=lambda q:sdf(q,t,X,N)
    S,E,Pu=j('upperarm01.L'),j('lowerarm01.L'),j('wrist.L'); u=(E-S)/np.linalg.norm(E-S); f=(Pu-E)/np.linalg.norm(Pu-E); h=np.cross(u,f); h/=np.linalg.norm(h); RU=quadro(u,h); RA=quadro(f,h); L=np.linalg.norm(E-S)
    # axila e ombro: onde cortar o braço do tronco
    peso=np.zeros(len(P)); 
    for b in ('upperarm01.L','upperarm02.L'):
        for i,w in W[b]: peso[i]+=w
    print('S',S.round(4),'E',E.round(4),'punho',Pu.round(4),'braço',L.round(4))
    hh=.004; out={}
    # --- tronco sem braços
    n,q=grade([-.30,.68,-.17],[.30,1.56,.22],hh); d=full(np.abs(q*[1,0,0])+q*[0,1,1])  # simétrico: usa o lado esquerdo
    ax=np.abs(q[:,0]); qa=np.stack([ax,q[:,1],q[:,2]],1); cor=np.array([.72,-.62,0]); cor/=np.linalg.norm(cor); pl=(qa-(S+[.012,-.004,0]))@cor; sq=(qa-S)@u; rq=np.linalg.norm(qa-S-sq[:,None]*u,axis=1); reg=smax(-pl,rq-.088,.02); d=smax(d,-reg,.016)
    # trapézio: o da foto é mais alto que o do corpo base; entre a gola e o ombro vale a roupa antiga, que seguia a foto
    from corpo_mh import vrm
    g,acc=vrm(); p=[p for m in g['meshes'] if m['name']=='Outfit' for p in m['primitives']][0]; Pr=acc(p['attributes']['POSITION']).astype(float); Nr=acc(p['attributes']['NORMAL']).astype(float); Ur=acc(p['attributes']['TEXCOORD_0']).astype(float); Fr=acc(p['indices']).reshape(-1,3).astype(int); k=(Pr[:,1]>1.36)&(np.abs(Pr[:,0])<.22)&((Ur[:,0]<.9330)|((Ur[:,0]-.9335)/.063*.104>.017)); Fr=Fr[k[Fr].all(1)]; a_=[(i/3,j_/3) for i in range(4) for j_ in range(4-i)]; Xr=np.concatenate([Pr[Fr[:,0]]*(1-u_-v_)+Pr[Fr[:,1]]*u_+Pr[Fr[:,2]]*v_ for u_,v_ in a_]); Mr=np.concatenate([Nr[Fr[:,0]]*(1-u_-v_)+Nr[Fr[:,1]]*u_+Nr[Fr[:,2]]*v_ for u_,v_ in a_]); perto=(q[:,1]>1.36)&(q[:,1]<1.52)&(np.abs(q[:,0])<.20)&(np.abs(q[:,2])<.12); dr=np.full(len(q),9.); dr[perto]=sdf(q[perto],cKDTree(Xr),Xr,Mr)+.0045
    pena=np.maximum(np.abs(q[:,0])-.135,0)*.75+np.maximum(1.400-q[:,1],0)*.9+np.maximum(np.hypot(q[:,0],q[:,2]-.018)<.05,0)*0; pescoco=np.maximum(.066-np.hypot(q[:,0],(q[:,2]-.018)*1.0),0); dr=np.where(dr<9,dr+pena,9.); dr=np.where((q[:,1]>1.475)&(dr<0),9.,dr); d=np.where(dr<.05,smin(d,dr,.012),d)
    out['tronco']=(np.array([-.30,.68,-.17]),n,d.reshape(n))
    # --- braço, nos eixos dele (x para o cotovelo, z para o lado que dobra)
    lo,hi=np.array([-.085,-.085,-.085]),np.array([L+.055,.085,.085]); n,q=grade(lo,hi,.003); w=S+q@RU.T; d=full(w)
    # tira o tronco: fica só o que está do lado de fora do corte, e o começo vira uma esfera em volta da cabeça do úmero
    r=np.linalg.norm(q[:,1:],axis=1); pl=(w-(S+[.012,-.004,0]))@cor; d=smax(d,np.maximum(-pl-.010,r-.075),.010); d=smin(d,elipsoide(q,np.array([.012,.004,-.002]),np.array([.056,.050,.050])),.018)
    # ponta do úmero: os dois côndilos, 7 cm de largura com a pele
    d=smax(d,q[:,0]-(L-.030),.012); d=smin(d,elipsoide(q,np.array([L-.034,0,-.001]),np.array([.055,.0405,.0345])),.016)
    out['braco']=(lo,n,d.reshape(n))
    # --- antebraço
    La=np.linalg.norm(Pu-E); lo,hi=np.array([-.055,-.075,-.075]),np.array([La+.03,.075,.075]); n,q=grade(lo,hi,.003); w=E+q@RA.T; d=full(w); d=smax(d,.038-q[:,0],.012); d=smin(d,elipsoide(q,np.array([.036,0,-.003]),np.array([.052,.0425,.036])),.016)
    # olécrano: a ponta do osso da ulna passa do eixo da junta e fica logo embaixo da pele
    d=smin(d,capsula(q,np.array([-.0135,.001,-.0115]),np.array([.045,-.004,-.0190]),.0128,.0125),.010)
    out['antebraco']=(lo,n,d.reshape(n))
    np.savez_compressed(OBRA+'/solido.npz',S=S,E=E,W=Pu,RU=RU,RA=RA,**{k+'_lo':v[0] for k,v in out.items()},**{k+'_d':v[2].astype(np.float32) for k,v in out.items()},h=np.array([hh,.003,.003])); print({k:v[2].shape for k,v in out.items()})
if __name__=='__main__': faz()
