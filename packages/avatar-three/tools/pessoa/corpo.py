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
    lo=np.interp(tm,c['gr'],c['lo']);hi=np.interp(tm,c['gr'],c['hi']); sr=(2*s_-lo-hi)/np.maximum(hi-lo,1e-5); sn=np.clip(sr,-1,1); hw=np.interp(tm,ct,meia[f])*(.60 if f==1 else .84)
    sg=lado_de[(sinal)]
    u=np.stack([X-dy*sn*hw*sg,Y+dx*sn*hw*sg],1); a0,a1=(.35,.95) if f==1 else (.38,.72); w_=(smooth(a0,a1,t/ct[1])*(1-smooth(1.0,1.35,np.abs(sr))))[:,None]; U[m_]=U[m_]*(1-w_)+u*w_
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
# na foto a dobra do polegar aparece de lado, funda e escura; esticada em volta do dedo ela virava um anel
def rasa(L_,x,y,r):
  y0,y1,x0,x1=y-2*r,y+2*r,max(x-2*r,0),x+2*r; q_=L_[y0:y1,x0:x1]; f_=cv2.morphologyEx(q_.astype('f4'),cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(27,27))); f_=cv2.GaussianBlur(f_,(0,0),4); Y,X=np.mgrid[y0:y1,x0:x1]; k_=.8*np.exp(-((X-x)**2+(Y-y)**2)/(2*(r*.6)**2)); L_[y0:y1,x0:x1]=q_+np.maximum(f_-q_,0)*k_
for x_,y_,r_ in((172,612,80),(1848,602,80),(828,465,34)): rasa(ld[...,0],x_,y_,r_)
fo=cv2.cvtColor(np.clip(ld,0,255).astype('u1'),cv2.COLOR_LAB2BGR)
def raster(tris,attrs,T=T):
  out=np.zeros((T,T,attrs.shape[2]),'f4'); hit=np.zeros((T,T),bool)
  for t,A in zip(tris,attrs):
    x0,y0=np.maximum(np.floor(t.min(0)-1).astype(int),0);x1,y1=np.minimum(np.ceil(t.max(0)+1).astype(int),T-1)
    X,Y=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5);(ax,ay),(bx,by),(cx,cy)=t;d=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
    if abs(d)<1e-9: continue
    l0=((by-cy)*(X-cx)+(cx-bx)*(Y-cy))/d;l1=((cy-ay)*(X-cx)+(ax-cx)*(Y-cy))/d;l2=1-l0-l1;k=(l0>=-.03)&(l1>=-.03)&(l2>=-.03);s=slice(y0,y1+1),slice(x0,x1+1)
    out[s][k]=(l0[...,None]*A[0]+l1[...,None]*A[1]+l2[...,None]*A[2])[k];hit[s]|=k
  return out,hit
mao=np.abs(V[F][:,:,0]).min(1)>.60; 
# entre os dedos a normal muda a cada ponto, e a palma clara aparecia em farrapos no dorso: a divisa usa a normal alisada
_,s1,s2=np.unique(np.round(V,5),axis=0,return_index=True,return_inverse=True); s2=s2.ravel(); e_=s2[np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]])]; e_=np.concatenate([e_,e_[:,::-1]]); viz=sp.coo_matrix((np.ones(len(e_)),(e_[:,0],e_[:,1])),(len(s1),len(s1))).tocsr(); viz=sp.diags(1/np.maximum(np.asarray(viz.sum(1)).ravel(),1))@viz; Ns=N[s1].astype(float)
for _ in range(3): Ns=.4*Ns+.6*(viz@Ns)
Ns=(Ns/np.maximum(np.linalg.norm(Ns,axis=1,keepdims=True),1e-9))[s2]; at6=np.concatenate([V,N,Ns[:,1:2]],1).astype('f4'); tx,hit=raster(UV[F[mao]]*T,at6[F[mao]])
yx=np.argwhere(hit); P=tx[hit]; q=np.stack([-np.abs(P[:,0]),P[:,2]],1)
from scipy.spatial import cKDTree
KD=cKDTree
RM=V[:,0]<-.69; num=np.array([int(d_[6]) if d_.startswith('finger') else 0 for d_ in dom]); tr=cKDTree(V[RM]); dono=num[RM][tr.query(np.stack([-np.abs(P[:,0]),P[:,1],P[:,2]],1))[1]]
def bil(im,u):
  x=np.clip(u[:,0],0,im.shape[1]-1.01);y=np.clip(u[:,1],0,im.shape[0]-1.01);x0=x.astype(int);y0=y.astype(int);a=(x-x0)[:,None];b=(y-y0)[:,None]; I=im.astype('f4')
  return (I[y0,x0]*(1-a)+I[y0,x0+1]*a)*(1-b)+(I[y0+1,x0]*(1-a)+I[y0+1,x0+1]*a)*b
