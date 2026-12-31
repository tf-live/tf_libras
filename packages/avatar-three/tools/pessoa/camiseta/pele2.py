"""Pele do braço inteiro: poros e pelos da foto das mãos, sol do lado de fora, veias, dobra e ponta do cotovelo."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,cv2
from pele_braco import espalha,ruido
import anatomia as An
smooth=An.smooth;G=np.pi/180
H,W=2048,1152
def faz(foto,cor_mao,S1,semente=5):
    """cor_mao(ângulo)->Lab da beirada da mão; ângulo 0 = dorso, 90 = polegar. Devolve cor (BGR) e relevo (mm)."""
    rng=np.random.default_rng(semente); lab=cv2.cvtColor(foto,cv2.COLOR_BGR2LAB).astype('f4'); bg=np.median(foto[5:40,5:200].reshape(-1,3),0); pele=(np.abs(foto.astype(float)-bg).max(2)>34)&(lab[...,2]>139); pele=cv2.erode(pele.astype('u1'),np.ones((15,15)))
    fino=lab-cv2.GaussianBlur(lab,(0,0),16); liso=lab-cv2.GaussianBlur(lab,(0,0),7); dy0,dy1,dx0,dx1=930,1150,420,712; vy0,vy1,vx0,vx1=985,1150,1345,1630
    DD=espalha(fino[dy0:dy1,dx0:dx1],pele[dy0:dy1,dx0:dx1],H,W,92,rng,4600); VV=espalha(liso[vy0:vy1,vx0:vx1],pele[vy0:vy1,vx0:vx1],H,W,92,rng,4600)
    s=An.X0+(np.arange(H)+.5)/H*(S1-An.X0); al=(np.arange(W)+.5)/W*2*np.pi; xa=s-An.LU; S,A=np.meshgrid(s,al,indexing='ij'); X=S-An.LU; mm=(S1-An.X0)*10/H
    dif=lambda c:(A-c*G+np.pi)%(2*np.pi)-np.pi
    # sol: por fora e por trás; no punho, o dorso da mão
    cen=np.interp(xa,[-18,-6,4,20,28],[322,316,308,286,272])[:,None]; sol=smooth(-.85,.85,np.cos(A-cen*G)); fore=smooth(-6,5,X)[...,None]
    tan=np.array([156,146.8,155.])*(1-fore)+np.array([150.5,148.2,156.2])*fore; claro=np.array([167,144.4,150.2])*(1-fore)+np.array([163,145.4,151.5])*fore; base=claro*(1-sol[...,None])+tan*sol[...,None]
    mao=cor_mao((al+np.pi/2)%(2*np.pi)); k=smooth(An.LA-3.5,An.LA+2.3,X)[...,None]; base=base*(1-k)+mao[None]*k; b3=np.hstack([base]*3).astype('f4'); base=cv2.GaussianBlur(b3,(0,0),16)[:,W:2*W]
    base[...,0]+=2.1*ruido(H,W,78,rng)+1.2*ruido(H,W,26,rng); base[...,1]+=1.0*ruido(H,W,44,rng); base[...,2]+=.9*ruido(H,W,60,rng)
    dens_d=(sol*(.45+.55*smooth(-3,6,X)))[...,None]; L=base+DD*dens_d*.92+VV*(1-dens_d)*.85; rel=np.zeros((H,W),'f4')
    # ponta do cotovelo: pele grossa, mais vermelha, com rugas
    pt=np.exp(-(dif(262)/(30*G))**2)*np.exp(-((X+.2)/2.3)**2); L+=pt[...,None]*np.array([-9.,4.2,1.]); rug=np.sin(X*2*np.pi/.42+2.2*np.sin(A*6+X*1.3)+1.6*ruido(H,W,26,rng)); rel+=(.10*pt*rug).astype('f4'); L[...,0]-=3.2*pt*np.clip(-rug,0,1)
    # vinco da dobra
    for x0,amp,forca in((-.5,.35,1.),(.75,.25,.55)):
        d=X-(x0+amp*np.cos(dif(90)*1.4)-.22*np.sin(A*3)); v=np.exp(-(d/.055)**2)*np.exp(-(dif(92)/(46*G))**2)*forca; L[...,0]-=9*v; L[...,1]+=1.8*v; rel-=(.22*v).astype('f4')
    # veias: cefálica (lado do polegar), basílica (lado do mindinho), a que cruza a dobra e as finas da palma e do dorso
    def veia(pontos,larg,forca,alto):
        p=np.array(pontos,float); c=np.interp(xa,p[:,0],p[:,1])+2.2*np.interp(np.arange(H),np.linspace(0,H,14),rng.normal(0,1,14)); c=cv2.GaussianBlur(c.astype('f4').reshape(-1,1),(0,0),22,borderType=cv2.BORDER_REPLICATE).ravel(); d=((A-c[:,None]*G+np.pi)%(2*np.pi)-np.pi)*4.1; ligado=smooth(p[0,0],p[0,0]+1.5,X)*smooth(p[-1,0],p[-1,0]-1.5,X)*(.62+.38*np.interp(xa,np.linspace(xa[0],xa[-1],17),rng.random(17)))[:,None]; v=np.exp(-(d/larg)**2)*ligado
        L[...,0]-=forca*v; L[...,1]-=.75*forca*v; L[...,2]-=1.05*forca*v; rel[:]+=(alto*np.exp(-(d/(larg*.85))**2)*ligado).astype('f4')
    veia([(-16,34),(-8,32),(-1,38),(6,28),(14,12),(24,-6)],.24,2.2,.26); veia([(-15,184),(-6,178),(2,158),(10,150),(20,140)],.22,2.0,.22); veia([(-2.6,150),(0,112),(2.2,74),(4.6,42)],.24,2.3,.22); veia([(2,96),(9,104),(17,92),(25,96)],.11,1.9,.12); veia([(6,300),(13,286),(20,270),(28,262)],.15,1.7,.34); veia([(9,262),(16,250),(24,246)],.12,1.4,.24)
    # tendões da palma e rugas do punho
    for x0,f in((An.LA-.9,.7),(An.LA+.15,1.)): v=np.exp(-((X-x0-.12*np.cos(dif(90)*2))/.05)**2)*np.exp(-(dif(90)/(52*G))**2)*f; L[...,0]-=6*v; L[...,1]+=1.2*v; rel-=(.18*v).astype('f4')
    # sardas e pintas
    for i in range(46):
        y,x=rng.integers(20,H-20),rng.integers(20,W-20); r=rng.uniform(1.2,3.2); yy,xx=np.mgrid[-14:15,-14:15]; m=1/(1+np.exp((np.hypot(yy,xx*rng.uniform(.8,1.2))-r)*2.2)); L[y-14:y+15,x-14:x+15]+=m[...,None]*np.array([-1,.12,.12])*rng.uniform(6,24)
    # pelos
    pel=np.zeros((H*2,W*2),'f4'); px=1/mm; n=9500
    for i in range(n):
        t=rng.random()*2*np.pi; y0=rng.random(); x=An.X0+y0*(S1-An.X0)-An.LU; c=np.interp(x,[-18,-6,4,20,28],[322,316,308,286,272]); d=float(smooth(-.62,.62,np.cos(t-c*G))); dens=(.05+.95*d)*float(np.interp(x,[-17,-8,-2,3,8,20,25,28],[.10,.16,.22,.50,.90,1.,.70,.40]))
        if rng.random()>dens: continue
        comp=rng.uniform(6,16)*px*2*(.5+.5*min(1,dens)); ang=np.radians(rng.normal(24,17)); curva=rng.normal(0,.55); q=np.linspace(0,1,9); a=ang+curva*q; xs=t/(2*np.pi)*W*2-np.cumsum(np.sin(a))*comp/9; ys=y0*H*2+np.cumsum(np.cos(a))*comp/9; pts=np.stack([xs,ys],1); cor=rng.uniform(.22,.72)
        for dx in(0,W*2) if xs.min()<0 else ((0,-W*2) if xs.max()>=W*2 else (0,)): cv2.polylines(pel,[np.round((pts+[dx,0])*16).astype(np.int32).reshape(-1,1,2)],False,float(cor),1,cv2.LINE_AA,4)
    pel=cv2.resize(pel,(W,H),interpolation=cv2.INTER_AREA); pel=np.clip(cv2.GaussianBlur(pel,(0,0),.5)*1.25,0,1)[...,None]; L=L*(1-.62*pel)+np.array([62,136,141.])*.62*pel
    # no punho, o tom médio (já com pelos e veias) é o da beirada da mão
    b=np.hstack([L]*3).astype('f4'); b=cv2.GaussianBlur(b,(0,0),30,borderType=cv2.BORDER_REPLICATE)[:,W:2*W]; m3=np.hstack([mao[None]]*3).astype('f4'); m3=cv2.GaussianBlur(m3,(0,0),12,borderType=cv2.BORDER_REPLICATE)[:,W:2*W]; kk=smooth(An.LA-4.5,An.LA+1.6,X)[...,None]; L=L+(m3-b)*kk
    return cv2.cvtColor(np.clip(L,0,255).astype('u1'),cv2.COLOR_LAB2BGR),rel,mm
def normal(rel,mm,circ=26.):
    """Relevo em milímetros para mapa de normais (u em volta, v ao longo)."""
    r=np.hstack([rel,rel,rel]); gx=cv2.Sobel(r,cv2.CV_32F,1,0,ksize=3)[:,W:2*W]/8/(circ*10/W); gy=cv2.Sobel(r,cv2.CV_32F,0,1,ksize=3)[:,W:2*W]/8/mm; n=np.stack([-gx,-gy,np.ones_like(gx)],-1); n/=np.linalg.norm(n,axis=-1,keepdims=True); return n
