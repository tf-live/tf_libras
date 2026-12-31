"""Da pose dos ossos do programa para as peças do corpo sólido, nos eixos do tronco (pose T do modelo)."""
from caminhos import OBRA,PESSOA
import numpy as np,json
from solido import quadro
Z=np.load(OBRA+'/solido_novo.npz'); S0,E0,W0,RU0,RA0=[Z[k] for k in('S','E','W','RU','RA')]
def espelha(M): D=np.diag([-1.,1,1]); return D@M@D
class Quadros:
    """Lê matrizes dos ossos (mundo) e devolve, no espaço do tronco em pose T, ombro, cotovelo, punho e clavículas."""
    def __init__(s,arq=OBRA+'/juntas.json',modelo=OBRA+'/obra/corpo.vrm'):
        from corpo_mh import vrm
        d=json.load(open(arq)); s.d=d; s.o={n:i for i,n in enumerate(d['ossos'])}; s.nm=lambda n:n.replace('.',''); g,acc=vrm(modelo); sk=g['skins'][0]; IB=acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1).astype(float); k={g['nodes'][j]['name'].replace('.',''):M for j,M in zip(sk['joints'],IB)}; s.inv=[k[n] for n in d['ossos']]
    def pose(s,q):
        M=[np.array(m).reshape(4,4).T for m in s.d['CH'][str(q)]]; pele=lambda n:M[s.o[s.nm(n)]]@s.inv[s.o[s.nm(n)]]; T=np.linalg.inv(pele('spine01')); r={}
        for l in 'LR':
            c=T@pele(f'clavicle.{l}'); p=lambda b:(T@M[s.o[s.nm(f'{b}.{l}')]])[:3,3]; r[l]=dict(clav=c,S=p('upperarm01'),E=p('lowerarm01'),W=p('wrist'),mao=(T@pele(f'wrist.{l}')))
        return r
def pecas(lado,sinal=1):
    """Transformações (4x4) de cada peça, da pose do sólido para esta pose. Trabalha sempre como braço esquerdo (sinal -1 espelha o direito)."""
    m=np.array([sinal,1,1.]); S,E,W=lado['S']*m,lado['E']*m,lado['W']*m; C=lado['clav'].copy(); 
    if sinal<0: D=np.diag([-1.,1,1,1]); C=D@C@D
    u=E-S; f=W-E; h=np.cross(u,f); n=np.linalg.norm(h)/np.linalg.norm(u)/np.linalg.norm(f)
    if n<.05: h=h+np.array([0,-1,0])*.05
    RU,RA=quadro(u,h),quadro(f,h); mu,ma=np.eye(4),np.eye(4); mu[:3,:3]=RU@RU0.T; mu[:3,3]=S-mu[:3,:3]@S0; ma[:3,:3]=RA@RA0.T; ma[:3,3]=E-ma[:3,:3]@E0
    return dict(clav=C,braco=mu,ante=ma,S=S,E=E,W=W,RU=RU,RA=RA,dobra=np.degrees(np.arccos(np.clip(u@f/np.linalg.norm(u)/np.linalg.norm(f),-1,1))))