cd,cp=bil(fo,mapa(dorso,1,q,dono)),bil(fo,mapa(palma,-1,q,dono)); w=smooth(-.45,.25,P[:,6])[:,None]; col=cd*w+cp*(1-w)
# de lado, a foto da mão é vista de raspão e esticava em riscos: ali vale a cor geral dela, com a pele fina de um pedaço do dorso
fob=cv2.GaussianBlur(fo,(0,0),17); geral=bil(fob,mapa(dorso,1,q,dono))*w+bil(fob,mapa(palma,-1,q,dono))*(1-w); miudo=fo.astype('f4')-cv2.GaussianBlur(fo,(0,0),7).astype('f4'); vai=lambda a,L:np.abs(a%(2*L)-L)
geral+=.8*bil(miudo,np.stack([455+vai(np.abs(P[:,0])*4700,240),655+vai((P[:,1]+.4*P[:,2])*4700,235)],1)); raspa=(.88*smooth(.66,.30,np.abs(P[:,6]))*(dono==0)*smooth(.690,.705,np.abs(P[:,0]))*smooth(.832,.812,np.abs(P[:,0])))[:,None]; col=col*(1-raspa)+geral*raspa; del fob,geral,miudo,raspa
# a unha do polegar não olha para cima como as outras: na foto do dorso ela aparece de lado, e rasgava. A ponta dele usa
# a ponta do indicador da foto, virada para onde a unha do polegar olha no modelo
def ponta_do_polegar(col,cp):
  C_,D_=J['finger1-3.R'],J['finger1-3.R']-J['finger1-2.R']; D_=D_/np.linalg.norm(D_); e1=np.array([D_[0],0,-D_[2]]); cima=np.array([0,1.,0]); largo=.55*e1+.83*cima; largo/=np.linalg.norm(largo); fora=-.83*e1+.55*cima; fora/=np.linalg.norm(fora)
  m_=dono==1; lado_=np.where(P[m_,0]>0,-1.,1.); Pm=P[m_,:3]*np.stack([lado_,np.ones_like(lado_),np.ones_like(lado_)],1); Nm=P[m_,3:6]*np.stack([lado_,np.ones_like(lado_),np.ones_like(lado_)],1); Nm/=np.maximum(np.linalg.norm(Nm,axis=1,keepdims=True),1e-6)
  t=(Pm-C_)@D_*1000; s_=(Pm-C_)@largo*1000-1.1; meia_=np.interp(t,[0,20,24,28,30],[7.2,7.0,6.7,5.2,3.2]); sn=np.clip(s_/meia_,-1.02,1.02)
  y_=np.interp(t,[-9,-1,13.0,27.6,30.2],[238,205,157,92,85]); x_=385+(y_-205)*(13/115); larg=np.interp(y_,[85,95,120,238],[16,29,33,33]); u=np.stack([x_+sn*larg*.994,y_-sn*larg*.112],1); novo_=bil(fo,u)
  vira=smooth(-.05,.42,Nm@fora)*smooth(-5.,10.,t); resto=smooth(-3.,9.,t)   # do outro lado da ponta vale só a foto da palma
  c_=col[m_]*(1-resto)[:,None]+cp[m_]*resto[:,None]; col[m_]=c_*(1-vira)[:,None]+novo_*vira[:,None]; return col
