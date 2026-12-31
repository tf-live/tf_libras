"""Camiseta em todas as direções do braço: os dois lados iguais, uma simulação por direção.
Uso: python3 treino.py grade            -> escolhe as direções (grade.npz)
     python3 treino.py simula parte n   -> simula a parte (0..n-1) e guarda em treino_<parte>.npz"""
import sys
from caminhos import OBRA,PESSOA,AQUI
import numpy as np,time,os
from dirs import le
PASSO=9.5
def esfera(n): i=np.arange(n)+.5; y=1-2*i/n; f=np.pi*(1+5**.5)*i; r=np.sqrt(1-y*y); return np.stack([r*np.cos(f),y,r*np.sin(f)],1)
def grade():
    U,S,C,L=le(); import json
    # antebraço médio de cada direção
    n=int(4*np.pi/(np.radians(PASSO)**2*.866)); G=esfera(n); co=G@U.T; c10=np.cos(np.radians(10.)); k=(co>c10).sum(1); bom=k>=8; perto=(G@G[bom].T).max(1)>np.cos(np.radians(10.5)); usa=perto&(G[:,1]<.93); G=G[usa]; k=k[usa]; print('direções na esfera',n,'usadas',len(G),'com sinais',(k>=8).sum())
    # ombro e clavícula: média dos sinais em volta; longe deles, a conta geral
    X=lambda u:np.stack([np.ones(len(u)),u[:,0],u[:,1],u[:,2],u[:,0]**2,u[:,1]**2,u[:,0]*u[:,1],u[:,1]*u[:,2],u[:,0]*u[:,2]],1); Y=np.concatenate([S,C[:,:3].reshape(len(C),-1)],1); A=np.linalg.solve(X(U).T@X(U)+1e-2*len(U)*np.diag([0]+[1.]*8)*.02,X(U).T@Y); base=X(G)@A; a=np.degrees(np.arccos(np.clip(G@U.T,-1,1))); w=np.exp(-(a/7.)**2); t=w.sum(1); m=np.zeros((len(G),Y.shape[1]))
    for i in range(len(G)):
        # mediana pesada: um sinal com o ombro fora do comum não puxa a média
        q=w[i]>.02
        if q.sum()<4: m[i]=base[i]; continue
        for j in range(Y.shape[1]): o=np.argsort(Y[q,j]); cw=np.cumsum(w[i][q][o]); m[i,j]=Y[q,j][o][np.searchsorted(cw,cw[-1]/2)]
        s=t[i]/(t[i]+3); m[i]=s*m[i]+(1-s)*base[i]
    # alisa pela grade: vizinhas não podem pular
    g=np.exp(-(np.degrees(np.arccos(np.clip(G@G.T,-1,1)))/9.)**2); g/=g.sum(1,keepdims=True); m=g@m
    Cl=np.tile(np.eye(4),(len(G),1,1))
    for i in range(len(G)): M=m[i,3:].reshape(3,4); u_,_,v_=np.linalg.svd(M[:,:3]); Cl[i,:3,:3]=u_@v_; Cl[i,:3,3]=M[:,3]
    np.savez(os.path.join(AQUI,'grade.npz'),G=G,S=m[:,:3],C=Cl,k=k); print('ombro min/max',m[:,:3].min(0).round(3),m[:,:3].max(0).round(3))
def pose_de(u,S,C):
    f=np.array([-.35*u[0]-.25,.15-.3*u[1],1.]); f-=u*(f@u)*.55; f/=np.linalg.norm(f); r={}
    for l,sg in(('L',1),('R',-1)): m=np.array([sg,1,1.]); D=np.diag([sg,1,1,1.]); r[l]=dict(S=S*m,E=(S+.272*u)*m,W=(S+.272*u+.258*f)*m,clav=D@C@D,mao=np.eye(4))
    return r
