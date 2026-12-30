"""Trapézio: o pescoço da base era fino e comprido; o ombro sobe até o contorno que aparece na foto."""
import numpy as np
from scipy.interpolate import RBFInterpolator
# alto do ombro por distância do meio do corpo (m): na foto, até 9 cm; dali até a ponta, a descida natural
FOTO=np.array([[.0575,1.505],[.0574,1.494],[.0585,1.4865],[.0620,1.4830],[.0725,1.4795],[.0830,1.4750],[.0937,1.4690],[.1070,1.4625],[.1220,1.4530],[.1380,1.4435],[.1550,1.4350],[.1720,1.4285],[.1900,1.4240]])
def reamostra(L,n):
  d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(L,axis=0),axis=1))]; t=np.linspace(0,1,n)*d[-1]; return np.stack([np.interp(t,d,L[:,k]) for k in range(L.shape[1])],1)
def campo(V,baixo=0.,n=16,ate=.19):
  """Deslocamento suave que leva o alto do ombro da malha V ao da foto (menos `baixo`, a espessura do pano)."""
  crista=[]
  for y in (1.505,1.494):
    q=V[(np.abs(V[:,1]-y)<.007)&(np.abs(V[:,0])<.066)&(V[:,2]<.06)&(V[:,2]>-.03)]
    if len(q): k=np.abs(q[:,0]).argmax(); crista.append([abs(q[k,0]),y,q[k,2]])
  xs=np.arange(.056,ate+.001,.009)
  for x in xs:
    q=V[(np.abs(np.abs(V[:,0])-x)<.006)&(V[:,1]<1.488)&(V[:,1]>1.30)&(V[:,2]<.045)]
    if len(q): k=q[:,1].argmax(); crista.append([abs(q[k,0]),q[k,1],q[k,2]])
  C=np.array(crista); C=C[np.r_[True,np.linalg.norm(np.diff(C[:,:2],axis=0),axis=1)>1e-4]]; fim=C[-1,0]
  A=np.vstack([FOTO[FOTO[:,0]<fim-.004],[fim,np.interp(fim,FOTO[:,0][3:],FOTO[:,1][3:])]]).copy(); A[A[:,0]>.060,1]-=baixo
  a=reamostra(C,n); b=reamostra(A,n); d=np.zeros((n,3)); d[:,:2]=b-a[:,:2]
  if fim<ate-.01: pass
  de=[a,a*[-1,1,1]]; para=[d,d*[-1,1,1]]
  # onde nada se mexe: clavícula, peito, costas, frente e nuca do pescoço, cabeça
  rng=np.random.default_rng(1)
  for m in ((V[:,1]<1.375)&(np.abs(V[:,0])<.23),(np.abs(V[:,0])<.034)&(V[:,1]<1.56)&(V[:,1]>1.36),(V[:,1]>1.512)&(np.abs(V[:,0])<.09),(V[:,2]>.062)&(V[:,1]>1.36)&(V[:,1]<1.50)&(np.abs(V[:,0])<.14),(np.abs(V[:,0])>ate+.012)&(np.abs(V[:,0])<.30)):
    q=V[m]
    if len(q): q=q[rng.choice(len(q),min(70,len(q)),False)]; de.append(q); para.append(np.zeros_like(q))
  X=np.vstack(de); Y=np.vstack(para); _,k=np.unique(X.round(4),axis=0,return_index=True); rb=RBFInterpolator(X[k]*10,Y[k],kernel='linear',smoothing=.02)
  def move(P):
    w=np.clip((P[:,1]-1.33)/.05,0,1)*np.clip((.215-np.abs(P[:,0]))/.02,0,1)*np.clip((1.56-P[:,1])/.04,0,1); m=w>0; o=np.zeros_like(P); o[m]=rb(P[m]*10)*w[m][:,None]; return o
  return move
# ---- axila e deltoide da malha, em pose T: por distância do meio do corpo (m)
ARCO=np.array([[.150,1.160,0],[.165,1.190,.034],[.178,1.209,.054],[.190,1.2245,.058],[.200,1.2361,.055],[.210,1.2506,.047],[.222,1.2658,.037],[.240,1.2761,.030],[.260,1.2912,.018],[.280,1.3045,.008],[.305,1.3100,.003],[.330,1.3162,0]])
def cava(V):
  """A cava sobe: com o braço no alto, a malha larga descia uns 7 cm e virava asa de morcego."""
  ax=np.abs(V[:,0]); arco,sobe=np.interp(ax,ARCO[:,0],ARCO[:,1]),np.interp(ax,ARCO[:,0],ARCO[:,2],left=0,right=0); d=V[:,1]-arco; X=V.copy(); X[:,1]+=sobe*np.exp(-(d/np.where(d>0,.078,.14))**2); return X
def deltoide(V):
  """O músculo do ombro faz volume: a malha ia reta do pescoço ao cotovelo."""
  ax=np.abs(V[:,0]); q=V[:,1:]-[1.363,.018]; r=np.maximum(np.hypot(*q.T),1e-6); alto=np.clip((q[:,0]/r+.45)/.95,0,1); k=.0085*np.exp(-((ax-.226)/.043)**2)*alto*alto*(3-2*alto); X=V.copy(); X[:,1:]+=q/r[:,None]*k[:,None]; return X
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def cotovelo(V):
  """O lado de fora do cotovelo é quase quadrado, com um osso de cada lado. Na base ele era achatado em diagonal, e dobrado virava um bico no contorno."""
  V=V.copy(); ax=np.abs(V[:,0]); m=(np.abs(ax-.4308)<.10)&(V[:,1]>1.2); y,z=V[m,1]-1.3636,V[m,2]-.0197; r=np.hypot(y,z); lado,fundo=.0455,.0425
  cheio=((np.abs(y)/np.maximum(r,1e-6)/lado)**2.4+(np.abs(z)/np.maximum(r,1e-6)/fundo)**2.4)**(-1/2.4); w=np.exp(-((ax[m]-.4308)/.048)**2)*smooth(.012,-.006,z); k=1+(np.maximum(cheio/np.maximum(r,1e-6),1)-1)*w; V[m,1]=1.3636+y*k; V[m,2]=.0197+z*k; return V
