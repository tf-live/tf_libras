"""Desenho rápido de malha (câmera do programa) para olhar enquanto trabalho."""
import numpy as np,numba as nb,cv2
@nb.njit(cache=True)
def _z(P,F,C,W,H,img,zb,idb,oid):
    for f in range(len(F)):
        a,b,c=F[f]; x0,y0,z0=P[a];x1,y1,z1=P[b];x2,y2,z2=P[c]; A=(x1-x0)*(y2-y0)-(x2-x0)*(y1-y0)
        if abs(A)<1e-9: continue
        u0=max(0,int(np.floor(min(x0,x1,x2))));u1=min(W-1,int(np.ceil(max(x0,x1,x2))));v0=max(0,int(np.floor(min(y0,y1,y2))));v1=min(H-1,int(np.ceil(max(y0,y1,y2))))
        for y in range(v0,v1+1):
            for x in range(u0,u1+1):
                px=x+.5;py=y+.5; w1=((px-x0)*(y2-y0)-(x2-x0)*(py-y0))/A; w2=((x1-x0)*(py-y0)-(px-x0)*(y1-y0))/A; w0=1-w1-w2
                if w0<-1e-6 or w1<-1e-6 or w2<-1e-6: continue
                z=w0*z0+w1*z1+w2*z2
                if z<zb[y,x]:
                    zb[y,x]=z; idb[y,x]=oid
                    for k in range(3): img[y,x,k]=w0*C[a,k]+w1*C[b,k]+w2*C[c,k]
def normais(V,F):
    n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); N=np.zeros_like(V)
    for k in range(3): np.add.at(N,F[:,k],n)
    return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)
def camera(W,H,fov=16.,alt=(.86,1.84),larg=1.1,giro=0.,sobe=0.,alvo=None):
    t=np.tan(np.radians(fov/2)); d=max((alt[1]-alt[0])/2/t,larg/2/(t*W/H)); c=np.array([0,(alt[0]+alt[1])/2,0.]) if alvo is None else np.array(alvo,float); a,e=np.radians(giro),np.radians(sobe)
    f=np.array([np.sin(a)*np.cos(e),np.sin(e),np.cos(a)*np.cos(e)]); r=np.array([np.cos(a),0,-np.sin(a)]); u=np.cross(f,r)
    def proj(V):
        q=V-(c+f*d); x=q@r; y=q@u; z=-(q@f); s=H/2/t; return np.stack([W/2+s*x/z,H/2-s*y/z,z],1)
    return proj,f,d
LUZ=[((.36,.5,.79),.85),((-.55,.2,.81),.22),((.5,.55,-.67),.5),((-.45,.5,-.74),.4)]
def desenha(malhas,W=960,H=810,fundo=(232,217,195),ss=2,**k):
    """malhas: lista de (V,F,cor linear rgb,brilho,oclusao por ponto ou None). Devolve imagem BGR."""
    proj,f,d=camera(W*ss,H*ss,**k); img=np.zeros((H*ss,W*ss,3)); zb=np.full((H*ss,W*ss),1e9); idb=np.zeros((H*ss,W*ss),np.int32)
    for i,(V,F,cor,ks,ao) in enumerate(malhas):
        N=normais(V,F); v=-(V-0); E=np.broadcast_to(f,V.shape); s=np.sign((N*E).sum(1)); L=np.zeros(len(V)); S=np.zeros(len(V))
        for l,I in LUZ:
            l=np.array(l)/np.linalg.norm(l); L+=I*np.clip(N@l,0,1); h=l+f; h/=np.linalg.norm(h); S+=I*np.clip(N@h,0,1)**18
        amb=.30+.16*N[:,1]; L=L+amb; o=1 if ao is None else ao; C=np.array(cor)[None]*(L*o)[:,None]+ks*(S*o)[:,None]; _z(proj(V).astype(np.float64),F.astype(np.int64),C,W*ss,H*ss,img,zb,idb,i+1)
    a=(idb>0).astype(float)[...,None]; srgb=np.where(img<=.0031308,12.92*img,1.055*np.clip(img,0,None)**(1/2.4)-.055); out=np.clip(srgb,0,1)[...,::-1]*255*a+np.array(fundo)*(1-a); return cv2.resize(out.astype(np.uint8),(W,H),interpolation=cv2.INTER_AREA)
