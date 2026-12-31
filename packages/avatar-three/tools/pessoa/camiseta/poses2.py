"""Simula a camiseta curta e monta os braços nos tempos pedidos; grava para o laboratório."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,time,cv2,json
from simula2 import *;from rast import desenha,normais;from lisa import loop_matriz
import oclusao as Oc
from bracos import Bracos
from pose import Quadros
from barra import Barra
import anatomia as An
def cabeca_maos(p):
    L=[Oc.ovo([0,1.632,.045],[.083,.127,.104]),Oc.tubo(np.array([0,1.41,.012]),np.array([0,1.57,.03]),.069,.064)]
    for l in 'LR': r=p[l]; L.append(Oc.tubo(r['W']+(r['W']-r['E'])*.05,r['W']+(r['mao'][:3,:3]@np.array([.17 if l=='L' else -.17,0,0])),.036,.022))
    P=[];F=[];k=0
    for a,b in L: P.append(a);F.append(b+k);k+=len(a)
    return np.vstack(P),np.vstack(F)
def luz(V,N,malhas,nd=72):
    P=[];F=[];k=0
    for a,b in malhas: P.append(a);F.append(b+k);k+=len(a)
    D=Oc.direcoes(nd); return Oc._olha(V.astype(float),N.astype(float),np.vstack(P).astype(float),np.vstack(F).astype(np.int64),D,460,1.24/460,1+.45*D[:,1])
def suave_puro(a):
    """Alisa a sombra na grade (linha, coluna repetida no fim)."""
    for _ in range(3):
        b=np.pad(a,((1,1),(0,0)),'edge'); a=.5*a+.25*(b[:-2]+b[2:]); m=a[:,:-1]; m=.5*m+.25*(np.roll(m,1,1)+np.roll(m,-1,1)); a=np.concatenate([m,m[:,:1]],1)
    return a
def suave(a,nl,nc):
    """Sombra sem recorte duro no fundo da dobra: pele encostada em pele ainda deixa passar luz."""
    a=a.reshape(2,nl,nc)
    for _ in range(3):
        b=np.pad(a,((0,0),(1,1),(0,0)),'edge'); a=.5*a+.25*(b[:,:-2]+b[:,2:]); m=a[:,:,:-1]; m=.5*m+.25*(np.roll(m,1,2)+np.roll(m,-1,2)); a=np.concatenate([m,m[:,:,:1]],2)
    return (.26+.74*a).reshape(-1)
def fim_do_vinco(a,B):
    """Onde o vinco da dobra acaba as duas peles quase coincidem: ali a sombra some aos poucos, sem risco."""
    sn=np.sin(np.r_[B.al,0]); a=a.reshape(2,B.nl,B.nc+1)
    for i,l in enumerate('LR'):
        t=B.ult[l]['dobra']; w=1-float(An.smooth(An.VINCO[0],An.VINCO[1],t))*An.smooth(An.VINCO[2],An.VINCO[3],sn); k=(1-An.smooth(2.,5.,np.abs(B.xa)))[:,None]; a[i]=np.maximum(a[i],.74*k*An.smooth(.25,.8,w)[None])
    return a.reshape(-1)
def faz(tempos,saida=OBRA+'/poses2.json',juntas=OBRA+'/juntas2.json',modelo=OBRA+'/novo.vrm',molde=OBRA+'/molde2.npz'):
    Q=Quadros(juntas,modelo); B=Bracos(); P0=pose_molde(); pr=Q.pose(18); PR=pose(pr); c=Curta(molde); c.anda(P0,P0,0,30); c.anda(P0,PR,60,50); c.anda(PR,PR,0,40,freio=14)
    for _ in range(3): c.assenta(.45); c.anda(PR,PR,0,25,freio=14)
    x0,v0=c.x.copy(),c.v.copy(); print('repouso: velocidade máx',np.abs(c.v).max().round(2)); F2,M=loop_matriz(c.F,c.n); ba=Barra(F2,M@c.V0,S0,Mo2.u,Mo2.LM); R=[]; S={}
    for t in tempos:
        p=Q.pose(round(t*60)); PT=pose(p); c.x,c.v=x0.copy(),v0.copy(); a=time.time(); c.anda(PR,PT,40,25); c.anda(PT,PT,0,30,freio=14); c.anda(PT,PT,0,12,freio=50,vmax=.4); d=distancia(PT,c.x[c.w>0]); V=ba.faz(M@c.x); bv,bn,bf=B.malha(p); vn=normais(V,ba.F); cm=cabeca_maos(p); mm=[(V,ba.F),(bv,bf),cm]; ao=luz(V,vn,mm); ab=luz(bv,bn,mm); k=np.tile(np.repeat(An.smooth(An.LA-7,An.LA-1.5,B.xa),B.nc+1),2); ab=ab*(1-k)+k*np.maximum(ab,.93); ab=suave(ab,B.nl,B.nc+1); ab=fim_do_vinco(ab,B)
        print(t,round(time.time()-a,1),'s; dist mín',d.min().round(4),{l:{k:round(float(v)) for k,v in i.items()} for l,i in B.ult.items()},'ao pano',np.median(ao).round(2),'braço',np.median(ab).round(2))
        S[str(t)]=dict(V=np.round(V,5).ravel().tolist(),ao=np.round(ao,3).tolist(),bracos=dict(V=np.round(bv,5).ravel().tolist(),N=np.round(bn,4).ravel().tolist(),uv=np.round(np.vstack([B.uv,B.uv]),5).ravel().tolist(),ao=np.round(ab,3).tolist(),F=bf.ravel().tolist()))
        im=desenha([(V,ba.F,(.045,.045,.05),.02,ao),(bv,bf,(.52,.33,.24),.05,ab),(cm[0],cm[1],(.5,.33,.25),.03,None)],W=640,H=540); cv2.putText(im,str(t),(8,24),0,.7,(0,0,160),2); R.append(im)
    json.dump(dict(F=ba.F.ravel().tolist(),rest=np.round(ba.rest(M@c.V0),4).ravel().tolist(),poses=S),open(saida,'w'))
    while len(R)%3: R.append(np.full_like(R[0],255))
    cv2.imwrite('/tmp/poses2.png',np.vstack([np.hstack(R[i:i+3]) for i in range(0,len(R),3)]))
if __name__=='__main__': faz([float(a) for a in (sys.argv[1] if len(sys.argv)>1 else '0.3,24.77,28.7,3.15,33.5,30.6').split(',')])
