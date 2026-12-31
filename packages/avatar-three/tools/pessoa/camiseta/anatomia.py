"""Braço de homem adulto (1,70 m, uns 70 kg) desenhado pela anatomia: raios medidos em cada altura, músculos por cima, ossos que aparecem na pele.
Unidade: centímetro. Braço ESQUERDO. Eixos do braço: x do ombro ao cotovelo, y para fora (lateral), z para a frente (lado que dobra).
Antebraço em supinação (palma para a frente): x do cotovelo ao punho, y para o polegar, z para a palma. Ângulo: 0 lateral, 90 frente, 180 medial, 270 atrás."""
import numpy as np,numba as nb
from scipy.interpolate import PchipInterpolator as Pch
LU=27.2;LA=25.8
G=np.pi/180
# ---------------------------------------------------------------- raios de base (lateral, frente, medial, trás) e o quanto a seção é cheia
BR=np.array([  # x    lat  fre  med  tras  n
 [-5.0, 1.7, 2.1, 2.0, 2.2, 2.0],[-3.0, 3.75,3.9, 3.7, 4.1, 2.0],[-1.0, 4.75,4.7, 4.3, 5.0, 2.0],[ 1.5, 5.25,5.05,4.55,5.4, 2.0],[ 4.5, 5.42,5.1, 4.45,5.5, 2.05],[ 8.0, 5.05,5.0, 4.15,5.35,2.1],
 [12.0, 4.45,5.0, 3.95,5.05,2.15],[15.0, 4.12,4.95,3.85,4.75,2.2],[18.0, 3.98,4.72,3.78,4.30,2.25],[21.0, 3.98,4.35,3.78,3.70,2.25],[24.0, 3.98,4.08,3.84,3.02,2.25],[27.2, 3.78,3.95,3.82,2.60,2.35],[28.5, 3.52,3.6,3.55,2.42,2.4],[30.5, 3.0,2.9,3.0,2.1,2.3]])
AN=np.array([
 [-3.2, 2.2, 2.4, 2.2, 2.0, 2.2],[-1.3, 3.35,3.5, 3.30,2.55,2.3],[ 0.0, 3.80,3.95,3.85,2.68,2.3],[ 2.5, 4.48,4.28,4.28,2.70,2.3],[ 5.0, 4.88,4.40,4.50,2.72,2.3],[ 7.5, 4.66,4.28,4.52,2.72,2.3],[10.0, 4.26,4.00,4.30,2.64,2.3],
 [13.0, 3.76,3.50,3.88,2.48,2.3],[16.0, 3.34,3.00,3.44,2.30,2.35],[19.0, 3.04,2.60,3.10,2.14,2.4],[22.0, 2.92,2.32,2.92,2.06,2.45],[24.5, 2.98,2.20,2.92,2.04,2.5],[25.8, 3.05,2.12,2.96,1.98,2.5],[29.0, 3.2,2.0,3.1,1.9,2.4]])
