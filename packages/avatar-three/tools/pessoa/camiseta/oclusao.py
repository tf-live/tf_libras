"""Quanta luz do ambiente chega em cada ponto do pano: 60 olhadas de direções diferentes, com mapa de profundidade."""
import numpy as np,numba as nb
from rast import normais
def direcoes(n=60):
    i=np.arange(n)+.5; y=1-2*i/n; f=np.pi*(1+5**.5)*i; r=np.sqrt(1-y*y); return np.stack([r*np.cos(f),y,r*np.sin(f)],1)
@nb.njit(fastmath=True,cache=True)
def _prof(X,Y,Z,F,n,z):
    for f in range(len(F)):
        a=F[f,0];b=F[f,1];c=F[f,2]; x0=X[a];y0=Y[a];x1=X[b];y1=Y[b];x2=X[c];y2=Y[c]; A=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
        if abs(A)<1e-12: continue
        u0=max(0,int(min(x0,x1,x2)));u1=min(n-1,int(max(x0,x1,x2))+1);v0=max(0,int(min(y0,y1,y2)));v1=min(n-1,int(max(y0,y1,y2))+1)
        for y in range(v0,v1+1):
            for x in range(u0,u1+1):
                w1=((x-x0)*(y2-y0)-(x2-x0)*(y-y0))/A;w2=((x1-x0)*(y-y0)-(x-x0)*(y1-y0))/A
                if w1<0 or w2<0 or w1+w2>1: continue
                d=Z[a]+(Z[b]-Z[a])*w1+(Z[c]-Z[a])*w2
                if d>z[y,x]: z[y,x]=d
@nb.njit(parallel=False,fastmath=True,cache=True)
def _olha(P,N,Q,F,D,n,h,peso):
    m=len(P); s=np.zeros(m); t=np.zeros(m); lo=-.62
    for k in range(len(D)):
        d=D[k]; a=np.array([0.,1.,0.]) if abs(d[1])<.9 else np.array([1.,0.,0.]); u=np.array([a[1]*d[2]-a[2]*d[1],a[2]*d[0]-a[0]*d[2],a[0]*d[1]-a[1]*d[0]]); u/=np.sqrt((u**2).sum()); v=np.array([d[1]*u[2]-d[2]*u[1],d[2]*u[0]-d[0]*u[2],d[0]*u[1]-d[1]*u[0]])
        c=(Q[:,0]*u[0]+(Q[:,1]-1.25)*u[1]+Q[:,2]*u[2]-lo)/h; e=(Q[:,0]*v[0]+(Q[:,1]-1.25)*v[1]+Q[:,2]*v[2]-lo)/h; g=Q[:,0]*d[0]+(Q[:,1]-1.25)*d[1]+Q[:,2]*d[2]; z=np.full((n,n),-9.); _prof(c,e,g,F,n,z)
        for i in range(m):
            co=N[i,0]*d[0]+N[i,1]*d[1]+N[i,2]*d[2]
            if co<=.03: continue
            px=P[i,0]+N[i,0]*.004;py=P[i,1]+N[i,1]*.004-1.25;pz=P[i,2]+N[i,2]*.004; x=(px*u[0]+py*u[1]+pz*u[2]-lo)/h; y=(px*v[0]+py*v[1]+pz*v[2]-lo)/h; w=px*d[0]+py*d[1]+pz*d[2]+.0035
            xi=int(x);yi=int(y); q=0.
            if xi<0 or yi<0 or xi>=n-1 or yi>=n-1: q=1.
            else:
                fx=x-xi;fy=y-yi
                q=(1-fx)*(1-fy)*(z[yi,xi]<w)+fx*(1-fy)*(z[yi,xi+1]<w)+(1-fx)*fy*(z[yi+1,xi]<w)+fx*fy*(z[yi+1,xi+1]<w)
            s[i]+=co*peso[k]*q; t[i]+=co*peso[k]
    return s/np.maximum(t,1e-9)
def tubo(a,b,ra,rb,n=14,k=8):
    d=(b-a)/np.linalg.norm(b-a); u=np.cross(d,[0,1,0] if abs(d[1])<.9 else [1,0,0]); u/=np.linalg.norm(u); v=np.cross(d,u); t=np.arange(n)/n*2*np.pi; s=np.linspace(0,1,k); P=np.concatenate([a+(b-a)*x+(ra+(rb-ra)*x)*(np.cos(t)[:,None]*u+np.sin(t)[:,None]*v) for x in s]); q=np.arange(n*k).reshape(k,n); r=np.roll(q,-1,1); return P,np.concatenate([np.stack([q[:-1],r[:-1],r[1:]],-1).reshape(-1,3),np.stack([q[:-1],r[1:],q[1:]],-1).reshape(-1,3)])
def ovo(c,r,n=14):
    t=np.arange(n)/n*2*np.pi; f=np.linspace(-np.pi/2,np.pi/2,n); P=np.concatenate([np.array(c)+np.array(r)*np.stack([np.cos(b)*np.cos(t),np.full(n,np.sin(b)),np.cos(b)*np.sin(t)],1) for b in f]); q=np.arange(n*n).reshape(n,n); s=np.roll(q,-1,1); return P,np.concatenate([np.stack([q[:-1],s[:-1],s[1:]],-1).reshape(-1,3),np.stack([q[:-1],s[1:],q[1:]],-1).reshape(-1,3)])
def corpo_em_volta(pose):
    """Antebraços, mãos, cabeça e pescoço aproximados: também tiram luz do pano."""
    L=[ovo([0,1.615,.045],[.078,.120,.098]),tubo(np.array([0,1.40,.01]),np.array([0,1.56,.03]),.062,.056)]
    for l in 'LR': r=pose[l]; f=(r['W']-r['E'])/np.linalg.norm(r['W']-r['E']); L.append(tubo(r['E']+f*.05,r['W'],.036,.027)); L.append(tubo(r['W'],r['W']+(r['mao'][:3,:3]@np.array([.17 if l=='L' else -.17,0,0])),.034,.022))
    P=[];F=[];k=0
    for p,f in L: P.append(p);F.append(f+k);k+=len(p)
    return np.vstack(P),np.vstack(F)
def oclusao(V,F,pose=None,n=420,N=None,nd=60):
    N=normais(V,F) if N is None else N; Q,G=V,F
    if pose is not None: p,f=corpo_em_volta(pose); Q=np.vstack([V,p]); G=np.vstack([F,f+len(V)])
    D=direcoes(nd); return _olha(V.astype(float),N.astype(float),Q.astype(float),G.astype(np.int64),D,n,1.24/n,1+.45*D[:,1])
