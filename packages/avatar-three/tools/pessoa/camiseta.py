"""Malha preta de manga comprida e gola careca: a mesma roupa da foto, no lugar da camisa social."""
import numpy as np,scipy.sparse as sp
from scipy.spatial import cKDTree
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def solda(V): _,first,ix=np.unique(np.round(V,5),axis=0,return_index=True,return_inverse=True); return first,ix.ravel()
def vizinhos(f,n):
  e=np.unique(np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1),axis=0); A=sp.coo_matrix((np.ones(2*len(e)),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(n,n)).tocsr(); return sp.diags(1/np.maximum(np.asarray(A.sum(1)).ravel(),1))@A
def normais(X,F):
  n=np.cross(X[F[:,1]]-X[F[:,0]],X[F[:,2]]-X[F[:,0]]); N=np.zeros_like(X)
  for k in range(3): np.add.at(N,F[:,k],n)
  return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)
class Pele:
  """Superfície da pele (ou da roupa) como nuvem de pontos com normal: projeta e mede altura."""
  def __init__(s,P,N): s.P,s.N,s.t=P,N,cKDTree(P)
  def base(s,q,k=8):
    d,i=s.t.query(q,k=k); w=1/np.maximum(d,1.5e-3)**2; w/=w.sum(1,keepdims=True); b=(s.P[i]*w[...,None]).sum(1); n=(s.N[i]*w[...,None]).sum(1); return b,n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
  def altura(s,q): b,n=s.base(q); return ((q-b)*n).sum(1),n
  def encosta(s,q): h,n=s.altura(q); return q-n*h[:,None],n
# ---- decote da foto: altura da beirada por distância do meio (m); atrás, a altura de uma camiseta
DECOTE=np.array([[0,1.4249],[.012,1.4257],[.0248,1.4284],[.0454,1.4390],[.0595,1.4522],[.0665,1.4635],[.0700,1.4745]])
NUCA=1.4680
def raio(P,F,y,th,zc):
  """Onde o raio que sai do eixo do pescoço, na altura y e no ângulo th, atravessa a pele."""
  a,b,c=P[F[:,0]],P[F[:,1]],P[F[:,2]]; e1,e2=b-a,c-a; r=np.zeros(len(th))
  for i,(yy,t) in enumerate(zip(y,th)):
    d=np.array([np.sin(t),0,np.cos(t)]); o=np.array([0,yy,zc]); pv=np.cross(d,e2); det=(e1*pv).sum(1); ok=np.abs(det)>1e-14; inv=np.where(ok,1/np.where(ok,det,1),0); s=o-a; u=(s*pv).sum(1)*inv; q=np.cross(s,e1); v=(q@d)*inv; t_=(e2*q).sum(1)*inv; m=ok&(u>=-1e-6)&(v>=-1e-6)&(u+v<=1+1e-6)&(t_>.015)
    r[i]=t_[m].min() if m.any() else np.nan
  return r
def beirada(P,F,n,zc=.018):
  c=P[F].mean(1); F=F[(c[:,1]>1.36)&(c[:,1]<1.55)&(np.abs(c[:,0])<.14)]; th=np.linspace(-np.pi,np.pi,n,endpoint=False); lo,hi=np.full(n,1.412),np.full(n,1.500); f=smooth(-.30,.10,np.cos(th)); atras=1.4745+(NUCA-1.4745)*smooth(0,1,-np.cos(th))
  for _ in range(16):
    y=(lo+hi)/2; x=np.abs(raio(P,F,y,th,zc)*np.sin(th)); alvo=f*np.interp(np.nan_to_num(x,nan=.07),DECOTE[:,0],DECOTE[:,1])+(1-f)*atras; m=y>alvo; hi=np.where(m,y,hi); lo=np.where(m,lo,y)
  y=(lo+hi)/2; r=raio(P,F,y,th,zc); bom=~np.isnan(r); r=np.interp(np.arange(n),np.nonzero(bom)[0],r[bom]); L=np.stack([np.sin(th)*r,y,zc+np.cos(th)*r],1)
  for _ in range(6): L=L*.5+.25*(np.roll(L,1,0)+np.roll(L,-1,0))
  return th,L