col=ponta_do_polegar(col,cp)
fade=smooth(.655,.69,np.abs(P[:,0]))[:,None]; pele2=pele.astype('f4'); pele2[yx[:,0],yx[:,1]]=col*fade+pele2[yx[:,0],yx[:,1]]*(1-fade)
ilhas=np.zeros((T,T),'u1'); cv2.fillPoly(ilhas,[t for t in np.round(UV[F]*T).astype(np.int32)],1); hit&=ilhas>0
nh=(~hit)&(cv2.dilate(hit.astype('u1'),np.ones((97,97)))>0)&(ilhas==0); e=estica(np.clip(pele2,0,255).astype('u1'),hit.astype('u1')); pele2[nh]=e[nh]
pele2=np.clip(pele2,0,255).astype('u1')
# ================= pescoço e braços: tom do rosto já vem do passo anterior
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
# a camisa ganha as dobras da foto do tecido com mais força que a calça
camisa_uv=((xx<.355*S)|(xx>.712*S)).astype('f4'); forte=1+.75*cv2.GaussianBlur(camisa_uv,(0,0),4); grao=cv2.GaussianBlur(rng.normal(0,1,(S,S)).astype('f4'),(0,0),1)*4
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
DV=dens(JO,WE); cheia=loop(V,F,[],UV,WD=DV,sempre=True); PS,NS,FS=cheia[0],cheia[1],cheia[3]
from camiseta import solda,frente_lisa,veste,barra,punho,malha_da_gola,antebraco,GOLA,COSTURA_S,U0,U1,V0,V1,beirada,rumo,fora_da_beirada,Pele
q_L,n_L=Pele(PS,NS).encosta(beirada(PS,FS,160)[1]); o_L=rumo(q_L,n_L)
# debaixo da roupa não há pele: só um dedo para dentro da gola
F_t=F.copy(); ve=(np.abs(V[:,0])>.50)|((V[:,1]>1.385)&(np.abs(V[:,0])<.105)&(fora_da_beirada(V,q_L,o_L)<.014))|(V[:,1]>1.515); DV=dens(JO,WE); VP=V.copy()
# a pele e a roupa junto do pescoço não seguem o braço: era isso que levantava um calombo no ombro
br=np.array([n_.startswith('upperarm') for n_ in names]); ante=np.array([n_.startswith('lowerarm') for n_ in names]); mao_=np.array([n_.startswith(('wrist','metacarpal','finger')) for n_ in names]); osso=lambda n_:np.eye(len(names))[names.index(n_)]
def solta_braco(D,X):
  D=D.copy(); D[:,br]*=smooth(.11,.19,np.abs(X[:,0]))[:,None]; return D/D.sum(1,keepdims=True)
def junta(D,X,m,g1,g2,b1,b2,centro,faixa):
  """Troca a passagem de peso entre dois grupos de ossos por uma faixa curta em volta da junta (a mesma de joints.ts)."""
  D=D.copy(); w_=smooth(centro-faixa,centro+faixa,np.abs(X[:,0]))
  for lado_ in('L','R'):
    q_=m&((X[:,0]>0)==(lado_=='L')); a_,b_=D[q_]*g1,D[q_]*g2; sa,sb=a_.sum(1,keepdims=True),b_.sum(1,keepdims=True)
    a_=np.where(sa>1e-3,a_/np.maximum(sa,1e-9),osso(b1+'.'+lado_)); b_=np.where(sb>1e-3,b_/np.maximum(sb,1e-9),osso(b2+'.'+lado_)); D[q_]=a_*(1-w_[q_])[:,None]+b_*w_[q_][:,None]
  return D
