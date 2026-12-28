"""Anatomia: mãos fotográficas, pele e tecido com relevo, malha lisa (Loop) e dobras macias."""
import json,sys,os,numpy as np,cv2,scipy.sparse as sp,struct
from scipy.interpolate import RBFInterpolator
from glb import *
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
NEUTRA=-.28; LEVE='leve' in sys.argv   # leve: mesma pessoa com a malha original, para computador sem placa de vídeo
g=Glb('novo.vrm'); j=g.j; rng=np.random.default_rng(3); T=4096
sk=j['skins'][0]; names=[j['nodes'][i]['name'] for i in sk['joints']]
ib=g.acc(sk['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1); J={n:np.linalg.inv(ib[k])[:3,3] for k,n in enumerate(names)}
p=g.prim(0); at=p['attributes']; V=g.acc(at['POSITION']).astype(float); N=g.acc(at['NORMAL']).astype(float); UV=g.acc(at['TEXCOORD_0']); F=g.acc(p['indices']).reshape(-1,3).astype(int)
JO=g.acc(at['JOINTS_0']); WE=g.acc(at['WEIGHTS_0'])
pele=cv2.imread('pele.jpg'); foto=cv2.imread('maos.jpg'); print(foto.shape); assert foto.shape[1]==2048
# ================= mãos
dorso={'w':[(565,965)],1:[(440,830),(250,690),(180,607),(82,505)],2:[(440,545),(398,335),(385,205),(372,90)],3:[(568,560),(565,308),(568,150),(570,28)],4:[(672,570),(707,362),(730,218),(738,95)],5:[(768,628),(828,465),(860,372),(885,268)]}
palma={'w':[(1485,970)],1:[(1600,835),(1760,690),(1845,600),(1995,535)],2:[(1640,545),(1660,325),(1685,220),(1698,97)],3:[(1498,555),(1500,290),(1505,155),(1505,22)],4:[(1372,570),(1362,335),(1345,215),(1332,80)],5:[(1275,640),(1240,460),(1205,370),(1175,252)]}
meia={1:[75,52,46,36],2:[58,50,44,36],3:[56,50,42,38],4:[54,46,40,36],5:[50,42,36,30]}
R=V[:,0]<-.675; dom=np.array([names[a[np.argmax(w)]] for a,w in zip(JO,WE)])

bone=lambda n:J[n+'.R'][[0,2]]
def dedo(f):
  ch=np.array([bone(f'finger{f}-{k}') for k in(1,2,3)]); m=np.array([d.startswith(f'finger{f}-') and d.endswith('.R') for d in dom]); P=V[m][:,[0,2]]
  d=ch[2]-ch[1]; d/=np.linalg.norm(d); tip=((P-ch[0])@d).max(); pe=np.array([-d[1],d[0]]); t=np.append((ch-ch[0])@d,tip); s_=(P-ch[0])@pe; tt=(P-ch[0])@d
  if f==1: t[0]=0
  gr=np.linspace(0,tip,40); lo,hi=[],[]
  for x in gr:
    q_=s_[np.abs(tt-x)<.0045]; 
    if len(q_)<3: q_=s_[np.argsort(np.abs(tt-x))[:4]]
    lo.append(q_.min());hi.append(q_.max())
  return dict(o=ch[0],d=d,pe=pe,t=t,gr=gr,lo=np.array(lo),hi=np.array(hi))
DE={f:dedo(f) for f in range(1,6)}
def mapa(tab,sinal,Q,dono):
  # palma e dorso: pontos soltos; dedos: ao longo do próprio osso
  A=[bone('wrist')];B=[tab['w'][0]]
  zs=V[R&(np.abs(V[:,0]+.69)<.012)][:,2]
  for z,dx in((zs.max()-.003,-105*sinal),(zs.min()+.003,105*sinal)): A.append([-.69,z]);B.append([tab['w'][0][0]+dx,tab['w'][0][1]])
  zs=V[R&(np.abs(V[:,0]+.745)<.008)][:,2]; A.append([-.745,zs.min()+.003]);B.append((748,740) if sinal>0 else (1312,790))
  for f in range(1,6):
    c=DE[f]
    for k in((0,1) if f==1 else (0,)): A.append(c['o']+c['d']*c['t'][k]);B.append(tab[f][k])
    if f!=1:  # meio da falange, onde o dedo se separa
      a=.45; A.append(c['o']+c['d']*c['t'][1]*a);B.append(np.array(tab[f][0])*(1-a)+np.array(tab[f][1])*a)
  A=np.array(A,float);B=np.array(B,float); rb=RBFInterpolator(A*1000,B,kernel='linear')
  U=np.concatenate([rb(Q[i:i+200000]*1000) for i in range(0,len(Q),200000)])
  for f in range(1,6):
    m_=dono==f; c=DE[f]; q_=Q[m_]-c['o']; t=q_@c['d']; s_=q_@c['pe']; tab_=np.array(tab[f],float); ct=c['t'].copy()
    X=np.interp(t,ct,tab_[:,0]);Y=np.interp(t,ct,tab_[:,1]); tm=np.clip(t,0,ct[3])
    e_=(ct[3]-ct[0])*.10; dx=np.interp(tm+e_,ct,tab_[:,0])-np.interp(tm-e_,ct,tab_[:,0]);dy=np.interp(tm+e_,ct,tab_[:,1])-np.interp(tm-e_,ct,tab_[:,1]); n_=np.hypot(dx,dy);dx/=n_;dy/=n_
    lo=np.interp(tm,c['gr'],c['lo']);hi=np.interp(tm,c['gr'],c['hi']); sn=np.clip((2*s_-lo-hi)/np.maximum(hi-lo,1e-5),-1,1); hw=np.interp(tm,ct,meia[f])*(.60 if f==1 else .84)
    sg=lado_de[(sinal)]
    u=np.stack([X-dy*sn*hw*sg,Y+dx*sn*hw*sg],1); a0,a1=(.35,.95) if f==1 else (.38,.72); w_=smooth(a0,a1,t/ct[1])[:,None]; U[m_]=U[m_]*(1-w_)+u*w_
  return U
# +z (lado do polegar) fica à esquerda no dorso e à direita na palma
sg0=np.sign(DE[3]['pe'][1]); lado_de={1:0,-1:0}
for sn_ in(1,-1): lado_de[sn_]=sg0*(-1 if sn_>0 else 1)*(-1)*(-1)  # dedo para cima: dx=0, dy=-1 -> +X = +sn*hw*sg
bg=np.median(foto[5:40,5:200].reshape(-1,3),0); m=(np.abs(foto.astype(float)-bg).max(2)>34).astype('u1'); m&=(cv2.cvtColor(foto,cv2.COLOR_BGR2LAB)[...,2]>139).astype('u1'); m=cv2.morphologyEx(m,cv2.MORPH_OPEN,np.ones((5,5))); ok=cv2.erode(cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((15,15))),np.ones((15,15)))
def estica(im,ok):
  _,lab=cv2.distanceTransformWithLabels((1-ok).astype('u1'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL); ys,xs=np.nonzero(ok); mm=np.zeros(lab.max()+1,int); mm[lab[ys,xs]]=np.arange(len(ys)); k=mm[lab]; return im[ys[k],xs[k]]
ch=estica(foto,ok); lab=cv2.cvtColor(ch,cv2.COLOR_BGR2LAB).astype('f4'); pl=cv2.cvtColor(pele,cv2.COLOR_BGR2LAB).astype('f4')
rosto=np.median(pl[int(.44*T):int(.47*T),int(.79*T):int(.82*T)].reshape(-1,3),0); 
md=lab[650:900,450:700].reshape(-1,3).mean(0); mp_=lab[650:900,1320:1600].reshape(-1,3).mean(0); print('rosto',rosto,'dorso',md,'palma',mp_)
alvo=np.array([150,146,153.]); ld=lab.copy(); ld[:,:1024]+=(alvo-md)*[.75,.6,.85]; ld[:,1024:]+=(np.array([174,142.5,149.])-mp_)*[.8,.9,.9]
liso=np.stack([cv2.bilateralFilter(ld[...,c].astype('f4'),0,22 if c==0 else 14,11) for c in range(3)],2); ld=ld*.52+liso*.48
# unha e ponta de dedo: rosado sim, neon não; e mancha escura larga sai (dobra fina fica)
for x0,x1 in((0,1024),(1024,2048)):
  p_=ld[:,x0:x1]; ma,mb=np.median(p_[600:900,300:700,1]),np.median(p_[600:900,300:700,2]); p_[...,1]=np.where(p_[...,1]>ma+3,ma+3+(p_[...,1]-ma-3)*.35,p_[...,1]); p_[...,2]=np.where(p_[...,2]<mb-6,mb-6+(p_[...,2]-mb+6)*.4,p_[...,2])
  larga=cv2.GaussianBlur(p_[...,0],(0,0),38); media=cv2.GaussianBlur(p_[...,0],(0,0),7); falta=np.maximum(0,larga-9-media); p_[...,0]+=cv2.GaussianBlur(falta,(0,0),4)*.85; topo=np.median(p_[600:900,300:700,0])+26; p_[...,0]=np.where(p_[...,0]>topo,topo+(p_[...,0]-topo)*.45,p_[...,0])
fo=cv2.cvtColor(np.clip(ld,0,255).astype('u1'),cv2.COLOR_LAB2BGR)
def raster(tris,attrs):
  out=np.zeros((T,T,attrs.shape[2]),'f4'); hit=np.zeros((T,T),bool)
  for t,A in zip(tris,attrs):
    x0,y0=np.maximum(np.floor(t.min(0)-1).astype(int),0);x1,y1=np.minimum(np.ceil(t.max(0)+1).astype(int),T-1)
    X,Y=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5);(ax,ay),(bx,by),(cx,cy)=t;d=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
    if abs(d)<1e-9: continue
    l0=((by-cy)*(X-cx)+(cx-bx)*(Y-cy))/d;l1=((cy-ay)*(X-cx)+(ax-cx)*(Y-cy))/d;l2=1-l0-l1;k=(l0>=-.03)&(l1>=-.03)&(l2>=-.03);s=slice(y0,y1+1),slice(x0,x1+1)
    out[s][k]=(l0[...,None]*A[0]+l1[...,None]*A[1]+l2[...,None]*A[2])[k];hit[s]|=k
  return out,hit
mao=np.abs(V[F][:,:,0]).min(1)>.60; at6=np.concatenate([V,N],1).astype('f4'); tx,hit=raster(UV[F[mao]]*T,at6[F[mao]])
yx=np.argwhere(hit); P=tx[hit]; q=np.stack([-np.abs(P[:,0]),P[:,2]],1)
from scipy.spatial import cKDTree
RM=V[:,0]<-.69; num=np.array([int(d_[6]) if d_.startswith('finger') else 0 for d_ in dom]); tr=cKDTree(V[RM]); dono=num[RM][tr.query(np.stack([-np.abs(P[:,0]),P[:,1],P[:,2]],1))[1]]
def bil(im,u):
  x=np.clip(u[:,0],0,im.shape[1]-1.01);y=np.clip(u[:,1],0,im.shape[0]-1.01);x0=x.astype(int);y0=y.astype(int);a=(x-x0)[:,None];b=(y-y0)[:,None]; I=im.astype('f4')
  return (I[y0,x0]*(1-a)+I[y0,x0+1]*a)*(1-b)+(I[y0+1,x0]*(1-a)+I[y0+1,x0+1]*a)*b
cd,cp=bil(fo,mapa(dorso,1,q,dono)),bil(fo,mapa(palma,-1,q,dono)); w=smooth(-.45,.25,P[:,4])[:,None]; col=cd*w+cp*(1-w)
fade=smooth(.655,.69,np.abs(P[:,0]))[:,None]; pele2=pele.astype('f4'); pele2[yx[:,0],yx[:,1]]=col*fade+pele2[yx[:,0],yx[:,1]]*(1-fade)
ilhas=np.zeros((T,T),'u1'); cv2.fillPoly(ilhas,[t for t in np.round(UV[F]*T).astype(np.int32)],1); hit&=ilhas>0
nh=(~hit)&(cv2.dilate(hit.astype('u1'),np.ones((97,97)))>0)&(ilhas==0); e=estica(np.clip(pele2,0,255).astype('u1'),hit.astype('u1')); pele2[nh]=e[nh]
pele2=np.clip(pele2,0,255).astype('u1')
# ================= pescoço e braços: tom do rosto já vem do passo anterior
cv2.imwrite('pele2.jpg',pele2,[cv2.IMWRITE_JPEG_QUALITY,90])
def normal(h,forca):
  h=np.asarray(h,'f4')
  gx=cv2.Sobel(h,cv2.CV_32F,1,0,ksize=3)*forca/8;gy=cv2.Sobel(h,cv2.CV_32F,0,1,ksize=3)*forca/8;n=np.stack([-gx,gy,np.ones_like(h)],2);n/=np.linalg.norm(n,axis=2,keepdims=True); return ((n[...,::-1]*.5+.5)*255).astype('u1')
S=2048; l=cv2.cvtColor(cv2.resize(pele2,(S,S),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY).astype('f4'); hp=cv2.GaussianBlur(l,(0,0),.7)-cv2.GaussianBlur(l,(0,0),7); hp=np.clip(hp,-14,14)
fm=np.full((S,S),.05,'f4'); fm[cv2.resize(hit.astype('u1'),(S,S),interpolation=cv2.INTER_NEAREST)>0]=.075; fm=cv2.GaussianBlur(fm,(0,0),6)
# perto da borda da ilha o relevo some: era ali que apareciam faíscas de brilho
dentro=cv2.resize(ilhas,(S,S),interpolation=cv2.INTER_AREA); fm*=smooth(1.5,9,cv2.distanceTransform((dentro>0).astype('u1'),cv2.DIST_L2,5)); 
cv2.imwrite('pele_n.jpg',normal(hp,fm*8/8),[cv2.IMWRITE_JPEG_QUALITY,93])
# ================= tecido: dobras do original viram relevo
c0=cv2.cvtColor(cv2.imread('7.jpeg'),cv2.COLOR_BGR2GRAY).astype('f4'); c0=cv2.resize(c0,(S,S),interpolation=cv2.INTER_CUBIC); base=cv2.GaussianBlur(c0,(0,0),70); dob=cv2.GaussianBlur(c0,(0,0),2.5)-base; dob=np.clip(dob,-26,18)
yy,xx=np.mgrid[0:S,0:S]; malha=(np.sin(xx*2*np.pi/4)*np.sin(yy*2*np.pi/4))*.9+cv2.GaussianBlur(rng.normal(0,1,(S,S)).astype('f4'),(0,0),1)*1.2
gx0,gx1,gy0,gy1=[int(round(v_*S)) for v_ in(.712,.790,.520,.712)]; dob[gy0:gy1,gx0:gx1]=0
from gola import COSTURA
for v_ in COSTURA: xc=int(round(v_*S)); dob[gy0:gy1,xc-1:xc+2]-=np.array([5,10,5],'f4')
# a camisa ganha as dobras da foto do tecido com mais força que a calça
camisa_uv=((xx<.355*S)|(xx>.712*S)).astype('f4'); forte=1+.75*cv2.GaussianBlur(camisa_uv,(0,0),4); dobra_geo=cv2.GaussianBlur(np.clip(dob,-20,20),(0,0),5)
cv2.imwrite('roupa_n.jpg',normal(dob*.8*forte+malha*.30,.34),[cv2.IMWRITE_JPEG_QUALITY,92])
cor=np.clip(206+dob*1.5*(1+(forte-1)*.8)+cv2.GaussianBlur(rng.normal(0,1,(S,S)).astype('f4'),(0,0),1)*4,90,252); cv2.imwrite('roupa2.jpg',np.stack([cor]*3,2).astype('u1'),[cv2.IMWRITE_JPEG_QUALITY,88])
# ================= malha lisa
def loop(V,F,extra,uv,taubin=0,mask=None,diff=0,WD=None,reto=None,sempre=False):
  key=np.round(V,5); _,first,ix=np.unique(key,axis=0,return_index=True,return_inverse=True); ix=ix.ravel(); n=len(first); f=ix[F]
  good=(f[:,0]!=f[:,1])&(f[:,1]!=f[:,2])&(f[:,0]!=f[:,2]); F=F[good];f=f[good]
  E=np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1); ue,ei,cnt=np.unique(E,axis=0,return_inverse=True,return_counts=True); ei=ei.ravel()
  opp=np.concatenate([f[:,2],f[:,0],f[:,1]])
  Adj=sp.coo_matrix((np.ones(2*len(ue)),(np.r_[ue[:,0],ue[:,1]],np.r_[ue[:,1],ue[:,0]])),(n,n)).tocsr()
  be=ue[cnt==1]; bv=np.zeros(n,bool); bv[be.ravel()]=1
  X=[a[first] for a in extra]; pos=V[first].copy(); L=sp.diags(1/np.maximum(np.asarray(Adj.sum(1)).ravel(),1))@Adj
  mk=(np.ones(n) if mask is None else mask[first].astype(float)); mk=mk*(~bv)
  for _ in range(taubin):
    for lam in(.5,-.53): pos+=lam*mk[:,None]*(L@pos-pos)
  if WD is not None:
    W=WD[first]
    for _ in range(diff): W=W+.5*mk[:,None]*(L@W-W)
  else: W=None
  if LEVE and not sempre:
    nn=np.cross(pos[f[:,1]]-pos[f[:,0]],pos[f[:,2]]-pos[f[:,0]]); NN=np.zeros_like(pos)
    for k in range(3): np.add.at(NN,f[:,k],nn)
    NN/=np.maximum(np.linalg.norm(NN,axis=1,keepdims=True),1e-12); used=np.unique(F); re=np.full(len(V),-1); re[used]=np.arange(len(used)); q_=ix[used]
    return pos[q_],NN[q_],uv[used],re[F],[a[q_] for a in X],(W[q_] if W is not None else None)
  val=np.asarray(Adj.sum(1)).ravel(); beta=np.where(val==3,3/16,3/(8*np.maximum(val,1)))
  Vv=sp.diags(1-val*beta)+sp.diags(beta)@Adj
  Bd=sp.coo_matrix((np.ones(2*len(be)),(np.r_[be[:,0],be[:,1]],np.r_[be[:,1],be[:,0]])),(n,n)).tocsr(); bval=np.asarray(Bd.sum(1)).ravel()
  Vb=sp.diags(np.where(bval==2,.75,1.))+sp.diags(np.where(bval==2,.125,0.))@Bd
  SV=sp.diags((~bv).astype(float))@Vv+sp.diags(bv.astype(float))@Vb
  m=len(ue); inte=cnt==2; r=np.arange(m)
  SE=sp.coo_matrix((np.r_[np.where(inte,3/8,.5),np.where(inte,3/8,.5)],(np.r_[r,r],np.r_[ue[:,0],ue[:,1]])),(m,n)).tocsr()
  so=inte[ei]; SE=SE+sp.coo_matrix((np.full(so.sum(),1/8),(ei[so],opp[so])),(m,n)).tocsr()
  M=sp.vstack([SV,SE]).tocsr()
  if reto is not None:
    c_=reto[first]; L0=sp.vstack([sp.identity(n),sp.coo_matrix((np.full(2*m,.5),(np.r_[r,r],np.r_[ue[:,0],ue[:,1]])),(m,n))]).tocsr(); g_=L0@c_
    M=(sp.diags(1-g_)@M+sp.diags(g_)@L0).tocsr()
  P2=M@pos; X2=[(M@a.reshape(n,-1)).reshape(-1,*a.shape[1:]) for a in X]; W2=M@W if W is not None else None
  # cantos com uv próprio
  nt=len(F); mid=ei.reshape(3,nt).T+n; oE=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1); uoe,oi=np.unique(oE,axis=0,return_inverse=True); oi=oi.ravel().reshape(3,nt).T; nv=len(V)
  src=np.zeros(nv+len(uoe),int); src[:nv]=ix; src[nv+oi.ravel()]=mid.ravel(); UV2=np.vstack([uv,(uv[uoe[:,0]]+uv[uoe[:,1]])/2])
  a,b,c=F.T; x,y,z=(oi+nv).T; F2=np.concatenate([np.stack(t,1) for t in((a,x,z),(x,b,y),(z,y,c),(x,y,z))])
  fw=src[F2]; nn=np.cross(P2[fw[:,1]]-P2[fw[:,0]],P2[fw[:,2]]-P2[fw[:,0]]); NN=np.zeros_like(P2)
  for k in range(3): np.add.at(NN,fw[:,k],nn)
  NN/=np.maximum(np.linalg.norm(NN,axis=1,keepdims=True),1e-12)
  used=np.unique(F2); re=np.full(len(src),-1); re[used]=np.arange(len(used)); s=src[used]
  return P2[s],NN[s],UV2[used],re[F2],[a[s] for a in X2],(W2[s] if W2 is not None else None)
