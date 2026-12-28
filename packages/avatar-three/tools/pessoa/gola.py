"""Gola de camisa social: pé de gola junto do pescoço, dobra e folha caída com duas pontas."""
import numpy as np,scipy.sparse as sp
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
UV0,UV1=(.716,.524),(.786,.708)
# posição (na largura da faixa) de cada parte: pé por dentro, dobra, folha, bainha
VI=dict(pe=.20,dobra=.34,folha=.94)
COSTURA=[UV0[0]+(UV1[0]-UV0[0])*(VI['folha']-.055)]
def pescoco(PS):
  # eixo e raio do pescoço
  def corte(y):
    m=(np.abs(PS[:,1]-y)<.006)&(np.abs(PS[:,0])<.10)&(np.abs(PS[:,2])<.12); q=PS[m]; return q
  alt=np.linspace(1.40,1.54,15); zc=np.array([(lambda q:(np.percentile(q[np.abs(q[:,0])<.02][:,2],2)+np.percentile(q[np.abs(q[:,0])<.02][:,2],98))/2)(corte(y)) for y in alt]); zc=np.polyval(np.polyfit(alt,zc,2),alt)
  TH=np.radians(np.arange(-180,181,6)); RR=np.zeros((len(alt),len(TH)))
  for i,y in enumerate(alt):
    q=corte(y); a=np.arctan2(q[:,0],q[:,2]-zc[i]); d=np.hypot(q[:,0],q[:,2]-zc[i])
    for k,t in enumerate(TH):
      da=np.abs((a-t+np.pi)%(2*np.pi)-np.pi); w=da<np.radians(9); RR[i,k]=np.percentile(d[w&(d<.09)],70) if (w&(d<.09)).sum()>2 else np.nan
  for i in range(len(alt)):
    ok=~np.isnan(RR[i]); RR[i]=np.interp(TH,TH[ok],RR[i][ok])
  from scipy.ndimage import gaussian_filter
  RR=gaussian_filter(RR,(1.2,1.5),mode=('nearest','wrap'))
  def raio(y,t):
    t=(t+np.pi)%(2*np.pi)-np.pi; fi=np.clip((y-alt[0])/(alt[1]-alt[0]),0,len(alt)-1.001); i=fi.astype(int); a=fi-i
    R0=np.array([np.interp(tt,TH,RR[ii]) for tt,ii in zip(t,i)]);R1=np.array([np.interp(tt,TH,RR[ii+1]) for tt,ii in zip(t,i)]); return R0*(1-a)+R1*a
  zz=lambda y:np.interp(y,alt,zc)
  def altura(t):
    af=np.abs((t+np.pi)%(2*np.pi)-np.pi); return 1.449+.052*smooth(np.radians(35),np.radians(150),af)
  return raio,zz,altura
def ajusta(V,F,PS,NS):
  _,first,ix=np.unique(np.round(V,5),axis=0,return_index=True,return_inverse=True);ix=ix.ravel();X=V[first].copy();n=len(X);f=ix[F]
  E=np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1);ue=np.unique(E,axis=0)
  Ad=sp.coo_matrix((np.ones(2*len(ue)),(np.r_[ue[:,0],ue[:,1]],np.r_[ue[:,1],ue[:,0]])),(n,n)).tocsr(); A1=sp.diags(1/np.maximum(np.asarray(Ad.sum(1)).ravel(),1))@Ad
  tr=cKDTree(PS); ax=np.abs(X[:,0]); d,i=tr.query(X,k=6); w=1/np.maximum(d,1e-3)**2; w/=w.sum(1,keepdims=True); b=(PS[i]*w[...,None]).sum(1); nn=(NS[i]*w[...,None]).sum(1); nn/=np.maximum(np.linalg.norm(nn,axis=1,keepdims=True),1e-9); h=((X-b)*nn).sum(1)
  # onde vale: manga inteira (menos o punho) e a lateral debaixo do braço
  manga=smooth(.15,.21,ax)*smooth(.68,.62,ax); lado=smooth(.98,1.22,X[:,1])*smooth(1.40,1.34,X[:,1])*smooth(.085,.13,ax)
  g=np.maximum(manga,lado); teto=.011; novo=np.where(h>teto,teto+(h-teto)*.30,h); tira=(h-novo)*g
  for _ in range(6): tira=.5*tira+.5*(A1@tira)
  print('manga: folga media',round(float(h[g>.5].mean())*1000,1),'mm, tirou ate',round(float(tira.max())*1000,1),'mm')
  X=X-nn*tira[:,None]
  for _ in range(3): Y=A1@X; X=X*(1-.35*g[:,None])+Y*.35*g[:,None]
  return X[ix]