# ---- perfil da gola: (distância da beirada, altura sobre a pele), em mm; depois dela, a malha
GOLA=[(1.4,.2),(.2,.5),(-.6,1.5),(-.4,2.7),(.7,3.6),(2.2,4.0),(5,4.15),(8,4.2),(11,4.15),(13.6,4.0),(15.2,3.6),(16.1,2.9),(16.9,3.3),(18.2,4.0)]
U0,U1,V0,V1=.9335,.9965,.02,.98
COSTURA_S=16.1
def frente_lisa(X,f,fixo=None):
  """Tira a vista e os botões da camisa: a frente da malha é uma peça só."""
  n=len(X); A=vizinhos(f,n); N=normais(X,f); m=smooth(.066,.038,np.abs(X[:,0]))*smooth(-.1,.35,N[:,2])*smooth(1.0,1.03,X[:,1])*smooth(1.42,1.36,X[:,1])*(X[:,2]>.03); Y=X.copy()
  for _ in range(70): Y=Y+(.6*m)[:,None]*(A@Y-Y)*[.15,.05,1]
  return Y
def barra(X,f):
  """A malha cai reta por cima da calça: some o degrau do cinto e a janela nunca mostra a barra."""
  n=len(X); A=vizinhos(f,n); zc=.03; w=smooth(1.13,1.06,X[:,1])*smooth(.72,.78,X[:,1])*(np.abs(X[:,0])<.3); ang=np.arctan2(X[:,0]*.75,X[:,2]-zc); r=np.hypot(X[:,0]*.75,X[:,2]-zc)
  # raio por direção e altura; de cima para baixo ele só diminui devagar
  na,ny=72,34; ys=np.linspace(1.16,.70,ny); T=np.zeros((ny,na)); am=(np.arange(na)+.5)/na*2*np.pi-np.pi
  for i,y in enumerate(ys):
    m=np.abs(X[:,1]-y)<.012
    for k,a in enumerate(am):
      d=np.abs((ang-a+np.pi)%(2*np.pi)-np.pi); q=m&(d<.11); T[i,k]=np.percentile(r[q],85) if q.sum()>1 else np.nan
  for i in range(ny):
    ok=~np.isnan(T[i]); T[i]=np.interp(np.arange(na),np.nonzero(ok)[0],T[i][ok],period=na) if ok.any() else T[i-1]
  T+=(.004*smooth(1.06,1.0,ys))[:,None]
  for i in range(1,ny): T[i]=np.maximum(T[i],T[i-1]-.0022)
  from scipy.ndimage import gaussian_filter; T=gaussian_filter(T,(2.0,2.6),mode=('nearest','wrap'))
  fy=np.clip((1.16-X[:,1])/(1.16-.70)*(ny-1),0,ny-1.001); fa=((ang+np.pi)/(2*np.pi)*na-.5)%na; i0=fy.astype(int); k0=fa.astype(int)%na; a,b=fy-i0,fa-np.floor(fa); k1=(k0+1)%na; R=(T[i0,k0]*(1-b)+T[i0,k1]*b)*(1-a)+(T[i0+1,k0]*(1-b)+T[i0+1,k1]*b)*a
  k=np.where(r>1e-4,R/np.maximum(r,1e-4),1); Y=X.copy(); Y[:,0]=X[:,0]*(1+(k-1)*w); Y[:,2]=zc+(X[:,2]-zc)*(1+(k-1)*w)
  for _ in range(6): Y=Y+(.5*w)[:,None]*(A@Y-Y)
  return Y