COTOVELO,PUNHO=(.4308,.058),(.6841,.030)
DV=solta_braco(DV,V); F=F[ve[F].all(1)]
# na foto o punho tem 68% da largura da palma, e a base da mão afina até ele; na malha ela entrava na manga com a largura toda, feito uma prancha
# por distância do ombro (m): quanto fica do lado do mindinho, do lado do polegar e da espessura
CALCANHAR=np.array([[.675,1,1,1],[.690,1.10,.92,.95],[.700,1.05,.89,.92],[.7075,.92,.81,.885],[.719,.865,.725,.93],[.729,.90,.80,.97],[.738,.96,.91,1],[.750,1,1,1]])
def base_da_mao(V):
  V=V.copy(); ax=np.abs(V[:,0]); m=(ax>.675)&(ax<.750)&(V[:,1]>1.2); mi,po,es=[np.interp(ax[m],CALCANHAR[:,0],CALCANHAR[:,k]) for k in(1,2,3)]; z=V[m,2]-.0195; V[m,2]=.0195+z*np.where(z<0,mi,po); V[m,1]=1.3590+(V[m,1]-1.3590)*es
  # a borda do mindinho é redonda, e não uma parede
  m=(ax>.735)&(ax<.840)&(V[:,1]>1.2)&(V[:,2]<-.008); h=np.interp(ax[m],[.735,.775,.805,.840],[.0185,.0160,.0122,.0110]); u=np.clip(np.abs(V[m,1]-np.interp(ax[m],[.735,.775,.805,.840],[1.3585,1.3555,1.3550,1.3550]))/h,0,1.2); V[m,2]+=.0036*u**2.5*smooth(.735,.750,ax[m])*smooth(.840,.820,ax[m]); return V
P2,N2,U2,F2,X2,D2=loop(base_da_mao(V),F,al,UV,WD=DV); D2=junta(D2,P2,(np.abs(P2[:,0])>.64)&(np.abs(P2[:,0])<.73),ante,mao_,'lowerarm02','wrist',*PUNHO)
# debaixo da gola a pele afunda: na malha com poucos pontos, uma quina dela aparecia por cima do pano
m_=(P2[:,1]>1.38)&(P2[:,1]<1.52)&(np.abs(P2[:,0])<.115); fb_=fora_da_beirada(P2[m_],q_L,o_L); P2[m_]-=N2[m_]*(smooth(.0005,.0065,fb_)*(.0060 if LEVE else .0035))[:,None]
# o começo da mão, que fica debaixo do punho da manga, encolhe: a pele nunca fura o pano
k_=np.abs(P2[:,0])>.59; PELE,PELE_N=P2[k_].copy(),N2[k_].copy(); k_=1-.05*smooth(.7060,.6990,np.abs(P2[:,0]))*(np.abs(P2[:,0])>.6); P2[:,1]=1.3595+(P2[:,1]-1.3595)*k_; P2[:,2]=.0195+(P2[:,2]-.0195)*k_
# antebraço de pele dentro da manga: o punho dobrado não mostra mais a manga vazia
for pa,na_,ua,fa in antebraco(P2,N2,U2,F2):
  k_=len(P2); da=junta(np.zeros((len(pa),len(names))),pa,np.ones(len(pa),bool),ante,mao_,'lowerarm02','wrist',*PUNHO); P2,N2,U2,F2,D2=np.vstack([P2,pa]),np.vstack([N2,na_]),np.vstack([U2,ua]),np.vstack([F2,fa+k_]),np.vstack([D2,da]); X2=[np.vstack([x_,np.zeros((len(pa),3))]) for x_ in X2]