def dens(JO,WE):
  D=np.zeros((len(JO),len(names)))
  for k in range(4): np.add.at(D,(np.arange(len(JO)),JO[:,k]),WE[:,k])
  return D/D.sum(1,keepdims=True)
def top4(D):
  i=np.argsort(-D,1)[:,:4]; w=np.take_along_axis(D,i,1); w/=w.sum(1,keepdims=True); return i.astype('<u2' if len(names)>255 else 'u1'),w.astype('<f4')
def novo(arr,tipo,ct,tg=34962):
  while len(g.b)%4:g.b.append(0)
  raw=arr.tobytes(); j['bufferViews'].append({'buffer':0,'byteOffset':len(g.b),'byteLength':len(raw),'target':tg}); g.b.extend(raw); A={'bufferView':len(j['bufferViews'])-1,'componentType':ct,'count':len(arr),'type':tipo}
  if tipo=='VEC3':A['min']=arr.min(0).tolist();A['max']=arr.max(0).tolist()
  j['accessors'].append(A); return len(j['accessors'])-1
def grava(p,P2,N2,U2,F2,D,alvos=None):
  a,w=top4(D); p['attributes']={'POSITION':novo(P2.astype('<f4'),'VEC3',5126),'NORMAL':novo(N2.astype('<f4'),'VEC3',5126),'TEXCOORD_0':novo(U2.astype('<f4'),'VEC2',5126),'JOINTS_0':novo(a,'VEC4',5121),'WEIGHTS_0':novo(w,'VEC4',5126)}
  p['indices']=novo(F2.reshape(-1).astype('<u4'),'SCALAR',5125,34963)
  if alvos is not None: p['targets']=[{'POSITION':novo(t.astype('<f4'),'VEC3',5126)} for t in alvos]
