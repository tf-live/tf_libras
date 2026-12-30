import numpy as np,cv2,pickle,json
from glb import *
W,H,VW,CY=870,1380,.23,1.59; PX=VW/W; T=4096
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
rng=np.random.default_rng(7)
B=np.load('bake.npz'); tex,hit,zb=B['tex'].astype('f4'),B['hit'],B['zb'].astype('f4'); q=np.load('params.npy'); esc,ca,cb=q[0],q[1:3],q[3:5]; cb0=cb.copy()
j,b,LP,LA=pickle.load(open('estado.pkl','rb')); g=Glb.__new__(Glb); g.j,g.b=j,bytearray(b)
U=np.arange(T)/T; hit[int(.33*T):int(.48*T),:int(.17*T)]=0; hit[int(.85*T):,int(.74*T):]=0
foto=cv2.imread('foto.png')[:,:,:3]; fl=cv2.cvtColor(foto,cv2.COLOR_BGR2LAB).astype('f4')
# máscaras da foto: pessoa, cabelo, camiseta
bg=foto[5:60,5:60].reshape(-1,3).mean(0); pes=(np.abs(foto-bg).max(2)>26).astype('u1'); pes=cv2.morphologyEx(pes,cv2.MORPH_CLOSE,np.ones((9,9)))
cz=cv2.cvtColor(foto,cv2.COLOR_BGR2GRAY); gola=((cz<74)&(np.arange(H)[:,None]>1062)).astype('u1'); gola=cv2.morphologyEx(gola,cv2.MORPH_CLOSE,np.ones((21,21))); _,rot=cv2.connectedComponents(gola); gola=(rot==rot[H-3,W//2]).astype('u1')
val=pes&(1-cv2.dilate(gola,np.ones((7,7))))
# olhos: pele por cima, sem o globo pintado
oe=[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7]; od=[263,466,388,387,386,385,384,398,362,382,381,380,374,373,390,249]
mo=np.zeros((H,W),'u1')
for o in (oe,od): cv2.fillPoly(mo,[LP[o].astype(int)],255)
pele=cv2.inpaint(foto,cv2.dilate(mo,np.ones((3,3))),5,cv2.INPAINT_TELEA)
# tudo fora da pessoa recebe a cor da borda mais próxima
def estica(im,ok):
  _,lab=cv2.distanceTransformWithLabels((1-ok).astype('u1'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
  ys,xs=np.nonzero(ok); m=np.zeros(lab.max()+1,int); m[lab[ys,xs]]=np.arange(len(ys)); k=m[lab]; return im[ys[k],xs[k]]
ok=cv2.erode(pes,np.ones((19,19)))&(1-cv2.dilate(gola,np.ones((9,9)))); cheia=estica(pele,ok)   # a pele da foto vai até a beirada da gola
# pescoço e peito: a camiseta da foto sai e a pele continua por baixo dela, sem degrau
def enche(im,ok,s_=6):
  h_,w_=im.shape[0]//s_,im.shape[1]//s_; k_=ok.astype('f4'); a=[cv2.resize(im.astype('f4')*k_[...,None],(w_,h_),interpolation=cv2.INTER_AREA)]; b=[cv2.resize(k_,(w_,h_),interpolation=cv2.INTER_AREA)]
  while min(a[-1].shape[:2])>3: t_=(max(a[-1].shape[1]//2,1),max(a[-1].shape[0]//2,1)); a.append(cv2.resize(a[-1],t_,interpolation=cv2.INTER_AREA)); b.append(cv2.resize(b[-1],t_,interpolation=cv2.INTER_AREA))
  x_=a[-1]/np.maximum(b[-1],1e-4)[...,None]
  for A_,B_ in zip(a[-2::-1],b[-2::-1]): u_=cv2.resize(x_,(A_.shape[1],A_.shape[0]),interpolation=cv2.INTER_LINEAR); p_=np.clip(B_*4,0,1)[...,None]; x_=u_*(1-p_)+A_/np.maximum(B_,1e-4)[...,None]*p_
  return cv2.resize(cv2.GaussianBlur(x_,(0,0),2),(im.shape[1],im.shape[0]),interpolation=cv2.INTER_CUBIC)
so_pescoco=ok.copy(); so_pescoco[:985]=0; peito=enche(cv2.GaussianBlur(cheia,(0,0),4),so_pescoco)
perto_gola=cv2.distanceTransform((1-cv2.dilate(gola,np.ones((9,9)))).astype('u1'),cv2.DIST_L2,5)
# ---- textura de pele original, no tamanho novo e no tom da foto
im=j['images'][0]; bv=j['bufferViews'][im['bufferView']]; o=bv.get('byteOffset',0); base=cv2.imdecode(np.frombuffer(bytes(g.b[o:o+bv['byteLength']]),'u1'),1); base=cv2.resize(base,(T,T),interpolation=cv2.INTER_CUBIC)
bl=cv2.cvtColor(base,cv2.COLOR_BGR2LAB).astype('f4')
alvo=np.median(fl[1010:1150,300:570].reshape(-1,3),0); alvo2=np.median(fl[590:680,170:300].reshape(-1,3),0); alvo=alvo*.6+alvo2*.4+[4,0,0]
org=np.median(bl[int(.28*T):int(.42*T),int(.25*T):int(.5*T)].reshape(-1,3),0); print('tom',org,alvo)
det=bl-org; bl2=alvo+det*np.array([1.05,.85,.85]); 
# textura fina da pele (poros) no corpo e nas mãos
r=cv2.GaussianBlur(rng.normal(0,1,(T,T)).astype('f4'),(0,0),1.6); r2=cv2.GaussianBlur(rng.normal(0,1,(T//8,T//8)).astype('f4'),(0,0),2); r2=cv2.resize(r2,(T,T)); bl2[...,0]+=r/r.std()*1.6+r2/r2.std()*.7; bl2[...,1]+=r2/r2.std()*.4
corpo=cv2.cvtColor(np.clip(bl2,0,255).astype('u1'),cv2.COLOR_LAB2BGR)
# ---- projeção da foto
P=tex[...,:3]; N=tex[...,3:]; N=(N/np.maximum(np.sqrt((N**2).sum(2,keepdims=True)),1e-6)).astype('f4'); P=P.copy(); del tex,B,base,bl,det,bl2,r,r2
ax=(P[...,0]/PX+W/2).astype('f4'); ay=((CY-P[...,1])/PX+H/2).astype('f4')
fx=((ax-cb[0])/esc+ca[0]).astype('f4'); fy=((ay-cb[1])/esc+ca[1]).astype('f4')
# lado do rosto: a forma geral vem da borda da foto (sem os riscos dela) e a textura fina
# vem de uma faixa estreita de pele ao lado, para não repetir olho, sobrancelha ou bigode
fi=np.degrees(np.arctan2(np.abs(N[...,0]),np.maximum(N[...,2],1e-4))); F1=52.
orelha=(np.abs(P[...,0])>.0762)&(P[...,1]>1.538)&(P[...,1]<1.612)&(P[...,2]<.052)
ys=np.linspace(1.47,1.745,56); lados=[]
for sg in(-1,1):
  lado=hit&(np.sign(P[...,0])==sg)&(~orelha); faixa=lado&(np.abs(fi-F1)<4)&(P[...,1]>1.46)
  X1=np.full(len(ys),np.nan);Z1=X1.copy()
  for i,y0 in enumerate(ys):
    q_=faixa&(np.abs(P[...,1]-y0)<.004)
    if q_.sum()>20: X1[i]=np.median(fx[q_]);Z1[i]=np.median(P[...,2][q_])
  ok_=~np.isnan(X1); X1=np.interp(ys,ys[ok_],X1[ok_]);Z1=np.interp(ys,ys[ok_],Z1[ok_]); k_=np.hanning(7);k_/=k_.sum(); X1=np.convolve(np.pad(X1,3,'edge'),k_,'valid');Z1=np.convolve(np.pad(Z1,3,'edge'),k_,'valid')
  lados.append((sg,lado&(fi>F1-8)&(P[...,1]>1.465)&(P[...,1]<1.75)&(N[...,2]>-.35),X1,Z1))
# nos lados da cabeça, amostra um pouco para dentro da borda
dist=cv2.distanceTransform(val,cv2.DIST_L2,5)
cor=cv2.remap(cheia,fx,fy,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
# a frente do pescoço e o peito ficam neste pedaço da textura
SP=(slice(0,int(.24*T)),slice(int(.20*T),int(.56*T))); wp=cv2.remap(perto_gola,fx[SP],fy[SP],cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=0); wp=smooth(0,8,wp)[...,None]
cs_=corpo[SP].astype('f4'); cs_-=cv2.GaussianBlur(cs_,(0,0),60); novo_=cv2.remap(peito,fx[SP],fy[SP],cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)+cs_*.8; cor[SP]=np.clip(cor[SP]*wp+novo_*(1-wp),0,255).astype('u1'); del cs_,novo_,wp
turva=cv2.GaussianBlur(cheia,(0,0),9).astype('f4'); fino=cheia.astype('f4')-cv2.GaussianBlur(cheia,(0,0),9).astype('f4'); cor=cor.astype('f4')
wl=np.zeros((T,T),'f4'); prf=np.zeros((T,T),'f4')
for sg,m_,X1,Z1 in lados: wl[m_]=smooth(F1-6,F1+12,fi[m_]); prf[m_]=(np.interp(P[...,1][m_],ys,Z1)-P[...,2][m_])/PX/esc
lisa=cv2.remap(turva,fx,fy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
# textura fina por retalhos: três recortes sorteados do mesmo tipo de pele, misturados sem emenda
def retalhos(caixa,seme,lado=46):
  x0,y0,x1,y1=caixa; m_=wl>0; a_=prf[m_]; b_=fy[m_]; t1=a_/lado; t2=b_/lado; sk1=t1+t2*.36602540378; sk2=t1+t2*.36602540378*0+t2*.7320508; 
  u_=t1-t2/np.sqrt(3); v_=2*t2/np.sqrt(3); iu,iv=np.floor(u_).astype(int),np.floor(v_).astype(int); fu,fv=u_-iu,v_-iv; w0=1-fu-fv; cima=w0>0
  cant=[(iu,iv),(iu+1,iv),(iu,iv+1)]; canb=[(iu+1,iv+1),(iu,iv+1),(iu+1,iv)]; pesos=[np.where(cima,w0,-w0),np.where(cima,fu,1-fu),np.where(cima,fv,1-fv)]
  pat=fino[y0:y1,x0:x1]; pat=pat-pat.mean((0,1)); esp=np.hstack([pat,pat[:,::-1]]); esp=np.vstack([esp,esp[::-1]]); H2,W2=esp.shape[:2]
  soma=np.zeros((len(a_),3),'f4'); n_=np.zeros(len(a_),'f4')
  for k in range(3):
    cu,cv=np.where(cima,cant[k][0],canb[k][0]),np.where(cima,cant[k][1],canb[k][1]); h=(np.sin(cu*127.1+cv*311.7+seme)*43758.5453)%1; h2=(np.sin(cu*269.5+cv*183.3+seme)*43758.5453)%1
    X_=((a_+h*W2)%W2).astype(int)%W2; Y_=((b_+h2*H2)%H2).astype(int)%H2; p_=(pesos[k].astype('f4')**2); soma+=esp[Y_,X_]*p_[:,None]; n_+=p_**2
  o_=np.zeros((T,T,3),'f4'); o_[m_]=soma/np.sqrt(n_)[:,None]; return cv2.GaussianBlur(o_,(0,0),.6)
pel_,bar_,fio_=retalhos((160,600,250,690),1),retalhos((215,850,300,950),2),retalhos((150,130,260,240),3)
Lm=cv2.cvtColor(np.clip(lisa,0,255).astype('u1'),cv2.COLOR_BGR2GRAY).astype('f4'); wh=smooth(92,58,Lm)*smooth(620,520,fy); wb=smooth(690,790,fy)*smooth(930,870,fy)*smooth(150,105,Lm)*(1-wh)
# ---- lado do rosto: a barba da foto, vista de raspão, virava uma faixa borrada. A pele de baixo é limpa, e a barba é riscada fio a fio
zz_=P[...,2]; yy_=P[...,1]; lateral=(wl>0)&(yy_>1.455)&(yy_<1.62)&(zz_>-.02)
def linha_da_pele(y0,meia=.004):
  zb_=np.linspace(-.02,.13,31); o_=np.zeros((31,3),'f4'); q_=lateral&(np.abs(yy_-y0)<meia)&(~orelha); zq=zz_[q_]; cq=lisa[q_]
  for i,z0 in enumerate(zb_): d_=np.abs(zq-z0); k_=d_<.008; o_[i]=np.median(cq[k_],0) if k_.sum()>40 else np.nan
  for c in range(3): ok_=~np.isnan(o_[:,c]); o_[:,c]=np.convolve(np.pad(np.interp(zb_,zb_[ok_],o_[ok_,c]),3,'edge'),np.ones(7)/7,'valid')
  return lambda z:np.stack([np.interp(z,zb_,o_[:,c]) for c in range(3)],1).astype('f4')
alto_,pesc_=linha_da_pele(1.578),linha_da_pele(1.474); ql=lateral&(yy_<1.592); t_=smooth(1.490,1.560,yy_[ql])[:,None]; limpa=pesc_(zz_[ql])*(1-t_)+alto_(zz_[ql])*t_
# por baixo do maxilar entra menos luz
limpa*=(1-.24*smooth(.15,.75,-N[...,1][ql]))[:,None]; pw=(smooth(1.592,1.566,yy_[ql])*smooth(1.462,1.474,yy_[ql]))[:,None]; lisa[ql]=lisa[ql]*(1-pw)+limpa*pw; wb*=1-np.where(ql,smooth(1.592,1.566,yy_),0); wh*=1-np.where(ql,smooth(1.592,1.566,yy_),0)
graos=pel_*(1-wh-wb)[...,None]*.9+bar_*wb[...,None]*1.15+fio_*wh[...,None]
graos+=lisa; graos*=wl[...,None]; cor*=(1-wl)[...,None]; cor+=graos; del graos,lisa,pel_,bar_,fio_,turva,fino,wh,wb,Lm,prf
prof=cv2.remap(zb,ax.astype('f4'),ay.astype('f4'),cv2.INTER_NEAREST,borderMode=cv2.BORDER_CONSTANT,borderValue=-1e9)
vis=(prof-P[...,2]<.004)|(N[...,2]<.5)   # não escondido por outra parte
frente=smooth(-.30,.02,N[...,2])
# cabelo de trás e dos lados: cor do cabelo com fios
cab=fl[...,0]<88; reg=np.zeros((H,W),bool); reg[60:300,120:740]=1; hc=np.median(foto[reg&cab&(pes>0)],0)
fio=cv2.GaussianBlur(rng.normal(0,1,(T,T)).astype('f4'),(0,0),sigmaX=9,sigmaY=.9); fio/=fio.std(); cabelo=np.clip(hc.astype('f4')+fio[...,None]*7,8,90).astype('u1'); del fio
lado_y=fy; # abaixo da nuca, some para pele
lin=smooth(720,560,fy+np.clip(-P[...,2]+.03,0,.09)/PX/esc*-1.1).astype('f4')   # linha do cabelo desce para trás
lin=lin*(1-orelha); suave_o=cv2.GaussianBlur(corpo,(0,0),7); suave_o=cv2.addWeighted(corpo,.45,suave_o,.55,0); corpo[orelha]=suave_o[orelha]; del suave_o
atras=corpo*(1-lin[...,None])+cabelo*lin[...,None]
atras=atras.astype('f4'); del cabelo,lin; desce=smooth(1235,1120,fy); desce[SP]=1; w=(frente*desce).astype('f4')[...,None]; del desce
cor*=w; atras*=1-w; res=cor+atras; del cor,atras,w,frente
# por dentro da boca não há luz de estúdio: a pele úmida logo atrás do lábio é rosada e escurece para o fundo
uvb=g.acc(g.prim(0)['attributes']['TEXCOORD_0']); fb=g.acc(g.prim(0)['indices']).reshape(-1,3).astype(int); cb_=uvb[fb]; db=((cb_>=[.7575,.8635])&(cb_<=[.9245,.9885])).all((1,2)); boca=np.zeros((T,T),'u1'); cv2.fillPoly(boca,[t for t in np.round(cb_[db]*T).astype(np.int32)],1)
fundo=smooth(.149,.130,P[...,2])[...,None]; cova=smooth(0,.0025,prof-P[...,2])*(boca>0)
m=(hit&vis).astype('f4'); m*=np.maximum(smooth(1.462,1.485,P[...,1]),smooth(1.338,1.375,P[...,1])*smooth(.150,.115,np.abs(P[...,0]))); m=cv2.GaussianBlur(m,(0,0),2)/np.maximum(cv2.GaussianBlur(hit.astype('f4'),(0,0),2),.05)*hit; m=m[...,None]
m=m.astype('f4'); res*=m; res+=corpo*(1-m); cova=cv2.GaussianBlur(cova.astype('f4'),(0,0),1.5)[...,None]; res*=1-cova; res+=cova*(np.array([54,56,112],'f4')*(1-fundo)+np.array([13,14,30],'f4')*fundo); out=np.clip(res,0,255).astype('u1'); del res,m,corpo,cova,fundo
aro=(cv2.dilate(boca,np.ones((13,13)))>0)&(boca==0); eb=estica(out,cv2.erode(boca,np.ones((3,3)))); out[aro]=eb[aro]; del eb,aro,boca
# espalha as bordas da ilha para não aparecer costura
nh=(~hit).astype('u1'); ilhas=np.zeros((T,T),'u1'); uv_=g.acc(g.prim(0)['attributes']['TEXCOORD_0']); f_=g.acc(g.prim(0)['indices']).reshape(-1,3).astype(int); cv2.fillPoly(ilhas,[t for t in np.round(uv_[f_]*T).astype(np.int32)],1); hit&=ilhas>0; nh=(~hit).astype('u1')
borda=cv2.dilate(hit.astype('u1'),np.ones((161,161)))&nh&(1-ilhas); e=estica(out,hit.astype('u1')); out[borda>0]=e[borda>0]
# na emenda entre o lábio e o lado de dentro da boca sobrava um fio claro de pele: ali um lábio encosta no outro, e é escuro
v_=g.acc(g.prim(0)['attributes']['POSITION']); _,ix_s=np.unique(np.round(v_,5),axis=0,return_inverse=True); ix_s=ix_s.ravel(); ar_=np.concatenate([f_[:,[0,1]],f_[:,[1,2]],f_[:,[2,0]]]); ch_=np.sort(ix_s[ar_],1); ch_=ch_[:,0].astype(np.int64)*10**6+ch_[:,1]; o_=np.argsort(ch_,kind='stable'); ar_,ch_=ar_[o_],ch_[o_]; par=np.nonzero(ch_[1:]==ch_[:-1])[0]
c_=v_[ar_[par]].mean(1); emenda=(np.sort(ar_[par],1)!=np.sort(ar_[par+1],1)).any(1)&(np.abs(c_[:,0])<.032)&(c_[:,1]>1.515)&(c_[:,1]<1.556)&(c_[:,2]>.11); labio=np.zeros((T,T),'u1')
for e_ in np.concatenate([ar_[par][emenda],ar_[par+1][emenda]]): p_=np.round(uv_[e_]*T*16).astype(int); cv2.line(labio,tuple(map(int,p_[0])),tuple(map(int,p_[1])),255,7,cv2.LINE_AA,4)
cx=(slice(int(.46*T),int(.57*T)),slice(int(.87*T),int(.935*T))); d_l=cv2.distanceTransform((labio<128).astype('u1'),cv2.DIST_L2,5); rec=out[cx].copy(); rec=estica(rec,(d_l[cx]>=18).astype('u1')); k_=np.maximum(smooth(-1,11,d_l[cx]),0)[...,None]; perto_=(d_l[cx]<18)[...,None]; out[cx]=np.where(perto_,np.clip(rec*(.36+.64*k_),0,255),out[cx]).astype('u1')
al_=(cv2.GaussianBlur(labio,(0,0),1.6).astype('f4')/255*.9)[...,None]; q_=al_[...,0]>.004; out[q_]=np.clip(out[q_]*(1-al_[q_])+np.array([30,26,58],'f4')*al_[q_],0,255).astype('u1'); print('emenda do lábio',int(emenda.sum()),'arestas')
# onde é cabelo (para a borda da cabeça ter fios, e não um contorno liso)
lz=cv2.GaussianBlur(cv2.cvtColor(out,cv2.COLOR_BGR2GRAY).astype('f4'),(0,0),6); cab_m=smooth(96,66,lz)*np.where(N[...,2]>.35,smooth(1.640,1.655,P[...,1]),smooth(1.565,1.60,P[...,1]))*hit; cab_m*=smooth(1.652,1.676,P[...,1]); cab_m=np.where(borda>0,cv2.dilate(cab_m.astype('f4'),np.ones((41,41))),cab_m).astype('f4')
# dentro da orelha e no vinco da frente dela há sombra de pele, e não cabelo
fundo_=(np.abs(P[...,0])>.064)&(yy_>1.552)&(yy_<1.603)&(zz_>.010)&(zz_<.057)&hit; m_o=cv2.dilate((orelha&fundo_).astype('u1'),np.ones((61,61),'u1'))>0; m_o&=fundo_; esc_=out[m_o].astype('f4'); lu=esc_@np.array([.114,.587,.299],'f4'); k_=smooth(74,34,lu)[:,None]; tom=np.array([34,50,86],'f4')*(.62+.55*np.clip(lu/60,0,1))[:,None]; out[m_o]=np.clip(esc_*(1-k_)+tom*k_,0,255).astype('u1')
# ---- fios: costeleta, barba até embaixo do maxilar e a passagem do cabelo na têmpora
def curva(z,L): L=np.array(L); return np.interp(z,L[:,0],L[:,1])
def mapa_barba(y,z):
  cima=curva(z,[(.020,1.548),(.030,1.556),(.040,1.618),(.059,1.616),(.066,1.578),(.075,1.561),(.088,1.550),(.104,1.545),(.125,1.544)]); baixo=curva(z,[(.016,1.540),(.024,1.530),(.034,1.519),(.050,1.507),(.072,1.494),(.100,1.485),(.125,1.480)])
  d_=smooth(-.0045,.013,cima-y)*smooth(-.007,.007,y-baixo)*smooth(.020,.034,z); sob=.10*smooth(.022,.0,baixo-y)*(y<baixo)*smooth(.03,.06,z); return np.maximum(d_,sob)
# costeleta: do cabelo da têmpora até a barba, na frente da orelha; na foto é uma faixa escura e contínua
def mapa_costeleta(y,z):
  frente_c=curva(y,[(1.545,.081),(1.555,.073),(1.565,.067),(1.575,.063),(1.590,.061),(1.605,.063),(1.620,.069),(1.635,.078),(1.650,.090)]); return smooth(-.001,.005,frente_c-z)*smooth(.040,.047,z)*smooth(1.541,1.560,y)*smooth(1.628,1.606,y)*(.42+.58*smooth(1.552,1.600,y))
# a barba é aparada: embaixo do maxilar ela acaba numa borda cheia
def mapa_borda(y,z):
  baixo=curva(z,[(.016,1.540),(.024,1.530),(.034,1.519),(.050,1.507),(.072,1.494),(.100,1.485),(.125,1.480)]); return smooth(-.004,.002,y-baixo)*smooth(.017,.005,y-baixo)*smooth(.026,.040,z)
def mapa_tempora(y,z):
  d_=y-curva(z,[(.0,1.597),(.030,1.603),(.044,1.601),(.055,1.604),(.062,1.609),(.069,1.620),(.082,1.635),(.098,1.648),(.112,1.656)]); return smooth(-.005,.013,d_)*(1-.88*smooth(.008,.024,d_))   # só na linha do cabelo: para dentro valem as mechas
# lado e nuca: na foto o cabelo aparado é um degradê cinza com mechas; aqui era um preto liso
qf_=hit&(yy_>1.545)&(yy_<1.735)&(zz_<.098)&((np.abs(N[...,0])>.30)|(zz_<.02))&(~orelha)&(np.abs(P[...,0])+np.maximum(.02-zz_,0)>.045); yf,zf=yy_[qf_],zz_[qf_]; lf=cv2.GaussianBlur(cv2.cvtColor(out,cv2.COLOR_BGR2GRAY),(0,0),5).astype('f4')[qf_]; pf=smooth(92,60,lf)*np.where(zf<.012,smooth(1.548,1.604,yf),smooth(1.598,1.606,yf))*smooth(1.735,1.700,yf)*smooth(.098,.082,zf)*np.maximum(smooth(.30,.55,np.abs(N[...,0][qf_])),smooth(.02,.0,zf))
campo_=np.random.default_rng(31).normal(0,1,(512,512)).astype('f4'); u_=(.53*yf-.85*zf+.10*P[...,0][qf_])/.0010; v_=(.85*yf+.53*zf)/.0085
def mecha(k,d):
  n_=-len(u_)%4096; a_=np.pad((u_/k+d)%512,(0,n_)).astype('f4').reshape(-1,4096); b_=np.pad((v_/k**.6+3*d)%512,(0,n_)).astype('f4').reshape(-1,4096); return cv2.remap(campo_,a_,b_,cv2.INTER_CUBIC,borderMode=cv2.BORDER_WRAP).ravel()[:len(u_)]
fio_=np.tanh(.85*(.70*mecha(1.,7)+.38*mecha(2.6,91)+.62*mecha(.5,203))); tomf=curva(yf,[(1.598,94),(1.612,97),(1.626,87),(1.642,68),(1.660,50),(1.735,40)])*(1-.34*smooth(.048,.080,zf))*(1+.34*fio_); wf=(.90*pf)[:,None]; out[qf_]=np.clip(out[qf_]*(1-wf)+tomf[:,None]*np.array([.90,.95,1.06],'f4')*wf,0,255).astype('u1'); del campo_,u_,v_,fio_,tomf,wf,pf,lf,yf,zf,qf_
rz=np.random.default_rng(11); lobo_=orelha|((np.abs(P[...,0])>.0695)&(yy_>1.546)&(yy_<1.574)&(zz_<.0565)&hit); longe_=cv2.dilate(lobo_.astype('u1'),np.ones((13,13),'u1'))==0; boca_=(np.abs(P[...,0])<.034)&(yy_>1.515)&(yy_<1.556)&(zz_>.09); longe_&=cv2.dilate(boca_.astype('u1'),np.ones((25,25),'u1'))==0; reg_=(wl>.02)&(yy_>1.462)&(yy_<1.668)&(zz_>.0)&longe_&hit; iy_,ix_=np.nonzero(reg_); dens_b,dens_t=mapa_barba(yy_[reg_],zz_[reg_]),mapa_tempora(yy_[reg_],zz_[reg_])*smooth(1.672,1.655,yy_[reg_])
def vizinho(dy,dx): return P[np.clip(iy_+dy,0,T-1),np.clip(ix_+dx,0,T-1)]
passo_=np.sqrt(np.linalg.norm(np.cross((vizinho(0,1)-vizinho(0,-1))/2,(vizinho(1,0)-vizinho(-1,0))/2),axis=1)); fino_=np.clip(np.median(passo_)/np.maximum(passo_,1e-6),.18,1)**1.25; passo_=np.minimum(passo_,np.median(passo_)*3); print('mm por ponto no lado do rosto',np.median(passo_)*1000,'barba',int((dens_b*passo_**2).sum()*1e6),'mm2, tempora',int((dens_t*passo_**2).sum()*1e6),'mm2')
# sombra do pelo na pele: mais escura e um pouco menos corada onde a barba é cheia
f_=out[iy_,ix_].astype('f4'); falha=np.random.default_rng(5).normal(0,1,(T//16,T//16)).astype('f4'); falha=cv2.GaussianBlur(falha,(0,0),1.6); falha=cv2.resize(falha/falha.std(),(T,T),interpolation=cv2.INTER_CUBIC)[iy_,ix_]
dens_c,dens_j=mapa_costeleta(yy_[reg_],zz_[reg_]),mapa_borda(yy_[reg_],zz_[reg_])*np.clip(1+.2*falha,.4,1.5)
dens_b=dens_b*np.clip(1+.28*falha,.25,1.7); ds=np.maximum(dens_b*.09*smooth(.05,.6,wl[iy_,ix_]),0); ds=np.maximum(np.maximum(ds,dens_c*(.26+.34*smooth(1.562,1.606,yy_[reg_]))),dens_j*.34*smooth(.05,.6,wl[iy_,ix_]))[:,None]; f_=f_*(1-ds)+np.array([36,38,48],'f4')*ds; out[iy_,ix_]=np.clip(f_,0,255).astype('u1')
def riscos(dens,quantos,comp,rumo,jeito,alfa,semente):
  r_=np.random.default_rng(semente); p_=dens*passo_**2; p_=p_/p_.sum(); k=r_.choice(len(iy_),quantos,p=p_); ok_=(ix_[k]>3)&(ix_[k]<T-4)&(iy_[k]>3)&(iy_[k]<T-4); k=k[ok_]; y0,x0=iy_[k],ix_[k]; forca_=fino_[k]*(.62+.38*np.clip(dens[k],0,1))
  Ju=(P[y0,x0+2]-P[y0,x0-2])/4; Jv=(P[y0+2,x0]-P[y0-2,x0])/4; n0=N[y0,x0]; d3=np.array(rumo)(P[y0,x0]) if callable(rumo) else np.tile(np.array(rumo,'f4'),(len(y0),1)); d3=d3+r_.normal(0,jeito,(len(y0),3)); d3-=(d3*n0).sum(1)[:,None]*n0; d3/=np.maximum(np.linalg.norm(d3,axis=1,keepdims=True),1e-6)
  a_,b_,c_=(Ju*Ju).sum(1),(Ju*Jv).sum(1),(Jv*Jv).sum(1); e_,g_=(Ju*d3).sum(1),(Jv*d3).sum(1); det=a_*c_-b_*b_; bom=det>1e-16; det=np.where(bom,det,1); du=(c_*e_-b_*g_)/det; dv=(a_*g_-b_*e_)/det; L_=r_.uniform(*comp,len(y0)); giro=r_.normal(0,.22,len(y0))
  tam=np.hypot(du,dv)*L_; bom&=(tam<140); camada=np.zeros((T,T),'u1')
  for i in np.nonzero(bom)[0]:
    vx,vy=du[i]*L_[i]/2,dv[i]*L_[i]/2; cg,sg_=np.cos(giro[i]),np.sin(giro[i]); q0=(x0[i],y0[i]); q1=(x0[i]+vx,y0[i]+vy); q2=(q1[0]+vx*cg-vy*sg_,q1[1]+vx*sg_+vy*cg); al=int(255*r_.uniform(*alfa)*forca_[i]); pt=np.round(np.array([q0,q1])*16).astype(int); cv2.line(camada,tuple(pt[0]),tuple(pt[1]),al,1,cv2.LINE_AA,4); pt=np.round(np.array([q1,q2])*16).astype(int); cv2.line(camada,tuple(pt[0]),tuple(pt[1]),int(al*.72),1,cv2.LINE_AA,4)
  return camada
lad=smooth(.10,.75,wl[iy_,ix_]); ralo_=1-.35*smooth(.066,.092,zz_[reg_])
for den,n_,comp,rumo,jeito,alfa,sem,cor_ in ((dens_b*lad*ralo_,2900,(.0026,.0052),(0,-.93,.22),.34,(.28,.85),21,(34,36,43)),(dens_b*lad*ralo_,1700,(.0020,.0040),(0,-.90,.30),.45,(.22,.55),22,(104,112,128)),(dens_t*lad,900,(.0045,.0090),(0,-.80,-.52),.20,(.3,.85),23,(24,26,32)),(dens_c,3800,(.0040,.0075),(0,-.97,.12),.17,(.45,1.),24,(22,24,30)),(dens_j*lad,3000,(.0030,.0052),(0,-.80,.42),.28,(.4,.95),25,(24,27,34))):
  cm=cv2.GaussianBlur(riscos(den,n_*2,comp,rumo,jeito,alfa,sem),(0,0),.55).astype('f4')/255*1.25; cm*=(ilhas>0)&(~lobo_); m_=cm>0; o_=out[m_].astype('f4'); a_=np.minimum(cm[m_][:,None]*.92,.95); out[m_]=np.clip(o_*(1-a_)+np.array(cor_,'f4')*a_,0,255).astype('u1')
cv2.imwrite('pele.jpg',out,[cv2.IMWRITE_JPEG_QUALITY,90]); cv2.imwrite('pele_p.jpg',cv2.resize(out,(1100,1100),interpolation=cv2.INTER_AREA))
# ---- roupa preta
im=j['images'][7]; bv=j['bufferViews'][im['bufferView']]; o=bv.get('byteOffset',0); r0=cv2.imdecode(np.frombuffer(bytes(g.b[o:o+bv['byteLength']]),'u1'),1); r0=cv2.resize(r0,(2048,2048),interpolation=cv2.INTER_CUBIC)
y=cv2.cvtColor(r0,cv2.COLOR_BGR2GRAY).astype('f4'); suave=cv2.GaussianBlur(y,(0,0),60); d=(y-suave); d=np.where(d>14,14+(d-14)*.1,d); tec=rng.normal(0,1.1,y.shape); ro=np.clip(33+d*.55+tec,8,70); rp=np.stack([ro*1.05,ro*1.0,ro*1.0],2)
cv2.imwrite('roupa.jpg',np.clip(rp,0,255).astype('u1'),[cv2.IMWRITE_JPEG_QUALITY,90])
# ---- olhos com a foto
def troca(i,arq,mime):
  dd=open(arq,'rb').read(); 
  while len(g.b)%4:g.b.append(0)
  j['bufferViews'].append({'buffer':0,'byteOffset':len(g.b),'byteLength':len(dd)}); g.b.extend(dd); j['images'][i]['bufferView']=len(j['bufferViews'])-1; j['images'][i]['mimeType']=mime
# olhos: a parte da frente do globo recebe os olhos da foto
pe=g.prim(1); ve=g.acc(pe['attributes']['POSITION']); ue=g.acc(pe['attributes']['TEXCOORD_0']); fe=g.acc(pe['indices']).reshape(-1,3).astype(int)
print('olho uv',ue.min(0),ue.max(0),'z',ve[:,2].min(),ve[:,2].max()); print(np.round(np.hstack([ve,ue])[:48],3).tolist()[:6])
troca(0,'pele.jpg','image/jpeg'); troca(7,'roupa.jpg','image/jpeg')
lum=cv2.cvtColor(cv2.resize(out,(1024,1024),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY).astype('f4'); lum=cv2.GaussianBlur(lum,(0,0),2)
ru=.62+.38*smooth(95,45,lum); cb=cv2.GaussianBlur(cv2.resize(cab_m,(1024,1024),interpolation=cv2.INTER_AREA),(0,0),1.2); cv2.imwrite('asp.png',np.stack([np.zeros_like(ru),ru*255,255*(1-cb)],2).clip(0,255).astype('u1'))
j['images'].append({'name':'aspereza','mimeType':'image/png','bufferView':0}); troca(len(j['images'])-1,'asp.png','image/png'); j['textures'].append({'sampler':0,'source':len(j['images'])-1})
pb=j['materials'][0]['pbrMetallicRoughness']; pb['roughnessFactor']=1; pb['metallicRoughnessTexture']={'index':len(j['textures'])-1}
# sem sobrancelha e sem peruca: as da foto já estão na pele
for me in j['meshes']: me['primitives']=[p for p in me['primitives'] if p['material'] not in (2,3,6)]
# ---- olhos: a frente do globo recebe os olhos da foto, com a sombra dos cílios e o reflexo dela
SE=1024; e=cv2.resize(cv2.imread('1.png',-1),(SE,SE),interpolation=cv2.INTER_CUBIC).astype('f4'); po=np.zeros((SE,SE,2),'f4'); ho=np.zeros((SE,SE),bool)
for t_ in fe:
  q_=ue[t_]*SE; A_=ve[t_][:,:2]; x0,y0=np.maximum(np.floor(q_.min(0)-2).astype(int),0); x1,y1=np.minimum(np.ceil(q_.max(0)+2).astype(int),SE-1); X_,Y_=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5); (a0,a1),(b0,b1),(c0,c1)=q_; d_=(b1-c1)*(a0-c0)+(c0-b0)*(a1-c1)
  if abs(d_)<1e-9: continue
  l0=((b1-c1)*(X_-c0)+(c0-b0)*(Y_-c1))/d_; l1=((c1-a1)*(X_-c0)+(a0-c0)*(Y_-c1))/d_; l2=1-l0-l1; k_=(l0>=-.04)&(l1>=-.04)&(l2>=-.04); sl=slice(y0,y1+1),slice(x0,x1+1); po[sl][k_]=(l0[...,None]*A_[0]+l1[...,None]*A_[1]+l2[...,None]*A_[2])[k_]; ho[sl]|=k_
ox=((po[...,0]/PX+W/2-cb0[0])/esc+ca[0]).astype('f4'); oy=(((CY-po[...,1])/PX+H/2-cb0[1])/esc+ca[1]).astype('f4')
longe=cv2.distanceTransform((mo==0).astype('u1'),cv2.DIST_L2,5); wo=smooth(20,12,cv2.remap(longe,ox,oy,cv2.INTER_LINEAR))*ho; vo=cv2.remap(foto,ox,oy,cv2.INTER_CUBIC).astype('f4')
# por trás da pálpebra: o mesmo branco, na sombra
e[...,:3]=np.array([92,100,112],'f4'); e[...,:3]=e[...,:3]*(1-wo[...,None])+vo*wo[...,None]; e[...,3]=255; ex=estica(np.clip(e[...,:3],0,255).astype('u1'),ho.astype('u1')); e[...,:3]=np.where(ho[...,None],e[...,:3],ex)
cv2.imwrite('olhos.jpg',np.clip(e[...,:3],0,255).astype('u1'),[cv2.IMWRITE_JPEG_QUALITY,94]); troca(1,'olhos.jpg','image/jpeg'); mo_=j['materials'][1]; mo_['alphaMode']='OPAQUE'; mo_.pop('alphaCutoff',None); mo_['pbrMetallicRoughness']['roughnessFactor']=.5
# ---- volume do cabelo: camadas finas de fios por cima do couro cabeludo
import copy
p0=g.prim(0); v=g.acc(p0['attributes']['POSITION']); n=g.acc(p0['attributes']['NORMAL']); uv=g.acc(p0['attributes']['TEXCOORD_0']); f=g.acc(p0['indices']).reshape(-1,3).astype(int)
L=cv2.GaussianBlur(cv2.cvtColor(out,cv2.COLOR_BGR2GRAY),(0,0),12)
ux=np.clip((uv*T).astype(int),0,T-1); lv=L[ux[:,1],ux[:,0]].astype(float)
ph=smooth(80,50,lv)*smooth(.75,.35,n[:,2])*smooth(1.632,1.655,v[:,1])*(uv[:,0]>.6)*(uv[:,1]<.86)
# orelha fora
ph*=~((np.abs(v[:,0])>.077)&(v[:,1]<1.632)); 
_,ix=np.unique(np.round(v,5),axis=0,return_inverse=True); ix=ix.ravel(); 
for _k in range(2):
  M=np.zeros(ix.max()+1);C=np.zeros(ix.max()+1); fm=ph[f].mean(1)
  for k in range(3): np.add.at(M,ix[f[:,k]],fm);np.add.at(C,ix[f[:,k]],1)
  ph=np.minimum((M/np.maximum(C,1))[ix],1)
tri=f[ph[f].min(1)>.25]; ids,inv=np.unique(tri,return_inverse=True); print('cabelo',len(tri))
def novo(arr,tipo,ct,alvo=34962):
  while len(g.b)%4:g.b.append(0)
  raw=arr.tobytes(); j['bufferViews'].append({'buffer':0,'byteOffset':len(g.b),'byteLength':len(raw),'target':alvo}); g.b.extend(raw)
  A={'bufferView':len(j['bufferViews'])-1,'componentType':ct,'count':len(arr),'type':tipo}
  if tipo=='VEC3':A['min']=arr.min(0).tolist();A['max']=arr.max(0).tolist()
  j['accessors'].append(A); return len(j['accessors'])-1
S=2048; ruido=cv2.GaussianBlur(rng.normal(0,1,(S,S)).astype('f4'),(0,0),sigmaX=1.3,sigmaY=.8); rk=np.argsort(np.argsort(ruido.ravel())).reshape(S,S)/(S*S)
cc=cv2.resize(out,(S,S),interpolation=cv2.INTER_AREA).astype('f4')*(.8+.3*rk[...,None]); uso=np.zeros((S,S),'u1'); cv2.fillPoly(uso,[(uv[t]*S).astype(int) for t in tri],1); uso=cv2.dilate(uso,np.ones((9,9))); cv2.imwrite('fios.png',(np.dstack([np.clip(cc,0,255),rk*255])*uso[...,None]).astype('u1'),[cv2.IMWRITE_PNG_COMPRESSION,9])
j['images'].append({'name':'fios','mimeType':'image/png','bufferView':0}); troca(len(j['images'])-1,'fios.png','image/png'); j['textures'].append({'sampler':0,'source':len(j['images'])-1}); tx=len(j['textures'])-1
at=p0['attributes']; jo=novo(g.acc(at['JOINTS_0'])[ids],'VEC4',j['accessors'][at['JOINTS_0']]['componentType']); we=novo(g.acc(at['WEIGHTS_0'])[ids],'VEC4',5126); no=novo(n[ids].astype('<f4'),'VEC3',5126); uu=novo(uv[ids].astype('<f4'),'VEC2',5126); ii=novo(inv.reshape(-1).astype('<u2'),'SCALAR',5123,34963)
j['accessors'].append({'componentType':5126,'count':len(ids),'type':'VEC3','min':[0,0,0],'max':[0,0,0]}); zero=len(j['accessors'])-1
corpo_m=[m for m in j['meshes'] if any(p['material']==0 for p in m['primitives'])][0]; NT=len(p0['targets']); cam=0
for k in range(cam):
  h=(k+1)/cam*.0026; vv=v[ids]+n[ids]*(h*ph[ids])[:,None]+np.array([0,-.0004*(k/cam)**2,0])
  j['materials'].append({'name':f'Fios{k}','alphaMode':'MASK','alphaCutoff':round(.35+.5*(k/cam),3),'pbrMetallicRoughness':{'baseColorTexture':{'index':tx},'baseColorFactor':[.9]*3+[1],'metallicFactor':0,'roughnessFactor':.85}})
  corpo_m['primitives'].append({'attributes':{'POSITION':novo(vv.astype('<f4'),'VEC3',5126),'NORMAL':no,'TEXCOORD_0':uu,'JOINTS_0':jo,'WEIGHTS_0':we},'indices':ii,'material':len(j['materials'])-1,'targets':[{'POSITION':zero} for _ in range(NT)]})
j['materials'][4]['pbrMetallicRoughness']['baseColorFactor']=[.86,.80,.70,1]; j['materials'][5]['pbrMetallicRoughness']['baseColorFactor']=[.42,.34,.33,1]; j['materials'][4]['pbrMetallicRoughness']['roughnessFactor']=.6; j['materials'][5]['pbrMetallicRoughness']['roughnessFactor']=.8
v0m=j['extensions']['VRMC_vrm']['meta']; v0m['name']='TF Libras - Pessoa'; v0m['authors']=['TF Eventos','AutoLibras Tradutor']; v0m['copyrightInformation']='Pessoa fictícia gerada por IA para a TF Eventos, sobre modelo CC0 do AutoLibras Tradutor (MakeHuman).'
# descarta as imagens antigas que ninguém usa mais
vivas=set()
for a in j['accessors']:
  if 'bufferView' in a: vivas.add(a['bufferView'])
  if 'sparse' in a: vivas|={a['sparse']['indices']['bufferView'],a['sparse']['values']['bufferView']}
usadas={p['material'] for me in j['meshes'] for p in me['primitives']}
for i in (2,3,6): j['images'][i]['bufferView']=j['images'][1]['bufferView']; j['images'][i]['mimeType']='image/jpeg'
vivas|={im['bufferView'] for im in j['images']}
nb=bytearray(); mapa={}; nv=[]
for i,bv in enumerate(j['bufferViews']):
  if i not in vivas: continue
  while len(nb)%4: nb.append(0)
  o=bv.get('byteOffset',0); d=g.b[o:o+bv['byteLength']]; mapa[i]=len(nv); nv.append({**bv,'byteOffset':len(nb)}); nb.extend(d)
for a in j['accessors']:
  if 'bufferView' in a: a['bufferView']=mapa[a['bufferView']]
  if 'sparse' in a:
    for q in ('indices','values'): a['sparse'][q]['bufferView']=mapa[a['sparse'][q]['bufferView']]
for im in j['images']: im['bufferView']=mapa[im['bufferView']]
j['bufferViews']=nv; g.b=nb
while len(g.b)%4:g.b.append(0)
j['buffers'][0]['byteLength']=len(g.b); J=json.dumps(j,separators=(',',':'),ensure_ascii=False).encode(); J+=b' '*(-len(J)%4)
open('novo.vrm','wb').write(b'glTF'+struct.pack('<II',2,28+len(J)+len(g.b))+struct.pack('<I',len(J))+b'JSON'+J+struct.pack('<I',len(g.b))+b'BIN\0'+g.b); print(len(g.b)/1e6)
