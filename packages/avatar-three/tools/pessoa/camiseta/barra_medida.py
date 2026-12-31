"""Onde a boca da manga fica no braço (cm do ombro, em volta) em cada pose, e a sombra que ela faz na pele."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,json
import molde2 as Mo2, aprende as Ap, anatomia as An
from guia import gira
from pose import S0
z=np.load(OBRA+'/molde2.npz'); F,V0=z['F'],z['V']; u0=Mo2.u
# eixos de repouso: y para fora, z para a frente, perpendiculares ao braço
def eixos0():
    from pose import RU0
    return RU0[:,1],RU0[:,2]
ANEL=[b for b in Mo2.beiras(F) if V0[b].mean(0)[0]>.2][0]
def harm(S,u,X):
    """h(t)=h0+a1 cos t+b1 sen t+a2 cos 2t+b2 sen 2t, no sistema que só acompanha a direção do braço (sem girar em volta dele)."""
    Q,T=Ap.ossos(S,u); y0,z0=eixos0(); H=[]
    for i in range(len(X)):
        y,z_=gira(Q[i,2],y0),gira(Q[i,2],z0); p=X[i][ANEL]-S[i]; s=p@u[i]; t=np.arctan2(p@z_,p@y); A=np.stack([np.ones(len(t)),np.cos(t),np.sin(t),np.cos(2*t),np.sin(2*t)],1); c=np.linalg.lstsq(A,s,rcond=None)[0]; H.append(np.r_[c,np.sqrt(((A@c-s)**2).mean())])
    return np.array(H)
if __name__=='__main__':
    X,U,S=Ap.dados(); H=harm(S,U,X); print('boca da manga: média',H[:,0].mean().round(4),'mín',H[:,0].min().round(4),'máx',H[:,0].max().round(4),'1a volta',np.hypot(H[:,1],H[:,2]).mean().round(4),np.hypot(H[:,1],H[:,2]).max().round(4),'sobra (mm)',(H[:,5].mean()*1000).round(2),(H[:,5].max()*1000).round(2))
    # sombra na pele das fotos de teste
    from pose import Quadros
    from bracos import Bracos
    D=json.load(open('poses2.json')); Qd=Quadros(OBRA+'/juntas2.json',OBRA+'/novo.vrm'); B=Bracos(); nF=len(z['V']); L=[]
    for t in D['poses']:
        q=D['poses'][t]; V=np.array(q['V']).reshape(-1,3); p=Qd.pose(round(float(t)*60)); b=np.array(q['bracos']['V']).reshape(2,B.nl,B.nc+1,3); ao=(np.array(q['bracos']['ao']).reshape(2,B.nl,B.nc+1)-.26)/.74
        for i,l in enumerate('LR'):
            sg=1 if i==0 else -1; m=np.array([sg,1,1.]); s0=p[l]['S']*m; u=(p[l]['E']-p[l]['S'])*m; u/=np.linalg.norm(u); R=np.array(D['rest']).reshape(-1,3); a=(R*m-S0)@u0; anel=np.nonzero((R[:,0]*sg>.2)&(np.abs(a-Mo2.LM)<.0012))[0]; y=np.cross(u,[0,0,1.]); y/=np.linalg.norm(y); z_=np.cross(u,y); P=V[anel]*m-s0; hs=P@u; ht=np.arctan2(P@z_,P@y); o=np.argsort(ht); hr=np.hypot(P@y,P@z_)
            K=b[i]*m-s0; ks=K@u; kt=np.arctan2(K@z_,K@y); kr=np.hypot(K@y,K@z_); e=np.interp(kt,ht[o],hs[o],period=2*np.pi); gap=np.interp(kt,ht[o],hr[o],period=2*np.pi)-kr; d=ks-e; k=(d>-.03)&(d<.08)&(ks<.23); L.append(np.stack([d[k],ao[i][k],gap[k]],1))
    L=np.vstack(L); 
    for a,b in zip(np.arange(-.02,.07,.005),np.arange(-.015,.075,.005)):
        k=(L[:,0]>=a)&(L[:,0]<b); g=L[k,2]; j=g<.008; print(f'{a*100:5.1f} cm: luz mediana {np.median(L[k,1]):.2f} (10% {np.percentile(L[k,1],10):.2f}, 90% {np.percentile(L[k,1],90):.2f}) manga justa {np.median(L[k,1][j]):.2f} folgada {np.median(L[k,1][~j]) if (~j).any() else 0:.2f}')