def caminho(a,b,passos):
    """Poses do meio, girando a direção na esfera."""
    (u0,S0_,C0),(u1,S1_,C1)=a,b; t=np.linspace(0,1,passos+1)[1:]; an=np.arccos(np.clip(u0@u1,-1,1)); R=[]
    for x in t:
        u=u1 if an<1e-3 else (np.sin((1-x)*an)*u0+np.sin(x*an)*u1)/np.sin(an); C=(1-x)*C0+x*C1; q,_,v=np.linalg.svd(C[:3,:3]); C=C.copy(); C[:3,:3]=q@v; R.append(pose_de(u,(1-x)*S0_+x*S1_,C))
    return R
def repouso():
    """Pose de espera do programa, igual dos dois lados. Fica guardada em repouso.npz; `grava_repouso` a refaz a partir da bancada."""
    z=np.load(os.path.join(AQUI,'repouso.npz')); return z['u'],z['S'],z['C']
def grava_repouso():
    from pose import Quadros
    p=Quadros(OBRA+'/juntas2.json',OBRA+'/novo.vrm').pose(18); v=[]
    for l,sg in(('L',1),('R',-1)): m=np.array([sg,1,1.]); D=np.diag([sg,1,1,1.]); u=(p[l]['E']-p[l]['S'])*m; v.append((u/np.linalg.norm(u),p[l]['S']*m,D@p[l]['clav']@D))
    u=(v[0][0]+v[1][0])/2; C=(v[0][2]+v[1][2])/2; q,_,w=np.linalg.svd(C[:3,:3]); C[:3,:3]=q@w; return u/np.linalg.norm(u),(v[0][1]+v[1][1])/2,C
def prepara():
    from simula2 import Curta,pose,pose_molde
    import simula as S1
    S1.G[8]=np.full((4,4,4),9.,np.float32); S1.G[9]=np.array([4,4,4],np.int32)   # o antebraço não encosta na manga curta
    c=Curta(OBRA+'/molde2.npz'); P0=pose_molde(); r=repouso(); PR=pose(pose_de(*r)); c.anda(P0,P0,0,30); c.anda(P0,PR,60,50); c.anda(PR,PR,0,40,freio=14)
    for _ in range(3): c.assenta(.45); c.anda(PR,PR,0,25,freio=14)
    return c,r,pose
def chega(c,r,alvo,pose):
    """Leva o pano do repouso até a direção pedida, no tamanho de passo que o pano aguenta."""
    an=np.degrees(np.arccos(np.clip(r[0]@alvo[0],-1,1))); n=max(1,int(np.ceil(an/22))); a=pose(pose_de(*r))
    for p in caminho(r,alvo,n): b=pose(p); c.anda(a,b,max(10,int(round(an/n*.62))),0); a=b
    c.anda(a,a,0,26,freio=12); c.anda(a,a,0,12,freio=40,vmax=.5); return c.x.copy()
def simula(parte,partes):
    z=np.load(os.path.join(AQUI,'grade.npz')); G,S,C=z['G'],z['S'],z['C']; ids=np.arange(len(G))[parte::partes]; c,r,pose=prepara(); x0,v0=c.x.copy(),c.v.copy(); X=[];feitos=[]; t0=time.time()
    for n,i in enumerate(ids):
        c.x,c.v=x0.copy(),v0.copy(); X.append(chega(c,r,(G[i],S[i],C[i]),pose).astype(np.float32)); feitos.append(i)
        if n%10==0 or n==len(ids)-1: np.savez(OBRA+f'/treino_{parte}.npz',X=np.array(X),ids=np.array(feitos),repouso=x0.astype(np.float32),u=r[0],S=r[1],C=r[2]); print(parte,n,len(ids),round(time.time()-t0),'s','v',np.abs(c.v).max().round(2),flush=True)
    print('pronto',parte,flush=True)
if __name__=='__main__': grade() if sys.argv[1]=='grade' else simula(int(sys.argv[2]),int(sys.argv[3]))
