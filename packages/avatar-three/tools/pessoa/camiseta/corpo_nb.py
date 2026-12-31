from caminhos import OBRA,PESSOA
import numpy as np,numba as nb
Z=np.load(OBRA+'/solido_novo.npz')
TR,BR,AN=[Z[k+'_d'].astype(np.float32) for k in('tronco','braco','antebraco')]; TRl,BRl,ANl=[Z[k+'_lo'].astype(np.float64) for k in('tronco','braco','antebraco')]; HH=Z['h']
@nb.njit(fastmath=True,inline='always')
def tri(G,lo,h,x,y,z):
    fx=(x-lo[0])/h;fy=(y-lo[1])/h;fz=(z-lo[2])/h; ex=0.
    nx,ny,nz=G.shape
    if fx<0: ex+=fx*fx; fx=0.
    elif fx>nx-1.001: ex+=(fx-(nx-1.001))**2; fx=nx-1.001
    if fy<0: ex+=fy*fy; fy=0.
    elif fy>ny-1.001: ex+=(fy-(ny-1.001))**2; fy=ny-1.001
    if fz<0: ex+=fz*fz; fz=0.
    elif fz>nz-1.001: ex+=(fz-(nz-1.001))**2; fz=nz-1.001
    i=int(fx);j=int(fy);k=int(fz);a=fx-i;b=fy-j;c=fz-k
    v=((G[i,j,k]*(1-a)+G[i+1,j,k]*a)*(1-b)+(G[i,j+1,k]*(1-a)+G[i+1,j+1,k]*a)*b)*(1-c)+((G[i,j,k+1]*(1-a)+G[i+1,j,k+1]*a)*(1-b)+(G[i,j+1,k+1]*(1-a)+G[i+1,j+1,k+1]*a)*b)*c
    return v+h*np.sqrt(ex) if ex>0 else v
@nb.njit(fastmath=True,inline='always')
def smin(a,b,k):
    h=.5+.5*(b-a)/k
    h=0. if h<0 else (1. if h>1 else h)
    return b*(1-h)+a*h-k*h*(1-h)
# I: matrizes inversas (3x4) por peça: 0 clavE,1 bracoE,2 anteE,3 clavD,4 bracoD,5 anteD ; já com a volta para os eixos locais do braço
@nb.njit(fastmath=True)
def dist(x,y,z,I,G0,l0,h0,G1,l1,h1,G2,l2,h2,S0):
    t=tri(G0,l0,h0,x,y,z); melhor=0; m=t; d=t
    for s in range(2):
        o=3*s; sg=1. if s==0 else -1.
        A=I[o]; px=A[0,0]*x+A[0,1]*y+A[0,2]*z+A[0,3];py=A[1,0]*x+A[1,1]*y+A[1,2]*z+A[1,3];pz=A[2,0]*x+A[2,1]*y+A[2,2]*z+A[2,3]
        # cintura do ombro: o pedaço do tronco em volta do acrômio, preso na clavícula
        ax_=sg*.078;bx_=sg*.170; dx_=bx_-ax_;dy_=1.3775-1.4175;dz_=.006-.012; tt=((px-ax_)*dx_+(py-1.4175)*dy_+(pz-.012)*dz_)/(dx_*dx_+dy_*dy_+dz_*dz_); tt=0. if tt<0 else (1. if tt>1 else tt); g=np.sqrt((px-ax_-tt*dx_)**2+(py-1.4175-tt*dy_)**2+(pz-.012-tt*dz_)**2)-(.029+.006*tt)
        A=I[o+1]; ux=A[0,0]*x+A[0,1]*y+A[0,2]*z+A[0,3];uy=A[1,0]*x+A[1,1]*y+A[1,2]*z+A[1,3];uz=A[2,0]*x+A[2,1]*y+A[2,2]*z+A[2,3]; b=tri(G1,l1,h1,ux,uy,uz)
        A=I[o+2]; ax=A[0,0]*x+A[0,1]*y+A[0,2]*z+A[0,3];ay=A[1,0]*x+A[1,1]*y+A[1,2]*z+A[1,3];az=A[2,0]*x+A[2,1]*y+A[2,2]*z+A[2,3]; a=tri(G2,l2,h2,ax,ay,az)
        d=smin(d,g,.03)
        # o braço só funde com o tronco perto do ombro; mais embaixo é pele encostada em pele
        k=.034 if ux<.05 else (.034-.028*(ux-.05)/.06 if ux<.11 else .006)
        d=smin(d,smin(b,a,.010),k)
        if g<m: m=g;melhor=o+1
        if b<m: m=b;melhor=o+2
        if a<m: m=a;melhor=o+3
    return d,melhor
@nb.njit(parallel=True,fastmath=True)
def campo(Q,I,G0,l0,h0,G1,l1,h1,G2,l2,h2,S0):
    r=np.empty(len(Q))
    for i in nb.prange(len(Q)): r[i]=dist(Q[i,0],Q[i,1],Q[i,2],I,G0,l0,h0,G1,l1,h1,G2,l2,h2,S0)[0]
    return r
from pose import pecas,S0,E0,RU0,RA0
def inversas(pose):
    I=np.zeros((6,3,4))
    for s,l in enumerate('LR'):
        sg=1 if l=='L' else -1; p=pecas(pose[l],sg); D=np.diag([sg,1.,1,1])
        # clavícula: volta ao tronco parado (a grade do tronco é simétrica)
        I[3*s]=np.linalg.inv(pose[l]['clav'])[:3]
        # braço e antebraço: do mundo (espelhado para a esquerda) para os eixos locais
        for k,(R,o) in enumerate(((p['RU'],p['S']),(p['RA'],p['E']))):
            M=np.eye(4); M[:3,:3]=R; M[:3,3]=o; I[3*s+1+k]=(np.linalg.inv(M)@D)[:3]
    return I
ARGS=(TR,TRl,HH[0],BR,BRl,HH[1],AN,ANl,HH[2],S0)
