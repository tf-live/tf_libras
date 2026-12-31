"""Braço para o programa: a pele em 16 dobras do cotovelo, cada trecho nos eixos do próprio osso, e a sombra que ela faz nela mesma."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np
import anatomia as An, bracos as Br, oclusao as Oc
from rast import normais
from poses2 import suave_puro
NL=144;NC=80;PASSO=10;CHAVES=np.arange(0,151,PASSO)
G=np.pi/180
def sombra(P,B,teta):
    """Luz que chega em cada ponto com o braço sozinho no espaço (0 a 1)."""
    Q=An.torce(P,B.s,teta,90.)/100; W=np.stack([Q[...,1],1.52-Q[...,0],Q[...,2]],-1); W=np.concatenate([W,W[:,:1]],1); X=W.reshape(-1,3); n=normais(X,B.F1); c=X-np.repeat(W[:,:-1].mean(1),B.nc+1,0); 
    if ((n*c).sum(1)>0).mean()<.5: n=-n
    D=Oc.direcoes(160); a=Oc._olha(X.astype(float),n.astype(float),X.astype(float),B.F1.astype(np.int64),D,640,1.24/640,np.ones(len(D))); ab=An.smooth(An.LA-7,An.LA-1.5,B.xa)[:,None]; a=a.reshape(B.nl,B.nc+1); a=a*(1-ab)+ab*np.maximum(a,.93); a=np.where(B.xa[:,None]<-An.LU+4.5,np.maximum(a,.9),a); a=suave_puro(a)[:,:-1]
    sn=np.sin(B.al); w=1-float(An.smooth(An.VINCO[0],An.VINCO[1],teta))*An.smooth(An.VINCO[2],An.VINCO[3],sn); k=(1-An.smooth(2.,5.,np.abs(B.xa)))[:,None]; piso=(.74*k*An.smooth(.25,.8,w)[None]-.26)/.74; return np.clip(np.maximum(a,piso),0,1)
def faz(nl=NL,nc=NC):
    B=Br.Bracos(nl,nc); cima=B.s<An.LU; K=[]
    for te in CHAVES:
        P=B.local(float(te)); t=te*G; f=np.array([np.cos(t),0,np.sin(t)]); zf=np.array([-np.sin(t),0,np.cos(t)]); E=np.array([An.LU,0,0]); q=P-E; fo=np.stack([q@f-B.xa[:,None],q[...,1],q@zf],-1); up=P.copy(); up[...,0]-=B.s[:,None]; L=np.where(cima[:,None,None],up,fo)/100; K.append(np.concatenate([L,sombra(P,B,float(te))[...,None]],-1))
    K=np.array(K); linhas=np.stack([np.where(cima,B.s,B.xa)/100,np.where(cima,0,An.giro_(B.xa)),An.smooth(An.LA-3.8,An.LA+1.9,B.xa),cima.astype(float)],1); F=B.F1; uv=B.uv
    return dict(chaves=K,linhas=linhas,F=F,uv=uv,nl=nl,nc=nc),dict(LU=An.LU/100,LA=An.LA/100,passo=PASSO,nl=nl,nc=nc,n=len(CHAVES))
if __name__=='__main__':
    a,m=faz(96,48); np.savez(OBRA+'/bracos_leve.npz',meta=np.array(str(m)),**a)
    a,m=faz(); print(m,a['chaves'].shape,'eixo',np.abs(a['chaves'][...,0]).max().round(4),'raio',np.abs(a['chaves'][...,1:3]).max().round(4),'sombra',a['chaves'][...,3].min().round(2),np.median(a['chaves'][...,3]).round(2)); np.savez(OBRA+'/bracos_prog.npz',meta=np.array(str(m)),**a)
    # erro de juntar duas chaves vizinhas, no meio do caminho
    B=Br.Bracos(NL,NC)
    for te in (35.,85.,105.,125.):
        P=B.local(te); i=int(te//PASSO); A=(a['chaves'][i]+a['chaves'][i+1])/2; t=te*G; f=np.array([np.cos(t),0,np.sin(t)]); zf=np.array([-np.sin(t),0,np.cos(t)]); c=B.s<An.LU; X=np.where(c[:,None,None],np.stack([B.s[:,None]+A[...,0]*100,A[...,1]*100,A[...,2]*100],-1),np.array([An.LU,0,0])+(B.xa[:,None]+A[...,0]*100)[...,None]*f+A[...,1:2]*100*np.array([0,1,0])+A[...,2:3]*100*zf); d=np.linalg.norm(X-P,axis=-1); print('dobra',te,'erro médio (mm)',(d.mean()*10).round(2),'95%',(np.percentile(d,95)*10).round(2),'máx',(d.max()*10).round(1),'na linha',round(float(B.xa[np.unravel_index(d.argmax(),d.shape)[0]]),1))
