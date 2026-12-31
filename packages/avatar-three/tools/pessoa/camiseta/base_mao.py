"""O tom da base da mão, que na foto cai na sombra da beirada, passa aos poucos para o do antebraço: sem isso o punho parecia a boca de uma luva."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,cv2
import anatomia as An
def pontos(P,U,F,sg,H,W,x0,x1):
    """Cada ponto da textura coberto pela pele da mão entre x0 e x1: linha, coluna, x e ângulo (0 dorso, 90 polegar)."""
    T=P[F]; f=F[((T[:,:,0]*sg).min(1)>x0)&((T[:,:,0]*sg).max(1)<x1)&(T[:,:,1].min(1)>1.2)]; R=[]
    for t in f:
        q=U[t]*[W,H]-.5; a,b=np.floor(q.min(0)).astype(int)-1,np.ceil(q.max(0)).astype(int)+1; xs,ys=np.meshgrid(np.arange(a[0],b[0]+1),np.arange(a[1],b[1]+1)); d=(q[1,0]-q[0,0])*(q[2,1]-q[0,1])-(q[2,0]-q[0,0])*(q[1,1]-q[0,1])
        if abs(d)<1e-9: continue
        w1=((xs-q[0,0])*(q[2,1]-q[0,1])-(q[2,0]-q[0,0])*(ys-q[0,1]))/d; w2=((q[1,0]-q[0,0])*(ys-q[0,1])-(xs-q[0,0])*(q[1,1]-q[0,1]))/d; k=(w1>-.12)&(w2>-.12)&(w1+w2<1.12); p=P[t]; Q=p[0]+w1[k][:,None]*(p[1]-p[0])+w2[k][:,None]*(p[2]-p[0]); R.append(np.stack([ys[k],xs[k],Q[:,0]*sg,np.arctan2(Q[:,2]-.0197,Q[:,1]-1.3636)],1))
    R=np.vstack(R); y,x=R[:,0].astype(int),R[:,1].astype(int); k=(y>=0)&(y<H)&(x>=0)&(x<W); _,u=np.unique(y[k]*W+x[k],return_index=True); return y[k][u],x[k][u],R[k][u][:,2],R[k][u][:,3]
def acerta(tex,P,U,F,tom,x0=.722,xa=.7385,xb=.788):
    """tom(ângulo) -> Lab do antebraço ali. Devolve a textura com a base da mão no mesmo tom."""
    H,W=tex.shape[:2]; L=cv2.cvtColor(tex,cv2.COLOR_BGR2LAB).astype('f4')
    for sg in (1,-1):
        y,x,px,th=pontos(P,U,F,sg,H,W,x0,.83); m=np.zeros((H,W),'f4'); m[y,x]=1; c=(slice(max(0,y.min()-60),y.max()+60),slice(max(0,x.min()-60),x.max()+60)); mc=m[c]; s=11.; pes=cv2.GaussianBlur(mc,(0,0),s); baixo=cv2.GaussianBlur(L[c]*mc[...,None],(0,0),s)/np.maximum(pes,1e-3)[...,None]; yy,xx=y-c[0].start,x-c[1].start; w=1-An.smooth(xa,xb,px); w=w*np.where(px>.75,.92,1.); D=(tom(th)-baixo[yy,xx])*w[:,None]; print('lado',sg,'pontos',len(y),'maior acerto de tom (Lab)',np.abs(D).max(0).round(1)); L[y,x]+=D
    return cv2.cvtColor(np.clip(L,0,255).astype('u1'),cv2.COLOR_LAB2BGR)
def tom_do_braco(tx,S1):
    """Tom médio do antebraço pronto, um pouco antes do punho, em cada ângulo da mão."""
    H,W=tx.shape[:2]; s=An.X0+(np.arange(H)+.5)/H*(S1-An.X0)-An.LU; k=(s>An.LA-7.5)&(s<An.LA-5.); l=cv2.cvtColor(tx,cv2.COLOR_BGR2LAB).astype('f4')[k].mean(0); l=np.vstack([l]*3); l=cv2.GaussianBlur(l[None],(0,0),40)[0][W:2*W]
    def tom(th): al=(th-np.pi/2)%(2*np.pi); i=al/(2*np.pi)*W-.5; a=np.floor(i).astype(int); f=(i-a)[:,None]; return l[a%W]*(1-f)+l[(a+1)%W]*f
    return tom
