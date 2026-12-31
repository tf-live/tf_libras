"""Acerta o lado do rosto na pessoa pronta: maxilar e orelha na largura da foto, a costeleta no lugar dela e pele limpa na orelha.
Uso: python3 lado.py pessoa.vrm saida.vrm [pessoa-leve.vrm saida-leve.vrm]

A foto é de frente. O que fica do contorno do rosto para fora, nela, é orelha; a costeleta é a faixa que se vê de raspão, bem no contorno."""
import json,struct,sys,os,numpy as np,cv2
aqui=os.path.dirname(os.path.abspath(__file__)); FOTO=os.environ.get('FOTO',os.path.join(aqui,'foto.png'))
W,H,VW,CY=870,1380,.23,1.59; PX=VW/W; ESC,CA,CB=.8180698381876439,(435.46729581,676.25696775),(433.82580306,774.73683786)   # semelhança foto -> pessoa, de pessoa.py
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def curva(x,L): L=np.array(sorted(L)); return np.interp(x,L[:,0],L[:,1])
def pega(im,u,w):
  n=-len(u)%4096; r=lambda a:np.pad(a,(0,n)).astype('f4').reshape(-1,4096); return cv2.remap(im,r(u),r(w),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE).reshape(-1,im.shape[2])[:len(u)]
def na_foto(x,y): return ((x/PX+W/2)-CB[0])/ESC+CA[0],(((CY-y)/PX+H/2)-CB[1])/ESC+CA[1]
class Modelo:
  def __init__(s,arq):
    d=open(arq,'rb').read(); n=struct.unpack('<I',d[12:16])[0]; s.j=json.loads(d[20:20+n]); o=20+n; m=struct.unpack('<I',d[o:o+4])[0]; s.b=bytearray(d[o+8:o+8+m]); s.p=s.j['meshes'][0]['primitives'][0]; s.im=s.j['textures'][s.j['materials'][s.p['material']]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
    a=s.p['attributes']; s.v,s.n,s.uv=[s.le(a[k]).astype(float) for k in('POSITION','NORMAL','TEXCOORD_0')]; s.f=s.le(s.p['indices']).reshape(-1,3).astype(int); v=s.j['bufferViews'][s.j['images'][s.im]['bufferView']]; o=v.get('byteOffset',0); s.tex=cv2.imdecode(np.frombuffer(bytes(s.b[o:o+v['byteLength']]),'u1'),1)
  def onde(s,i): a=s.j['accessors'][i]; v=s.j['bufferViews'][a['bufferView']]; t,k=np.dtype({5126:'<f4',5123:'<u2',5125:'<u4'}[a['componentType']]),{'SCALAR':1,'VEC2':2,'VEC3':3}[a['type']]; return a,v.get('byteOffset',0)+a.get('byteOffset',0),v.get('byteStride',0) or t.itemsize*k,t,k
  def le(s,i): a,o,st,t,k=s.onde(i); q=np.lib.stride_tricks.as_strided(np.frombuffer(bytes(s.b[o:o+st*(a['count']-1)+t.itemsize*k]),'u1'),(a['count'],t.itemsize*k),(st,1)); return np.frombuffer(q.tobytes(),t).reshape(-1,k).copy()
  def poe(s,i,x):
    a,o,st,t,k=s.onde(i); x=x.astype(t)
    for q in range(len(x)): s.b[o+q*st:o+q*st+t.itemsize*k]=x[q].tobytes()
    if 'min' in a: a['min']=x.min(0).tolist(); a['max']=x.max(0).tolist()
  def pinta(s,q=92):
    d=cv2.imencode('.jpg',s.tex,[cv2.IMWRITE_JPEG_QUALITY,q])[1].tobytes()
    v=s.j['bufferViews'][s.j['images'][s.im]['bufferView']]; o,n=v.get('byteOffset',0),v['byteLength']; d+=b'\0'*(-len(d)%4); fim=o+n+(-n%4); falta=len(d)-(fim-o)
    s.b[o:fim]=d; v['byteLength']=len(d)
    for w in s.j['bufferViews']:
      if w is not v and w.get('byteOffset',0)>=fim: w['byteOffset']+=falta
  def salva(s,arq):
    s.j.setdefault('extras',{}).setdefault('tfPessoa',{})['smile']=SORRISO
    s.j['buffers'][0]['byteLength']=len(s.b); J=json.dumps(s.j,separators=(',',':'),ensure_ascii=False).encode(); J+=b' '*(-len(J)%4); s.b+=b'\0'*(-len(s.b)%4); open(arq,'wb').write(b'glTF'+struct.pack('<II',2,28+len(J)+len(s.b))+struct.pack('<I',len(J))+b'JSON'+J+struct.pack('<I',len(s.b))+b'BIN\0'+s.b)
SORRISO=.3   # o rosto da foto tem meio sorriso; este peso de mouthFrown o desfaz, e o programa usa na pergunta e na negação
# ---- forma: o maxilar desce reto da orelha até a altura da boca, e a orelha abre 1,4 cm
def forma(v):
  x,y,z=v.T; a=np.abs(x); sg=np.sign(x); d=np.zeros(len(v))
  d+=curva(y,[(1.498,0),(1.508,.0005),(1.519,.0017),(1.528,.0028),(1.5365,.0035),(1.545,.0037),(1.553,.0034),(1.565,.0024),(1.585,.0012),(1.612,.0004),(1.63,0)])*curva(z,[(-.03,0),(-.01,.12),(.01,.45),(.03,.85),(.045,1),(.062,1),(.076,.80),(.090,.42),(.104,.12),(.116,0)])*smooth(.030,.052,a)
  m=smooth(1.5450,1.5560,y)*smooth(1.6135,1.6030,y)*smooth(.0600,.0480,z)*smooth(-.020,-.006,z); d+=np.maximum(a-.0665,0)*.26*m
  w=v.copy(); w[:,0]+=sg*d; return w,d
def normais(v,f):
  _,ix=np.unique(np.round(v,5),axis=0,return_inverse=True); ix=ix.ravel(); n=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]); N=np.zeros((ix.max()+1,3))
  for k in range(3): np.add.at(N,ix[f[:,k]],n)
  N=N[ix]; return N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-12)