BOCA=.7075   # onde a manga acaba: 7 mm depois da emenda da mão com o antebraço
# meia altura e meia largura da manga (m) dali até a mão: punho de homem adulto tem uns 6 cm por 4, e o da base era de criança
PULSO=np.array([[.585,.0350,.0378],[.610,.0305,.0348],[.635,.0261,.0318],[.660,.0236,.0298],[.685,.0223,.0296],[.697,.0212,.0298],[.702,.0100,.0100]])
def punho(X,f,pele):
  """Manga de malha: cobre o punho e fecha em volta dele, sem folga. `pele`: a mão e o antebraço prontos."""
  e,c=np.unique(np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1),axis=0,return_counts=True); beira=np.unique(e[c==1]); beira=beira[np.abs(X[beira,0])>.65]; Y=X.copy(); cy,cz=1.3600,.0200; giro=lambda v:np.arctan2(v[:,1]-cy,v[:,2]-cz)
  for sg in(1,-1):
    q=(X[:,0]*sg>.59); p=pele[(pele[:,0]*sg>.60)&(pele[:,0]*sg<.725)]
    # a beirada da camisa era torta: aqui ela fica reta em volta do punho
    b=X[beira]; b=b[b[:,0]*sg>0]; ab=giro(b); o=np.argsort(ab); fim=np.interp(giro(X[q]),ab[o],np.abs(b[o,0]),period=2*np.pi); a=np.abs(X[q,0]); x=np.where(a>.62,.62+(a-.62)*(BOCA-.62)/(fim-.62),a); Y[q,0]=sg*x; w=smooth(.600,.655,x)
    # raio da pele em cada direção e distância; o pano fica 2,4 mm por fora e a beirada encosta
    ap,rp,xp=giro(p),np.hypot(p[:,1]-cy,p[:,2]-cz),p[:,0]*sg; an=giro(X[q]); r=np.hypot(X[q,1]-cy,X[q,2]-cz); alvo=np.zeros(q.sum())
    for i,(xx,aa) in enumerate(zip(np.maximum(x,xp.min()+.002),an)):
      d=np.abs((ap-aa+np.pi)%(2*np.pi)-np.pi); g=np.exp(-(d/.16)**2-((xp-xx)/.0035)**2)+1e-12; alvo[i]=(g*rp).sum()/g.sum()
    folga=np.interp(x,[.60,.66,.700,BOCA],[.006,.0030,.0024,.0008]); r=r*(1-w)+(alvo+folga)*w
    ry,rz=np.interp(x,PULSO[:,0],PULSO[:,1]),np.interp(x,PULSO[:,0],PULSO[:,2]); osso=((np.abs(np.sin(an))/ry)**2.3+(np.abs(np.cos(an))/rz)**2.3)**(-1/2.3)*(x>PULSO[0,0]); r=np.maximum(r,osso)
    Y[q,1]=cy+np.sin(an)*r; Y[q,2]=cz+np.cos(an)*r
  return Y
def fora_da_beirada(q,L,o):
  """Distância até a beirada do decote, pela roupa: negativa é para dentro, no pescoço."""
  d,i=cKDTree(L).query(q); v=q-L[i]; a=(v*o[i]).sum(1); return np.where(a>=0,d,-d)
def rumo(L,nn):
  tg=np.roll(L,-1,0)-np.roll(L,1,0); tg/=np.linalg.norm(tg,axis=1,keepdims=True); o=np.cross(tg,nn); fora=L-np.array([0,1.60,.018]); o*=np.sign((o*fora).sum(1))[:,None]; return o/np.linalg.norm(o,axis=1,keepdims=True)
def veste(X,f,PS,NS,FS):
  """Assenta na pele a parte da camisa que era gola: vira uma superfície só, por baixo da gola nova."""
  th,L=beirada(PS,FS,160); pele=Pele(PS,NS); q,nn=pele.encosta(L); o=rumo(q,nn); A=vizinhos(f,len(X)); Y=X.copy(); ax=np.abs(X[:,0]); w=smooth(.138,.112,ax)*smooth(1.300,1.350,X[:,1])
  for k in range(26):
    m=w>0; h,n=pele.altura(Y[m]); s_=fora_da_beirada(Y[m],q,o); lo=.0010+.0032*smooth(.012,.036,s_); hi=.0020+.0042*smooth(.014,.045,s_); Y[m]+=n*((np.clip(h,lo,hi)-h)*w[m]*(1. if k%2 else .7))[:,None]
    if k<24: Y=Y+(.45*w)[:,None]*(A@Y-Y)
  return Y
