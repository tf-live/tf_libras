import numpy as np,cv2,pickle,json
from glb import *
W,H,VW,CY=870,1380,.23,1.59; PX=VW/W; T=4096
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
rng=np.random.default_rng(7)
B=np.load('bake.npz'); tex,hit,zb=B['tex'],B['hit'],B['zb']; q=np.load('params.npy'); esc,ca,cb=q[0],q[1:3],q[3:5]
j,b,LP,LA=pickle.load(open('estado.pkl','rb')); g=Glb.__new__(Glb); g.j,g.b=j,bytearray(b)
U=np.arange(T)/T; hit[int(.33*T):int(.48*T),:int(.17*T)]=0; hit[int(.85*T):,int(.74*T):]=0
foto=cv2.imread('foto.png')[:,:,:3]; fl=cv2.cvtColor(foto,cv2.COLOR_BGR2LAB).astype('f4')
# máscaras da foto: pessoa, cabelo, camiseta
bg=foto[5:60,5:60].reshape(-1,3).mean(0); pes=(np.abs(foto-bg).max(2)>26).astype('u1'); pes=cv2.morphologyEx(pes,cv2.MORPH_CLOSE,np.ones((9,9)))
gola=np.zeros((H,W),'u1'); cv2.fillPoly(gola,[np.array([[0,1060],[165,1060],[120,1130],[175,1225],[280,1300],[430,1330],[590,1300],[700,1225],[765,1130],[715,1055],[870,1060],[870,1380],[0,1380]])],1)
val=pes&(1-cv2.dilate(gola,np.ones((25,25))))
# olhos: pele por cima, sem o globo pintado
oe=[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7]; od=[263,466,388,387,386,385,384,398,362,382,381,380,374,373,390,249]
mo=np.zeros((H,W),'u1')
for o in (oe,od): cv2.fillPoly(mo,[LP[o].astype(int)],255)
pele=cv2.inpaint(foto,cv2.dilate(mo,np.ones((3,3))),5,cv2.INPAINT_TELEA)
# tudo fora da pessoa recebe a cor da borda mais próxima
def estica(im,ok):
  _,lab=cv2.distanceTransformWithLabels((1-ok).astype('u1'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
  ys,xs=np.nonzero(ok); m=np.zeros(lab.max()+1,int); m[lab[ys,xs]]=np.arange(len(ys)); k=m[lab]; return im[ys[k],xs[k]]
ok=cv2.erode(val,np.ones((19,19))); cheia=estica(pele,ok)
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
P=tex[...,:3]; N=tex[...,3:]; N=N/np.maximum(np.linalg.norm(N,axis=2,keepdims=True),1e-6)
ax=P[...,0]/PX+W/2; ay=(CY-P[...,1])/PX+H/2
fx=((ax-cb[0])/esc+ca[0]).astype('f4'); fy=((ay-cb[1])/esc+ca[1]).astype('f4')
# nos lados da cabeça, amostra um pouco para dentro da borda
dist=cv2.distanceTransform(val,cv2.DIST_L2,5)
cor=cv2.remap(cheia,fx,fy,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
prof=cv2.remap(zb,ax.astype('f4'),ay.astype('f4'),cv2.INTER_NEAREST,borderMode=cv2.BORDER_CONSTANT,borderValue=-1e9)
vis=(prof-P[...,2]<.004)|(N[...,2]<.5)   # não escondido por outra parte
frente=smooth(-.30,.02,N[...,2])
# cabelo de trás e dos lados: cor do cabelo com fios
cab=fl[...,0]<88; reg=np.zeros((H,W),bool); reg[60:300,120:740]=1; hc=np.median(foto[reg&cab&(pes>0)],0)
fio=cv2.GaussianBlur(rng.normal(0,1,(T,T)).astype('f4'),(0,0),sigmaX=9,sigmaY=.9); fio/=fio.std(); cabelo=np.clip(hc+fio[...,None]*7,8,90)
lado_y=fy; # abaixo da nuca, some para pele
lin=smooth(720,560,fy+np.clip(-P[...,2]+.03,0,.09)/PX/esc*-1.1)   # linha do cabelo desce para trás
atras=corpo*(1-lin[...,None])+cabelo*lin[...,None]
w=(frente*smooth(1235,1120,fy))[...,None]
res=cor*w+atras*(1-w)
m=(hit&vis).astype('f4'); m*=smooth(1.462,1.485,P[...,1]); m=cv2.GaussianBlur(m,(0,0),2)/np.maximum(cv2.GaussianBlur(hit.astype('f4'),(0,0),2),.05)*hit; m=m[...,None]
out=corpo*(1-m)+res*m
out=np.clip(out,0,255).astype('u1')
# espalha as bordas da ilha para não aparecer costura
nh=(~hit).astype('u1'); borda=cv2.dilate(hit.astype('u1'),np.ones((17,17)))&nh; e=estica(out,hit.astype('u1')); out[borda>0]=e[borda>0]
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
ru=.62+.38*smooth(95,45,lum); cv2.imwrite('asp.png',np.stack([np.zeros_like(ru),ru*255,np.full_like(ru,255)],2).astype('u1'))
j['images'].append({'name':'aspereza','mimeType':'image/png','bufferView':0}); troca(len(j['images'])-1,'asp.png','image/png'); j['textures'].append({'sampler':0,'source':len(j['images'])-1})
pb=j['materials'][0]['pbrMetallicRoughness']; pb['roughnessFactor']=1; pb['metallicRoughnessTexture']={'index':len(j['textures'])-1}
# sem sobrancelha e sem peruca: as da foto já estão na pele
for me in j['meshes']: me['primitives']=[p for p in me['primitives'] if p['material'] not in (2,3,6)]
# ---- olhos vivos: íris mais escura, sombra da pálpebra e reflexo de luz
e=cv2.imread('1.png',-1).astype('f4'); yy,xx=np.mgrid[0:512,0:512]
for cx,cy in ((362,152),(149,363)):
  R=np.hypot(xx-cx,yy-cy); iris=smooth(62,54,R); e[...,:3]*=(1-.38*iris)[...,None]
  dentro=smooth(150,140,R); sombra=smooth(cy-20,cy-75,yy)*dentro; e[...,:3]*=(1-.5*sombra)[...,None]
  branco=dentro*(1-iris)*(1-sombra); e[...,:3]+=((np.array([218,224,230])-e[...,:3])*.45)*branco[...,None]
  br=smooth(13,7,np.hypot(xx-(cx-20),yy-(cy-24))); e[...,:3]=e[...,:3]*(1-br[...,None])+250*br[...,None]
cv2.imwrite('olhos.png',np.clip(e,0,255).astype('u1')); troca(1,'olhos.png','image/png')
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
j['materials'][4]['pbrMetallicRoughness']['baseColorFactor']=[.75,.7,.68,1]; j['materials'][5]['pbrMetallicRoughness']['baseColorFactor']=[.42,.24,.24,1]
v0m=j['extensions']['VRMC_vrm']['meta']; v0m['name']='TF Libras - Pessoa'; v0m['authors']=['TF Eventos','AutoLibras Tradutor']; v0m['copyrightInformation']='Pessoa fictícia gerada por IA para a TF Eventos, sobre modelo CC0 do AutoLibras Tradutor (MakeHuman).'
# descarta as imagens antigas que ninguém usa mais
vivas=set()
for a in j['accessors']:
  if 'bufferView' in a: vivas.add(a['bufferView'])
  if 'sparse' in a: vivas|={a['sparse']['indices']['bufferView'],a['sparse']['values']['bufferView']}
usadas={p['material'] for me in j['meshes'] for p in me['primitives']}
for i in (2,3,6): j['images'][i]['bufferView']=j['images'][1]['bufferView']; j['images'][i]['mimeType']='image/png'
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
