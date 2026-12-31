"""Corpo sólido para o pano: tronco do corpo humano (MakeHuman) e braço da anatomia, nas proporções novas."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np
import anatomia as An
from solido import quadro,grade,smin,smax,elipsoide
import numba as nb
@nb.njit(parallel=True,fastmath=True)
def lofs(R,x0,Q):
    d=np.empty(len(Q))
    for i in nb.prange(len(Q)): d[i]=An.lof(R,x0,Q[i,0],Q[i,1],Q[i,2])
    return d
def faz():
    Z=np.load(OBRA+'/solido_v2.npz' if False else OBRA+'/solido.npz'); S=Z['S']; u=(Z['E']-S)/np.linalg.norm(Z['E']-S); f=(Z['W']-Z['E'])/np.linalg.norm(Z['W']-Z['E']); E=S+u*An.LU/100; W=E+f*An.LA/100; h=np.cross(u,f); h/=np.linalg.norm(h); RU,RA=quadro(u,h),quadro(f,h)
    RB,RA_=An.grades(112.); RB=np.maximum(RB,An.grades(20.)[0])+.10
    lo=np.array([-.085,-.080,-.080]); n,q=grade(lo,[An.LU/100+.055,.080,.080],.003); p=q*100; d=lofs(RB,An.XB0,p); d=smax(d,-(p[:,0]+4.6),1.6); d=smax(d,p[:,0]-(An.LU+2.35),2.6)
    for a,b,ra in ((An.EL_A,An.EL_B,1.2),(An.EM_A,An.EM_B,1.08)): ab=b-a; t=np.clip(((p-a)@ab)/(ab@ab),0,1); d=smin(d,np.linalg.norm(p-a-t[:,None]*ab,axis=1)-ra,.7)
    braco=(lo,(d/100).reshape(n).astype(np.float32))
    lo=np.array([-.055,-.075,-.075]); n,q=grade(lo,[An.LA/100+.035,.075,.075],.003); p=q*100; d=lofs(RA_,An.XA0,p); d=smax(d,-2.45-p[:,0],2.4); a,b=An.OL_A,An.OL_B; ab=b-a; pp=p*[1,.72,1]; t=np.clip(((pp-a)@ab)/(ab@ab),0,1); d=smin(d,np.linalg.norm(pp-a-t[:,None]*ab,axis=1)-1.08,1.0); ante=(lo,(d/100).reshape(n).astype(np.float32))
    # o ombro anda com a clavícula: do tronco parado fica só a rampa do pescoço
    nt=Z['tronco_d'].shape; lt=Z['tronco_lo']; ht=float(Z['h'][0]); gx,gy=np.abs(lt[0]+ht*np.arange(nt[0]))[:,None,None],(lt[1]+ht*np.arange(nt[1]))[None,:,None]; pl=(gy-(1.450-.98*(gx-.095)))/np.hypot(1,.98); pl=np.where(gx<.095,(gy-1.60),pl); td=Z['tronco_d'].astype(float); pl=np.broadcast_to(pl,td.shape); tr=np.where((gx>.095)&(gy>1.30),smax(td,pl,.02),td).astype(np.float32)
    np.savez_compressed(OBRA+'/solido_novo.npz',S=S,E=E,W=W,RU=RU,RA=RA,tronco_lo=Z['tronco_lo'],tronco_d=tr,braco_lo=braco[0],braco_d=braco[1],antebraco_lo=ante[0],antebraco_d=ante[1],h=Z['h']); print('S',S.round(4),'E',E.round(4),'W',W.round(4),braco[1].shape,ante[1].shape)
if __name__=='__main__': faz()
