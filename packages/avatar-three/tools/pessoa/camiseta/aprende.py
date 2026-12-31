"""Do pano simulado ao arquivo do programa: caimento médio, dobras principais e quanto cada uma aparece em cada direção do braço."""
import sys
import os
from caminhos import OBRA,PESSOA,AQUI
import numpy as np,time,glob
import molde2 as Mo2
from guia import qmul,entre,gira,MEIO,harmonico,smooth,mistura
from pose import S0,E0
u0=Mo2.u
def pesos(V,F):
    """Guia: peito, cintura, braço esquerdo e braço direito."""
    n=len(V); W=np.zeros((n,4))
    for i,sg in enumerate((1,-1)):
        p=V*[sg,1,1]-S0; s=p@u0; ax=np.linalg.norm(p-s[:,None]*u0,axis=1); tubo=(ax<.11)&(V[:,0]*sg>.12); d=np.linalg.norm(p-np.clip(s,0,None)[:,None]*u0,axis=1); perto=tubo&(s>.055); longe=~(tubo&(s>-.01))&((s<-.045)|(d>.135)); W[:,2+i]=harmonico(F,n,perto,longe)
    resto=np.clip(1-W[:,2:].sum(1),0,1); ci=1-smooth(.95,1.20,V[:,1]); W[:,0]=resto*(1-ci); W[:,1]=resto*ci; return W/W.sum(1,keepdims=True)
def ossos(S,u):
    """S,u: (N,3) do braço esquerdo; o direito é o espelho. Quatérnios (N,4,4) e deslocamentos (N,4,3) de peito, cintura, esquerdo, direito."""
    N=len(S); Q=np.zeros((N,4,4)); Q[...,3]=1; T=np.zeros((N,4,3)); q=qmul(entre(np.broadcast_to(MEIO,u.shape),u),np.broadcast_to(entre(u0,MEIO),(N,4))); q=q*np.sign(q[:,3:]+1e-12); t=S-gira(q,np.broadcast_to(S0,S.shape)); Q[:,2]=q;T[:,2]=t; Q[:,3]=q*[1,-1,-1,1]; T[:,3]=t*[-1,1,1]; return Q,T
def ossos2(S,u,Sd,ud):
    """O mesmo com cada braço numa pose; Sd, ud já no espelho."""
    Q,T=ossos(S,u); Qd,Td=ossos(Sd,ud); Q[:,3]=Qd[:,3]; T[:,3]=Td[:,3]; return Q,T
def veste(Y,Q,T,W): q,t=mistura(Q,T,W); return gira(q,np.broadcast_to(Y,q.shape[:-1]+(3,)))+t
def despe(X,Q,T,W): q,t=mistura(Q,T,W); return gira(q*[-1,-1,-1,1],X-t)
def dados():
    z=np.load(os.path.join(AQUI,'grade.npz')); G,S=z['G'],z['S']; X=[];ids=[]; r=None
    for a in sorted(glob.glob(OBRA+'/treino_[0-9].npz')): t=np.load(a); X.append(t['X']); ids.append(t['ids']); r=t
    X=np.concatenate(X).astype(float); ids=np.concatenate(ids); X=np.concatenate([X,r['repouso'][None]]); U=np.vstack([G[ids],r['u'][None]]); S=np.vstack([S[ids],r['S'][None]]); b=boas(X,U,S); print('direções boas',b.sum(),'de',len(b)); return X[b],U[b],S[b]
def boas(X,U,S):
    """Fora as direções em que o braço entraria no peito: ali a manga escapa e o pano não quer dizer nada."""
    from corpo_nb import tri,TR,TRl,HH
    F=np.load(OBRA+'/molde2.npz')['F']; V0=np.load(OBRA+'/molde2.npz')['V']; anel=[b for b in Mo2.beiras(F) if V0[b].mean(0)[0]>.2][0]; R=np.zeros(len(X),bool)
    for i in range(len(X)):
        q=S[i]+np.linspace(.12,.272,16)[:,None]*U[i]; fundo=min(tri(TR,TRl,HH[0],*a) for a in q); p=X[i][anel]-S[i]; s_=p@U[i]; r=p-s_[:,None]*U[i]; y=np.cross(U[i],[0,0,1.] if abs(U[i][2])<.9 else [0,1.,0]); y/=np.linalg.norm(y); t=np.sort(np.arctan2(r@np.cross(U[i],y),r@y)); vao=np.max(np.r_[np.diff(t),t[0]+2*np.pi-t[-1]]); R[i]=(fundo>.012)&(vao<np.radians(75))&(np.ptp(s_)<.12)
    return R
RAIO=.34;CRISTA=3e-3
def nucleo(a,b,r=RAIO): d=((a[:,None]-b[None])**2).sum(-1); return np.exp(-.5*d/r**2)
class Modelo:
    def __init__(s,X,U,S,F,V0,dobras=40,ab=None):
        s.F,s.V0=F,V0; s.W=pesos(V0,F); Q,T=ossos(S,U); Y=despe(X,Q,T,s.W); s.media=Y.mean(0); D=(Y-s.media).reshape(len(Y),-1); D=D if ab is None else np.concatenate([D,.02*(ab-ab.mean(0))],1)
        u,d,v=np.linalg.svd(D,full_matrices=False); s.d=d; k=min(dobras,len(d)); s.C=u[:,:k]*d[:k]; s.V=v[:k]; s.U=U; s.G=np.linalg.solve(nucleo(U,U)+CRISTA*np.eye(len(U)),s.C); s.lado=smooth(-.09,.09,V0[:,0]); s.n=len(V0); s.k=k; s.resto=np.sqrt((d[k:]**2).sum()/len(Y)/s.n)
    def coef(s,U): return nucleo(np.atleast_2d(U),s.U)@s.G
    def forma(s,cl,cr): B=s.V[:,:3*s.n].reshape(s.k,s.n,3); return s.media+np.einsum('k,kni->ni',cl,B)*s.lado[:,None]+np.einsum('k,kni->ni',cr,B)*(1-s.lado)[:,None]
    def pano(s,Sl,ul,Sr,ur):
        """Sr, ur no espelho."""
        cl,cr=s.coef(ul)[0],s.coef(ur)[0]; Q,T=ossos2(np.atleast_2d(Sl),np.atleast_2d(ul),np.atleast_2d(Sr),np.atleast_2d(ur)); return veste(s.forma(cl,cr),Q,T,s.W)[0]
if __name__=='__main__':
    X,U,S=dados(); z=np.load(OBRA+'/molde2.npz'); print('poses',len(X))
    for k in (16,24,32,40,56): M=Modelo(X,U,S,z['F'],z['V'],k); e=np.array([np.linalg.norm(M.pano(S[i],U[i],S[i],U[i])-X[i],axis=1) for i in range(0,len(X),5)]); print(k,'dobras: resto',(M.resto*1000).round(2),'mm; erro nas de treino (mm) média',(e.mean()*1000).round(2),'95%',(np.percentile(e,95)*1000).round(2),'máx',(e.max()*1000).round(1))