# ---- cada ponto da textura: posição e normal, só no lado da cabeça
def espalha(M,T):
  v,f=M.v,M.f; c=v[f]; k=(np.abs(c[:,:,0]).max(1)>.024)&(np.abs(c[:,:,0]).max(1)<.12)&(c[:,:,1].max(1)>1.48)&(c[:,:,1].min(1)<1.65)&(c[:,:,2].max(1)>-.045)&(c[:,:,2].min(1)<.130); out=np.zeros((T,T,6),'f4'); hit=np.zeros((T,T),bool)
  for t in f[k]:
    q=M.uv[t]*T; x0,y0=np.maximum(np.floor(q.min(0)-1).astype(int),0); x1,y1=np.minimum(np.ceil(q.max(0)+1).astype(int),T-1); X,Y=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5); (ax,ay),(bx,by),(cx,cy)=q; d=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
    if abs(d)<1e-9 or x1<x0 or y1<y0: continue
    l0=((by-cy)*(X-cx)+(cx-bx)*(Y-cy))/d; l1=((cy-ay)*(X-cx)+(ax-cx)*(Y-cy))/d; l2=1-l0-l1; m=(l0>=-.03)&(l1>=-.03)&(l2>=-.03); A=np.concatenate([v[t],M.n[t]],1); s=slice(y0,y1+1),slice(x0,x1+1); out[s][m]=(l0[...,None]*A[0]+l1[...,None]*A[1]+l2[...,None]*A[2])[m]; hit[s]|=m
  return out[...,:3],out[...,3:],hit
