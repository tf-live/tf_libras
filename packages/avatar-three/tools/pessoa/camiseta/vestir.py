"""Troca a manga colada: antebraço de pele à mostra, mão emendada nele e só a gola da roupa antiga. A camiseta nova é outra malha."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,cv2,json,struct
from glb import Glb
from antebraco import forma,anel_da_mao,NT,smooth
from pele_braco import faz
from rast import normais
CORTE=.7090
def abre(arq=OBRA+'/novo.vrm'):
    g=Glb(arq); g.nomes=[g.j['nodes'][i]['name'] for i in g.j['skins'][0]['joints']]; return g
def novo(g,arr,tipo,ct,tg=34962):
    while len(g.b)%4:g.b.append(0)
    raw=arr.tobytes(); g.j['bufferViews'].append({'buffer':0,'byteOffset':len(g.b),'byteLength':len(raw),'target':tg}); g.b.extend(raw); A={'bufferView':len(g.j['bufferViews'])-1,'componentType':ct,'count':len(arr),'type':tipo}
    if tipo=='VEC3':A['min']=arr.min(0).tolist();A['max']=arr.max(0).tolist()
    g.j['accessors'].append(A); return len(g.j['accessors'])-1
def imagem(g,dados,nome):
    while len(g.b)%4:g.b.append(0)
    j=g.j; j['bufferViews'].append({'buffer':0,'byteOffset':len(g.b),'byteLength':len(dados)}); g.b.extend(dados); j['images'].append({'name':nome,'mimeType':'image/jpeg','bufferView':len(j['bufferViews'])-1}); j['textures'].append({'sampler':0,'source':len(j['images'])-1}); return len(j['textures'])-1
def denso(g,p):
    a=p['attributes']; JO,WE=g.acc(a['JOINTS_0']),g.acc(a['WEIGHTS_0']).astype(float); D=np.zeros((len(JO),len(g.nomes)))
    for k in range(4): np.add.at(D,(np.arange(len(JO)),JO[:,k]),WE[:,k])
    return D/D.sum(1,keepdims=True)
def top4(D): i=np.argsort(-D,1)[:,:4]; w=np.take_along_axis(D,i,1); w/=w.sum(1,keepdims=True); return i.astype('u1'),w.astype('<f4')
def grava(g,p,P,N,U,F,D,alvos=None):
    a,w=top4(D); p['attributes']={'POSITION':novo(g,P.astype('<f4'),'VEC3',5126),'NORMAL':novo(g,N.astype('<f4'),'VEC3',5126),'TEXCOORD_0':novo(g,U.astype('<f4'),'VEC2',5126),'JOINTS_0':novo(g,a,'VEC4',5121),'WEIGHTS_0':novo(g,w,'VEC4',5126)}; p['indices']=novo(g,F.reshape(-1).astype('<u4'),'SCALAR',5125,34963)
    if alvos is not None: p['targets']=[{'POSITION':novo(g,t.astype('<f4'),'VEC3',5126)} for t in alvos]
def corta(P,F,extra,x=CORTE):
    """Corta a mão reto em |x| = CORTE e devolve os pontos novos na linha do corte."""
    ax=np.abs(P[:,0]); braco=(ax>.60)&(P[:,1]>1.2); d=np.where(braco,x-ax,-1); d[np.abs(d)<2e-4]=0; novo_={}; L=[a.tolist() for a in extra]; P=P.tolist(); R=[]
    def meio(a,b):
        k=(min(a,b),max(a,b))
        if k not in novo_:
            t=d[a]/(d[a]-d[b]); novo_[k]=len(P); P.append((np.array(P[a])*(1-t)+np.array(P[b])*t).tolist())
            for l in L: l.append((np.array(l[a])*(1-t)+np.array(l[b])*t).tolist())
        return novo_[k]
    n0=len(d); dentro=d<=0
    for f in F:
        q=dentro[f]; s=q.sum()
        if s==3: R.append(tuple(f))
        elif s==0: continue
        elif s==1: i=int(np.nonzero(q)[0][0]); a,b,c=f[i],f[(i+1)%3],f[(i+2)%3]; R.append((a,meio(a,b),meio(a,c)))
        else: i=int(np.nonzero(~q)[0][0]); c,a,b=f[i],f[(i+1)%3],f[(i+2)%3]; p1,p2=meio(b,c),meio(c,a); R+=[(a,b,p1),(a,p1,p2)]
    P=np.array(P); L=[np.array(l) for l in L]; F=np.array(R); us=np.unique(F); m=-np.ones(len(P),int); m[us]=np.arange(len(us)); linha=(np.abs(np.abs(P[us][:,0])-x)<2.5e-4)&(P[us][:,1]>1.2); return P[us],m[F],[l[us] for l in L],linha
def faz_modelo(saida=OBRA+'/teste.vrm',entrada=OBRA+'/obra/corpo.vrm'):
    g=abre(entrada); j=g.j; M=[m['name'] for m in j['materials']]; p=g.prim(M.index('Skin')); a=p['attributes']; P=g.acc(a['POSITION']).astype(float); N=g.acc(a['NORMAL']).astype(float); U=g.acc(a['TEXCOORD_0']).astype(float); F=g.acc(p['indices']).reshape(-1,3).astype(int); D=denso(g,p); T=[g.acc(t['POSITION']).astype(float) for t in p['targets']]
    # pele: textura da mão para achar a cor da beirada
    im=j['images'][j['textures'][j['materials'][M.index('Skin')]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']]; bv=j['bufferViews'][im['bufferView']]; tex=cv2.imdecode(np.frombuffer(bytes(g.b[bv['byteOffset']:bv['byteOffset']+bv['byteLength']]),np.uint8),1); H,W=tex.shape[:2]; lab=cv2.cvtColor(tex,cv2.COLOR_BGR2LAB).astype('f4')
    P2,F2,(N2,U2,D2,*T2),linha=corta(P,F,[N,U,D,*T]); N2/=np.linalg.norm(N2,axis=1,keepdims=True); print('mão cortada: pontos na linha',linha.sum())
    k=(np.abs(P2[:,0])<CORTE+.0065)&(np.abs(P2[:,0])>.6)&(P2[:,1]>1.2)&(P2[:,0]>0); th=np.arctan2(P2[k,2]-.0197,P2[k,1]-1.3636); uv=U2[k]; cor=lab[np.clip((uv[:,1]*H).astype(int),0,H-1),np.clip((uv[:,0]*W).astype(int),0,W-1)]
    def cor_mao(t): d=(th[None]-t[:,None]+np.pi)%(2*np.pi)-np.pi; w=np.exp(-(d/.22)**2)+1e-9; w/=w.sum(1,keepdims=True); return w@cor
    print('cor da beirada (Lab) dorso, polegar, palma, mindinho',cor_mao(np.array([0,np.pi/2,np.pi,-np.pi/2])).round(0).tolist())
    foto=cv2.imread(PESSOA+'/maos.jpg'); tx=faz(foto,cor_mao); cv2.imwrite(OBRA+'/pele_braco.png',tx)
    grava(g,p,P2,N2,U2,F2,D2,T2)
    # antebraço
    an=anel_da_mao(P2,CORTE); X,ang,_=forma(an,ns=70,x1=CORTE-.0035)
    # punho de homem: na medida da foto, e não o do corpo base
    c=np.array([1.3636,.0197]); w=smooth(.60,.665,X[:,0,0])*smooth(CORTE-.004,.686,X[:,0,0]); X[:,:,2]=c[1]+(X[:,:,2]-c[1])*(1+.10*w)[:,None]
    k_=1-.075*smooth(.5150,.5060,X[:,0,0]); X[:,:,1:]=c+(X[:,:,1:]-c)*k_[:,None,None]   # debaixo do punho da manga a pele encolhe: nunca fura o pano
    ns=len(X); Pa=[];Na=[];Ua=[];Fa=[];Da=[]; nm=g.nomes
    for sg in(1,-1):
        S=np.concatenate([X,X[:,:1]],1).reshape(-1,3)*[sg,1,1]; C=NT+1; q=np.arange(ns*C).reshape(ns,C); f=np.concatenate([np.stack([q[:-1,:-1],q[1:,:-1],q[1:,1:]],-1).reshape(-1,3),np.stack([q[:-1,:-1],q[1:,1:],q[:-1,1:]],-1).reshape(-1,3)]); f=f if sg>0 else f[:,::-1]
        # normal sem costura
        r=q.copy(); r[:,-1]=r[:,0]; n=normais(S,r.reshape(-1)[f])[r.reshape(-1)]; out=S-[0,c[0],c[1]]; out[:,0]=0
        if (n*out).sum()<0: f=f[:,::-1]; n=-n
        # na emenda, a normal é a da mão
        hm=linha&(P2[:,0]*sg>0); from scipy.spatial import cKDTree; dd,ii=cKDTree(P2[hm]).query(S,k=4); w_=1/np.maximum(dd,5e-4)**2; w_/=w_.sum(1,keepdims=True); nh=(N2[hm][ii]*w_[...,None]).sum(1); kk=smooth(CORTE-.012,CORTE-.001,np.abs(S[:,0]))[:,None]; n=n*(1-kk)+nh*kk; n/=np.linalg.norm(n,axis=1,keepdims=True)
        u=np.stack([np.tile(np.arange(C)/NT,ns),np.repeat(np.linspace(.002,.998,ns),C)],1)
        L='L' if sg>0 else 'R'; x=np.abs(S[:,0]); d=np.zeros((len(S),len(nm))); w1=smooth(.49,.625,x); w2=smooth(.6841-.030,.6841+.030,x); d[:,nm.index('lowerarm01.'+L)]=(1-w1)*(1-w2); d[:,nm.index('lowerarm02.'+L)]=w1*(1-w2); d[:,nm.index('wrist.'+L)]=w2
        # zíper com a linha do corte
        b=np.nonzero(hm)[0]; tb=np.arctan2(P2[b,2]-c[1],P2[b,1]-c[0])%(2*np.pi); o=np.argsort(tb); b,tb=b[o],tb[o]; pr=np.round(P2[b],5); _,un=np.unique(pr,axis=0,return_index=True); un=np.sort(un); b,tb=b[un],tb[un]; k0=sum(len(z) for z in Pa); S=np.vstack([S,P2[b]]); n=np.vstack([n,N2[b]]); u=np.vstack([u,np.stack([tb/(2*np.pi),np.full(len(b),.999)],1)]); d=np.vstack([d,D2[b]]); ib=np.arange(len(b))+ns*C; ia=q[-1]; i=t=0; fz=[]; nb_=len(ib); ta=np.arange(C)/NT*2*np.pi
        while i<C-1 or t<nb_:
            pa=ta[i+1] if i<C-1 else 9; pb=tb[t+1] if t+1<nb_ else (tb[0]+2*np.pi if t<nb_ else 9)
            if t>=nb_ or (i<C-1 and pa<=pb): fz.append((ia[i],ia[i+1],ib[t%nb_])); i+=1
            else: fz.append((ia[i],ib[(t+1)%nb_],ib[t%nb_])); t+=1
        fz=np.array(fz); fz=fz[(fz[:,0]!=fz[:,1])&(fz[:,1]!=fz[:,2])&(fz[:,0]!=fz[:,2])]; nn=np.cross(S[fz[:,1]]-S[fz[:,0]],S[fz[:,2]]-S[fz[:,0]]); fo=S[fz].mean(1)-[0,c[0],c[1]]; fo[:,0]=0; vira=(nn*fo).sum(1)<0; fz[vira]=fz[vira][:,::-1]; f=np.vstack([f,fz]); Pa.append(S);Na.append(n);Ua.append(u);Fa.append(f+k0);Da.append(d)
    Pa,Na,Ua,Fa,Da=[np.vstack(z) for z in(Pa,Na,Ua,Fa,Da)]
    ok,buf=cv2.imencode('.jpg',tx,[cv2.IMWRITE_JPEG_QUALITY,92]); ti=imagem(g,buf.tobytes(),'pele_braco'); mt=json.loads(json.dumps(j['materials'][M.index('Skin')])); mt['name']='Arms'; mt['pbrMetallicRoughness']['baseColorTexture']={'index':ti}; mt.pop('normalTexture',None); mt['pbrMetallicRoughness'].pop('metallicRoughnessTexture',None); mt.pop('alphaMode',None); mt['doubleSided']=True; j['materials'].append(mt); print('material da pele',{k:v for k,v in mt.items() if k!='extensions'})
    q={'material':len(j['materials'])-1,'mode':4}; grava(g,q,Pa,Na,Ua,Fa,Da); j['meshes'].append({'name':'Arms','primitives':[q]}); no=[n for n in j['nodes'] if n.get('mesh') is not None and j['meshes'][n['mesh']]['name']=='Outfit'][0]; pai=[n for n in j['nodes'] if j['nodes'].index(no) in n.get('children',[])]; j['nodes'].append({'name':'Arms','mesh':len(j['meshes'])-1,'skin':no['skin']}); (pai[0]['children'] if pai else j['scenes'][0]['nodes']).append(len(j['nodes'])-1)
    # da roupa antiga fica só a gola
    r=g.prim(M.index('Clothes')); a=r['attributes']; Pr,Nr,Ur=[g.acc(a[k]).astype(float) for k in('POSITION','NORMAL','TEXCOORD_0')]; Fr=g.acc(r['indices']).reshape(-1,3).astype(int); Dr=denso(g,r); s=(Ur[:,0]-.9335)/.063*.104; gola=(Ur[:,0]>.9330)&(s<.0184)&(Pr[:,1]>1.36); Fr=Fr[gola[Fr].all(1)]; ids,inv=np.unique(Fr,return_inverse=True); grava(g,r,Pr[ids],Nr[ids],Ur[ids],inv.reshape(-1,3),Dr[ids]); print('gola',len(ids),'antebraço',len(Pa),len(Fa))
    escreve(g,saida)
def escreve(g,arq):
    j=g.j; usa=set()
    # fora as imagens que ninguém usa mais
    def texs(o):
        if isinstance(o,dict):
            for k,v in o.items():
                if k.endswith('Texture') and isinstance(v,dict) and 'index' in v: yield v
                else: yield from texs(v)
        elif isinstance(o,list):
            for v in o: yield from texs(v)
    refs=list(texs(j['materials'])); tk=sorted({r['index'] for r in refs}); mt_={k:i for i,k in enumerate(tk)}
    for r in refs: r['index']=mt_[r['index']]
    j['textures']=[j['textures'][k] for k in tk]; ik=sorted({t['source'] for t in j['textures']}|({j['extensions']['VRMC_vrm']['meta'].get('thumbnailImage')} if j.get('extensions',{}).get('VRMC_vrm',{}).get('meta',{}).get('thumbnailImage') is not None else set())); mi={k:i for i,k in enumerate(ik)}
    for t in j['textures']: t['source']=mi[t['source']]
    if j.get('extensions',{}).get('VRMC_vrm',{}).get('meta',{}).get('thumbnailImage') is not None: j['extensions']['VRMC_vrm']['meta']['thumbnailImage']=mi[j['extensions']['VRMC_vrm']['meta']['thumbnailImage']]
    j['images']=[j['images'][k] for k in ik]
    for m in j['meshes']:
        for q in m['primitives']: usa|=set(q['attributes'].values())|{q['indices']}|{t for tt in q.get('targets',[]) for t in tt.values()}
    usa|={s['inverseBindMatrices'] for s in j['skins']}; ma={k:i for i,k in enumerate(sorted(usa))}
    for m in j['meshes']:
        for q in m['primitives']:
            q['attributes']={k:ma[v] for k,v in q['attributes'].items()}; q['indices']=ma[q['indices']]
            if 'targets' in q: q['targets']=[{k:ma[v] for k,v in t.items()} for t in q['targets']]
    for s in j['skins']: s['inverseBindMatrices']=ma[s['inverseBindMatrices']]
    AC=[j['accessors'][k] for k in sorted(ma)]; j['accessors']=AC; viv={a['bufferView'] for a in AC if 'bufferView' in a}|{i['bufferView'] for i in j['images']}
    for a in AC:
        if 'sparse' in a: viv|={a['sparse']['indices']['bufferView'],a['sparse']['values']['bufferView']}
    nb=bytearray();mb={};nv=[]
    for i,bv in enumerate(j['bufferViews']):
        if i not in viv: continue
        while len(nb)%4: nb.append(0)
        o=bv.get('byteOffset',0);mb[i]=len(nv);nv.append({**bv,'byteOffset':len(nb)});nb.extend(g.b[o:o+bv['byteLength']])
    for a in AC:
        if 'bufferView' in a: a['bufferView']=mb[a['bufferView']]
        if 'sparse' in a:
            for q in('indices','values'): a['sparse'][q]['bufferView']=mb[a['sparse'][q]['bufferView']]
    for i in j['images']: i['bufferView']=mb[i['bufferView']]
    j['bufferViews']=nv
    while len(nb)%4: nb.append(0)
    j['buffers'][0]['byteLength']=len(nb); J=json.dumps(j,separators=(',',':'),ensure_ascii=False).encode(); J+=b' '*(-len(J)%4); open(arq,'wb').write(b'glTF'+struct.pack('<II',2,28+len(J)+len(nb))+struct.pack('<I',len(J))+b'JSON'+J+struct.pack('<I',len(nb))+b'BIN\0'+nb); print(arq,round(len(nb)/1e6,2),'MB')
if __name__=='__main__': faz_modelo()