from sobrancelha import refaz,palpebra
X2=refaz(P2,X2,nomes_m); mat_=[m_['name'] for m_ in j['materials']]; globo=[g.acc(q_['attributes']['POSITION']) for m_ in j['meshes'] for q_ in m_['primitives'] if mat_[q_['material']]=='Eyes'][0]; X2=palpebra(P2,X2,nomes_m,globo)
print('pele',len(P2)); grava(p,P2,N2,U2,F2,D2,X2)
# dentes: os de baixo ficam atrás do lábio de baixo, e a ponta dos de cima aparece quando a boca abre
pd=g.prim(4); vd=g.acc(pd['attributes']['POSITION']).astype(float); baixo_=g.acc(pd['targets'][nomes_m.index('aa')]['POSITION'])[:,1]<-1e-4; vd[~baixo_]+=[0,-.0032,0]; vd[baixo_]+=[0,-.0072,-.001]; pd['attributes']['POSITION']=novo(vd.astype('<f4'),'VEC3',5126)
# ================= roupa
pr=g.prim(7); a=pr['attributes']; Vc=g.acc(a['POSITION']).astype(float); Fc=g.acc(pr['indices']).reshape(-1,3).astype(int); uc=g.acc(a['TEXCOORD_0']); Dc=dens(g.acc(a['JOINTS_0']),g.acc(a['WEIGHTS_0']))
from gola import ajusta
from ombros import campo,cava,deltoide,cotovelo
Vc=Vc+campo(Vc,ate=.19)(Vc)   # o ombro da malha sobe junto com o trapézio
Vc=cotovelo(deltoide(cava(ajusta(Vc,Fc,PS,NS))))   # manga e lateral mais justas: com o braço aberto a camisa larga virava asa
# a camisa tinha a bainha do punho virada para dentro: duas camadas no mesmo lugar piscavam na beirada
t_=Vc[Fc]; c_=t_.mean(1); fora_=(np.cross(t_[:,1]-t_[:,0],t_[:,2]-t_[:,0])[:,1:]*(c_[:,1:]-[1.36,.02])).sum(1); print('bainha do punho',int(((np.abs(c_[:,0])>.655)&(fora_<0)).sum()),'de',int((np.abs(c_[:,0])>.655).sum())); Fc=Fc[~((np.abs(c_[:,0])>.655)&(fora_<0))]
pr_,ix_=solda(Vc); xs_=frente_lisa(Vc[pr_],ix_[Fc]); xs_=veste(xs_,ix_[Fc],PS,NS,FS); xs_=barra(xs_,ix_[Fc]); Vc=punho(xs_,ix_[Fc],PELE)[ix_]
# perto do pescoço a camisa segue os mesmos ossos da pele que está embaixo
dd,ii=KD(VP).query(Vc,k=8); w_=1/np.maximum(dd,.004)**2; w_/=w_.sum(1,keepdims=True); Dp=(DV[ii]*w_[...,None]).sum(1); kf=(smooth(1.33,1.38,Vc[:,1])*smooth(.23,.15,np.abs(Vc[:,0])))[:,None]; Dc=solta_braco(Dc*(1-kf)+Dp*kf,Vc)
# a lateral do tronco não segue o braço: ao baixar o braço, ela afundava e fazia um degrau
Dc[:,br]*=(1-(1-smooth(1.15,1.335,Vc[:,1]))*smooth(.245,.205,np.abs(Vc[:,0])))[:,None]; Dc/=Dc.sum(1,keepdims=True)
# a barra acompanha o quadril, e não as pernas
perna=np.array([n_.startswith(('upperleg','lowerleg','foot','toe')) for n_ in names]); k_=(smooth(.70,.78,Vc[:,1])*(np.abs(Vc[:,0])<.3))[:,None]; tira=Dc*perna*k_; Dc=Dc-tira; Dc[:,names.index('pelvis.L')]+=tira.sum(1)/2; Dc[:,names.index('pelvis.R')]+=tira.sum(1)/2
# o punho da manga é do antebraço
tira=Dc[:,mao_].sum(1); Dc[:,mao_]=0
for l_ in('L','R'): q_=(Vc[:,0]>0)==(l_=='L'); Dc[q_,names.index('lowerarm02.'+l_)]+=tira[q_]
# do quadril para baixo nunca aparece na janela
Fc=Fc[Vc[Fc][:,:,1].min(1)>.775]; cam=(Vc[:,1]>.80)|(np.abs(Vc[:,0])>.2); P2,N2,U2,F2,_,D2=loop(Vc,Fc,[],uc,taubin=10,mask=cam,diff=10,WD=Dc); print('roupa',len(P2))
def refina(P_,N_,U_,F_,D_,m_):
  _,ix=np.unique(np.round(P_,5),axis=0,return_inverse=True); ix=ix.ravel(); n_=ix.max()+1; ed=np.stack([F_[:,[0,1]],F_[:,[1,2]],F_[:,[2,0]]],1); so=np.sort(ix[ed],2); ch=so[...,0]*n_+so[...,1]; corta=np.isin(ch,np.unique(ch[m_]))
  par=np.sort(ed,2)[corta]; up,inv=np.unique(par,axis=0,return_inverse=True); inv=inv.ravel(); mid=np.full(corta.shape,-1); mid[corta]=len(P_)+inv; a,b=up.T
  pm=(P_[a]+P_[b])/2; pa=pm-((pm-P_[a])*N_[a]).sum(1)[:,None]*N_[a]; pb=pm-((pm-P_[b])*N_[b]).sum(1)[:,None]*N_[b]; pm=pm*.25+(pa+pb)/2*.75; nm=N_[a]+N_[b]; nm/=np.maximum(np.linalg.norm(nm,axis=1,keepdims=True),1e-9)
  novas=[F_[~corta.any(1)]]; k3=corta.all(1); x,y,z=F_[k3].T; i_,j_,k_=mid[k3].T; novas+=[np.stack(t,1) for t in((x,i_,k_),(i_,y,j_),(k_,j_,z),(i_,j_,k_))]
  for q in range(3):
    um=corta[:,q]&~corta[:,(q+1)%3]&~corta[:,(q+2)%3]; x,y,z=F_[um][:,[q,(q+1)%3,(q+2)%3]].T; i_=mid[um][:,q]; novas+=[np.stack((x,i_,z),1),np.stack((i_,y,z),1)]
    dois=corta[:,q]&corta[:,(q+1)%3]&~corta[:,(q+2)%3]; x,y,z=F_[dois][:,[q,(q+1)%3,(q+2)%3]].T; i_,j_=mid[dois][:,q],mid[dois][:,(q+1)%3]; novas+=[np.stack((i_,y,j_),1),np.stack((x,i_,j_),1),np.stack((x,j_,z),1)]
  return np.vstack([P_,pm]),np.vstack([N_,nm]),np.vstack([U_,(U_[a]+U_[b])/2]),np.vstack(novas),np.vstack([D_,(D_[a]+D_[b])/2])
