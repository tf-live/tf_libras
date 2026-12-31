"""Molde da camiseta: tronco reto, manga a 45 graus como numa camiseta de verdade, e pano sobrando na manga que foi puxada para cima."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,pymeshlab as ml
from skimage.measure import marching_cubes
from scipy.spatial import cKDTree
from solido import smin,smax,quadro
from corpo_mh import vrm
from pose import S0,E0,W0,RU0,RA0
import corpo_nb as C
from rast import normais
ALVO=.0105             # tamanho do lado dos triângulos (m)
BARRA=.795             # a camiseta acaba aqui, abaixo da janela
LM=.405;PUNHO=.026     # comprimento do pano da manga até o punho, e a largura do punho
PARA=.060              # onde o punho para no antebraço, contado do cotovelo
SOLTO=.115             # daqui para baixo o pano da manga fica amontoado
u=(E0-S0)/np.linalg.norm(E0-S0); f=(W0-E0)/np.linalg.norm(W0-E0); L=np.linalg.norm(E0-S0)
def anel_da_gola(s=.0150,arq=OBRA+'/novo.vrm'):
    g,acc=vrm(arq); p=[p for q in g['meshes'] if q['name']=='Outfit' for p in q['primitives']][0]; P=acc(p['attributes']['POSITION']).astype(float); U=acc(p['attributes']['TEXCOORD_0']).astype(float); N=acc(p['attributes']['NORMAL']).astype(float)
    d=(U[:,0]-.9335)/.063*.104; m=(U[:,0]>.9330)&(np.abs(d-s)<.0035)&(P[:,1]>1.36); th=np.arctan2(P[m,0],P[m,2]-.018); X=P[m];w=d[m]; T=np.linspace(-np.pi,np.pi,181)[:-1]; R=[]
    for t in T: k=np.exp(-(((th-t+np.pi)%(2*np.pi)-np.pi)/.05)**2-((w-s)/.0012)**2)+1e-12; R.append((X*k[:,None]).sum(0)/k.sum())
    return T,np.array(R)
def tronco(q):
    y=q[:,1]; Y=[.70,.84,.95,1.08,1.18,1.27,1.34,1.42]; a=np.interp(y,Y,[.170,.169,.168,.167,.171,.178,.172,.130]); zf=np.interp(y,Y,[.152,.151,.150,.150,.154,.157,.140,.100]); zt=np.interp(y,Y,[-.104,-.103,-.098,-.090,-.092,-.098,-.098,-.080]); b=(zf-zt)/2; c=(zf+zt)/2; e=2.35
    r=(np.abs(q[:,0]/a)**e+np.abs((q[:,2]-c)/b)**e)**(1/e); return smax((r-1)*np.minimum(a,b),y-1.33,.05)
def manga(q,lado=1):
    p=q*[lado,1,1]-S0; s=p@u; v=p-s[:,None]*u; r=np.linalg.norm(v+np.interp(s,[0,.09,.20,.30],[.018,.012,.004,.002])[:,None]*RU0[:,1],axis=1); R=np.interp(s,[-.05,.03,.09,.16,.25,.34,LM,LM+PUNHO],[.074,.074,.0685,.063,.056,.051,.0465,.0450]); return r-R,s
def forma(q):
    I=np.zeros((6,3,4)); 
    for k in range(2):
        D=np.diag([1. if k==0 else -1.,1,1,1]); I[3*k]=np.eye(4)[:3]
        for j,(Rm,o) in enumerate(((RU0,S0),(RA0,E0))): M=np.eye(4);M[:3,:3]=Rm;M[:3,3]=o; I[3*k+1+j]=(np.linalg.inv(M)@D)[:3]
    corpo=C.campo(q,I,*C.ARGS)-.0045
    # o corpo só manda no alto (ombro, trapézio, peito); a manga manda no braço
    d=tronco(q); alto=np.clip((q[:,1]-1.24)/.08,0,1); braco=[]
    for l in (1,-1): m,s=manga(q,l); m=smax(m,-(s+.02),.02); braco.append(m)
    longe=np.maximum((np.abs(q[:,0])-.215)*2,0); d=smin(d,corpo+.05*(1-alto)+longe,.02)
    for m in braco: d=smin(d,m,.028)
    return d
def molde():
    h=.0055; X=.165+LM*.67+.10; ax=[np.arange(-X,X+h,h),np.arange(BARRA-.03,1.56,h),np.arange(-.15,.21,h)]; q=np.stack(np.meshgrid(*ax,indexing='ij'),-1).reshape(-1,3); d=forma(q).reshape([len(a) for a in ax]); V,F,_,_=marching_cubes(d,0,spacing=(h,)*3); V=V+[a[0] for a in ax]; F=F[:,::-1]
    T,G=anel_da_gola()
    def corte(V):   # positivo: fora da camiseta
        th=np.arctan2(V[:,0],V[:,2]-.018); y=np.interp(th,T,G[:,1],period=2*np.pi); r=np.hypot(V[:,0],V[:,2]-.018); g=np.where((V[:,1]>1.36)&(r<.17),V[:,1]-y,-1); s=[(V*[l,1,1]-S0)@u-(LM+PUNHO) for l in (1,-1)]; perto=[np.linalg.norm((V*[l,1,1]-S0)-((V*[l,1,1]-S0)@u)[:,None]*u,axis=1)<.12 for l in (1,-1)]; g=np.maximum(g,np.where(perto[0],s[0],-1)); g=np.maximum(g,np.where(perto[1],s[1],-1)); return np.maximum(g,BARRA-V[:,1])
    m=ml.MeshSet(verbose=False); m.add_mesh(ml.Mesh(V,F)); m.meshing_isotropic_explicit_remeshing(targetlen=ml.PureValue(ALVO),iterations=12,featuredeg=60,checksurfdist=False); a=m.current_mesh(); V,F=a.vertex_matrix().copy(),a.face_matrix().copy()
    # encosta na linha do corte quem já está perto dela: a beirada sai sem triângulo fininho
    for _ in range(4):
        g=corte(V); e=1e-4; G_=np.stack([(corte(V+np.eye(3)[k]*e)-corte(V-np.eye(3)[k]*e))/(2*e) for k in range(3)],1); n=normais(V,F); G_-=(G_*n).sum(1)[:,None]*n; g2=(G_**2).sum(1); d=g/np.maximum(np.sqrt(g2),.2); q=np.abs(d)<.36*ALVO; V[q]-=(G_*(g/np.maximum(g2,.05))[:,None])[q]
    g=corte(V); g[np.abs(g)<1e-4]=0; V,F=clipa(V,F,g); print('recorte',V.shape,F.shape)
    m=ml.MeshSet(verbose=False); m.add_mesh(ml.Mesh(V,F)); m.meshing_merge_close_vertices(threshold=ml.PureValue(.0022)); m.meshing_remove_duplicate_faces(); m.meshing_remove_null_faces(); m.meshing_repair_non_manifold_edges(); m.meshing_remove_unreferenced_vertices(); a=m.current_mesh(); V,F=a.vertex_matrix().copy(),a.face_matrix().copy(); c=V[F].mean(1)-[0,1.15,.02]; n=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]); t=np.abs(c[:,0])<.1; fora=(n[t]*(c[t]*[0,0,1])).sum(); print('faces para fora' if fora>0 else 'vira as faces'); return V,(F if fora>0 else F[:,::-1].copy())
def clipa(V,F,g):
    dentro=g<=0; V=list(map(tuple,V)); novo={}; R=[]
    def meio(a,b):
        k=(min(a,b),max(a,b))
        if k not in novo: t=g[a]/(g[a]-g[b]); novo[k]=len(V); V.append(tuple(np.array(V[a])*(1-t)+np.array(V[b])*t))
        return novo[k]
    for f in F:
        i=[k for k in range(3) if dentro[f[k]]]
        if len(i)==3: R.append(tuple(f))
        elif len(i)==1: a=f[i[0]];b=f[(i[0]+1)%3];c=f[(i[0]+2)%3]; R.append((a,meio(a,b),meio(a,c)))
        elif len(i)==2: o=[k for k in range(3) if not dentro[f[k]]][0]; c=f[o];a=f[(o+1)%3];b=f[(o+2)%3]; p,q=meio(b,c),meio(c,a); R+=[(a,b,p),(a,p,q)]
    V=np.array(V);F=np.array(R); us=np.unique(F); m=-np.ones(len(V),int); m[us]=np.arange(len(us)); return V[us],m[F]
def beiras(F):
    e=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1); k,c=np.unique(e,axis=0,return_counts=True); b=k[c==1]; viz={}
    for a,d in b: viz.setdefault(a,[]).append(d); viz.setdefault(d,[]).append(a)
    vis=set(); L_=[]
    for a in viz:
        if a in vis: continue
        l=[a];vis.add(a)
        while True:
            p=[x for x in viz[l[-1]] if x not in vis]
            if not p: break
            l.append(p[0]);vis.add(p[0])
        L_.append(np.array(l))
    return L_
if __name__=='__main__':
    V,F=molde(); e=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1); k,c=np.unique(e,axis=0,return_counts=True); l=np.linalg.norm(V[k[:,0]]-V[k[:,1]],axis=1); print('pontos',len(V),'triângulos',len(F),'lado médio',l.mean().round(4),'mín',l.min().round(4),'máx',l.max().round(4),'beiras',[len(b) for b in beiras(F)],'não-variedade',(c>2).sum())
    np.savez(OBRA+'/molde.npz',V=V,F=F)
    from rast import desenha;import cv2
    a=desenha([(V,F,(.05,.05,.055),.03,None)],W=900,H=700,larg=1.3,alt=(.76,1.56)); b=desenha([(V,F,(.05,.05,.055),.03,None)],W=900,H=700,larg=1.3,alt=(.76,1.56),giro=50); cv2.imwrite('/tmp/molde.png',np.hstack([a,b]))