# homem magro e em forma: um pouco mais de carne que a primeira medida
BR[:,1:5]*=1+.034*np.interp(BR[:,0],[3,9,24,27],[0,1,.6,0])[:,None]
AN[:,1:5]*=1+.032*np.interp(AN[:,0],[0,3,12,22],[0,1,.9,.25])[:,None]
# ---------------------------------------------------------------- músculos, tendões e sulcos: x0, sx, ângulo no começo, no fim (muda ao longo de x), largura (graus), altura (cm); pares 'e' = só com o braço dobrado
MB=[  # braço
 (9.5,5.5,262,262,30,-.10), # sulco entre as duas cabeças do tríceps
 (11.5,5.0,308,300,24,.24), # tríceps, cabeça lateral
 (10.0,5.5,232,236,24,.22), # tríceps, cabeça longa
 (19.0,3.6,222,226,22,.12), # tríceps, cabeça medial
 (20.5,4.2,272,272,20,-.12),# tendão chato do tríceps
 (13.5,5.6,32,26,15,-.20),  # sulco lateral entre bíceps e braquial
 (13.5,6.5,196,190,14,-.20),# sulco medial, onde passa a artéria
 (19.5,3.6,20,18,17,.10),   # braquial
 (14.0,3.0,358,2,20,-.10),  # inserção do deltoide
]
MF=[  # só com o cotovelo dobrado
 (13.8,3.9,92,92,42,1.05),   # barriga do bíceps sobe
 (13.8,4.2,30,24,14,-.14),(13.8,4.4,196,190,13,-.14),
 (22.6,2.0,88,88,26,-.16),  # tendão do bíceps, fundo antes da dobra
 (12.0,6.0,270,270,46,-.16),# tríceps esticado
]
AB=[  # antebraço
 (4.8,3.6,14,22,24,.22),    # braquiorradial e extensor longo
 (6.8,4.0,150,140,26,.18),  # massa dos flexores
 (6.0,4.0,318,322,26,.24),  # extensores dos dedos
 (3.4,3.4,72,74,15,-.34),   # fossa do cotovelo
 (9.0,4.5,66,72,12,-.16),   # sulco da artéria radial
 (11.0,9.0,250,244,9,-.13), # crista da ulna: sulco entre flexores e extensores
 (8.0,5.0,292,300,10,-.10), # sulco entre extensor dos dedos e o do mindinho
 (22.3,3.0,88,88,8,.10),(22.0,3.0,108,106,8,.06), # tendões da palma
 (23.6,1.3,236,236,17,.26), # cabeça da ulna, o caroço do punho
 (24.6,1.5,2,2,18,.10),     # estiloide do rádio
 (20.0,3.2,330,340,16,.10), # músculos do polegar cruzando
]
def tabela(T,M,x,al,extra=None,peso=0.,compr=27.):
    """Raio em cada (x, ângulo)."""
    c=[Pch(T[:,0],T[:,k])(np.clip(x,T[0,0],T[-1,0])) for k in range(1,6)]; lat,fre,med,tra,n=[a[:,None] for a in c]; co,se=np.cos(al)[None],np.sin(al)[None]; A=np.where(co>=0,lat,med);B=np.where(se>=0,fre,tra)
    # quadrantes com raios diferentes: mistura a potência para não aparecer quina
    r=((np.abs(co)/A)**n+(np.abs(se)/B)**n)**(-1/n)
    for L,w in((M,1.),(extra or [],peso)):
        for x0,sx,a0,a1,sa,h in L: ax=(a0+(a1-a0)*np.clip((x-(x0-sx))/(2*sx),0,1))[:,None]*G; d=(al[None]-ax+np.pi)%(2*np.pi)-np.pi; r=r+w*h*np.exp(-((x[:,None]-x0)/sx)**2)*np.exp(-(d/(sa*G))**2)
    return r
DX=.2;NA=180
XB=np.arange(-5.,30.5+1e-9,DX);XA=np.arange(-3.2,29.+1e-9,DX);AL=np.arange(NA)/NA*2*np.pi
smooth=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((np.asarray(x,float)-a)/(b-a),0,1))
LADO_B,LADO_A=(24.0,27.2,28.5,30.5),(-3.2,-1.3,0,3.0);LADO=(.12,.32,.52)   # quanto a lateral estreita da junta até a ponta
def grades(teta):
    """Tabelas de raio do braço e do antebraço para uma dobra (graus)."""
    t=float(smooth(15,115,teta)); d=float(smooth(35,115,teta)); B_,A_=BR.copy(),AN.copy()
    # dobrado, a carne da frente sai da junta: ali só fica a rolha do osso, senão ela fura as costas do cotovelo
    B_[:,2]*=1-d*np.interp(BR[:,0],[24.5,27.2,28.5,30.5],[0,.27,.46,.62]); A_[:,2]*=1-d*np.interp(AN[:,0],[-3.2,-1.3,0,2.4],[.58,.46,.27,0])
    # de frente, com o antebraço em pé, a ponta é o olécrano: 4 cm de largura a 1 cm dele, e só na altura dos epicôndilos chega a 8
    for k in (1,3): B_[:,k]*=1-d*np.interp(BR[:,0],LADO_B,(0,*LADO)); A_[:,k]*=1-d*np.interp(AN[:,0],LADO_A,(*LADO[::-1],0))
    return tabela(B_,MB,XB,AL,MF,t),tabela(A_,AB,XA,AL,[(4.8,3.4,14,22,26,.16)],t)