al=[g.acc(t['POSITION']).astype(float) for t in p['targets']]
nomes_m=[m for m in j['meshes'] if any(q_['material']==0 for q_ in m['primitives'])][0]['extras']['targetNames']; sm=nomes_m.index('mouthSmile'); V=V+NEUTRA*al[sm]+NEUTRA*.215*al[nomes_m.index('aa')]
cheia=loop(V,F,[],UV,sempre=True); PS,NS=cheia[0],cheia[1]
ve=(np.abs(V[:,0])>.50)|((V[:,1]>1.335)&(np.abs(V[:,0])<.092)&(V[:,2]>0))|((V[:,1]>1.40)&(np.abs(V[:,0])<.080))|(V[:,1]>1.515); DV=dens(JO,WE); VP=V.copy()
# a pele e a roupa junto do pescoço não seguem o braço: era isso que levantava um calombo no ombro
br=np.array([n_.startswith('upperarm') for n_ in names])
def solta_braco(D,X):
  D=D.copy(); D[:,br]*=smooth(.11,.19,np.abs(X[:,0]))[:,None]; return D/D.sum(1,keepdims=True)
DV=solta_braco(DV,V); F=F[ve[F].all(1)]
P2,N2,U2,F2,X2,D2=loop(V,F,al,UV,WD=DV); print('pele',len(P2)); grava(p,P2,N2,U2,F2,D2,X2)
pr=g.prim(7); a=pr['attributes']; Vc=g.acc(a['POSITION']).astype(float); Fc=g.acc(pr['indices']).reshape(-1,3).astype(int); uc=g.acc(a['TEXCOORD_0']); Dc=dens(g.acc(a['JOINTS_0']),g.acc(a['WEIGHTS_0']))
from gola import achata,nova_gola,ajusta
Vc=ajusta(Vc,Fc,PS,NS)   # manga e lateral mais justas: com o braço aberto a camisa larga virava asa
Vc=achata(Vc,Fc,PS,NS)   # a gola antiga era um calombo costurado na camisa: vira superfície lisa por baixo da nova
# perto do pescoço a camisa segue os mesmos ossos da pele que está embaixo
from scipy.spatial import cKDTree as KD
dd,ii=KD(VP).query(Vc,k=8); w_=1/np.maximum(dd,.004)**2; w_/=w_.sum(1,keepdims=True); Dp=(DV[ii]*w_[...,None]).sum(1); kf=(smooth(1.33,1.38,Vc[:,1])*smooth(.23,.15,np.abs(Vc[:,0])))[:,None]; Dc=solta_braco(Dc*(1-kf)+Dp*kf,Vc)
# a lateral do tronco não segue o braço: ao baixar o braço, ela afundava e fazia um degrau
Dc[:,br]*=(1-(1-smooth(1.15,1.335,Vc[:,1]))*smooth(.245,.205,np.abs(Vc[:,0])))[:,None]; Dc/=Dc.sum(1,keepdims=True)
cam=(Vc[:,1]>1.0)|(np.abs(Vc[:,0])>.2); P2,N2,U2,F2,_,D2=loop(Vc,Fc,[],uc,taubin=10,mask=cam,diff=10,WD=Dc); print('roupa',len(P2))
# as dobras grandes também mudam o contorno da manga e do tronco: até 4 mm
def amassa(P_,N_,U_):
  u_=np.clip((U_*S).astype(int),0,S-1); d_=dobra_geo[u_[:,1],u_[:,0]]*.00030; ax_=np.abs(P_[:,0]); d_=np.where(ax_>.46,np.maximum(d_,0),d_)
  d_*=smooth(.690,.655,ax_)*(1-smooth(1.385,1.41,P_[:,1])*smooth(.20,.15,ax_))*smooth(1.0,1.04,np.where(ax_>.21,9,P_[:,1]))
  _,i_=np.unique(np.round(P_,5),axis=0,return_inverse=True); i_=i_.ravel(); m_=np.bincount(i_,d_)/np.bincount(i_); return P_+N_*m_[i_][:,None]
