"""Modelo com o braço inteiro de pele: mão cortada no punho, braço em malha própria (o programa a refaz a cada quadro) e só a gola da roupa antiga."""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,cv2,json
from vestir import *
import anatomia as An, bracos as Br, pele2
from rast import normais
CORTE=Br.CORTE;MAO=Br.MAO
def faz_modelo(entrada=OBRA+'/obra/longo.vrm',saida=OBRA+'/novo.vrm',leve=False):
    g=abre(entrada); j=g.j; M=[m['name'] for m in j['materials']]; nm=g.nomes; p=g.prim(M.index('Skin')); a=p['attributes']; P=g.acc(a['POSITION']).astype(float); N=g.acc(a['NORMAL']).astype(float); U=g.acc(a['TEXCOORD_0']).astype(float); F=g.acc(p['indices']).reshape(-1,3).astype(int); D=denso(g,p); T=[g.acc(t['POSITION']).astype(float) for t in p['targets']]
    im=j['images'][j['textures'][j['materials'][M.index('Skin')]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']]; bv=j['bufferViews'][im['bufferView']]; tex=cv2.imdecode(np.frombuffer(bytes(g.b[bv['byteOffset']:bv['byteOffset']+bv['byteLength']]),np.uint8),1); foto=cv2.imread(PESSOA+'/maos.jpg'); neutro=pele2.faz(foto,lambda t:np.tile(np.array([152.,146.,154.]),(len(t),1)),Br.Bracos().s[-1])[0]; import base_mao; tex=base_mao.acerta(tex,P,U,F,base_mao.tom_do_braco(neutro,Br.Bracos().s[-1])); j['materials'][M.index('Skin')]['pbrMetallicRoughness']['baseColorTexture']['index']=imagem(g,cv2.imencode('.jpg',tex,[cv2.IMWRITE_JPEG_QUALITY,88 if leve else 93])[1].tobytes(),'pele')
    H,W=tex.shape[:2]; lab=cv2.GaussianBlur(cv2.cvtColor(tex,cv2.COLOR_BGR2LAB).astype('f4'),(0,0),3)
    P2,F2,(N2,U2,D2,*T2),linha=corta(P,F,[N,U,D,*T],x=MAO); N2/=np.linalg.norm(N2,axis=1,keepdims=True)
    # perto do corte a mão é uma peça só com o punho: quem dobra é a pele do braço
    for sg,l in((1,'L'),(-1,'R')):
        k=(P2[:,0]*sg>.6)&(P2[:,1]>1.2); w=(1-An.smooth(CORTE+.002,CORTE+.018,np.abs(P2[:,0])))*k; D2=D2*(1-w)[:,None]; D2[:,nm.index('wrist.'+l)]+=w
    # cor da mão logo depois da emenda, em toda a volta
    rng=np.random.default_rng(0); tri_=P2[F2]; f=F2[(tri_[:,:,0].max(1)>MAO)&(tri_[:,:,0].min(1)<MAO+.007)&(tri_[:,:,1].min(1)>1.2)]; w=rng.dirichlet([1,1,1],(len(f),90)); Q=np.einsum('nki,nij->nkj',w,P2[f]).reshape(-1,3); uv=np.einsum('nki,nij->nkj',w,U2[f]).reshape(-1,2); m_=(Q[:,0]>MAO)&(Q[:,0]<MAO+.007); Q,uv=Q[m_],uv[m_]; th=np.arctan2(Q[:,2]-.0197,Q[:,1]-1.3636); cor=lab[np.clip((uv[:,1]*H).astype(int),0,H-1),np.clip((uv[:,0]*W).astype(int),0,W-1)]; print('amostras na emenda',len(Q),'maior vão (graus)',np.degrees(np.diff(np.sort(th))).max().round(1))
    def cor_mao(t): d=(th[None]-t[:,None]+np.pi)%(2*np.pi)-np.pi; w=np.exp(-(d/.16)**2)+1e-12; w/=w.sum(1,keepdims=True); return w@cor
    print('beirada: dorso, polegar, palma, mindinho',cor_mao(np.array([0,np.pi/2,np.pi,-np.pi/2])).round(0).tolist()); B=Br.Bracos(); foto=cv2.imread(PESSOA+'/maos.jpg'); tx,rel,mm=pele2.faz(foto,cor_mao,B.s[-1]); 
    # o fim do braço é a própria pele da mão, copiada ponto a ponto: a emenda não aparece
    from scipy.spatial import cKDTree
    HT,WT=tx.shape[:2]; xt=(An.X0+(np.arange(HT)+.5)/HT*(B.s[-1]-An.X0)-An.LU-An.LA)/100+Br.W_T; li=np.nonzero(xt>.7370)[0]; alt=(np.arange(WT)+.5)/WT*2*np.pi; full=cv2.cvtColor(tex,cv2.COLOR_BGR2LAB).astype('f4'); f=F[(P[F][:,:,0].min(1)>.722)&(P[F][:,:,0].max(1)<.756)&(P[F][:,:,1].min(1)>1.2)]; ar_=np.linalg.norm(np.cross(P[f[:,1]]-P[f[:,0]],P[f[:,2]]-P[f[:,0]]),axis=1)/2; nam=np.maximum(20,(ar_/3e-9)).astype(int); q_=np.repeat(np.arange(len(f)),nam); w=np.random.default_rng(3).dirichlet([1,1,1],len(q_)); Q=(w[...,None]*P[f[q_]]).sum(1); uvm=(w[...,None]*U[f[q_]]).sum(1); arv=cKDTree(Q); print('amostras da mão',len(Q)); Lt=cv2.cvtColor(tx,cv2.COLOR_BGR2LAB).astype('f4')
    for i in li:
        r=Br.raio_mao(max(xt[i],Br.JUNTA-.001),alt)/100; pt=np.stack([np.full(WT,max(xt[i],Br.JUNTA-.001)),1.3636-r*np.sin(alt),.0197+r*np.cos(alt)],1); _,ii=arv.query(pt); c=full[np.clip((uvm[ii,1]*H).astype(int),0,H-1),np.clip((uvm[ii,0]*W).astype(int),0,W-1)]; k_=float(An.smooth(.7372,.7412,xt[i])); Lt[i]=Lt[i]*(1-k_)+c*k_
    tx=cv2.cvtColor(np.clip(Lt,0,255).astype('u1'),cv2.COLOR_LAB2BGR); nr=pele2.normal(rel,mm); nm_=np.clip((nr[...,::-1]*.5+.5)*255,0,255).astype('u1')
    if leve: tx=cv2.resize(tx,None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA)
    grava(g,p,P2,N2,U2,F2,D2,T2)
    # braço em pose T (só para medir o corpo e guardar o material)
    X=An.torce(B.local(0.),B.s,0.,90.)/100; X=np.concatenate([X,X[:,:1]],1); V=[];Fa=[];Da=[]
    for i,(sg,l) in enumerate(((1,'L'),(-1,'R'))):
        x=np.stack([.1833+X[...,0],1.3636+X[...,1],.0197+X[...,2]],-1).reshape(-1,3); ax=x[:,0]; d=np.zeros((len(x),len(nm))); w1=An.smooth(.4553-.05,.4553+.05,ax); w2=An.smooth(.7133-.03,.7133+.025,ax); d[:,nm.index('upperarm02.'+l)]=1-w1; d[:,nm.index('lowerarm01.'+l)]=w1*(1-w2)*(1-An.smooth(.50,.65,ax)); d[:,nm.index('lowerarm02.'+l)]=w1*(1-w2)*An.smooth(.50,.65,ax); d[:,nm.index('wrist.'+l)]+=w2; V.append(x*[sg,1,1]); Fa.append((B.F1 if sg>0 else B.F1[:,::-1])+i*len(x)); Da.append(d)
    V=np.vstack(V);Fa=np.vstack(Fa);Da=np.vstack(Da); n=normais(V,Fa); c=V-[0,1.3636,.0197]; c[:,0]=0; print('normais para fora',((n*c).sum(1)>0).mean().round(3))
    ti=[]
    for nome,q,ql in((('pele_braco',tx,90),) if leve else (('pele_braco',tx,93),('pele_braco_n',nm_,94))): ti.append(imagem(g,cv2.imencode('.jpg',q,[cv2.IMWRITE_JPEG_QUALITY,ql])[1].tobytes(),nome))
    mt=json.loads(json.dumps(j['materials'][M.index('Skin')])); mt['name']='Arms'; mt['pbrMetallicRoughness']['baseColorTexture']={'index':ti[0]}; mt.pop('normalTexture',None)
    if not leve: mt['normalTexture']={'index':ti[1],'scale':1.0}
    mt['pbrMetallicRoughness'].pop('metallicRoughnessTexture',None); mt['pbrMetallicRoughness']['roughnessFactor']=.62; mt.pop('alphaMode',None); j['materials'].append(mt); q={'material':len(j['materials'])-1,'mode':4}; grava(g,q,V,n,np.vstack([B.uv,B.uv]),Fa,Da); j['meshes'].append({'name':'Arms','primitives':[q]}); no=[x for x in j['nodes'] if x.get('mesh') is not None and j['meshes'][x['mesh']]['name']=='Outfit'][0]; pai=[x for x in j['nodes'] if j['nodes'].index(no) in x.get('children',[])]; j['nodes'].append({'name':'Arms','mesh':len(j['meshes'])-1,'skin':no['skin']}); (pai[0]['children'] if pai else j['scenes'][0]['nodes']).append(len(j['nodes'])-1)
    r=g.prim(M.index('Clothes')); a=r['attributes']; Pr,Nr,Ur=[g.acc(a[k]).astype(float) for k in('POSITION','NORMAL','TEXCOORD_0')]; Fr=g.acc(r['indices']).reshape(-1,3).astype(int); Dr=denso(g,r); s=(Ur[:,0]-.9335)/.063*.104; gola=(Ur[:,0]>.9330)&(s<.0184)&(Pr[:,1]>1.36); Fr=Fr[gola[Fr].all(1)]; ids,inv=np.unique(Fr,return_inverse=True); grava(g,r,Pr[ids],Nr[ids],Ur[ids],inv.reshape(-1,3),Dr[ids]); print('gola',len(ids),'braços',len(V),len(Fa))
    # tronco vestido, que não se vê: é por ele que o programa sabe até onde a mão pode ir
    z=np.load(OBRA+'/molde2.npz'); Vt,Ft=z['V'],z['F']; q=(np.abs(Vt[:,0])<.150+.10*np.clip((1.24-Vt[:,1])/.05,0,1))&(Vt[:,1]<1.425); Ft=Ft[q[Ft].all(1)]; ib,inv=np.unique(Ft,return_inverse=True); Vb=Vt[ib]; Db=np.zeros((len(Vb),len(nm))); y=Vb[:,1]; e=.03
    a1=An.smooth(1.061-e,1.061+e,y); a2=An.smooth(1.272-e,1.272+e,y); Db[:,nm.index('spine05')]=1-a1; Db[:,nm.index('spine03')]=a1*(1-a2); Db[:,nm.index('spine01')]=a2; Fb=inv.reshape(-1,3)
    j['materials'].append({'name':'Body','pbrMetallicRoughness':{'baseColorFactor':[.5,.5,.5,1]}}); q={'material':len(j['materials'])-1,'mode':4}; grava(g,q,Vb,normais(Vb,Fb),np.zeros((len(Vb),2)),Fb,Db); j['meshes'].append({'name':'Body2','primitives':[q]}); j['nodes'].append({'name':'Torso','mesh':len(j['meshes'])-1,'skin':no['skin']}); (pai[0]['children'] if pai else j['scenes'][0]['nodes']).append(len(j['nodes'])-1); print('tronco para medir',len(Vb))
    escreve(g,saida)
if __name__=='__main__': faz_modelo()
