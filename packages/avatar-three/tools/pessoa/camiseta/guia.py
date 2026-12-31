"""Guia da camiseta: poucos ossos com pesos macios. O que falta para virar pano de verdade é aprendido por cima.
As contas são as mesmas de src/shirt.ts."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,scipy.sparse as sp,scipy.sparse.linalg as sl
import molde as Mo
from pose import S0,E0,W0
smooth=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
L=Mo.L; u0,f0=Mo.u,Mo.f
def h_de(u,f): h=np.cross(u,f); return h/np.linalg.norm(h,axis=-1,keepdims=True)
h0=h_de(u0,f0)
# direção do meio do caminho dos braços: é dela que se conta o giro, para ele nunca chegar perto de meia volta
MEIO=np.array([.30,-.62,.72]); MEIO/=np.linalg.norm(MEIO)
def base(x,h): # (...,3,3) colunas x, -h, x X -h
    y=-(h-(h*x).sum(-1,keepdims=True)*x); y/=np.linalg.norm(y,axis=-1,keepdims=True); return np.stack([x,y,np.cross(x,y)],-1)
def quat(R):
    """Matriz para quatérnio (x,y,z,w), em lote."""
    R=np.asarray(R); m=R.reshape(-1,3,3); w=np.sqrt(np.maximum(0,1+m[:,0,0]+m[:,1,1]+m[:,2,2]))/2; x=np.sqrt(np.maximum(0,1+m[:,0,0]-m[:,1,1]-m[:,2,2]))/2; y=np.sqrt(np.maximum(0,1-m[:,0,0]+m[:,1,1]-m[:,2,2]))/2; z=np.sqrt(np.maximum(0,1-m[:,0,0]-m[:,1,1]+m[:,2,2]))/2
    k=np.argmax(np.stack([w,x,y,z],1),1); Q=np.zeros((len(m),4)); r21,r12,r02,r20,r10,r01=m[:,2,1],m[:,1,2],m[:,0,2],m[:,2,0],m[:,1,0],m[:,0,1]
    for c in range(4):
        q=k==c
        if c==0: s=4*w[q]; Q[q]=np.stack([(r21-r12)[q]/s,(r02-r20)[q]/s,(r10-r01)[q]/s,w[q]],1)
        elif c==1: s=4*x[q]; Q[q]=np.stack([x[q],(r01+r10)[q]/s,(r02+r20)[q]/s,(r21-r12)[q]/s],1)
        elif c==2: s=4*y[q]; Q[q]=np.stack([(r01+r10)[q]/s,y[q],(r12+r21)[q]/s,(r02-r20)[q]/s],1)
        else: s=4*z[q]; Q[q]=np.stack([(r02+r20)[q]/s,(r12+r21)[q]/s,z[q],(r10-r01)[q]/s],1)
    return (Q/np.linalg.norm(Q,axis=1,keepdims=True)).reshape(R.shape[:-2]+(4,))
def qmul(a,b): ax,ay,az,aw=np.moveaxis(a,-1,0); bx,by,bz,bw=np.moveaxis(b,-1,0); return np.stack([aw*bx+ax*bw+ay*bz-az*by,aw*by-ax*bz+ay*bw+az*bx,aw*bz+ax*by-ay*bx+az*bw,aw*bw-ax*bx-ay*by-az*bz],-1)
def entre(a,b): # menor giro de a para b
    q=np.concatenate([np.cross(a,b),(1+(a*b).sum(-1))[...,None]],-1); return q/np.linalg.norm(q,axis=-1,keepdims=True)
def gira(q,v): t=2*np.cross(q[...,:3],v); return v+q[...,3:]*t+np.cross(q[...,:3],t)
OSSOS=['peito','cintura','bracoE','bracoD','cotoveloE','cotoveloD','anteE','anteD']
def ossos(lados):
    """lados: lista [esquerdo, direito] de dicionários com S,u,f (N,3) no espaço do peito. Devolve quatérnios (N,8,4) e deslocamentos (N,8,3): x -> gira(q,x)+t."""
    N=len(lados[0]['S']); Q=np.zeros((N,8,4)); Q[...,3]=1; T=np.zeros((N,8,3))
    for i,sg in enumerate((1,-1)):
        m=np.array([sg,1,1.]); S,u,f=[lados[i][k]*m for k in('S','u','f')]; c=np.cross(u,f); n=np.linalg.norm(c,axis=-1,keepdims=True); h=np.where(n>.05,c/np.maximum(n,1e-9),lados[i].get('h',np.tile(h0,(N,1))))
        q1=qmul(entre(np.broadcast_to(MEIO,u.shape),u),np.broadcast_to(entre(u0,MEIO),(N,4))); q2=quat(base(u,h)@base(u0,h0).T); q3=quat(base(f,h)@base(f0,h0).T); E=S+L*u
        q1=q1*np.sign(q1[:,3:]+1e-12); q2=q2*np.sign((q2*q1).sum(-1,keepdims=True)+1e-12); q3=q3*np.sign((q3*q2).sum(-1,keepdims=True)+1e-12)
        for k,q,o,p in((2,q1,S0,S),(4,q2,S0,S),(6,q3,E0,E)):
            t=p-gira(q,np.broadcast_to(o,p.shape))
            if sg<0: q=q*[1,-1,-1,1]; t=t*m   # espelho em x
            Q[:,k+i]=q; T[:,k+i]=t
    return Q,T
def vizinhos(F,n):
    e=np.unique(np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1),axis=0); return sp.coo_matrix((np.ones(2*len(e)),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(n,n)).tocsr()
def harmonico(F,n,um,zero):
    """Passagem macia de 0 a 1 pela malha entre dois conjuntos de pontos."""
    A=vizinhos(F,n); Lp=sp.diags(np.asarray(A.sum(1)).ravel())-A; Lp=(Lp@Lp).tocsr(); fixo=um|zero; v=um.astype(float); s=~fixo; x=v.copy(); x[s]=sl.spsolve(Lp[s][:,s].tocsc(),-(Lp[s][:,fixo]@v[fixo])); return np.clip(x,0,1)
def pesos(c):
    """c: Camisa. Pesos (n,8) da guia e (n,3) das regiões (manga esquerda, manga direita, tronco)."""
    n=c.n; V=c.V0; W=np.zeros((n,8)); O=np.zeros((n,3)); s1=L-.075; fim=L+Mo.PARA
    for i in range(2):
        s=c.s[:,i]; tubo=c.manga[:,i]; arc=np.where(s<s1,s,np.where(s<Mo.LM,s1+(s-s1)*(fim-s1)/(Mo.LM-s1),fim+(s-Mo.LM))); sg=1 if i==0 else -1
        d=np.linalg.norm(V*[sg,1,1]-S0-np.clip(s,0,None)[:,None]*u0,axis=1); perto=tubo&(s>.055); longe=~(tubo&(s>-.01))&((s<-.045)|(d>.135)); braco=harmonico(c.F,n,perto,longe); reg=harmonico(c.F,n,tubo&(s>.02),(V[:,0]*sg<.075)|(V[:,1]<1.10))
        fo=smooth(L-.045,L+.035,arc)*tubo; ue=smooth(.09,.20,arc)*tubo*(1-fo); W[:,2+i]=braco*(1-fo)*(1-ue/np.maximum(1-fo,1e-9)); W[:,4+i]=braco*ue; W[:,6+i]=braco*fo; O[:,i]=reg
    resto=np.clip(1-W[:,2:].sum(1),0,1); ci=1-smooth(.95,1.20,V[:,1]); W[:,0]=resto*(1-ci); W[:,1]=resto*ci; W/=W.sum(1,keepdims=True); O[:,2]=np.clip(1-O[:,0]-O[:,1],0,1); O/=O.sum(1,keepdims=True); return W,O
def mistura(Q,T,W):
    """Mistura de quatérnios duais: giro e deslocamento por ponto (N,n,4) e (N,n,3)."""
    q=np.einsum('vk,nkc->nvc',W,Q); t4=np.concatenate([T,np.zeros(T.shape[:-1]+(1,))],-1); D=.5*qmul(t4,Q); d=np.einsum('vk,nkc->nvc',W,D); m=np.linalg.norm(q,axis=-1,keepdims=True); q=q/m; d=d/m; t=2*qmul(d,q*[-1,-1,-1,1])[...,:3]; return q,t
def veste(Y,Q,T,W): q,t=mistura(Q,T,W); return gira(q,np.broadcast_to(Y,q.shape[:-1]+(3,)))+t
def despe(X,Q,T,W): q,t=mistura(Q,T,W); return gira(q*[-1,-1,-1,1],X-t)