P2=amassa(P2,N2,U2)
P2,N2,U2,F2,D2=nova_gola(P2,N2,U2,F2,D2,PS,NS,nu=41 if LEVE else 121); cu=U2[F2][:,:,0].mean(1); calca=(cu>.355)&(cu<.712)
# do joelho para baixo nunca aparece na janela
ve=P2[F2][:,:,1].max(1)>.42; F2=F2[ve]; calca=calca[ve]
def parte(fs):
  ids,inv=np.unique(fs,return_inverse=True); return P2[ids],N2[ids],U2[ids],inv.reshape(-1,3),D2[ids]
grava(pr,*parte(F2[~calca])); import copy
j['materials'].append(copy.deepcopy(j['materials'][7])); mt=len(j['materials'])-1; j['materials'][mt]['name']='Trousers'
qt={'material':mt}; grava(qt,*parte(F2[calca])); [m for m in j['meshes'] if any(p_['material']==7 for p_ in m['primitives'])][0]['primitives'].append(qt); print('camisa',(~calca).sum(),'calca',calca.sum())
# ================= materiais
def img(arq,nome,mime='image/jpeg'):
  if LEVE: x_=cv2.imread(arq); cv2.imwrite('leve_'+arq,cv2.resize(x_,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA),[cv2.IMWRITE_JPEG_QUALITY,88]); arq='leve_'+arq
  while len(g.b)%4:g.b.append(0)
  d=open(arq,'rb').read(); j['bufferViews'].append({'buffer':0,'byteOffset':len(g.b),'byteLength':len(d)}); g.b.extend(d); j['images'].append({'name':nome,'mimeType':mime,'bufferView':len(j['bufferViews'])-1}); j['textures'].append({'sampler':0,'source':len(j['images'])-1}); return len(j['textures'])-1
