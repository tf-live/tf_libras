"""Transforma o avatar base numa pessoa: remodela a cabeça pelos traços de uma foto de frente e aplica a foto na pele."""
import json,sys,numpy as np,cv2
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree
from glb import *
from ombros import campo
W,H,VW,CY=870,1380,.23,1.59; PX=VW/W
def world(p): return np.stack([(p[:,0]-W/2)*PX, CY-(p[:,1]-H/2)*PX],1)
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
foto=cv2.imread('foto.png')[:,:,:3]; careca=cv2.imread('base_careca.png')[:,:,:3]
size=np.array([W,H]); LP=np.array(json.load(open('foto.png.json')))[:,:2]*size; LA=np.array(json.load(open('base_careca.png.json')))[:,:2]*size
# ---- semelhança foto -> avatar
a,b=LP[:468],LA[:468]; ca,cb=a.mean(0),b.mean(0); esc=np.sqrt(((b-cb)**2).sum()/((a-ca)**2).sum())
F=lambda p:(p-ca)*esc+cb
inv=lambda p:(p-cb)/esc+ca
print('escala',esc)
# ---- contorno do crânio (raios a partir do centro, acima das orelhas)
def mask(im):
  bg=im[5:60,5:60].reshape(-1,3).mean(0); m=(np.abs(im.astype(float)-bg).max(2)>30).astype('u1')
  return cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((9,9)))
def raio(m,c,ang):
  d=np.array([np.cos(ang),-np.sin(ang)]); last=c
  for r in range(50,900):
    q=c+d*r
    if not(0<=q[0]<W and 0<=q[1]<H) or not m[int(q[1]),int(q[0])]: break
    last=q
  return last
mf,mc=mask(foto),mask(careca); eye=lambda L:(L[468]+L[473])/2
angs=np.radians(np.linspace(14,166,17)); cp=eye(LP)-[0,70]; ck=eye(LA)-[0,70*esc]
sp=np.array([raio(mf,cp,t) for t in angs]); sa=np.array([raio(mc,ck,t) for t in angs])
# ---- orelhas e pescoço, marcados à mão
ep=np.array([[177,960],[177,1040],[703,960],[703,1040]],float)
ea=np.array([[236,1010],[236,1080],[630,1010],[630,1080]],float)
# orelhas: o contorno inteiro, da raiz de cima até a de baixo (com poucos pontos ela ficava pontuda)
def contorno(m,de,ate,n):
  c=max(cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)[0],key=len)[:,0].astype(float); i,k=[np.argmin(np.linalg.norm(c-p_,axis=1)) for p_ in(de,ate)]; N=len(c); fora=np.sign(de[0]-W/2)
  r=[np.array([c[(i+s_*t)%N] for t in range((s_*(k-i))%N+1)]) for s_ in(1,-1)]; r=min(r,key=len); d=np.r_[0,np.cumsum(np.linalg.norm(np.diff(r,axis=0),axis=1))]; t=np.linspace(0,d[-1],n); return np.stack([np.interp(t,d,r[:,a_]) for a_ in(0,1)],1)
fino=lambda im:cv2.morphologyEx((np.abs(im.astype(float)-im[5:60,5:60].reshape(-1,3).mean(0)).max(2)>30).astype('u1'),cv2.MORPH_CLOSE,np.ones((5,5)))
of_,ob_=fino(foto),fino(careca); O=[(contorno(of_,(97,497),(130,760),13),contorno(ob_,(165,637),(190,825),13)),(contorno(of_,(764,492),(738,755),13),contorno(ob_,(705,637),(680,825),13))]
ep=np.vstack([ep]+[a_ for a_,_ in O]); ea=np.vstack([ea]+[b_ for _,b_ in O])
oval=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
use=[i for i in range(468)]
S=np.vstack([LA[use],sa,ea]); D=np.vstack([F(LP[use]),F(sp),F(ep)])
# abaixo da gola nada se mexe
fix=np.array([[x,y] for x in np.linspace(-100,970,8) for y in (1300,1500)],float); S=np.vstack([S,fix]);D=np.vstack([D,fix])
rbf=RBFInterpolator(S/1000,(D-S),kernel='thin_plate_spline',smoothing=2e-4)
g=Glb('base.vrm'); novo={}
def move(v):
  px=np.stack([v[:,0]/PX+W/2,(CY-v[:,1])/PX+H/2],1); w=smooth(1.455,1.52,v[:,1])*(np.abs(v[:,0])<.2)
  d=rbf(px/1000)*w[:,None]; o=v.copy(); o[:,0]+=d[:,0]*PX; o[:,1]-=d[:,1]*PX; return o
def put(ai,arr):
  A=g.j['accessors'][ai]; arr=arr.astype('<f4'); assert 'sparse' not in A
  v=g.j['bufferViews'][A['bufferView']]; assert v.get('byteStride',arr.shape[1]*4)==arr.shape[1]*4
  o=v.get('byteOffset',0)+A.get('byteOffset',0); g.b[o:o+arr.nbytes]=arr.tobytes()
  if 'min' in A: A['min']=arr.min(0).tolist();A['max']=arr.max(0).tolist()
