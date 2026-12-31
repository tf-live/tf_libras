"""Acabamento da boca da manga: o pano dobra para dentro 1,4 cm. Feito depois da física, na malha fina."""
import numpy as np
from rast import normais
class Barra:
    def __init__(s,F,rest,S0,u,LM,alto=.014):
        """F: faces da malha fina; rest: pontos no molde."""
        s.n=len(rest); s.lados=[]; tot=s.n; Fs=[F]
        e=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1); k,c=np.unique(e,axis=0,return_counts=True); solta=k[c==1]
        for l in (1,-1):
            a=(rest*[l,1,1]-S0)@u; perto=(rest[:,0]*l>.2); d=LM-a; faixa=perto&(d<alto); f=F[faixa[F].all(1)]; ids=np.unique(f); m=-np.ones(s.n,int); m[ids]=np.arange(len(ids))+tot; Fs.append(m[f][:,::-1])
            b=solta[(perto[solta]).all(1)&(np.abs(d[solta])<.004).all(1)]
            # sentido da beirada: o da face a que pertence
            E={(x,y) for t in f for x,y in((t[0],t[1]),(t[1],t[2]),(t[2],t[0]))}; q=np.array([(x,y) if (x,y) in E else (y,x) for x,y in b]); x,y=q.T; Fs.append(np.concatenate([np.stack([y,x,m[x]],1),np.stack([y,m[x],m[y]],1)])); s.lados.append(ids); tot+=len(ids)
        s.F=np.vstack(Fs); s.tot=tot; s.F0=F
    def rest(s,R): return np.vstack([R]+[R[i] for i in s.lados])
    def faz(s,V,grossura=.0019):
        N=normais(V,s.F0); return np.vstack([V]+[V[i]-N[i]*grossura for i in s.lados])