M=j['materials']; M[0]['pbrMetallicRoughness']['baseColorTexture']={'index':img('pele2.jpg','pele2')}; M[0]['normalTexture']={'index':img('pele_n.jpg','pele_n'),'scale':1.0}
M[7]['pbrMetallicRoughness']['baseColorTexture']={'index':img('roupa2.jpg','roupa2')}; M[7]['normalTexture']={'index':img('roupa_n.jpg','roupa_n'),'scale':1.0}
def cor_de(hexa): # cor vista -> fator, descontando o tecido claro
  c=np.array([int(hexa[i:i+2],16)/255 for i in(1,3,5)]); return [round(float(x),5) for x in np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)/.61]+[1]
M[7]['doubleSided']=True   # por dentro do punho aparece pano, e não o fundo
M[7]['pbrMetallicRoughness'].update(roughnessFactor=.95,baseColorFactor=cor_de('#2b2a2c')); M[7]['normalTexture']['scale']=.9
M[7]['extensions']={'KHR_materials_sheen':{'sheenColorFactor':[.055,.055,.06],'sheenRoughnessFactor':.55}}; j['extensionsUsed']=sorted(set(j['extensionsUsed'])|{'KHR_materials_sheen'})
M[mt]['pbrMetallicRoughness']={**json.loads(json.dumps(M[7]['pbrMetallicRoughness'])),'baseColorFactor':cor_de('#1d1d20'),'roughnessFactor':1.0}; M[mt]['normalTexture']={'index':M[7]['normalTexture']['index'],'scale':.28}; M[mt].pop('extensions',None)
# sapato não aparece; no modo leve as texturas encolhem
for m in j['meshes']: m['primitives']=[q_ for q_ in m['primitives'] if j['materials'][q_['material']]['name']!='Shoes']
# ================= compacta e grava
ti={}
for m_ in M:
  for box in(m_,m_['pbrMetallicRoughness']):
    for k,t in box.items():
      if isinstance(t,dict) and 'index' in t: ti.setdefault(t['index'],[]).append(t)
