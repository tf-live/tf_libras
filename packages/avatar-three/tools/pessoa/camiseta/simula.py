import sys
from caminhos import OBRA,PESSOA
import numpy as np,ctypes as ct,os
from pose import Quadros,S0,E0,W0,RU0,RA0
import molde as Mo
Z=np.load(OBRA+'/solido_novo.npz'); lib=ct.CDLL(OBRA+'/pano.so'); D=np.float64
G=[]
for k,h in (('tronco',0),('braco',1),('antebraco',2)): a=np.ascontiguousarray(Z[k+'_d'],np.float32); G+=[a,np.array(a.shape,np.int32),np.ascontiguousarray(Z[k+'_lo'],D),ct.c_double(float(Z['h'][h]))]
p_=lambda a:a.ctypes.data_as(ct.c_void_p) if isinstance(a,np.ndarray) else a
LB=float(np.linalg.norm(E0-S0)); LA=float(np.linalg.norm(W0-E0))
def lado(S,E,W,c,l):
    u=(E-S)/np.linalg.norm(E-S); f=(W-E)/np.linalg.norm(W-E); sg=1 if l=='L' else -1; m=np.array([sg,1,1.]); h=np.cross(u*m,f*m); n=np.linalg.norm(h); h=h/n if n>1e-6 else np.array([0,-1.,0]); return np.concatenate([S,u,f,h,np.linalg.inv(c)[:3].ravel()])
def pose(r): return np.concatenate([lado(r[l]['S'],r[l]['E'],r[l]['W'],r[l]['clav'],l) for l in 'LR'])
def pose_molde():
    m=np.array([-1,1,1.]); return np.concatenate([lado(S0,E0,W0,np.eye(4),'L'),lado(S0*m,E0*m,W0*m,np.eye(4),'R')])
def distancia(P,q,grad=False):
    q=np.ascontiguousarray(q,D); d=np.empty(len(q)); g=np.empty_like(q); pc=np.empty(len(q),np.int32); lib.campo(*[p_(a) for a in G],p_(np.ascontiguousarray(P,D)),ct.c_double(LB),p_(q),len(q),p_(d),p_(g),p_(pc)); return (d,g,pc) if grad else d
