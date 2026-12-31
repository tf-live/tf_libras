"""A camiseta do programa contra a simulação inteira, em poses sorteadas dos sinais, cada braço no seu lugar."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,time,cv2
from dirs import le
import aprende as Ap
from treino import prepara,caminho,pose_de
from rast import desenha
def dois(a,b):
    """Pose com o braço esquerdo de a e o direito de b (b no espelho)."""
    p,q=pose_de(*a),pose_de(*b); return dict(L=p['L'],R=q['R'])
if __name__=='__main__':
    U,S,C,L=le(('sinais2.json',)); n=(L>0).sum(); Ue,Se,Ce,Ud,Sd,Cd=U[:n],S[:n],C[:n],U[n:],S[n:],C[n:]; X,Ut,St=Ap.dados(); z=np.load('molde2.npz'); M=Ap.Modelo(X,Ut,St,z['F'],z['V'],48)
    a=np.degrees(np.arccos(np.clip((U@Ut.T).max(1),-1,1))); print('sinais longe das direções simuladas: mais de 8 graus',(a>8).mean().round(4),'mais de 12',(a>12).mean().round(4),'mais de 20',(a>20).mean().round(4))
    rng=np.random.default_rng(5); ids=rng.choice(n,8,replace=False); c,r,pose=prepara(); x0,v0=c.x.copy(),c.v.copy(); I=[]
    for i in ids:
        c.x,c.v=x0.copy(),v0.copy(); A=(Ue[i],Se[i],Ce[i]); B=(Ud[i],Sd[i],Cd[i]); k=4; pa=caminho(r,A,k); pb=caminho(r,B,k); ant=pose(pose_de(*r)); an=max(np.degrees(np.arccos(np.clip(r[0]@A[0],-1,1))),np.degrees(np.arccos(np.clip(r[0]@B[0],-1,1))))
        for x,y in zip(pa,pb): q=pose(dict(L=x['L'],R=y['R'])); c.anda(ant,q,max(10,int(an/k*.62)),0); ant=q
        c.anda(ant,ant,0,26,freio=12); c.anda(ant,ant,0,12,freio=40,vmax=.5); Y=M.pano(A[1],A[0],B[1],B[0]); e=np.linalg.norm(Y-c.x,axis=1)*1000; vis=(c.x[:,1]>.86)&(c.x[:,2]>-.02); print(i,'E',A[0].round(2),'D',B[0].round(2),'erro à vista (mm): mediana',np.median(e[vis]).round(1),'95%',np.percentile(e[vis],95).round(1),'máx',e[vis].max().round(0))
        I.append(np.hstack([desenha([(q_,z['F'],(.05,.05,.055),.02,None)],W=480,H=405) for q_ in (c.x,Y)]))
    cv2.imwrite('/tmp/conf.jpg',np.vstack([np.hstack(I[k:k+2]) for k in range(0,8,2)]),[1,92])
