import cv2,json,numpy as np,sys
f=cv2.imread('foto.png')[:,:,:3]; r=cv2.imread(sys.argv[1])[:,:,:3]
Lf=np.array(json.load(open('foto.png.json')))[:,:2]*[f.shape[1],f.shape[0]]; Lr=np.array(json.load(open(sys.argv[1]+'.json')))[:,:2]*[r.shape[1],r.shape[0]]
def abre(L):
  g=lambda i:L[i]; o=[]
  for c0,c1,ups,los in((33,133,(160,159,158),(144,145,153)),(362,263,(385,386,387),(380,374,373))): o.append(np.mean([np.linalg.norm(g(a)-g(b)) for a,b in zip(ups,los)])/np.linalg.norm(g(c0)-g(c1)))
  return o
def raza(L): # iris e boca
  ie=[np.linalg.norm(L[a]-L[b])/np.linalg.norm(L[c]-L[d]) for a,b,c,d in((469,471,33,133),(474,476,362,263))]; return ie
print('abertura dos olhos foto',np.round(abre(Lf),3),'render',np.round(abre(Lr),3)); print('iris/olho foto',np.round(raza(Lf),3),'render',np.round(raza(Lr),3))
lg=lambda L:np.linalg.norm(L[234]-L[454])
print('altura/largura foto',np.linalg.norm(Lf[10]-Lf[152])/lg(Lf),'render',np.linalg.norm(Lr[10]-Lr[152])/lg(Lr)); print('boca/largura',np.linalg.norm(Lf[61]-Lf[291])/lg(Lf),np.linalg.norm(Lr[61]-Lr[291])/lg(Lr),'cantos-centro',((Lf[61]+Lf[291])/2-Lf[13])[1]/lg(Lf),((Lr[61]+Lr[291])/2-Lr[13])[1]/lg(Lr))
print('sobrancelha-olho',(Lf[159]-Lf[105])[1]/lg(Lf),(Lr[159]-Lr[105])[1]/lg(Lr))
lin=lambda x:np.where(x<=10,x/255/12.92,((x/255+.055)/1.055)**2.4)
P={'testa':(151,),'testa e':(67,),'testa d':(297,),'bochecha e':(50,),'bochecha d':(280,),'maca e':(116,),'maca d':(345,),'nariz':(4,),'ponte':(6,),'queixo':(199,)}
R=[]
for n,(i,) in P.items():
  o=[]
  for im,L in((f,Lf),(r,Lr)):
    k=int(lg(L)*.02); x,y=L[i].astype(int); o.append(np.median(im[y-k:y+k+1,x-k:x+k+1].reshape(-1,3),0)[::-1])
  a,b=o; q=lin(a)/lin(b); R.append(q); print(f'{n:11s} foto {a} render {b} razao linear {np.round(q,2)}')
print('mediana',np.round(np.median(R[:-1],0),3))
# alinhado lado a lado
s=lg(Lf)/lg(Lr); A=cv2.estimateAffinePartial2D(Lr[:468].astype('f4'),Lf[:468].astype('f4'))[0]; w=cv2.warpAffine(r,A,(f.shape[1],f.shape[0]),flags=cv2.INTER_CUBIC); cv2.imwrite('compara.jpg',np.hstack([f,w])[150:1380],[1,92])
