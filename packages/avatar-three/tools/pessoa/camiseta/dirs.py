"""Direções do braço nos sinais gravados e onde o ombro fica em cada uma."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,json
from corpo_mh import vrm
def le(arqs=('sinais1.json','sinais2.json'),modelo=OBRA+'/novo.vrm'):
    U=[];S=[];C=[];L=[]
    for a in arqs:
        d=json.load(open(OBRA+'/'+a)); o={n:i for i,n in enumerate(d['ossos'])}; M=np.array(d['CH'],float).reshape(-1,len(o),4,4).transpose(0,1,3,2)
        g,acc=vrm(modelo); sk=g['skins'][0]; IB=acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float); k={g['nodes'][j]['name'].replace('.',''):X for j,X in zip(sk['joints'],IB)}
        T=np.linalg.inv(M[:,o['spine01']]@k['spine01'])
        for sg,l in((1,'L'),(-1,'R')):
            m=np.array([sg,1,1.]); p=lambda n:(T@M[:,o[n+l]])[:,:3,3]*m; s,e=p('upperarm01'),p('lowerarm01'); u=e-s; u/=np.linalg.norm(u,axis=1,keepdims=True); D=np.diag([sg,1,1,1.]); c=D@(T@M[:,o['clavicle'+l]]@k['clavicle'+l])@D; U.append(u);S.append(s);C.append(c);L.append(np.full(len(u),sg))
    return np.vstack(U),np.vstack(S),np.concatenate(C),np.concatenate(L)
if __name__=='__main__':
    U,S,C,L=le(); print(len(U)); al=np.degrees(np.arcsin(np.clip(U[:,1],-1,1))); az=np.degrees(np.arctan2(U[:,2],U[:,0])) # 0 para fora, 90 para a frente
    H,ye,xe=np.histogram2d(al,az,bins=[np.arange(-90,91,10),np.arange(-180,181,20)]); print('elevação x azimute (0 lado, 90 frente)'); print('        '+' '.join(f'{int(x):5d}' for x in xe[:-1]))
    for i in range(len(H))[::-1]: print(f'{int(ye[i]):5d}   '+' '.join(f'{int(v):5d}' for v in H[i]))
    print('ombro', S.mean(0).round(4),S.min(0).round(4),S.max(0).round(4)); m=L>0; print('esq',S[m].mean(0).round(4),'dir',S[~m].mean(0).round(4))
    # regressão do ombro pela direção
    X=lambda u:np.stack([np.ones(len(u)),u[:,0],u[:,1],u[:,2],u[:,0]**2,u[:,1]**2,u[:,0]*u[:,1],u[:,1]*u[:,2],u[:,0]*u[:,2],u[:,1]**3,np.maximum(u[:,1],0)**2],1); A=np.linalg.lstsq(X(U),S,rcond=None)[0]; r=S-X(U)@A; print('erro do ombro (mm) 50/95/99%',np.percentile(np.linalg.norm(r,axis=1)*1000,[50,95,99]).round(1))
