"""Camiseta de manga curta: só a gola e a barra ficam presas; a manga cai solta no braço."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np
import simula as S1
from simula import *
import molde2 as Mo2
class Curta(S1.Camisa):
    def bainha(s): s.dentro=[]
    def comeca(s): return s.V0.copy()
    def prende(s):
        pin=[];pc=[];pl=[]; T,An=Mo2.anel_da_gola()
        for b in Mo2.beiras(s.F):
            c=s.V0[b].mean(0)
            if c[1]>1.36 and abs(c[0])<.05:
                th=np.arctan2(s.V0[b,0],s.V0[b,2]-.018); y=np.stack([np.interp(th,T,An[:,k],period=2*np.pi) for k in range(3)],1)
                for i,q in zip(b,y): pin.append(i);pc.append(0);pl.append(q)
        s.pin=np.array(pin,np.int32); s.pp=np.array(pc,np.int32); s.pl=np.ascontiguousarray(pl,D); s.w=s.w.copy(); s.w[s.pin]=0
        barra=s.V0[:,1]<.778; s.w[barra]*=.5   # a barra é dobrada e costurada: pesa o dobro e segura a camiseta para baixo
        # bainha costurada: dobra mais dura
        perto=(np.abs(s.s[:,0]-Mo2.LM)<.022)&s.manga[:,0]|(np.abs(s.s[:,1]-Mo2.LM)<.022)&s.manga[:,1]; s.cb=s.cb.copy(); m=perto[s.b].sum(1)>=2; s.cb[m]*=.28; m=barra[s.b].sum(1)>=2; s.cb[m]*=.3
    def __init__(s,arq=OBRA+'/molde2.npz',B=1.1e-5,usada=.010,**k):
        super().__init__(arq,B=B,**k)
        # roupa usada não é lisa: cada pedaço cresceu ou encolheu 1%, em manchas de uns 4 cm
        rng=np.random.default_rng(11); g=np.zeros(s.n); 
        for L_,a in((.075,.7),(.042,1.),(.026,.55)):
            for _ in range(24): d=rng.normal(size=3); d/=np.linalg.norm(d); g+=a*np.cos(s.V0@d*2*np.pi/(L_*rng.uniform(.8,1.25))+rng.uniform(0,6.28))/np.sqrt(12)
        s.l0=s.l0*(1+usada*.5*(g[s.e[:,0]]+g[s.e[:,1]])/1.35)
    def assenta(s,peso=.6):
        """O pano guarda a forma de quem o veste: a dobra de repouso anda para a de agora."""
        d=(s.angulo(s.x)-s.f0+np.pi)%(2*np.pi)-np.pi; s.f0=s.f0+peso*np.clip(d,-.6,.6)
