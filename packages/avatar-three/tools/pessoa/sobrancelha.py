"""Sobrancelha que sobe e desce inteira: na forma original a faixa de pelos esticava como elástico."""
import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.interpolate import RegularGridInterpolator
def smooth(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
# meio e meia largura da faixa de pelos, por distância do meio do rosto (m), medidos na foto
FAIXA=np.array([[.006,1.6090,.0050],[.014,1.6092,.0054],[.022,1.6103,.0052],[.030,1.6122,.0050],[.038,1.6142,.0046],[.046,1.6140,.0040],[.054,1.6108,.0034],[.064,1.6070,.0030]])
SOBE=np.array([[0,.0040],[.008,.0048],[.018,.0058],[.030,.0066],[.042,.0067],[.052,.0050],[.062,.0018],[.071,0]])
DESCE=np.array([[0,.0036],[.008,.0042],[.018,.0040],[.030,.0030],[.042,.0019],[.052,.0010],[.062,.0003],[.071,0]])
# franzindo, a pele entre os olhos junta numa faixa mais alta: numa curta ela dobrava por cima de si mesma, com uma linha dura
BASE=np.array([[0,1.5890],[.008,1.5900],[.013,1.5945],[.018,1.5985],[.024,1.6010],[.032,1.6020],[.045,1.6035]])
def relevo(V):
  """Altura da frente do rosto, alisada: a pele escorrega por cima do osso, e o osso não sai do lugar."""
  q=(V[:,1]>1.585)&(V[:,1]<1.69)&(np.abs(V[:,0])<.08)&(V[:,2]>.06); xs,ys=np.linspace(-.08,.08,81),np.linspace(1.585,1.69,54); Z=np.full((81,54),np.nan); i,k=np.clip(np.round((V[q,0]+.08)/.002).astype(int),0,80),np.clip(np.round((V[q,1]-1.585)/(.105/53)).astype(int),0,53)
  for a,b,z in zip(i,k,V[q,2]): Z[a,b]=z if np.isnan(Z[a,b]) else max(Z[a,b],z)
  ok=~np.isnan(Z); s=2.0; Z=gaussian_filter(np.where(ok,Z,0),s)/np.maximum(gaussian_filter(ok.astype(float),s),1e-6); return RegularGridInterpolator((xs,ys),Z,bounds_error=False,fill_value=None)
def refaz(V,alvos,nomes):
  x,y=V[:,0],V[:,1]; ax=np.abs(x); f=lambda T,c=1:np.interp(ax,T[:,0],T[:,c]); meio,meia=f(FAIXA),f(FAIXA,2); lo,hi=meio-meia,meio+meia; frente=smooth(.055,.075,V[:,2]); ini=np.minimum(lo-.0052,1.6035)
  perfil=smooth(ini-.0010,lo+.0002,y)*(1-smooth(hi+.0005,1.657,y))*frente; dono=smooth(ini-.0015,ini+.0020,y)*frente   # daqui para cima vale a forma nova
  baixo=np.minimum(f(BASE),ini); perfil_d=smooth(baixo-.0010,lo+.0002,y)*(1-smooth(hi+.0005,1.657,y))*frente; dono_d=np.maximum(dono,smooth(baixo-.0015,baixo+.0020,y)*frente*(ax<.026))
  olho=smooth(.014,.019,ax)*(1-smooth(.044,.050,ax))*(1-smooth(1.6045,1.6085,y))   # a pele da pálpebra desce sem recuar: recuando, ela entrava atrás da de baixo
  Z=relevo(V); nova={}
  for nome,dx,dy,pf in(('sobe',np.zeros(len(V)),f(SOBE)*perfil,perfil),('desce',-np.sign(x)*.0021*np.exp(-((ax-.013)/.013)**2)*perfil_d,-f(DESCE)*perfil_d,perfil_d)): dz=.8*(Z(np.stack([x+dx,y+dy],1))-Z(np.stack([x,y],1)))*(1-(nome=='desce')*olho); nova[nome]=np.stack([dx,dy,dz*(pf>0)],1)
  saida=[a.copy() for a in alvos]
  for alvo,nome,k in(('browUp','sobe',1.),('surprised','sobe',.75),('sad','sobe',.22),('browDown','desce',1.),('angry','desce',1.05)):
    i=nomes.index(alvo); d_,p_=(dono_d,perfil_d) if nome=='desce' else (dono,perfil); saida[i]=alvos[i]*(1-d_)[:,None]+nova[nome]*k*np.maximum(d_,p_>0)[:,None]
  return saida
def palpebra(V,alvos,nomes,olho):
  """Piscada: quem estica é só a dobra da pálpebra, e não a pele e os pelos debaixo da sobrancelha. `olho`: pontos do globo."""
  x,y,z=V.T; ax=np.abs(x); lo=np.interp(ax,FAIXA[:,0],FAIXA[:,1]-FAIXA[:,2]); fim=np.maximum(lo-.0002,1.6062); ini=np.full(len(V),1.6034); Z=relevo(V); saida=[a.copy() for a in alvos]
  for nome in('blink','blinkLeft','blinkRight'):
    i=nomes.index(nome); D=alvos[i]
    for sg in(1,-1):
      G=olho[olho[:,0]*sg>0].astype(float); G=G[G[:,2]>np.percentile(G[:,2],45)]; s_=np.linalg.lstsq(np.c_[2*G,np.ones(len(G))],(G**2).sum(1),rcond=None)[0]; c=s_[:3]; R=np.sqrt(s_[3]+c@c); perto=(x*sg>0)&(np.abs(ax-abs(c[0]))<.019); fora=perto&(z>Z(np.stack([x,y],1))-.0055)&(z>.120)
      beira=fora&(y>1.6018)&(y<1.6040)&(D[:,1]<-.002)
      if beira.sum()<20: continue
      xb=x[beira]; o=np.argsort(xb); grade=np.linspace(xb.min(),xb.max(),40); med=np.stack([np.interp(grade,xb[o],np.convolve(np.pad(D[beira][o,k],4,'edge'),np.ones(9)/9,'valid')) for k in range(3)],1)
      q=fora&(y>1.6034)&(y<1.622); w=1-smooth(0,1,(y[q]-ini[q])/(fim[q]-ini[q])); canto=smooth(0,.004,np.minimum(x[q]-xb.min(),xb.max()-x[q])+.002); nova=np.stack([np.interp(x[q],grade,med[:,k]) for k in range(3)],1)*w[:,None]; novo=nova*canto[:,None]+D[q]*(1-canto)[:,None]
      # nunca entra no olho
      P=V[q]+novo; rr=(R+.0009)**2-(P[:,0]-c[0])**2-(P[:,1]-c[1])**2; zmin=np.where(rr>0,c[2]+np.sqrt(np.maximum(rr,0)),-1); P[:,2]=np.where((w>.02)&(P[:,2]<zmin),zmin,P[:,2]); saida[i][q]=P-V[q]
      print(nome,sg,'olho',c.round(4),'raio',round(R,4),'borda',int(beira.sum()),'mudou',int(q.sum()),'desce',(med[:,1].min()*1000).round(1))
  return saida