# a crista do ombro em pontos mais juntos: com poucos, o pano cortava caminho por dentro dela e a gola ficava com um degrau
c_=P2[F2].mean(1); P2,N2,U2,F2,D2=refina(P2,N2,U2,F2,D2,(np.abs(c_[:,0])<.150)&(c_[:,1]>1.385)&(c_[:,2]<.075))
# alisar encolhe a crista do ombro: ela volta a passar por cima da pele
pr_,ix_=solda(P2); xs_=veste(P2[pr_],ix_[F2],PS,NS,FS); from camiseta import normais
k_=smooth(.139,.120,np.abs(xs_[:,0]))*smooth(1.30,1.34,xs_[:,1]); ns_=normais(xs_,ix_[F2]); ns_*=np.sign((ns_*N2[pr_]).sum(1))[:,None]; ns_=N2[pr_]*(1-k_)[:,None]+ns_*k_[:,None]; ns_/=np.linalg.norm(ns_,axis=1,keepdims=True); P2,N2=xs_[ix_],ns_[ix_]
# no cotovelo o pano estica muito quando o braço dobra: ali a malha é mais fina, para o contorno não virar polígono
for _ in range(2 if LEVE else 1):
  c_=np.abs(P2[F2].mean(1)[:,0]); P2,N2,U2,F2,D2=refina(P2,N2,U2,F2,D2,(c_>.345)&(c_<.517)&(P2[F2].mean(1)[:,1]>1.2))