def pintura(M,ver=None):
  T=M.tex.shape[0]; P,N,hit=espalha(M,T); N=N/np.maximum(np.linalg.norm(N,axis=2,keepdims=True),1e-6); x,y,z=P[...,0],P[...,1],P[...,2]; a=np.abs(x); foto=cv2.imread(FOTO)[:,:,:3]; fx,fy=na_foto(x,y); out=M.tex.astype('f4')
  # a orelha da foto: por dentro ela começa logo depois da linha escura da costeleta; por fora, a pessoa acaba
  dentro={-1:[(488,104),(512,110),(536,111),(560,110),(584,110),(608,112),(632,115),(656,117),(680,118),(704,121),(728,122),(752,124),(764,128)],1:[(488,766),(512,756),(536,749),(560,748),(584,748),(608,748),(632,749),(656,746),(680,745),(704,743),(728,742),(752,740),(764,739)]}
  bg=foto[5:60,5:60].reshape(-1,3).mean(0); pes=cv2.erode((np.abs(foto.astype(float)-bg).max(2)>30).astype('u1'),np.ones((9,9))); fora={s_:[(r,(np.nonzero(pes[r])[0][0] if s_<0 else np.nonzero(pes[r])[0][-1])) for r in range(504,752,8)] for s_ in(-1,1)}
  suave=cv2.GaussianBlur(foto,(0,0),1.2).astype('f4'); nova=np.zeros_like(out); reg=hit&(a>.056)&(y>1.532)&(y<1.6165)&(z<.070)&(z>-.045)
  for s_ in(-1,1):
    q=reg&(np.sign(x)==s_); u,w=fx[q],np.clip(fy[q],506,742); i_,o_=curva(w,dentro[s_]),curva(w,fora[s_]); e_,d_=np.minimum(i_,o_),np.maximum(i_,o_); u=np.clip(u,e_,d_); nova[q]=pega(suave,u,w)
  # o tom: a mesma passagem de foto para pele que a bochecha já tem
  b_=hit&(N[...,2]>.55)&(y>1.556)&(y<1.592)&(z>.080)&(a>.026); g0=pega(suave,fx[b_],fy[b_]); ganho=np.median(out[b_]/np.maximum(g0,1),0) if b_.sum()>500 else np.ones(3); print('tom da pele em relação à foto (azul, verde, vermelho):',ganho.round(3),int(b_.sum()),'pontos'); nova*=ganho
  # atrás e embaixo da orelha entra menos luz
  nova*=(1-.30*smooth(.05,-.55,N[...,2])-.18*smooth(1.5520,1.5400,y))[...,None]
  po=smooth(.0655,.0600,z)*smooth(1.5340,1.5420,y)*(smooth(1.6070,1.6000,y)+(smooth(1.6160,1.6115,y)-smooth(1.6070,1.6000,y))*smooth(.0715,.0750,a))*smooth(.056,.061,a)*np.maximum(smooth(.029,.038,z),smooth(.0695,.0735,a))*reg; po=cv2.GaussianBlur(po.astype('f4'),(0,0),T/4096*2)*hit; out+=(nova-out)*po[...,None]
  # ---- costeleta: da têmpora até a barba, encostada no contorno
  frente=curva(y,[(1.523,.0780),(1.538,.0820),(1.5495,.0815),(1.5560,.0815),(1.5625,.0800),(1.5668,.0765),(1.5711,.0725),(1.5780,.0693),(1.5860,.0693),(1.5971,.0718),(1.6057,.0745),(1.6187,.0790),(1.6273,.0880),(1.640,.0940)]); tras=curva(y,[(1.523,.0400),(1.538,.0520),(1.545,.0590),(1.550,.0628),(1.560,.0628),(1.572,.0612),(1.600,.0600),(1.611,.0560),(1.620,.0400)])
  dens=smooth(-.0015,.0065,frente-z)*smooth(-.0008,.0030,z-tras)*smooth(1.5230,1.5450,y)*smooth(1.6360,1.6200,y)*(a>.045)*hit*curva(y,[(1.530,.30),(1.548,.32),(1.560,.38),(1.573,.52),(1.588,.74),(1.604,1.),(1.64,1.)]); rg=np.random.default_rng(12); falha=cv2.resize(cv2.GaussianBlur(rg.normal(0,1,(T//16,T//16)).astype('f4'),(0,0),1.5),(T,T),interpolation=cv2.INTER_CUBIC); falha/=falha.std(); dens*=np.clip(1+.16*falha,.5,1.3)
  s_=(dens*(.34+.30*smooth(1.584,1.608,y)))[...,None].astype('f4'); out+=(np.array([33,35,44],'f4')-out)*s_
  # fios
  iy,ix=np.nonzero(dens>.04); J=lambda dy,dx:P[np.clip(iy+dy,0,T-1),np.clip(ix+dx,0,T-1)]; du_,dv_=(J(0,1)-J(0,-1))/2,(J(1,0)-J(-1,0))/2; area=np.minimum(np.linalg.norm(np.cross(du_,dv_),axis=1),4e-8); borda=hit[np.clip(iy+3,0,T-1),ix]&hit[np.clip(iy-3,0,T-1),ix]&hit[iy,np.clip(ix+3,0,T-1)]&hit[iy,np.clip(ix-3,0,T-1)]; area*=borda
  def fios(n,comp,rumo,jeito,alfa,cor,sem):
    r=np.random.default_rng(sem); p=dens[iy,ix]*area; p=p/p.sum(); k=r.choice(len(iy),n,p=p); d3=np.tile(np.array(rumo,float),(n,1))+r.normal(0,jeito,(n,3)); n0=N[iy[k],ix[k]].astype(float); d3-=(d3*n0).sum(1)[:,None]*n0; d3/=np.maximum(np.linalg.norm(d3,axis=1,keepdims=True),1e-6); A,B=du_[k].astype(float),dv_[k].astype(float); aa,ab,bb=(A*A).sum(1),(A*B).sum(1),(B*B).sum(1); e,g=(A*d3).sum(1),(B*d3).sum(1); det=aa*bb-ab*ab; bom=det>1e-18; det=np.where(bom,det,1); U,V=(bb*e-ab*g)/det,(aa*g-ab*e)/det; L=r.uniform(*comp,n); bom&=np.hypot(U,V)*L<T/28; giro=r.normal(0,.22,n); cm=np.zeros((T,T),'u1')
    for i in np.nonzero(bom)[0]:
      vx,vy=U[i]*L[i]/2,V[i]*L[i]/2; c,s=np.cos(giro[i]),np.sin(giro[i]); q=np.array([[ix[k[i]],iy[k[i]]]]*3,float); q[1]+=[vx,vy]; q[2]=q[1]+[vx*c-vy*s,vx*s+vy*c]; al=int(255*r.uniform(*alfa)*(.30+.70*min(dens[iy[k[i]],ix[k[i]]],1))); q=np.round(q*16).astype(int); cv2.line(cm,tuple(map(int,q[0])),tuple(map(int,q[1])),al,1,cv2.LINE_AA,4); cv2.line(cm,tuple(map(int,q[1])),tuple(map(int,q[2])),int(al*.7),1,cv2.LINE_AA,4)
    m=(np.minimum(cv2.GaussianBlur(cm,(0,0),.55).astype('f4')/255*1.2,.92)*hit)[...,None]; out[:]=out+(np.array(cor,'f4')-out)*m
  fios(4300,(.0032,.0064),(0,-.96,.10),.18,(.40,.95),(22,24,30),31); fios(1500,(.0025,.0050),(0,-.93,.20),.35,(.25,.60),(70,76,90),32)
  mud=np.maximum(po,cv2.dilate((dens>.01).astype('f4'),np.ones((int(T/512)*2+1,)*2)))*hit; out=np.clip(out,0,255); r=out*mud[...,None]+M.tex.astype('f4')*(1-mud[...,None])
  # para fora da ilha da textura vai a cor da beirada, senão aparece costura
  bd=cv2.dilate(hit.astype('u1'),np.ones((17,17)))&(~hit).astype('u1'); _,lab=cv2.distanceTransformWithLabels((~hit).astype('u1'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL); ys,xs=np.nonzero(hit); mp=np.zeros(lab.max()+1,int); mp[lab[ys,xs]]=np.arange(len(ys)); yb,xb=np.nonzero(bd); k=mp[lab[yb,xb]]; ok=mud[ys[k],xs[k]]>.02; livre=ilhas(M,T)==0; ok&=livre[yb,xb]; r[yb[ok],xb[ok]]=r[ys[k][ok],xs[k][ok]]
  mf=mud.copy(); mf[yb[ok],xb[ok]]=1; M.tex=np.clip(r,0,255).astype('u1'); return mf
def ilhas(M,T): im=np.zeros((T,T),'u1'); cv2.fillPoly(im,[t for t in np.round(M.uv[M.f]*T).astype(np.int32)],1); return im
def molda(M):
  w,d=forma(M.v); n0,n1=normais(M.v,M.f),normais(w,M.f); k=smooth(0,.0004,d)[:,None]; perto=smooth(.0,.0002,np.linalg.norm(n1-n0,axis=1))[:,None]; k=np.maximum(k,perto); n=M.n+(n1-n0)*k; M.v=w; M.n=n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9); a=M.p['attributes']; M.poe(a['POSITION'],M.v); M.poe(a['NORMAL'],M.n); print('maior passo',round(d.max()*1000,1),'mm em',int((d>.0002).sum()),'pontos')
if __name__=='__main__':
  a=sys.argv[1:]; M=Modelo(a[0]); m=pintura(M); molda(M); M.pinta(90); M.salva(a[1]); print(a[1],M.tex.shape)
  if len(a)>3:
    L=Modelo(a[2]); t=L.tex.shape[0]; p=cv2.resize(m.astype('f4'),(t,t),interpolation=cv2.INTER_AREA)[...,None]; n=cv2.resize(M.tex,(t,t),interpolation=cv2.INTER_AREA).astype('f4'); L.tex=np.clip(L.tex.astype('f4')*(1-p)+n*p,0,255).astype('u1'); molda(L); L.pinta(88); L.salva(a[3]); print(a[3],L.tex.shape)