def normals(v,f):
  _,ix=np.unique(np.round(v,5),axis=0,return_inverse=True); ix=ix.ravel(); n=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]); N=np.zeros((ix.max()+1,3))
  for k in range(3): np.add.at(N,ix[f[:,k]],n)
  N=N[ix]; return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)
def cabelo(v):
  """O cabelo tem altura: a borda dele é desenhada em fios e some uns milímetros para dentro, e a cabeça saía baixa, com um degrau na têmpora."""
  y=v[:,1]; k=(.0035*smooth(1.648,1.668,y)+.0062*smooth(1.665,1.703,y))*(np.abs(v[:,0])<.10); d=v-[0,1.60,.02]; return v+d/np.linalg.norm(d,axis=1,keepdims=True)*k[:,None]
def orelha(v):
  """Lóbulo e alto da orelha redondos, vistos de frente: ela começava e terminava em corte reto."""
  v=v.copy(); y,ax=v[:,1],np.abs(v[:,0]); raiz=.0635; m=(ax>raiz)&(y>1.5455)&(y<1.6125)&(v[:,2]<.060)&(v[:,2]>-.012); ys=np.arange(1.545,1.614,.003)
  for sg in(1,-1):
    q=m&(v[:,0]*sg>0); fora=ax[q]-raiz; tem=np.array([fora[np.abs(y[q]-c)<.0024].max(initial=.001) for c in ys]); t=np.clip((1.576-ys)/.029,0,1); u=np.clip((ys-1.587)/.0245,0,1)
    quer=tem.max()*np.minimum((1-t**1.6)**(1/1.6),(1-u**1.8)**(1/1.8)); v[q,0]=sg*(raiz+fora*np.interp(y[q],ys,np.minimum(1,np.maximum(quer,.001)/tem)))
  return v
data={}
for m in range(7):
  p=g.prim(m); v0=g.acc(p['attributes']['POSITION']); v=move(v0); f=g.acc(p['indices']).reshape(-1,3).astype(int)
  if m==0: v=orelha(cabelo(v.astype(float))); v=v+campo(v,baixo=.004,ate=.13)(v)
  data[m]=(p,v0,v,f)
  put(p['attributes']['POSITION'],v); n0=g.acc(p['attributes']['NORMAL'])
  if m==0:
    n=normals(v,f); w=np.maximum(smooth(1.455,1.52,v0[:,1]),smooth(1.34,1.37,v0[:,1])*smooth(.128,.110,np.abs(v0[:,0])))[:,None]; n=n0*(1-w)+n*w; n/=np.linalg.norm(n,axis=1,keepdims=True); put(p['attributes']['NORMAL'],n); data['n']=n
# ---- rasteriza a pele no espaço da textura e no de frente (profundidade)
def raster(size,tri2,attrs):
  hh,ww=size; out=np.zeros((hh,ww,attrs.shape[2]),'f4'); hit=np.zeros((hh,ww),bool); zb=np.full((hh,ww),-1e9,'f4')
  for t,A in zip(tri2,attrs):
    x0,y0=np.floor(t.min(0)-1).astype(int);x1,y1=np.ceil(t.max(0)+1).astype(int);x0=max(x0,0);y0=max(y0,0);x1=min(x1,ww-1);y1=min(y1,hh-1)
    if x1<x0 or y1<y0: continue
    X,Y=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5); (ax,ay),(bx,by),(cx,cy)=t; d=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
    if abs(d)<1e-9: continue
    l0=((by-cy)*(X-cx)+(cx-bx)*(Y-cy))/d; l1=((cy-ay)*(X-cx)+(ax-cx)*(Y-cy))/d; l2=1-l0-l1; e=raster.eps; k=(l0>=-e)&(l1>=-e)&(l2>=-e)
    val=l0[...,None]*A[0]+l1[...,None]*A[1]+l2[...,None]*A[2]; z=val[...,2]; sub=slice(y0,y1+1),slice(x0,x1+1); k&=z>zb[sub]
    out[sub][k]=val[k]; zb[sub][k]=z[k]; hit[sub]|=k
  return out,hit,zb
T=4096; p,v0,v,f=data[0]; n=data['n']; uv=g.acc(p['attributes']['TEXCOORD_0']); head=(v[f][:,:,1].min(1)>1.33)&(np.abs(v[f][:,:,0]).max(1)<.17); fh=f[head]
raster.eps=.02
AT=np.concatenate([v,n],1).astype('f4'); tex,hit,_=raster((T,T),uv[fh]*T,AT[fh])
pf=np.stack([v[:,0]/PX+W/2,(CY-v[:,1])/PX+H/2],1); raster.eps=0
_,_,zb=raster((H,W),pf[fh],AT[fh])
np.savez('bake.npz',tex=tex,hit=hit,zb=zb); np.save('params.npy',np.array([esc,*ca,*cb])); json.dump({'pele':v.tolist()},open('/dev/null','w'))
import pickle; pickle.dump((g.j,bytes(g.b),LP,LA),open('estado.pkl','wb')); print(hit.mean(),(zb>-1e8).mean())