@nb.njit(fastmath=True,inline='always')
def lof(R,x0,q0,q1,q2):
    """Distância aproximada até a superfície de raios R(x,ângulo)."""
    nx,na=R.shape; fx=(q0-x0)/DX; fx=0. if fx<0 else (nx-1.001 if fx>nx-1.001 else fx); i=int(fx);a=fx-i; rho=np.sqrt(q1*q1+q2*q2)+1e-9; t=np.arctan2(q2,q1)/(2*np.pi)*na
    if t<0: t+=na
    j=int(t);b=t-j;j%=na;k=(j+1)%na; r00=R[i,j];r01=R[i,k];r10=R[i+1,j];r11=R[i+1,k]; r=(r00*(1-a)+r10*a)*(1-b)+(r01*(1-a)+r11*a)*b; dx=((r10-r00)*(1-b)+(r11-r01)*b)/DX; da=((r01-r00)*(1-a)+(r11-r10)*a)*na/(2*np.pi)
    return (rho-r)/np.sqrt(1+dx*dx+(da/max(r,.5))**2)
@nb.njit(fastmath=True,inline='always')
def smn(a,b,k):
    h=.5+.5*(b-a)/k
    h=0. if h<0 else (1. if h>1 else h)
    return b*(1-h)+a*h-k*h*(1-h)
@nb.njit(fastmath=True,inline='always')
def cap(p0,p1,p2,a,b,ra,rb):
    d0=b[0]-a[0];d1=b[1]-a[1];d2=b[2]-a[2]; t=((p0-a[0])*d0+(p1-a[1])*d1+(p2-a[2])*d2)/(d0*d0+d1*d1+d2*d2); t=0. if t<0 else(1. if t>1 else t)
    return np.sqrt((p0-a[0]-t*d0)**2+(p1-a[1]-t*d1)**2+(p2-a[2]-t*d2)**2)-(ra+(rb-ra)*t)
# ossos que aparecem na pele
OL_A=np.array([-1.72,-.25,-1.60]);OL_B=np.array([10.5,-.62,-1.50])           # olécrano e crista da ulna (antebraço)
EL_A=np.array([26.6,2.12,-.35]);EL_B=np.array([25.0,2.10,-.2])               # epicôndilo lateral (braço)
EM_A=np.array([26.4,-2.38,-.75]);EM_B=np.array([24.8,-2.15,-.5])             # epicôndilo medial (braço)
BQ=np.array([[21.0,2.45,.9],[24.6,2.50,1.85]]);BQA=np.array([[2.6,2.75,1.80],[7.5,2.9,1.2]])   # braquiorradial: nasce no úmero e desce para o rádio
FX=np.array([[26.2,-2.55,.35]]);FXA=np.array([[3.6,-2.75,1.15],[8.5,-2.6,1.0]])                 # flexores: nascem no epicôndilo medial
PELE=(1.0,.9,1.4)
TR_A=np.array([22.5,-.1,-1.85])
@nb.njit(fastmath=True,inline='always')
def TR_B(ct,st):
    r=np.empty(3); r[0]=LU-1.72*ct+1.60*st; r[1]=-.15; r[2]=-1.72*st-1.60*ct; return r