def achata(V,F,PS,NS):
  _,first,ix=np.unique(np.round(V,5),axis=0,return_index=True,return_inverse=True);ix=ix.ravel();X=V[first].copy();n=len(X);f=ix[F]
  A=sp.coo_matrix((np.ones(3*len(F)),(F[:,[0,1,2]].ravel(),F[:,[1,2,0]].ravel())),(len(V),len(V)));nu,lu=connected_components(A,False)
  g=[c for c in range(nu) if V[lu==c][:,1].min()>1.36 and np.abs(V[lu==c][:,0]).max()<.13]; assert len(g)==1
  na=lu[F[:,0]]==g[0]; gv=np.unique(f[na])
  E=np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1);ue,c=np.unique(E,axis=0,return_counts=True); bordas=np.unique(ue[c==1])
  # solta também a faixa da camisa em volta: ela ainda guardava o degrau da gola antiga
  d=cKDTree(X[gv]).query(X)[0]; livre=np.setdiff1d(np.nonzero(d<.030)[0],bordas)
  # a boca da camisa fecha junto do pescoço, por baixo do pé da gola
  raio,zz,altura=pescoco(PS); bo=bordas[(X[bordas][:,1]>1.418)&(np.abs(X[bordas][:,0])<.12)]; q=X[bo]
  for _ in range(3): t=np.arctan2(q[:,0],q[:,2]-zz(q[:,1])); y=np.minimum(altura(t)-.026,np.maximum(q[:,1],1.40)); r_=raio(y,t)+.0045; q=np.stack([np.sin(t)*r_,y,zz(y)+np.cos(t)*r_],1)
  X[bo]=q
  Ad=sp.coo_matrix((np.ones(2*len(ue)),(np.r_[ue[:,0],ue[:,1]],np.r_[ue[:,1],ue[:,0]])),(n,n)).tocsr(); L=(sp.identity(n)-sp.diags(1/np.maximum(np.asarray(Ad.sum(1)).ravel(),1))@Ad).tocsr(); Q=(L.T@L).tocsr()
  fixo=np.setdiff1d(np.arange(n),livre); M=Q[livre]*.6+L[livre]*.4; X[livre]=np.stack([spsolve(M[:,livre].tocsc(),-M[:,fixo]@X[fixo][:,k]) for k in range(3)],1)
  # fica 5 mm acima da pele, sem degrau
  m=(PS[:,1]>1.28)&(np.abs(PS[:,0])<.25); S_,SN=PS[m],NS[m]; tr=cKDTree(S_); A1=sp.diags(1/np.maximum(np.asarray(Ad.sum(1)).ravel(),1))@Ad
  perto=np.setdiff1d(np.nonzero((X[:,1]>1.37)&(np.abs(X[:,0])<.21))[0],bordas); livre=np.union1d(livre,perto)
  for k in range(6):
    q=X[livre]; dd,i=tr.query(q,k=5); w=1/np.maximum(dd,1e-3)**2; w/=w.sum(1,keepdims=True); b=(S_[i]*w[...,None]).sum(1); nn=(SN[i]*w[...,None]).sum(1); nn/=np.linalg.norm(nn,axis=1,keepdims=True); h=((q-b)*nn).sum(1)
    X[livre]=q+nn*np.maximum(.006-h,0)[:,None]
    if k<5: Y=A1@X; g_=(.5*smooth(.075,.03,d[livre]))[:,None]; X[livre]=X[livre]*(1-g_)+Y[livre]*g_
  return X[ix]
