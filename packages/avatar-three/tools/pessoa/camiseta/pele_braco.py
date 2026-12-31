"""Textura do antebraço: a pele do punho da foto, espalhada sem repetição, com pelos, veias e a cor da beirada da mão."""
import numpy as np,cv2
smooth=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def espalha(im,ok,H,W,lado,rng,n):
    """Miolo da pele (sem o tom geral) espalhado em pedaços com borda macia; repete de lado a lado."""
    h,w=im.shape[:2]; S=np.zeros((H,W+lado,3)); K=np.zeros((H,W+lado,1)); u=np.linspace(-1,1,lado); m=np.clip(1-np.hypot(*np.meshgrid(u,u)),0,1); m=(m*m*(3-2*m))[...,None]; feito=0
    while feito<n:
        y,x=rng.integers(0,h-lado),rng.integers(0,w-lado)
        if ok[y:y+lado,x:x+lado].mean()<.999: feito+=.02; continue
        p=im[y:y+lado,x:x+lado]; p=p[:,::-1] if rng.random()<.5 else p; Y,X=rng.integers(-lado//2,H-lado//2),rng.integers(0,W); y0,y1=max(0,Y),min(H,Y+lado); a=p[y0-Y:y1-Y]; mm=m[y0-Y:y1-Y]; S[y0:y1,X:X+lado]+=a*mm; K[y0:y1,X:X+lado]+=mm**2; feito+=1
    S[:,:lado]+=S[:,W:]; K[:,:lado]+=K[:,W:]; return S[:,:W]/np.sqrt(np.maximum(K[:,:W],1e-3))
def ruido(H,W,s,rng): a=rng.normal(0,1,(H,W)).astype('f4'); a=np.hstack([a,a,a]); a=cv2.GaussianBlur(a,(0,0),s)[:,W:2*W]; return a/a.std()
def faz(foto,cor_mao,H=1280,W=1024,comp=.257,semente=5):
    """cor_mao(ângulo)->Lab da beirada da mão. Linha 0: cotovelo; última: mão. Coluna: ângulo (0 = dorso, 1/4 = polegar)."""
    rng=np.random.default_rng(semente); lab=cv2.cvtColor(foto,cv2.COLOR_BGR2LAB).astype('f4'); bg=np.median(foto[5:40,5:200].reshape(-1,3),0); pele=(np.abs(foto.astype(float)-bg).max(2)>34)&(lab[...,2]>139); pele=cv2.erode(pele.astype('u1'),np.ones((15,15)))
    fino=lab-cv2.GaussianBlur(lab,(0,0),16); liso=lab-cv2.GaussianBlur(lab,(0,0),7)
    dy0,dy1,dx0,dx1=930,1150,420,712; vy0,vy1,vx0,vx1=985,1150,1345,1630
    D=espalha(fino[dy0:dy1,dx0:dx1],pele[dy0:dy1,dx0:dx1],H,W,92,rng,2600); V=espalha(liso[vy0:vy1,vx0:vx1],pele[vy0:vy1,vx0:vx1],H,W,92,rng,2600)
    th=(np.arange(W)+.5)/W*2*np.pi; dorso=smooth(-.35,.45,np.cos(th-.25))[None,:,None]; fin=D*dorso*.92+V*(1-dorso)*.85
    # tom: na mão, o da beirada; subindo o braço, menos sol e menos vermelho do lado de dentro
    A=cor_mao(th); alto=np.where(dorso[0]>.5,0,0)+np.stack([np.interp(np.cos(th-.25),[-1,-.2,.5,1],[171,163,154,151]),np.interp(np.cos(th-.25),[-1,0,1],[141.5,143,144.5]),np.interp(np.cos(th-.25),[-1,0,1],[149,152.5,154])],1)
    y=np.linspace(0,1,H); k=smooth(1.0,.62,y)[:,None,None]; base=A[None]*(1-k)+alto[None]*k; base=cv2.GaussianBlur(np.hstack([base]*3).astype('f4'),(0,0),18)[:,W:2*W]
    base[...,0]+=1.9*ruido(H,W,70,rng)+1.1*ruido(H,W,24,rng); base[...,1]+=.8*ruido(H,W,40,rng); base[...,2]+=.9*ruido(H,W,55,rng)
    L=base+fin
    # veias: do lado de dentro e no dorso, de leve
    px=H/comp/1000; Y,X=np.mgrid[0:H,0:W]
    for x0,amp,f,larg,forca in((.52,26,2.1,2.3,2.6),(.44,18,3.0,1.7,1.9),(.61,22,1.7,2.0,2.0),(.93,30,2.6,1.9,1.5),(.10,24,2.2,1.6,1.2)):
        fase=rng.uniform(0,6); c=x0*W+amp*np.sin(Y/H*f*np.pi+fase)+.4*amp*np.sin(Y/H*f*2.7*np.pi+fase*2); d=(X-c+W/2)%W-W/2; v=np.exp(-(d/(larg*px))**2)*smooth(.04,.2,Y/H)*smooth(1.0,.86,Y/H)*(.6+.4*np.sin(Y/H*9+fase)); v=cv2.GaussianBlur(v.astype('f4'),(0,0),2); L[...,0]-=forca*v; L[...,1]-=1.2*forca*v*.6; L[...,2]-=forca*v*.8
    # pelos: finos, deitados para a mão e para o lado do mindinho
    G=4; pel=np.zeros((H*2,W*2),'f4'); n=5200
    for i in range(n):
        t=rng.random()*2*np.pi; dens=.12+.88*smooth(-.55,.65,np.cos(t-.35)); y0=rng.random()
        if rng.random()>dens*(.55+.45*smooth(1.0,.75,y0))*smooth(1.01,.93,y0): continue
        comp_=rng.uniform(5,14)*px*2*(.55+.45*dens); ang=np.radians(rng.normal(24,16)); curva=rng.normal(0,.55); q=np.linspace(0,1,9); a=ang+curva*q; xs=t/(2*np.pi)*W*2-np.cumsum(np.sin(a))*comp_/9; ys=y0*H*2+np.cumsum(np.cos(a))*comp_/9; pts=np.stack([xs,ys],1)
        cor=rng.uniform(.35,.95)
        for dx in(0,W*2) if xs.min()<0 else ((0,-W*2) if xs.max()>=W*2 else (0,)): cv2.polylines(pel,[np.round((pts+[dx,0])*16).astype(np.int32).reshape(-1,1,2)],False,float(cor),1,cv2.LINE_AA,4)
    pel=cv2.resize(pel,(W,H),interpolation=cv2.INTER_AREA); pel=np.clip(cv2.GaussianBlur(pel,(0,0),.5)*1.25,0,1)[...,None]; L=L*(1-.62*pel)+np.array([62,136,141.])*.62*pel
    return cv2.cvtColor(np.clip(L,0,255).astype('u1'),cv2.COLOR_LAB2BGR)