usa_t=sorted(ti); novas=[j['textures'][k] for k in usa_t]; usa_i=sorted({t['source'] for t in novas}); mi={k:i for i,k in enumerate(usa_i)}
for i,k in enumerate(usa_t):
  for t in ti[k]: t['index']=i
j['textures']=[{**t,'source':mi[t['source']]} for t in novas]; j['images']=[j['images'][k] for k in usa_i]
ua=set()
for m_ in j['meshes']:
  for q_ in m_['primitives']: ua|=set(q_['attributes'].values())|{q_['indices']}|{t for tt in q_.get('targets',[]) for t in tt.values()}
ua|={sk['inverseBindMatrices']}; ma={k:i for i,k in enumerate(sorted(ua))}
for m_ in j['meshes']:
  for q_ in m_['primitives']:
    q_['attributes']={k:ma[v] for k,v in q_['attributes'].items()}; q_['indices']=ma[q_['indices']]
    if 'targets' in q_: q_['targets']=[{k:ma[v] for k,v in t.items() if k=='POSITION'} for t in q_['targets']]
ua=set()
AC=[j['accessors'][k] for k in sorted(ma)]; j['accessors']=AC
for s_ in j['skins']: s_['inverseBindMatrices']=ma[s_['inverseBindMatrices']]
viv=set()
for a_ in AC:
  if 'bufferView' in a_: viv.add(a_['bufferView'])
  if 'sparse' in a_: viv|={a_['sparse']['indices']['bufferView'],a_['sparse']['values']['bufferView']}
