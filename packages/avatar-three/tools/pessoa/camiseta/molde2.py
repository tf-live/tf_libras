"""Molde da camiseta de manga curta, no corpo: 1 a 2 cm de folga, manga até o meio do braço."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,pymeshlab as ml
from skimage.measure import marching_cubes
from solido import smin,smax
from pose import S0,E0,W0,RU0,RA0
import corpo_nb as C
from rast import normais
from molde import clipa,beiras,anel_da_gola as _anel
ALVO=.0105;BARRA=.755
LM=.152                # onde a manga acaba, no eixo do braço, contado da junta do ombro
u=(E0-S0)/np.linalg.norm(E0-S0); f=(W0-E0)/np.linalg.norm(W0-E0)
def anel_da_gola(): return _anel(arq=OBRA+'/obra/longo.vrm')
def tronco(q):
    y=q[:,1]; Y=[.70,.84,.90,.96,1.03,1.11,1.18,1.26,1.32,1.42]; a=np.interp(y,Y,[.177,.172,.168,.160,.151,.1465,.152,.164,.167,.130]); zf=np.interp(y,Y,[.146,.143,.142,.144,.146,.147,.149,.152,.143,.100]); zt=np.interp(y,Y,[-.108,-.105,-.103,-.096,-.080,-.074,-.082,-.093,-.096,-.080]); b=(zf-zt)/2; c=(zf+zt)/2; e=2.35
    r=(np.abs(q[:,0]/a)**e+np.abs((q[:,2]-c)/b)**e)**(1/e); return smax((r-1)*np.minimum(a,b),y-1.33,.05)
def manga(q,lado=1):
    p=q*[lado,1,1]-S0; s=p@u; v=p-s[:,None]*u; r=np.linalg.norm(v+np.interp(s,[0,.06,.10,.16],[.011,.004,.0005,-.0005])[:,None]*RU0[:,1],axis=1); R=np.interp(s,[-.05,.02,.06,.10,.14,.18],[.070,.0685,.0625,.0565,.0528,.0520]); return r-R,s
def forma(q):
    I=np.zeros((6,3,4))
    for k in range(2):
        D=np.diag([1. if k==0 else -1.,1,1,1]); I[3*k]=np.eye(4)[:3]
        for j,(Rm,o) in enumerate(((RU0,S0),(RA0,E0))): M=np.eye(4);M[:3,:3]=Rm;M[:3,3]=o; I[3*k+1+j]=(np.linalg.inv(M)@D)[:3]
    corpo=C.campo(q,I,*C.ARGS)-.0045; d=tronco(q); alto=np.clip((q[:,1]-1.24)/.08,0,1); braco=[]
    for l in (1,-1): m,s=manga(q,l); braco.append(smax(m,-(s+.02),.02))
    longe=np.maximum((np.abs(q[:,0])-.215)*2,0); d=smin(d,corpo+.05*(1-alto)+longe,.02)
    for m in braco: d=smin(d,m,.022)
    return d
def molde():
    h=.0052; X=.40; ax=[np.arange(-X,X+h,h),np.arange(BARRA-.03,1.56,h),np.arange(-.15,.21,h)]; q=np.stack(np.meshgrid(*ax,indexing='ij'),-1).reshape(-1,3); d=forma(q).reshape([len(a) for a in ax]); V,F,_,_=marching_cubes(d,0,spacing=(h,)*3); V=V+[a[0] for a in ax]; F=F[:,::-1]; T,G=anel_da_gola()
    def corte(V):
        th=np.arctan2(V[:,0],V[:,2]-.018); y=np.interp(th,T,G[:,1],period=2*np.pi); r=np.hypot(V[:,0],V[:,2]-.018); g=np.where((V[:,1]>1.36)&(r<.17),V[:,1]-y,-1); s=[(V*[l,1,1]-S0)@u-LM for l in (1,-1)]; perto=[np.linalg.norm((V*[l,1,1]-S0)-((V*[l,1,1]-S0)@u)[:,None]*u,axis=1)<.12 for l in (1,-1)]
        for k in range(2): g=np.maximum(g,np.where(perto[k],s[k],-1))
        return np.maximum(g,BARRA-V[:,1])
    m=ml.MeshSet(verbose=False); m.add_mesh(ml.Mesh(V,F)); m.meshing_isotropic_explicit_remeshing(targetlen=ml.PureValue(ALVO),iterations=12,featuredeg=60,checksurfdist=False); a=m.current_mesh(); V,F=a.vertex_matrix().copy(),a.face_matrix().copy()
    for _ in range(4):
        g=corte(V); e=1e-4; G_=np.stack([(corte(V+np.eye(3)[k]*e)-corte(V-np.eye(3)[k]*e))/(2*e) for k in range(3)],1); n=normais(V,F); G_-=(G_*n).sum(1)[:,None]*n; g2=(G_**2).sum(1); d=g/np.maximum(np.sqrt(g2),.2); q=np.abs(d)<.36*ALVO; V[q]-=(G_*(g/np.maximum(g2,.05))[:,None])[q]
    g=corte(V); g[np.abs(g)<1e-4]=0; V,F=clipa(V,F,g); m=ml.MeshSet(verbose=False); m.add_mesh(ml.Mesh(V,F)); m.meshing_merge_close_vertices(threshold=ml.PureValue(.0022)); m.meshing_remove_duplicate_faces(); m.meshing_remove_null_faces(); m.meshing_repair_non_manifold_edges(); m.meshing_remove_unreferenced_vertices(); a=m.current_mesh(); V,F=a.vertex_matrix().copy(),a.face_matrix().copy(); c=V[F].mean(1)-[0,1.15,.02]; n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); t=np.abs(c[:,0])<.1; fora=(n[t]*(c[t]*[0,0,1])).sum(); return V,(F if fora>0 else F[:,::-1].copy())
if __name__=='__main__':
    V,F=molde(); e=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1); k,c=np.unique(e,axis=0,return_counts=True); l=np.linalg.norm(V[k[:,0]]-V[k[:,1]],axis=1); B=beiras(F); print('pontos',len(V),'triângulos',len(F),'lado médio',l.mean().round(4),'mín',l.min().round(4),'máx',l.max().round(4),'beiras',[len(b) for b in B],'não-variedade',(c>2).sum())
    for b in B: print('  beira',V[b].mean(0).round(3),'volta',np.linalg.norm(np.roll(V[b],-1,0)-V[b],axis=1).sum().round(3))
    np.savez(OBRA+'/molde2.npz',V=V,F=F)
    from rast import desenha;import cv2
    a=desenha([(V,F,(.05,.05,.055),.03,None)],W=900,H=700,larg=1.0,alt=(.76,1.56)); b=desenha([(V,F,(.05,.05,.055),.03,None)],W=900,H=700,larg=1.0,alt=(.76,1.56),giro=50); cv2.imwrite('/tmp/molde.png',np.hstack([a,b]))