def nova_gola(P,N,U,F,D,PS,NS,nu=121):
  raio,zz,altura=pescoco(PS)
  T0=np.radians(33); u=np.linspace(0,1,nu); th=T0+(2*np.pi-2*T0)*u   # da frente de um lado, por trás, até a frente do outro
  af=np.abs((th+np.pi)%(2*np.pi)-np.pi); costas=smooth(np.radians(35),np.radians(150),af)
  yF=altura(th); folga=.0085+.003*smooth(np.radians(80),np.radians(33),af)
  anel=lambda y,ex:np.stack([np.sin(th)*(raio(y,th)+ex),y,zz(y)+np.cos(th)*(raio(y,th)+ex)],1)
  fora=np.stack([np.sin(th),0*th,np.cos(th)],1)
  # superfície por baixo: camisa e pele
  B=np.vstack([P,PS]);BN=np.vstack([N,NS]); m=(B[:,1]>1.25)&(np.abs(B[:,0])<.22); B,BN=B[m],BN[m]; tr=cKDTree(B)
  def empurra(q,minimo):
    d,i=tr.query(q,k=6); w=1/np.maximum(d,1e-4)**2; w/=w.sum(1,keepdims=True); b=(B[i]*w[...,None]).sum(1); n=(BN[i]*w[...,None]).sum(1); n/=np.linalg.norm(n,axis=1,keepdims=True)
    h=((q-b)*n).sum(1); return q+n*np.maximum(minimo-h,0)[:,None]
  # o pé da gola começa cada vez mais para trás conforme desce: a folha o esconde de frente
  def linha(graus):
    T_=np.radians(graus); t_=T_+(2*np.pi-2*T_)*u; a_=np.abs((t_+np.pi)%(2*np.pi)-np.pi); return t_,altura(t_),.0085+.003*smooth(np.radians(80),np.radians(33),a_)
  def aro(graus,sobe,ex,k_=0.):
    t_,y_,f_=linha(graus); y_=y_+sobe; r_=raio(y_,t_)+f_*k_+ex; return np.stack([np.sin(t_)*r_,y_,zz(y_)+np.cos(t_)*r_],1)
  G=[]
  # forro: fecha a boca da camisa contra o pescoço, para nunca aparecer o fundo por dentro
  for k,(dy,ex) in enumerate(((-.062,-.022),(-.050,-.010),(-.040,-.002))): G.append((aro(74+4*(2-k),dy,ex),0.0))
  # pé da gola, por dentro
  for k in range(6):
    t=k/6; G.append((aro(33+37*(1-t)**.8,-.030*(1-t)-.004,.0015*t,.55),VI['pe']*t))
  # dobra
  for k in range(7):
    a=np.pi*k/6; r_=.0004+.0028*smooth(np.radians(33),np.radians(41),af); baixa=.0035*smooth(np.radians(43),np.radians(33),af); c=anel(yF-.004-baixa,folga*.55+.0015+r_); G.append((c+fora*(-np.cos(a)*r_)[:,None]+np.array([0,1,0])*(np.sin(a)*r_*1.25)[:,None],VI['pe']+(VI['dobra']-VI['pe'])*k/6))
  # folha: cai para fora, encosta no ombro e segue deitada até a borda
  comp=.044+.010*smooth(np.radians(150),np.radians(80),af)+.030*smooth(np.radians(72),np.radians(33),af)**1.4
  # para onde a folha abre: para trás e para os lados é radial; na frente vira ponta para baixo e para fora
  lado=np.sign(np.sin(th)); fr=smooth(np.radians(85),np.radians(36),af)
  dirh=fora*(1-fr)[:,None]+fr[:,None]*np.stack([lado*.62,0*th,.42+0*th],1); dirh/=np.linalg.norm(dirh,axis=1,keepdims=True)
  q=G[-1][0].copy(); passos=22; desce=np.array([0,-1,0]); vel=dirh*.42+desce*.90; vel/=np.linalg.norm(vel,axis=1,keepdims=True)
  for k in range(1,passos+1):
    t=k/passos; h=.0062*(1-t)+.0030; novo=q+vel*(comp/passos)[:,None]; novo=empurra(novo,h); d=novo-q; d/=np.maximum(np.linalg.norm(d,axis=1,keepdims=True),1e-9); vel=vel*.55+d*.45+desce*.05+dirh*.02; vel/=np.linalg.norm(vel,axis=1,keepdims=True); q=q+d*(comp/passos)[:,None]
    G.append((q.copy(),VI['dobra']+(VI['folha']-VI['dobra'])*t))
  X=np.stack([a for a,_ in G]);vv=np.array([b for _,b in G]); n0=16
  # alisa a folha no sentido das duas direções, sem mexer no pé e sem entrar na camisa
  for _ in range(14):
    Y=X.copy(); Y[n0+1:-1,1:-1]=X[n0+1:-1,1:-1]*.4+.15*(X[n0:-2,1:-1]+X[n0+2:,1:-1]+X[n0+1:-1,:-2]+X[n0+1:-1,2:]); Y[-1,1:-1]=X[-1,1:-1]*.5+.25*(X[-1,:-2]+X[-1,2:]); Y[n0+1:-1,0]=X[n0+1:-1,0]*.6+.2*(X[n0:-2,0]+X[n0+2:,0]); Y[n0+1:-1,-1]=X[n0+1:-1,-1]*.6+.2*(X[n0:-2,-1]+X[n0+2:,-1])
    for k in range(n0+1,len(X)): Y[k]=empurra(Y[k],.0062*(1-(k-n0)/passos)+.0030)
    X=Y
  # espessura: a borda dobra para dentro
  nn=np.cross(np.gradient(X,axis=1),np.gradient(X,axis=0)); nn/=np.maximum(np.linalg.norm(nn,axis=2,keepdims=True),1e-9)
  if (nn[-4]*(BN[tr.query(X[-4])[1]])).sum(1).mean()<0: nn=-nn
  fim=X[-1]; ant=X[-4]; hem=[]
  for a,e in((.35,.0013),(1.0,.0019),(2.6,.0017)): hem.append(fim*(1-min(a,1)*.0)-(fim-ant)/np.linalg.norm(fim-ant,axis=1,keepdims=True)*(.0011*(a-.35))-nn[-1]*e)
  X=np.concatenate([X,np.stack(hem)]); vv=np.r_[vv,.955,.975,1.0]
  R,C=X.shape[:2]; pos=X.reshape(-1,3); uvn=np.stack([np.repeat(UV0[0]+(UV1[0]-UV0[0])*vv,C),np.tile(UV0[1]+(UV1[1]-UV0[1])*u,R)],1)
  a=np.arange(R*C).reshape(R,C); f=np.concatenate([np.stack([a[:-1,:-1],a[1:,:-1],a[1:,1:]],-1).reshape(-1,3),np.stack([a[:-1,:-1],a[1:,1:],a[:-1,1:]],-1).reshape(-1,3)])
  fn=np.cross(pos[f[:,1]]-pos[f[:,0]],pos[f[:,2]]-pos[f[:,0]]); 
  alvo=np.zeros(3); meio=a[n0+8,C//2]; # a face de fora precisa apontar para fora
  nv=np.zeros_like(pos)
  for k in range(3): np.add.at(nv,f[:,k],fn)
  if nv[meio]@fora[C//2]<0: f=f[:,::-1]; nv=-nv
  nv/=np.maximum(np.linalg.norm(nv,axis=1,keepdims=True),1e-12)
  # pesos: os da camisa logo abaixo, alisados ao longo da gola
  d,i=cKDTree(P).query(pos,k=16); w=1/np.maximum(d,.004)**2; w/=w.sum(1,keepdims=True); DW=(D[i]*w[...,None]).sum(1).reshape(R,C,-1)
  for _ in range(20):
    E=DW.copy(); E[1:-1]=.5*DW[1:-1]+.25*(DW[:-2]+DW[2:]); DW=E.copy(); DW[:,1:-1]=.5*E[:,1:-1]+.25*(E[:,:-2]+E[:,2:])
  print('gola',len(pos),'y',pos[:,1].min().round(3),pos[:,1].max().round(3),'pontas',np.round(X[-4][[0,-1]],3).tolist())
  k=len(P); return np.vstack([P,pos]),np.vstack([N,nv]),np.vstack([U,uvn]),np.vstack([F,f+k]),np.vstack([D,DW.reshape(R*C,-1)])