print('roupa com cotovelo fino',len(P2),len(F2)); D2=junta(D2,P2,(np.abs(P2[:,0])>.24)&(P2[:,1]>1.2),~ante,ante,'upperarm02','lowerarm01',*COTOVELO)
# a malha é justa no punho: dobra junto com a pele, e a boca da manga não abre
D2=junta(D2,P2,np.abs(P2[:,0])>.60,ante,mao_,'lowerarm02','wrist',*PUNHO)
k_=smooth(.57,.64,np.abs(P2[:,0]))
for l_ in('L','R'): a_,b_=names.index('lowerarm01.'+l_),names.index('lowerarm02.'+l_); tira=D2[:,a_]*k_; D2[:,a_]-=tira; D2[:,b_]+=tira
# ---- relevo do pano: onde a camisa tinha vista, botões e cinto, entram as dobras do pano vizinho
tp,ht=raster(U2[F2]*S,np.concatenate([P2,N2],1)[F2].astype('f4'),S); qt_=tp[ht][:,:3]; nt_=tp[ht][:,3:]; dv_=dob[ht]
def de_lado(dx,dy):
  alvo_=qt_+np.stack([dx,dy,np.zeros(len(dx))],1); t_=KD(np.concatenate([qt_[::7]*[1,1,.6],nt_[::7]*.05],1)); return dv_[::7][t_.query(np.concatenate([alvo_*[1,1,.6],nt_*.05],1))[1]]
meio=smooth(.080,.050,np.abs(qt_[:,0]))*smooth(-.1,.3,nt_[:,2])*(qt_[:,1]>.95); dv_=dv_*(1-meio)+.8*de_lado(np.full(len(qt_),.112),np.zeros(len(qt_)))*meio
baixo_=smooth(1.09,1.03,qt_[:,1])*(np.abs(qt_[:,0])<.3); dob[ht]=dv_; dv2=de_lado(np.zeros(len(qt_)),.19+.0*qt_[:,0]); dv_=dv_*(1-baixo_)+.55*dv2*baixo_; mapa_=np.zeros((S,S),'f4'); mapa_[ht]=dv_; pes_=cv2.GaussianBlur(ht.astype('f4'),(0,0),1.6); mole=cv2.GaussianBlur(mapa_,(0,0),1.6)/np.maximum(pes_,.02); mist=np.zeros((S,S),'f4'); mist[ht]=np.maximum(meio,baixo_); dob=np.where(ht,mapa_*(1-mist)+mole*mist,cv2.erode(dob,np.ones((1,1)))); e_=estica(np.repeat((np.clip(dob,-60,60)+100)[...,None],3,2).astype('f4'),ht.astype('u1'))[...,0]-100; dob=np.where(ht,dob,e_).astype('f4')
nc=len(P2); P2,N2,U2,F2,D2,SG=malha_da_gola(P2,N2,U2,F2,D2,PS,NS,FS,cheia[5],n=64 if LEVE else 160)
# as dobras antigas somem antes de chegar na volta do pescoço, e não numa linha
borda_=P2[nc:]; some=np.ones((S,S),'f4'); some[ht]=smooth(.004,.040,KD(borda_).query(qt_)[0])*smooth(.098,.128,np.maximum(np.abs(qt_[:,0]),(1.375-qt_[:,1])*2.4))
# e a costura do punho da camisa social, que na malha virava um risco claro
some[ht]*=1-.85*smooth(.585,.622,np.abs(qt_[:,0])); dob*=cv2.erode(some,np.ones((7,7)))
dobra_geo=cv2.GaussianBlur(np.clip(dob,-20,20),(0,0),5)
# a gola tem canelado fino, e uma costura onde encontra a malha
uu=(xx+.5)/S; faixa=(uu>U0-.004); sm=(uu-U0)/(U1-U0)*104; dob=np.where(faixa,np.where(sm<15.4,3.2*np.sin(2*np.pi*yy/5.7),0)*1.,dob).astype('f4'); costura_=np.where(faixa,np.exp(-((sm-COSTURA_S)/.75)**2),0)
# as dobras grandes também mudam o contorno da manga e do tronco: até 4 mm
def amassa(P_,N_,U_):
  u_=np.clip((U_*S).astype(int),0,S-1); d_=dobra_geo[u_[:,1],u_[:,0]]*.00030; ax_=np.abs(P_[:,0]); d_=np.where(ax_>.46,np.maximum(d_,0),d_)
  d_*=smooth(.665,.63,ax_)*(1-smooth(1.36,1.39,P_[:,1])*smooth(.20,.15,ax_))*(U_[:,0]<U0-.004)
  _,i_=np.unique(np.round(P_,5),axis=0,return_inverse=True); i_=i_.ravel(); m_=np.bincount(i_,d_)/np.bincount(i_); return P_+N_*m_[i_][:,None]