def malha_da_gola(P,N,U,F,D,PS,NS,FS,DP,n=160,passo=.0032):
  """Gola e volta do pescoço. P..D: a malha pronta; PS..: a pele. Devolve tudo junto e quantos pontos são antigos."""
  th,L=beirada(PS,FS,n); print('decote',L[n//2].round(4),L[n//4].round(4),L[0].round(4)); pele=Pele(PS,NS); q,nn=pele.encosta(L)
  frente=np.cos(th); comp=.027+.074*smooth(np.cos(np.radians(88)),np.cos(np.radians(45)),frente)   # só na frente a gola desce para fechar o decote em V
  o=rumo(q,nn); L0,o0=q.copy(),o.copy()
  # caminho para fora, em cima da pele
  K=int(np.ceil(.104/passo)); cam=[q.copy()]; nor=[nn.copy()]; dirs=[o.copy()]
  for k in range(K):
    q2,n2=pele.encosta(cam[-1]+o*passo); d=q2-cam[-1]; d/=np.maximum(np.linalg.norm(d,axis=1,keepdims=True),1e-9); o=.7*o+.3*d; o-=(o*n2).sum(1)[:,None]*n2
    for _ in range(3): o=o*.5+.25*(np.roll(o,1,0)+np.roll(o,-1,0))
    o/=np.linalg.norm(o,axis=1,keepdims=True); cam.append(q2); nor.append(n2); dirs.append(o.copy())
  cam,nor=np.stack(cam),np.stack(nor)
  for _ in range(4): nor=nor*.4+.15*(np.roll(nor,1,1)+np.roll(nor,-1,1)+np.concatenate([nor[:1],nor[:-1]])+np.concatenate([nor[1:],nor[-1:]]))
  nor/=np.linalg.norm(nor,axis=2,keepdims=True)
  def no(s):  # ponto do caminho a s metros da beirada (negativo: um tico para cima)
    f=np.clip(s/passo,0,K-.001); i=f.astype(int); a=(f-i)[:,None]; j=np.arange(n); p=cam[i,j]*(1-a)+cam[i+1,j]*a; m=nor[i,j]*(1-a)+nor[i+1,j]*a; return p-dirs[0]*np.maximum(-s,0)[:,None],m/np.linalg.norm(m,axis=1,keepdims=True)
  # da malha antiga sai só o que ficaria para dentro da beirada
  perto=(P[:,1]>1.34)&(np.abs(P[:,0])<.13); sai=np.zeros(len(P),bool); sai[perto]=fora_da_beirada(P[perto],L0,o0)<.006; F=F[~sai[F].any(1)]; fica=np.unique(F); pano=Pele(P[fica],N[fica])
  # a malha antiga em pontos juntos: a gola passa por cima do recorte dela e só mergulha na beirada
  c_=P[F].mean(1); fp=F[(c_[:,1]>1.24)&(np.abs(c_[:,0])<.23)]; b_=[(a/6,b/6,(6-a-b)/6) for a in range(7) for b in range(7-a)]; denso=Pele(np.concatenate([(P[fp]*np.array(q)[None,:,None]).sum(1) for q in b_]),np.concatenate([(N[fp]*np.array(q)[None,:,None]).sum(1) for q in b_]))
  linhas=[]; alt=[]; fr_=[]
  for s_,h in GOLA: linhas.append(np.full(n,s_/1000)); alt.append(np.full(n,h/1000)); fr_.append(np.full(n,-1.))
  nl=30; ini=GOLA[-1][0]/1000
  for k in range(1,nl+1): t=k/nl; linhas.append(ini+(comp-ini)*t); alt.append(None); fr_.append(np.full(n,t))
  X=[]; S=[]
  for s,h in zip(linhas,alt):
    p,m=no(s)
    if h is None:
      h0=.0040+.0016*smooth(.018,.05,s); hp=np.full(n,.010)
      # altura da malha antiga, medida ao longo da direção em que a gola sobe
      for _ in range(3): base,nb_=denso.base(p+m*hp[:,None],6); hp=np.clip(((base-p)*nb_).sum(1)/np.maximum((m*nb_).sum(1),.3),.002,.03)
      h=h0+(hp+.0007-h0)*smooth(comp-np.minimum(.055,comp*.40),comp-np.minimum(.028,comp*.22),s)-.0028*smooth(comp-.006,comp,s)
    X.append(p+m*h[:,None]); S.append(s)
  X=np.stack(X); S=np.stack(S); ng=len(GOLA)
  for _ in range(10):
    Y=X.copy(); Y[ng:-1]=X[ng:-1]*.4+.15*(X[ng-1:-2]+X[ng+1:]+np.roll(X,1,1)[ng:-1]+np.roll(X,-1,1)[ng:-1]); Y[:ng]=X[:ng]*.6+.2*(np.roll(X,1,1)[:ng]+np.roll(X,-1,1)[:ng]); X=Y
  # nunca encosta na pele, e passa por cima do recorte da malha antiga
  q=X[ng:].reshape(-1,3); h,m=pele.altura(q); X[ng:]=(q+m*np.maximum(.0036-h,0)[:,None]).reshape(X[ng:].shape)
  s_=S[ng:].reshape(-1); c__=np.tile(comp,len(S)-ng); q=X[ng:].reshape(-1,3); h,m=denso.altura(q); m_=(s_>np.maximum(c__-.045,.018))&(s_<c__-.0065); q[m_]+=m[m_]*np.maximum(.0008-h[m_],0)[:,None]; X[ng:]=q.reshape(X[ng:].shape)
  R=len(X); cols=np.r_[np.arange(n),0]; X=X[:,cols]; S=S[:,cols]; C=n+1; pos=X.reshape(-1,3); uv=np.stack([U0+(U1-U0)*np.clip(S/.104,0,1).reshape(-1),np.tile(V0+(V1-V0)*np.arange(C)/n,R)],1)
  a=np.arange(R*C).reshape(R,C); f=np.concatenate([np.stack([a[:-1,:-1],a[1:,:-1],a[1:,1:]],-1).reshape(-1,3),np.stack([a[:-1,:-1],a[1:,1:],a[:-1,1:]],-1).reshape(-1,3)])
  first,ix=solda(pos); nv=normais(pos[first],ix[f])[ix]; meio=a[ng+10,n//2]
  if nv[meio]@nor[5,n//2]<0: f=f[:,::-1]; nv=-nv
  # na borda de fora, a luz é a da malha antiga: a emenda não aparece
  nb=pano.base(pos,6)[1]; k=smooth(-.045,-.010,(S-comp[cols]).reshape(-1))[:,None]; nv=nv*(1-k)+nb*k; nv/=np.linalg.norm(nv,axis=1,keepdims=True)
  # pesos: perto do pescoço, os da pele; na borda, os da malha
  def pega(T,W,q,kk):
    d,i=T.query(q,k=kk); w=1/np.maximum(d,.004)**2; w/=w.sum(1,keepdims=True); return (W[i]*w[...,None]).sum(1)
  WS=pega(cKDTree(PS),DP,pos,10); WC=pega(pano.t,D[fica],pos,10); k=smooth(-.045,-.008,(S-comp[cols]).reshape(-1))[:,None]; W=(WS*(1-k)+WC*k).reshape(R,C,-1)
  for _ in range(10): E=W[:,:-1]; E=.5*E+.25*(np.roll(E,1,1)+np.roll(E,-1,1)); W=np.concatenate([E,E[:,:1]],1)
  k0=len(P); print('gola careca',len(pos),'y',pos[:,1].min().round(3),pos[:,1].max().round(3),'tirou da malha antiga',int(sai.sum()))
  return np.vstack([P,pos]),np.vstack([N,nv]),np.vstack([U,uv]),np.vstack([F,f+k0]),np.vstack([D,W.reshape(R*C,-1)]),np.r_[np.full(k0,9.),S.reshape(-1)]
def antebraco(P,N,U,F):
  """Um dedo de pele para dentro da manga: a mão da base acaba bem na beirada."""
  # afina dentro da manga, para nunca furar o pano
  partes=[]; aneis=np.array([.7005,.695,.689]); m=36; an=np.arange(m)/m*2*np.pi-np.pi; cy,cz=1.3585,.0205
  for sg in(1,-1):
    ang_=lambda p:np.arctan2(p[...,1]-cy,p[...,2]-cz); q=(P[:,0]*sg>.688)&(P[:,0]*sg<.714); p=P[q]; ang=ang_(p); r=np.hypot(p[:,1]-cy,p[:,2]-cz); R0=np.zeros(m)
    for i,a in enumerate(an): d=np.abs((ang-a+np.pi)%(2*np.pi)-np.pi); w=np.exp(-(d/.22)**2)*np.exp(-((p[:,0]*sg-.7005)/.006)**2)+1e-9; R0[i]=(r*w).sum()/w.sum()
    for _ in range(3): R0=.5*R0+.25*(np.roll(R0,1)+np.roll(R0,-1))
    # triângulos da pele logo depois do punho, abertos no plano (ângulo, distância)
    t=F[(P[F][:,:,0]*sg>.698).all(1)&(P[F][:,:,0]*sg<.745).all(1)]; at=ang_(P[t]); at=at[:,:1]+(at-at[:,:1]+np.pi)%(2*np.pi)-np.pi; xt=P[t][:,:,0]*sg; ax,ay=at[:,0],xt[:,0]; bx,by=at[:,1],xt[:,1]; cx,cy_=at[:,2],xt[:,2]; det=(by-cy_)*(ax-cx)+(cx-bx)*(ay-cy_); det=np.where(np.abs(det)<1e-12,1e-12,det)
    def uvde(a,x):
      melhor=None
      for v_ in(-2*np.pi,0,2*np.pi):
        l0=((by-cy_)*(a+v_-cx)+(cx-bx)*(x-cy_))/det; l1=((cy_-ay)*(a+v_-cx)+(ax-cx)*(x-cy_))/det; l2=1-l0-l1; k=np.minimum(np.minimum(l0,l1),l2); i=k.argmax()
        if melhor is None or k[i]>melhor[0]: melhor=(k[i],i,np.clip([l0[i],l1[i],l2[i]],0,1))
      _,i,l=melhor; l=l/l.sum(); return (U[t[i]]*l[:,None]).sum(0)
    X=[];UV=[]
    for x in aneis:
      ry,rz=np.interp(x,[.622,.636,.655,.672,.692],[.0150,.0165,.0175,.0180,.0188]),np.interp(x,[.622,.636,.655,.672,.692],[.0160,.0195,.0230,.0262,.0300]); el=1/np.sqrt((np.sin(an)/ry)**2+(np.cos(an)/rz)**2); k=smooth(.672,.697,x); rr=(el*(1-k)+R0*k-.0012*smooth(.695,.7005,x))*(1-.30*smooth(.6985,.687,x)); yc,zc=cy*k+1.3612*(1-k),cz*k+.0192*(1-k)
      X.append(np.stack([np.full(m,sg*x),yc+np.sin(an)*rr,zc+np.cos(an)*rr],1)); dist=.7005-x; volta=.030-abs((dist%.060)-.030); UV.append(np.array([uvde(a,.7030+volta) for a in an]))
    # cada quadrado com a textura do próprio canto: a emenda do mapa não passa por dentro dele
    X,UV=np.stack(X),np.stack(UV); first=X.reshape(-1,3); a=np.arange(len(first)).reshape(-1,m); b=np.roll(a,-1,1); fq=np.concatenate([np.stack([a[:-1],a[1:],b[1:]],-1).reshape(-1,3),np.stack([a[:-1],b[1:],b[:-1]],-1).reshape(-1,3)]); nv=normais(first,fq); fora=first-[0,1.36,.02]; fora[:,0]=0
    if (nv*fora).sum()<0: fq=fq[:,::-1]; nv=-nv
    uvf=UV.reshape(-1,2)[fq]; ref=uvf[:,:1]; longe=(np.abs(uvf-ref)>.03).any(2,keepdims=True); uvf=np.where(longe,ref,uvf); partes.append((first[fq].reshape(-1,3),nv[fq].reshape(-1,3),uvf.reshape(-1,2),np.arange(len(fq)*3).reshape(-1,3)))
  return partes