XB0=float(XB[0]);XA0=float(XA[0])
@nb.njit(fastmath=True)
def campo(p0,p1,p2,ct,st,RB,RA_,OL_A,OL_B,EL_A,EL_B,EM_A,EM_B,BQ,BQA,FX,FXA,kj,lado,w):
    """Distância à pele num ponto dado nos eixos do braço; ct, st: cosseno e seno da dobra. w=1: braço e antebraço fundidos;
    w=0: só a carne do próprio trecho (lado -1 braço, +1 antebraço), que passa por baixo da carne do outro. O vinco da dobra é onde as duas peles se cruzam."""
    x=p0-LU; a0=x*ct+p2*st; a2=-x*st+p2*ct; a1=p1            # nos eixos do antebraço
    b=lof(RB,XB0,p0,p1,p2); e=p0-(LU+2.10); b=-smn(-b,-e,1.5)     # braço, arredondado na ponta (côndilos)
    a=lof(RA_,XA0,a0,a1,a2); e=-2.30-a0; a=-smn(-a,-e,1.5)
    d=smn(b,a,kj)
    if w<1: d=w*d+(1-w)*(b if lado<0 else a)
    dob=st if ct>0 else 1.                                         # quanto o olécrano já saiu
    o=smn(cap(a0,a1*.72,a2,OL_A,OL_B,1.10,.74),cap(p0,p1*.62,p2,TR_A,TR_B(ct,st),1.05,1.02),.6); d=smn(d,o,.95+.75*dob)
    d=smn(d,cap(p0,p1,p2,EL_A,EL_B,1.02,1.0),1.3); d=smn(d,cap(p0,p1,p2,EM_A,EM_B,.92,.9),1.3)
    # a pele esticada entre o olécrano e cada epicôndilo: sem ela a ponta ficava com três caroços, feito osso à mostra
    z=np.empty(3); z[0]=LU+OL_A[0]*ct-OL_A[2]*st;z[1]=OL_A[1];z[2]=OL_A[0]*st+OL_A[2]*ct; g=.45+.55*dob
    d=smn(d,cap(p0,p1,p2,EL_A,z,PELE[0]*g,PELE[1]*g),PELE[2]); d=smn(d,cap(p0,p1,p2,EM_A,z,PELE[0]*g,PELE[1]*g),PELE[2])
    # músculos que atravessam a junta: do ponto no úmero ao ponto no antebraço, em linha reta
    q=np.empty(3);r=np.empty(3)
    q[0]=LU+BQA[0,0]*ct-BQA[0,2]*st;q[1]=BQA[0,1];q[2]=BQA[0,0]*st+BQA[0,2]*ct; r[0]=LU+BQA[1,0]*ct-BQA[1,2]*st;r[1]=BQA[1,1];r[2]=BQA[1,0]*st+BQA[1,2]*ct
    fora=(1-w)*4. if lado<0 else 0.   # a parte que desce pelo antebraço não aparece na pele do braço
    m=min(cap(p0,p1,p2,BQ[0],BQ[1],1.05,1.50),cap(p0,p1,p2,BQ[1],q,1.50,1.72),cap(p0,p1,p2,q,r,1.72,1.45)+fora); d=smn(d,m,.9)
    q[0]=LU+FXA[0,0]*ct-FXA[0,2]*st;q[1]=FXA[0,1];q[2]=FXA[0,0]*st+FXA[0,2]*ct; r[0]=LU+FXA[1,0]*ct-FXA[1,2]*st;r[1]=FXA[1,1];r[2]=FXA[1,0]*st+FXA[1,2]*ct
    m=min(cap(p0,p1,p2,FX[0],q,1.25,1.62),cap(p0,p1,p2,q,r,1.62,1.55)+fora); return smn(d,m,.9)
OSSOS=(OL_A,OL_B,EL_A,EL_B,EM_A,EM_B,BQ,BQA,FX,FXA)
@nb.njit(parallel=True,fastmath=True)
def raios(O,D,ct,st,RB,RA_,OL_A,OL_B,EL_A,EL_B,EM_A,EM_B,BQ,BQA,FX,FXA,kj,lado,w):
    """Anda de dentro para fora até a pele. lado: -1 trecho do braço, +1 do antebraço; w: quanto os dois estão fundidos nesse raio."""
    n=len(O); T=np.empty(n)
    for i in nb.prange(n):
        t=0.; o0,o1,o2=O[i]; d0,d1,d2=D[i]; ant=0.
        for k in range(260):
            f=campo(o0+t*d0,o1+t*d1,o2+t*d2,ct,st,RB,RA_,OL_A,OL_B,EL_A,EL_B,EM_A,EM_B,BQ,BQA,FX,FXA,kj,lado[i],w[i])
            if f>0: break
            ant=t; t+=max(-f*.9,.05)
        lo,hi=ant,t
        for k in range(16):
            m=(lo+hi)/2; f=campo(o0+m*d0,o1+m*d1,o2+m*d2,ct,st,RB,RA_,OL_A,OL_B,EL_A,EL_B,EM_A,EM_B,BQ,BQA,FX,FXA,kj,lado[i],w[i])
            if f>0: hi=m
            else: lo=m
        T[i]=(lo+hi)/2
    return T
NL=168;NC=96
VINCO=(84,108,.10,.62)                    # a partir de que dobra e de que lado aparece o vinco
X0=2.5                                    # começa debaixo da manga
FIM=2.6                                   # passa do punho e vai até o corte da mão
def linhas(nl=NL):
    """Posição de cada linha ao longo do braço (cm desde o ombro): mais juntas no cotovelo."""
    s=np.linspace(X0,LU+LA+FIM,2000); d=1+1.3*np.exp(-((s-LU)/4.5)**2); c=np.r_[0,np.cumsum((d[1:]+d[:-1])/2*np.diff(s))]; return np.interp(np.linspace(0,c[-1],nl),c,s)