class Camisa:
    def __init__(s,arq=OBRA+'/molde.npz',B=6e-6,Y=110.,rho=.17,semente=1):
        z=np.load(arq); s.V0=z['V'].astype(D); s.F=z['F'].astype(np.int32); s.bainha(); V,F=s.V0,s.F; n=len(V); s.n=n
        e=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1); op=np.concatenate([F[:,2],F[:,0],F[:,1]]); E,ix=np.unique(e,axis=0,return_inverse=True); ix=ix.ravel(); A=.5*np.linalg.norm(np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]),axis=1); fa=np.tile(np.arange(len(F)),3)
        s.e=E.astype(np.int32); s.l0=np.linalg.norm(V[E[:,0]]-V[E[:,1]],axis=1)
        o=np.argsort(ix,kind='stable'); c=np.bincount(ix); ini=np.r_[0,np.cumsum(c)[:-1]]; ar=np.zeros(len(E)); np.add.at(ar,ix,A[fa]); s.ce=s.l0**2/(Y*2*ar/np.maximum(c,1)*1.732)   # rigidez por largura
        m2=np.nonzero(c==2)[0]; f1,f2=fa[o[ini[m2]]],fa[o[ini[m2]+1]]; p2,p3=op[o[ini[m2]]],op[o[ini[m2]+1]]; a,b=E[m2,0].copy(),E[m2,1].copy()
        # orientação: a face 1 tem a aresta a->b
        t=F[f1]; ok=((t==a[:,None])&(np.roll(t,-1,1)==b[:,None])).any(1); a2=np.where(ok,a,b); b2=np.where(ok,b,a); s.b=np.stack([a2,b2,p2,p3],1).astype(np.int32); s.f0=s.angulo(V); L=s.l0[m2]; s.cb=(A[f1]+A[f2])/(3*B*L**2)
        mm=np.zeros(n); 
        for k in range(3): np.add.at(mm,F[:,k],A*rho/3)
        s.w=1/mm; s.A=A
        # manga: distância no eixo, em repouso
        s.s=np.stack([(V*[l,1,1]-S0)@Mo.u for l in (1,-1)],1); ax=np.stack([np.linalg.norm((V*[l,1,1]-S0)-((V*[l,1,1]-S0)@Mo.u)[:,None]*Mo.u,axis=1) for l in (1,-1)],1); s.manga=(ax<.11)&(np.stack([V[:,0],-V[:,0]],1)>.12)
        s.x=s.comeca(); s.v=np.zeros_like(s.x); s.prende(); rng=np.random.default_rng(semente); solto=s.w>0; s.x[solto]+=rng.normal(0,.0006,(solto.sum(),3))
    def bainha(s):
        """A boca da manga vira para dentro e encosta na pele: sem ela aparecia um vão escuro em volta do braço."""
        V,F=s.V0,s.F; nV=[V];nF=[F]; n=len(V); s.dentro=[]
        for i,l in enumerate((1,-1)):
            b=[b for b in Mo.beiras(F) if abs(V[b].mean(0)[0])>.3 and np.sign(V[b].mean(0)[0])==l][0]; p=V[b]*[l,1,1]-S0; a=p@Mo.u; r=p-a[:,None]*Mo.u; k=len(b); ant=b
            for passo,(da,fr) in enumerate(((-.0015,.955),(-.011,.93))): q=(S0+(a+da)[:,None]*Mo.u+r*fr)*[l,1,1]; ids=np.arange(k)+n; nV.append(q); n+=k; x,y=ant,np.roll(ant,-1); z,w=ids,np.roll(ids,-1); nF.append(np.concatenate([np.stack([x,y,w],1),np.stack([x,w,z],1)])); s.dentro.append((i,ids,b,passo)); ant=ids
        V2=np.vstack(nV); 
        # mesma orientação da manga
        e={(a,b) for t in F for a,b in ((t[0],t[1]),(t[1],t[2]),(t[2],t[0]))}; R=[F]
        for j in range(1,len(nF),2):
            f=nF[j]; g=nF[j+1]; vira=(f[0,0],f[0,1]) in e; R+= [f[:,::-1],g[:,::-1]] if vira else [f,g]
        s.V0=V2; s.F=np.vstack(R).astype(np.int32)
    def angulo(s,V):
        p=[V[s.b[:,k]] for k in range(4)]; E=p[1]-p[0]; n1=np.cross(p[2]-p[0],p[2]-p[1]); n2=np.cross(p[3]-p[1],p[3]-p[0]); n1/=np.linalg.norm(n1,axis=1,keepdims=True)+1e-15; n2/=np.linalg.norm(n2,axis=1,keepdims=True)+1e-15; return np.arctan2((np.cross(n1,n2)*E).sum(1)/np.linalg.norm(E,axis=1),(n1*n2).sum(1))
    def comeca(s):
        """Leva a manga reta e comprida do molde para o braço dobrado do corpo, amontoando o que sobra."""
        X=s.V0.copy(); L=LB; s1=L-.075; fim=L+Mo.PARA; tot=Mo.LM
        arc_=np.linspace(0,L+Mo.PARA+Mo.PUNHO+.05,400); eixo=[]; dirs=[]
        for a in arc_:
            t=np.clip((a-(L-.045))/.09,0,1); t=t*t*(3-2*t); d=Mo.u*(1-t)+Mo.f*t; dirs.append(d/np.linalg.norm(d))
        dirs=np.array(dirs); pts=S0+np.vstack([[0,0,0],np.cumsum((dirs[1:]+dirs[:-1])/2*np.diff(arc_)[:,None],0)]); pts+=np.interp(arc_,[0,L-.05,L+.04,arc_[-1]],[0,0,1,1])[:,None]*((E0+Mo.f*(arc_[-1]-L))-pts[-1])*0
        for i,l in enumerate((1,-1)):
            m=s.manga[:,i]&(s.s[:,i]>0); p=s.V0[m]*[l,1,1]-S0; q=s.s[m,i]; r=p-q[:,None]*Mo.u; arc=np.where(q<s1,q,np.where(q<tot,s1+(q-s1)*(fim-s1)/(tot-s1),fim+(q-tot))); D_=np.stack([np.interp(arc,arc_,dirs[:,k]) for k in range(3)],1); D_/=np.linalg.norm(D_,axis=1,keepdims=True); C=np.stack([np.interp(arc,arc_,pts[:,k]) for k in range(3)],1)
            # gira a seção junto com o eixo
            ax=np.cross(Mo.u,D_); si=np.linalg.norm(ax,axis=1); co=D_@Mo.u; k_=ax/np.maximum(si,1e-9)[:,None]; r=r*co[:,None]+np.cross(k_,r)*si[:,None]+k_*(k_*r).sum(1)[:,None]*(1-co)[:,None]; w=np.clip((q-.0)/.05,0,1); w=w*w*(3-2*w); X[m]=(s.V0[m]*[l,1,1]*(1-w)[:,None]+(C+r)*w[:,None])*[l,1,1]
        return X
    def prende(s):
        """Prende a gola na costura, a barra na cintura e o punho no antebraço."""
        pin=[];pc=[];pl=[]; T,An=Mo.anel_da_gola(); an=np.vstack([An,An[:1]]); P0=pose_molde()
        for b in Mo.beiras(s.F):
            c=s.V0[b].mean(0)
            if c[1]>1.36 and abs(c[0])<.05:
                th=np.arctan2(s.V0[b,0],s.V0[b,2]-.018); y=np.stack([np.interp(th,T,An[:,k],period=2*np.pi) for k in range(3)],1)
                for i,q in zip(b,y): pin.append(i);pc.append(0);pl.append(q)
            elif c[1]<.85:
                for i in b: q=s.V0[i].copy(); q[[0,2]]=(q[[0,2]]-[0,.024])*.965+[0,.024]; pin.append(i);pc.append(0);pl.append(q)
        # punho: a faixa inteira anda com o antebraço, justa na pele
        s.punho=np.zeros(s.n,bool)
        for i,l in enumerate((1,-1)):
            m=np.nonzero(s.manga[:,i]&(s.s[:,i]>Mo.LM-.0005))[0]; s.punho[m]=True; q=s.x[m]*[l,1,1]-E0; ax=q@Mo.f; r=q-ax[:,None]*Mo.f; r/=np.linalg.norm(r,axis=1,keepdims=True); base=E0+ax[:,None]*Mo.f; lo,hi=np.full(len(m),.01),np.full(len(m),.08)
            for _ in range(30): t=(lo+hi)/2; d=distancia(P0,(base+r*t[:,None])); lo=np.where(d<.0030,t,lo); hi=np.where(d<.0030,hi,t)
            loc=(base+r*((lo+hi)/2)[:,None]-E0)@RA0; s.x[m]=(base+r*((lo+hi)/2)[:,None])*[l,1,1]
            onde=dict(zip(m.tolist(),loc)); de={}
            for (ii,ids,b,passo) in s.dentro:
                if ii==i:
                    for a_,b_ in zip(ids,b): de[int(a_)]=(int(b_),passo)
            for a,q in zip(m,loc):
                if int(a) in de: b_,passo=de[int(a)]; q=onde[b_].copy(); q[1:]*=(.950,.925)[passo]; q[0]-=(.0012,.0105)[passo]; s.x[a]=(E0+RA0@q)*[l,1,1]
                pin.append(a);pc.append(3+3*i);pl.append(q)
        s.pin=np.array(pin,np.int32); s.pp=np.array(pc,np.int32); s.pl=np.ascontiguousarray(pl,D); s.w=s.w.copy(); s.w[s.pin]=0
    def anda(s,P0,P1,nq,fica=0,sub=14,mu=.35,esp=.0028,freio=2.5,grav=9.81,rep=.0085,vmax=5.):
        s.x=np.ascontiguousarray(s.x,D); s.v=np.ascontiguousarray(s.v,D); a=[s.e,s.l0,s.ce,s.b,s.f0,s.cb,s.w,s.pin,s.pp,s.pl]
        lib.anda(*[p_(q) for q in G],ct.c_double(LB),s.n,len(s.e),len(s.b),len(s.pin),*[p_(np.ascontiguousarray(q)) for q in a],p_(np.ascontiguousarray(P0,D)),p_(np.ascontiguousarray(P1,D)),int(nq),int(fica),int(sub),*[ct.c_double(q) for q in (mu,esp,freio,grav,rep,vmax)],p_(s.V0),p_(s.x),p_(s.v))