P2=amassa(P2,N2,U2)
# conferência final do punho: em nenhum ponto o pano fica a menos de 2,6 mm da pele, e na beirada 2
m_=np.abs(P2[:,0])>.655; perto_=Pele(PELE,PELE_N)
for _ in range(4): h_,n_=perto_.altura(P2[m_]); n_[:,0]=0; n_/=np.linalg.norm(n_,axis=1,keepdims=True); P2[m_]+=n_*np.maximum(np.interp(np.abs(P2[m_,0]),[.703,.7075],[.0028,.0020])-h_,0)[:,None]
# ---- sombra de contato: onde duas superfícies quase se tocam entra menos luz
def pontos(m,k=5):
  t_=P2[F2[m]]; b_=[(a,b,k-a-b) for a in range(k+1) for b in range(k+1-a)]; return np.concatenate([(t_*(np.array(q)/k)[None,:,None]).sum(1) for q in b_])
def encosta(q,sup,folga,perto,longe):
  d=np.maximum(KD(sup).query(q)[0]-folga,0); return perto*np.exp(-d/.0055)+longe*np.exp(-d/.020)
sob=np.ones((S,S),'f4'); ax_=np.abs(qt_[:,0]); axila=np.hypot(ax_-.207,(qt_[:,1]-1.300)*1.15); sob[ht]=1-.86*np.exp(-(axila/.046)**2); sob=cv2.GaussianBlur(cv2.erode(sob,np.ones((3,3))),(0,0),1.5)*(1-.62*costura_).astype('f4')
cv2.imwrite('roupa_n.jpg',normal(dob*.8*forte+malha*.30,.34),[cv2.IMWRITE_JPEG_QUALITY,92])
cor=np.clip((206+dob*1.5*(1+(forte-1)*.8)*np.where(faixa,.5,1)+grao)*sob**(1/2.2),24,252); cv2.imwrite('roupa2.jpg',np.stack([cor]*3,2).astype('u1'),[cv2.IMWRITE_JPEG_QUALITY,88])
# na pele: junto da gola e na saída do punho
cP=P2[F2].mean(1); aP=np.abs(cP[:,0]); escuro=np.zeros((T,T),'f4'); escuro[yx[:,0],yx[:,1]]=encosta(P[:,:3],pontos(aP>.60),.003,.34,.12)*smooth(.63,.66,np.abs(P[:,0]))
cV=V[F_t].mean(1); rg=(np.abs(cV[:,0])<.13)&(cV[:,1]>1.36)&(cV[:,1]<1.52)&(cV[:,2]>-.06); tk,hk=raster(UV[F_t[rg]]*T,V[F_t[rg]].astype('f4')); hk&=ilhas>0; qk=tk[hk]
escuro[hk]=encosta(qk,pontos((aP<.12)&(cP[:,1]>1.36)),.0035,.26,.06)
faz=np.zeros((T,T),bool); faz[yx[:,0],yx[:,1]]=1; faz|=hk; pf=(pele2[faz].astype('f4')/255)**2.2; sf=1-escuro[faz]
pf=np.stack([pf[:,0]*sf**1.10,pf[:,1]*sf**1.03,pf[:,2]*sf**.92],1); pele2[faz]=np.clip(255*np.clip(pf,0,1)**(1/2.2),0,255).astype('u1')
nh=(~hk)&(cv2.dilate(hk.astype('u1'),np.ones((15,15)))>0)&(ilhas==0); e=estica(pele2,hk.astype('u1')); pele2[nh]=e[nh]
cv2.imwrite('pele2.jpg',pele2,[cv2.IMWRITE_JPEG_QUALITY,90])
def parte(fs):
  ids,inv=np.unique(fs,return_inverse=True); return P2[ids],N2[ids],U2[ids],inv.reshape(-1,3),D2[ids]
grava(pr,*parte(F2)); print('malha',len(F2),'triangulos')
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
