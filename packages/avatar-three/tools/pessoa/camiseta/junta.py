"""Guarda os braços e a camiseta dentro do modelo (extras.tfPessoa). Uso: python3 junta.py entrada.vrm saida.vrm"""
import sys
from caminhos import OBRA,PESSOA
import numpy as np,json,struct,time
import aprende as Ap, anatomia as An, molde2 as Mo2
from corpo_mh import vrm
from pose import S0
from guia import MEIO
def empacota(arrays):
    """nome -> (array, tipo). i16 e u8 guardam a escala."""
    b=bytearray(); meta={}; tp={'f32':'<f4','u16':'<u2','i16':'<i2','u8':'u1'}
    for nome,(a,t) in arrays.items():
        a=np.asarray(a); m={'type':t,'shape':list(a.shape)}
        if t=='i16': e=float(np.abs(a).max())/32767 or 1.; m['scale']=e; a=np.round(a/e)
        if t=='u8': m['scale']=1/255; a=np.round(np.clip(a,0,1)*255)
        while len(b)%4: b.append(0)
        m['offset']=len(b); b+=a.astype(tp[t]).tobytes(); meta[nome]=m
    while len(b)%4: b.append(0)
    return bytes(b),meta
def sombras(X,U,S,F):
    """Luz em cada ponto do pano, em cada direção: o próprio pano, o braço dentro da manga, o pescoço e a cabeça."""
    import oclusao as Oc
    from bracos import Bracos
    from rast import normais
    from treino import pose_de
    from pose import pecas
    B=Bracos(64,40); cab=[Oc.ovo([0,1.632,.045],[.083,.127,.104]),Oc.tubo(np.array([0,1.41,.012]),np.array([0,1.57,.03]),.069,.064)]; D=Oc.direcoes(72); R=[]; t0=time.time()
    k=B.s<An.LU+1.5; nk=int(k.sum())
    for i in range(len(X)):
        p=pose_de(U[i],S[i],np.eye(4)); V=[X[i]];G=[F];n=len(X[i])
        for l in 'LR':
            A=B.lado(p[l],l)[:nk].reshape(-1,3); q=np.arange(nk*B.nc).reshape(nk,B.nc); r=np.roll(q,-1,1); V.append(A); G.append(np.concatenate([np.stack([q[:-1],r[1:],q[1:]],-1).reshape(-1,3),np.stack([q[:-1],r[:-1],r[1:]],-1).reshape(-1,3)])+n); n+=len(A)
        for a,b in cab: V.append(a);G.append(b+n);n+=len(a)
        R.append(Oc._olha(X[i].astype(float),normais(X[i],F).astype(float),np.vstack(V).astype(float),np.vstack(G).astype(np.int64),D,420,1.24/420,1+.45*D[:,1]))
    print('sombras',round(time.time()-t0),'s'); return np.array(R)
def camiseta(dobras=48):
    X,U,S=Ap.dados(); z=np.load(OBRA+'/molde2.npz'); F,V0=z['F'],z['V']; ab=sombras(X,U,S,F); M=Ap.Modelo(X,U,S,F,V0,dobras,ab); n,k=M.n,M.k; B=M.V.reshape(k,-1); P=B[:,:3*n].reshape(k,n,3); L=B[:,3*n:]/.02
    # cada dobra com o maior ganho valendo 1: os números inteiros aproveitam a faixa toda
    esc=np.abs(M.G).max(0)*len(U)*.0+np.abs(M.C).max(0); P=P*esc[:,None,None]; L=L*esc[:,None]; Gn=M.G/esc
    from barra_medida import harm,eixos0
    H=harm(S,U,X)[:,:5]; hm=np.median(H,0); Hg=np.linalg.solve(Ap.nucleo(U,U)+.02*np.eye(len(U)),H-hm); print('boca da manga: erro (mm)',(np.abs(Ap.nucleo(U,U)@Hg+hm-H).max(0)*1000).round(1)); y0,z0=eixos0()
    ar={'drape.hems':(Hg,'f32'),'drape.faces':(F,'u16'),'drape.rest':(V0,'f32'),'drape.left':(M.lado,'f32'),'drape.mean':(M.media,'f32'),'drape.open':(ab.mean(0),'f32'),'drape.guide':(M.W,'f32'),'drape.shapes':(P,'i16'),'drape.shades':(L,'i16'),'drape.poses':(U,'f32'),'drape.gains':(Gn,'f32')}
    print('camiseta: poses',len(U),'pontos',n,'dobras',k,'resto',(M.resto*1000).round(2),'mm; maior deslocamento',np.abs(P).max().round(3),'maior luz',np.abs(L).max().round(2)); return ar,dict(points=n,folds=k,reach=Ap.RAIO,arm=dict(shoulder=S0.tolist(),along=Mo2.u.tolist(),middle=MEIO.tolist(),out=y0.tolist(),front=z0.tolist()),hem=hm.tolist()),M
def bracos(leve=False):
    import ast; z=np.load(OBRA+'/bracos_leve.npz' if leve else OBRA+'/bracos_prog.npz'); m=ast.literal_eval(str(z['meta'])); K=z['chaves']; return {'limbs.shapes':(K[...,:3],'i16'),'limbs.open':(K[...,3],'u8'),'limbs.lines':(z['linhas'],'f32')},dict(rows=m['nl'],columns=m['nc'],keys=m['n'],step=m['passo'],upper=m['LU'],fore=m['LA'])
def junta(entrada,saida,roupa,leve=False):
    a,ml=bracos(leve); b,md,M=roupa; dados,meta=empacota({**a,**b}); r=open(entrada,'rb').read(); nj=struct.unpack('<I',r[12:16])[0]; j=json.loads(r[20:20+nj]); bi=bytearray(r[28+nj:]); 
    while len(bi)%4: bi.append(0)
    j['bufferViews'].append({'buffer':0,'byteOffset':len(bi),'byteLength':len(dados)}); bi+=dados; j['buffers'][0]['byteLength']=len(bi); j.setdefault('extras',{})['tfPessoa']=dict(bufferView=len(j['bufferViews'])-1,arrays=meta,limbs=ml,drape=md); J=json.dumps(j,separators=(',',':'),ensure_ascii=False).encode(); J+=b' '*(-len(J)%4); open(saida,'wb').write(b'glTF'+struct.pack('<II',2,28+len(J)+len(bi))+struct.pack('<I',len(J))+b'JSON'+J+struct.pack('<I',len(bi))+b'BIN\0'+bi); print(saida,round(len(bi)/1e6,2),'MB; pessoa',round(len(dados)/1e6,2),'MB'); return M
if __name__=='__main__':
    # os dois modelos vestem a mesma camiseta
    import pickle,os
    gu=OBRA+'/roupa_pronta.pkl'; a=sys.argv[1:]
    if a and a[0]=='refaz' or not os.path.exists(gu): roupa=camiseta(); pickle.dump(roupa[:2],open(gu,'wb'))
    roupa=(*pickle.load(open(gu,'rb')),None); a=[x for x in a if x!='refaz']
    for k in range(0,len(a),2): junta(a[k],a[k+1],roupa,'leve' in a[k])