viv|={i['bufferView'] for i in j['images']}
nb=bytearray();mb={};nv=[]
for i,bv in enumerate(j['bufferViews']):
  if i not in viv: continue
  while len(nb)%4: nb.append(0)
  o=bv.get('byteOffset',0);mb[i]=len(nv);nv.append({**bv,'byteOffset':len(nb)});nb.extend(g.b[o:o+bv['byteLength']])
for a_ in AC:
  if 'bufferView' in a_: a_['bufferView']=mb[a_['bufferView']]
  if 'sparse' in a_:
    for q_ in('indices','values'): a_['sparse'][q_]['bufferView']=mb[a_['sparse'][q_]['bufferView']]
for i in j['images']: i['bufferView']=mb[i['bufferView']]
j['bufferViews']=nv
while len(nb)%4: nb.append(0)
j['buffers'][0]['byteLength']=len(nb); Jj=json.dumps(j,separators=(',',':'),ensure_ascii=False).encode(); Jj+=b' '*(-len(Jj)%4)
open('corpo-leve.vrm' if LEVE else 'corpo.vrm','wb').write(b'glTF'+struct.pack('<II',2,28+len(Jj)+len(nb))+struct.pack('<I',len(Jj))+b'JSON'+Jj+struct.pack('<I',len(nb))+b'BIN\0'+nb); print('MB',len(nb)/1e6)