def malha(teta,nl=NL,nc=NC,kj=1.1):
    """Pele do braço dobrado em `teta` graus, sem o giro do antebraço. Devolve pontos nos eixos do braço."""
    RB,RA_=grades(teta); s=linhas(nl); a=np.arange(nc)/nc*2*np.pi; t=teta*G; ct,st=np.cos(t),np.sin(t); u=np.array([1.,0,0]);f=np.array([ct,0,st]); m=u+f; m/=np.linalg.norm(m)
    braco=s<LU; O=np.where(braco[:,None],np.stack([s,0*s,0*s],1),np.array([LU,0,0])+(s-LU)[:,None]*f); 
    # leque das linhas: atrás abre inteiro, na frente abre menos (o plano do meio segura)
    dist=np.abs(s-LU); lq=(1-smooth(0,7.5,dist))*t/2; lf=(1-smooth(0,9.0,dist))*min(t/2,46*G);   # muito dobrado, as duas carnes se encostam: a pele entra na dobra em vez de sair por ela
    z=np.array([0,0,1.]); zf=np.array([-st,0,ct]); D=np.zeros((nl,nc,3))
    for i in range(nl):
        eixo,frente=(u,z) if braco[i] else (f,zf); sg=1. if braco[i] else -1.
        for j,sn in enumerate(np.sin(a)): tau=lq[i] if sn<0 else lf[i]; v=frente*np.cos(tau)-sg*eixo*np.sin(tau); D[i,j]=np.array([0,1.,0])*np.cos(a[j])+v*sn
    n=nl*nc; sn=np.sin(a); junto=float(smooth(VINCO[0],VINCO[1],teta)); w=1-junto*np.tile(smooth(VINCO[2],VINCO[3],sn),nl)   # de frente, muito dobrado, cada pele segue a própria carne
    T=raios(np.repeat(O,nc,0),D.reshape(-1,3),ct,st,RB,RA_,*OSSOS,kj,np.repeat(np.where(braco,-1.,1.),nc),w).reshape(nl,nc)
    return O[:,None]+D*T[...,None],s,a,O,f
def faces(nl,nc):
    q=np.arange(nl*nc).reshape(nl,nc); r=np.roll(q,-1,1); return np.concatenate([np.stack([q[:-1],r[1:],q[1:]],-1).reshape(-1,3),np.stack([q[:-1],r[:-1],r[1:]],-1).reshape(-1,3)])
giro_=lambda x:np.clip(x/LA,0,1)**1.12
def torce(P,s,teta,phi):
    """Vira a palma: cada altura do antebraço gira um tanto em volta do eixo cotovelo-punho. phi em graus: 0 palma para a frente (supinação), 180 pronação."""
    t=teta*G; f=np.array([np.cos(t),0,np.sin(t)]); E=np.array([LU,0,0]); q=P-E; g=np.where(s>LU,giro_(s-LU),0)*phi*G; c,si=np.cos(g)[:,None,None],np.sin(g)[:,None,None]; al=(q@f)[...,None]*f; r=q-al; return E+al+r*c+np.cross(np.broadcast_to(f,r.shape),r)*si
def volta(anel): return np.linalg.norm(np.roll(anel,-1,0)-anel,axis=1).sum()
if __name__=='__main__':
    import cv2,sys
    from rast import desenha
    P,s,a,O,f=malha(10); 
    for x in (12,15,18,21,24,LU+5,LU+10,LU+15,LU+20,LU+24.6): i=np.argmin(abs(s-x)); print(f'x {x:5.1f} volta {volta(P[i]):5.1f} largura {np.ptp(P[i][:,1]):4.1f}')
    P,s,a,O,f=malha(95); i=np.argmin(abs(s-14)); print('bíceps dobrado',volta(P[i]).round(1)); i=np.argmin(abs(s-LU-5)); print('antebraço dobrado',volta(P[i]).round(1))
    R=[]
    for te,ph in((8,90),(45,90),(90,90),(90,170),(125,90),(140,60)):
        P,s,a,O,f=malha(te); P=torce(P,s,te,ph); V=P.reshape(-1,3)/100; F=faces(*P.shape[:2]); W=np.stack([V[:,1],-V[:,0],V[:,2]],1)  # x fora, y para cima, z frente
        l=[desenha([(W,F,(.52,.33,.24),.05,None)],W=420,H=520,alt=(-.60,-.05),larg=.45,giro=g,alvo=(0,-.30,.06)) for g in (90,-90,0,180,40)]; cv2.putText(l[0],f'dobra {te} palma {ph}',(8,24),0,.6,(0,0,160),2); R.append(np.hstack(l))
    cv2.imwrite('/tmp/anat.png',np.vstack(R))
