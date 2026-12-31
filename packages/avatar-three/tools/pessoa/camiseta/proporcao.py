"""Põe o nosso homem nas proporções da tabela de medidas: braço mais comprido, cabeça e pescoço maiores."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np
from vestir import abre,escreve,novo
smooth=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((np.asarray(x,float)-a)/(b-a),0,1))
BRACO=.2720;ANTE=.2580      # do ombro ao cotovelo e do cotovelo ao punho (m)
CABECA=1.06                 # cabeça e pescoço
PESCOCO=(.060,.050)         # o da foto é 9% mais largo que o do corpo base
def rot(q): x,y,z,w=q; return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def local(n):
    M=np.eye(4)
    if 'matrix' in n: return np.array(n['matrix']).reshape(4,4).T
    M[:3,:3]=rot(n.get('rotation',[0,0,0,1]))*np.array(n.get('scale',[1,1,1])); M[:3,3]=n.get('translation',[0,0,0]); return M
def mundo(j):
    N=j['nodes']; pai={c:i for i,n in enumerate(N) for c in n.get('children',[])}; W={}
    def w(i):
        if i not in W: W[i]=(w(pai[i]) if i in pai else np.eye(4))@local(N[i])
        return W[i]
    for i in range(len(N)): w(i)
    return W,pai
def faz(entrada=OBRA+'/obra/corpo.vrm',saida=OBRA+'/obra/longo.vrm'):
    g=abre(entrada); j=g.j; N=j['nodes']; W,pai=mundo(j); nome={n.get('name'):i for i,n in enumerate(N)}; sk=j['skins'][0]; IB=g.acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float)
    print('erro ossos x matrizes',max(np.abs(np.linalg.inv(IB[k])-W[i]).max() for k,i in enumerate(sk['joints'])).round(6))
    P={i:M[:3,3].copy() for i,M in W.items()}
    for l,sg in(('L',1),('R',-1)):
        S,E,Pu=[P[nome[f'{b}.{l}']].copy() for b in('upperarm01','lowerarm01','wrist')]; Lb,La=np.linalg.norm(E-S),np.linalg.norm(Pu-E); E2=S+(E-S)/Lb*BRACO; W2=E2+(Pu-E)/La*ANTE; dW=W2-Pu; P[nome[f'upperarm02.{l}']]=S+(P[nome[f'upperarm02.{l}']]-S)*BRACO/Lb; P[nome[f'lowerarm02.{l}']]=E2+(P[nome[f'lowerarm02.{l}']]-E)*ANTE/La; P[nome[f'lowerarm01.{l}']]=E2
        pilha=[nome[f'wrist.{l}']]
        while pilha: i=pilha.pop(); P[i]=P[i]+dW; pilha+=N[i].get('children',[])
        print(l,'ombro',S.round(4),'cotovelo',E2.round(4),'punho',W2.round(4),'mão anda',dW.round(4))
    # escreve as translações novas (a rotação de cada osso não muda)
    for i,n in enumerate(N):
        if i in pai: Mp=W[pai[i]].copy(); Mp[:3,3]=P[pai[i]]; t=(np.linalg.inv(Mp)@np.r_[P[i],1])[:3]; n['translation']=[float(x) for x in t]
    B=[]
    for k,i in enumerate(sk['joints']): A=np.linalg.inv(IB[k]); A[:3,3]+=P[i]-W[i][:3,3]; B.append(np.linalg.inv(A))   # a mão nasce 1 grau virada: a pose de ligação anda junto
    B=np.stack(B); ib=novo(g,B.transpose(0,2,1).reshape(-1,16).astype('<f4'),'MAT4',5126); 
    for s in j['skins']: s['inverseBindMatrices']=ib
    # mãos andam junto; o pescoço alarga
    dx=abs(dW[0])
    for m in j['meshes']:
        for p in m['primitives']:
            a=p['attributes']; V=g.acc(a['POSITION']).astype(float).copy(); mao=(np.abs(V[:,0])>.60)&(V[:,1]>1.2); V[mao,0]+=np.sign(V[mao,0])*dx
            if j['materials'][p['material']]['name']=='Skin': k=smooth(1.446,1.474,V[:,1])*smooth(1.545,1.500,V[:,1])*smooth(.078,.064,np.abs(V[:,0]))*~mao; V[:,0]*=1+PESCOCO[0]*k; V[:,2]=.030+(V[:,2]-.030)*(1+PESCOCO[1]*k*smooth(.115,.085,V[:,2]))
            a['POSITION']=novo(g,V.astype('<f4'),'VEC3',5126)
    N[nome['neck02']]['scale']=[CABECA]*3
    escreve(g,saida)
if __name__=='__main__': faz()
