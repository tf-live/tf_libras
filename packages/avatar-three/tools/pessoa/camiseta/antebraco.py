"""Antebraço de pele, do cotovelo até a mão: forma do corpo humano (MakeHuman), pele tirada da foto das mãos."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,cv2
from scipy.spatial import cKDTree
from solido import malha,amostra,quadro
from corpo_mh import vrm,ossos_vrm
from rast import normais
smooth=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
NT=72
def raio_mh():
    """r(s,ângulo) do antebraço do MakeHuman nos eixos do antebraço (x: cotovelo->punho, y para cima, z para a frente em pose T)."""
    P,T,j,W=malha(); X,N=amostra(P,T,.0018); E,Pu,S=j('lowerarm01.L'),j('wrist.L'),j('upperarm01.L'); f=(Pu-E)/np.linalg.norm(Pu-E); u=(E-S)/np.linalg.norm(E-S); h=np.cross(u,f); R=quadro(f,h); q=(X-E)@R; m=(q[:,0]>.02)&(q[:,0]<.31)&(np.hypot(q[:,1],q[:,2])<.075)&((N@R)[:,1]*q[:,1]+(N@R)[:,2]*q[:,2]>0); q=q[m]; L=np.linalg.norm(Pu-E)
    # giro do punho em relação à pose T (palma para baixo): linha do mindinho ao indicador
    d=(j('finger2-1.L')-j('finger5-1.L'))@R; giro=np.arctan2(d[2],d[1])  # na pose T essa linha aponta para +z
    return q,L,giro
def forma(anel,ns=64,x0=.452,x1=.7005,E=.4308,W=.6841):
    """anel: função ângulo->(y,z) da beirada da mão em x1. Devolve pontos em pose T (lado esquerdo)."""
    q,L,giro=raio_mh(); s=np.linspace(x0-E,x1-E,ns); th=np.arange(NT)/NT*2*np.pi; esc=(W-E)/L; falta=np.pi/2-giro; print('giro do punho no MH',np.degrees(giro).round(1),'falta',np.degrees(falta).round(1)); a=np.arctan2(q[:,2],q[:,1]); r=np.hypot(q[:,1],q[:,2]); X=np.zeros((ns,NT,3)); C=np.zeros((ns,2))
    R=np.zeros((ns,NT))
    for i,si in enumerate(s):
        so=si/esc; w1=np.exp(-((q[:,0]-so)/.0045)**2); k=w1>1e-3; tw=falta*np.clip(si/(W-E),0,1)**1.15
        for t in range(NT):
            d=np.abs((a[k]-(th[t]-tw)+np.pi)%(2*np.pi)-np.pi); w=w1[k]*np.exp(-(d/.10)**2)+1e-12; R[i,t]=(w*r[k]).sum()/w.sum()
    for i in range(ns): X[i]=np.stack([np.full(NT,x0+(x1-x0)*i/(ns-1)),1.3636+R[i]*np.cos(th),.0197+R[i]*np.sin(th)],1)
    # chega na beirada da mão
    A=anel(th); w=smooth(.615,x1-.002,X[:,0,0])[:,None,None]; Y=X.copy(); Y[...,1:]=X[...,1:]*(1-w)+A[None]*w; return Y,th,R
def anel_da_mao(P,x=.7005):
    m=(P[:,0]>x-.0012)&(P[:,0]<x+.0045)&(P[:,1]>1.2); p=P[m]; c=np.array([1.3595,.0195]); a=np.arctan2(p[:,2]-c[1],p[:,1]-c[0]); r=np.hypot(p[:,1]-c[0],p[:,2]-c[1])
    def f(th):
        # ângulos medidos no centro do antebraço (1.3636,.0197): resolve por amostra densa
        A=np.linspace(-np.pi,np.pi,721); d=np.abs((a[None]-A[:,None]+np.pi)%(2*np.pi)-np.pi); w=np.exp(-(d/.09)**2)*np.exp(-((p[:,0]-x)/.0015)[None]**2)+1e-12; R=(w*r).sum(1)/w.sum(1); y,z=c[0]+R*np.cos(A),c[1]+R*np.sin(A); b=np.arctan2(z-.0197,y-1.3636); o=np.argsort(b); return np.stack([np.interp(th,b[o],y[o],period=2*np.pi),np.interp(th,b[o],z[o],period=2*np.pi)],-1)
    return f
if __name__=='__main__':
    g,acc=vrm(); b=[q for q in g['meshes'] if q['name']=='Body'][0]['primitives'][0]; P=acc(b['attributes']['POSITION']).astype(float); m=(P[:,0]>.68)&(P[:,0]<.72); print('pontos da mão perto do punho',m.sum(),'x mín',P[P[:,0]>.5][:,0].min().round(4)); an=anel_da_mao(P)
    X,th,R=forma(an); 
    for i in range(0,64,7): c=X[i]; print(round(c[0,0],3),'altura (y)',np.ptp(c[:,1]).round(4),'largura (z)',np.ptp(c[:,2]).round(4),'volta',np.linalg.norm(np.roll(c,-1,0)-c,axis=1).sum().round(3))
    A=an(th); print('beirada da mão: altura',np.ptp(A[:,0]).round(4),'largura',np.ptp(A[:,1]).round(4))
