// Pano por posição (XPBD): estica pouco, dobra macio, cai com o peso e encosta no corpo com atrito.
#include <math.h>
#include <string.h>
#include <stdlib.h>
typedef double R;
typedef struct{const float*g;int n[3];R lo[3],h;}Grade;
static inline R tri(const Grade*G,const R*p,R*gr){
  R f[3],ex2=0,e[3]={0,0,0};int i[3];
  for(int k=0;k<3;k++){f[k]=(p[k]-G->lo[k])/G->h;R m=G->n[k]-1.001;if(f[k]<0){e[k]=f[k];f[k]=0;}else if(f[k]>m){e[k]=f[k]-m;f[k]=m;}ex2+=e[k]*e[k];i[k]=(int)f[k];f[k]-=i[k];}
  const int ny=G->n[1],nz=G->n[2];const float*b=G->g+((long)i[0]*ny+i[1])*nz+i[2];const long X=(long)ny*nz,Y=nz;
  R a=f[0],c=f[1],d=f[2];
  R v000=b[0],v001=b[1],v010=b[Y],v011=b[Y+1],v100=b[X],v101=b[X+1],v110=b[X+Y],v111=b[X+Y+1];
  R c00=v000+(v100-v000)*a,c01=v001+(v101-v001)*a,c10=v010+(v110-v010)*a,c11=v011+(v111-v011)*a;
  R c0=c00+(c10-c00)*c,c1=c01+(c11-c01)*c;
  if(gr){R ih=1/G->h;gr[2]=(c1-c0)*ih;gr[1]=((c10-c00)*(1-d)+(c11-c01)*d)*ih;gr[0]=(((v100-v000)*(1-c)+(v110-v010)*c)*(1-d)+((v101-v001)*(1-c)+(v111-v011)*c)*d)*ih;}
  R v=c0+(c1-c0)*d;
  if(ex2>0){R ex=sqrt(ex2);v+=G->h*ex;if(gr)for(int k=0;k<3;k++)gr[k]+=e[k]/ex;}
  return v;}
static inline R smin(R a,R b,R k,R*h){R t=.5+.5*(b-a)/k;t=t<0?0:t>1?1:t;*h=t;return b*(1-t)+a*t-k*t*(1-t);}
static inline void ap(const R*A,const R*p,R*q){for(int k=0;k<3;k++)q[k]=A[4*k]*p[0]+A[4*k+1]*p[1]+A[4*k+2]*p[2]+A[4*k+3];}
static inline void volta(const R*A,const R*g,R*o){for(int k=0;k<3;k++)o[k]=A[k]*g[0]+A[4+k]*g[1]+A[8+k]*g[2];}
typedef struct{Grade T,B,A;}Corpo;
// I: 6 matrizes 3x4 (clavE,braE,antE,clavD,braD,antD), do mundo para os eixos da peça. Devolve a distância, o gradiente e a peça mais perto.
static R dist(const Corpo*C,const R*I,const R*p,R*G,int*peca){
  R g0[3],gt[3],l[3],h;R d=tri(&C->T,p,G?g0:0);R m=d;int q=0;if(G)memcpy(G,g0,24);
  for(int s=0;s<2;s++){R sg=s?-1:1;const R*A=I+36*s;
    // girdle
    if(p[0]*sg>-.02&&p[1]>1.22){ap(A,p,l);const R ca[3]={sg*.078,1.4175,.012},cb[3]={sg*.170,1.3775,.006};R ab[3],q_[3],n2=0,t=0;for(int k=0;k<3;k++){ab[k]=cb[k]-ca[k];n2+=ab[k]*ab[k];t+=(l[k]-ca[k])*ab[k];}t/=n2;t=t<0?0:t>1?1:t;R r2=0;for(int k=0;k<3;k++){q_[k]=l[k]-ca[k]-t*ab[k];r2+=q_[k]*q_[k];}R rr=sqrt(r2)+1e-9;R gg=rr-(.029+.006*t);
      if(gg<.05){if(G){R gl[3]={q_[0]/rr,q_[1]/rr,q_[2]/rr};volta(A,gl,gt);}
      if(gg<m){m=gg;q=1+3*s;}d=smin(d,gg,.03,&h);if(G)for(int k=0;k<3;k++)G[k]=G[k]*h+gt[k]*(1-h);}}
    R lb[3],la[3],gb[3],ga[3];ap(A+12,p,lb);R b=tri(&C->B,lb,G?g0:0);if(G)volta(A+12,g0,gb);ap(A+24,p,la);R a=tri(&C->A,la,G?g0:0);if(G)volta(A+24,g0,ga);
    if(b<m){m=b;q=2+3*s;}if(a<m){m=a;q=3+3*s;}
    R ux=lb[0],k=ux<.05?.034:ux<.11?.034-.028*(ux-.05)/.06:.006;R ba=smin(b,a,.010,&h);if(G)for(int j=0;j<3;j++)gb[j]=gb[j]*h+ga[j]*(1-h);
    if(ba<d+k){d=smin(d,ba,k,&h);if(G)for(int j=0;j<3;j++)G[j]=G[j]*h+gb[j]*(1-h);}
  }
  if(peca)*peca=q;return d;}
static void cruz(const R*a,const R*b,R*c){c[0]=a[1]*b[2]-a[2]*b[1];c[1]=a[2]*b[0]-a[0]*b[2];c[2]=a[0]*b[1]-a[1]*b[0];}
static R esc(const R*a,const R*b){return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];}
static void norma(R*a){R n=1/sqrt(esc(a,a)+1e-30);a[0]*=n;a[1]*=n;a[2]*=n;}
// pose de um lado (24 números): S, u, f, clavícula 3x4 do mundo para o tronco parado, dobra (eixo h). Lados: 0 esquerdo, 1 direito.
typedef struct{R S[3],u[3],f[3],h[3],c[12];}Lado;
static void quadros(const Lado*P,R L,R*I,R*M){ // I: mundo->peça ; M: peça->mundo (3x4), 6 peças
  for(int s=0;s<2;s++){R sg=s?-1:1;const Lado*p=P+s;memcpy(I+36*s,p->c,96);
    // inversa da clavícula (rígida)
    {const R*A=p->c;R*B=M+36*s;for(int i=0;i<3;i++){for(int j=0;j<3;j++)B[4*i+j]=A[4*j+i];B[4*i+3]=-(A[i]*A[3]+A[4+i]*A[7]+A[8+i]*A[11]);}}
    R S[3]={p->S[0]*sg,p->S[1],p->S[2]},u[3]={p->u[0]*sg,p->u[1],p->u[2]},f[3]={p->f[0]*sg,p->f[1],p->f[2]};R h[3];cruz(u,f,h);R n=sqrt(esc(h,h));
    // braço quase reto: a dobradiça vem da pose, para não girar à toa
    R w=n<.30?1-n/.30:0;for(int k=0;k<3;k++)h[k]=h[k]*(1-w)+w*p->h[k]*(n>0.05?n:0.05);
    for(int q=0;q<2;q++){R*x=q?f:u;R o[3];for(int k=0;k<3;k++)o[k]=q?S[k]+L*u[k]:S[k];R y[3],z[3];R t=esc(x,h);for(int k=0;k<3;k++)y[k]=-(h[k]-t*x[k]);norma(y);cruz(x,y,z);
      R*A=I+36*s+12*(q+1),*B=M+36*s+12*(q+1);const R*c[3]={x,y,z};
      for(int i=0;i<3;i++){R tt=0;for(int j=0;j<3;j++){A[4*i+j]=c[i][j]*(j==0?sg:1);tt+=c[i][j]*o[j];B[4*j+i]=c[i][j]*(j==0?sg:1);}A[4*i+3]=-tt;}
      for(int j=0;j<3;j++)B[4*j+3]=o[j]*(j==0?sg:1);}
  }}
static void mistura(const Lado*a,const Lado*b,R t,Lado*o){for(int s=0;s<2;s++){for(int k=0;k<3;k++){o[s].S[k]=a[s].S[k]*(1-t)+b[s].S[k]*t;o[s].u[k]=a[s].u[k]*(1-t)+b[s].u[k]*t;o[s].f[k]=a[s].f[k]*(1-t)+b[s].f[k]*t;o[s].h[k]=a[s].h[k]*(1-t)+b[s].h[k]*t;}norma(o[s].u);norma(o[s].f);for(int k=0;k<12;k++)o[s].c[k]=a[s].c[k]*(1-t)+b[s].c[k]*t;}}
typedef struct{int n,ne,nb,np;const int*e;const R*l0;const R*ce;const int*b;const R*f0;const R*cb;const R*w;const int*pin;const int*ppeca;const R*ploc;}Pano;
void campo(const float*T,const int*nT,const R*lT,R hT,const float*B,const int*nB,const R*lB,R hB,const float*A,const int*nA,const R*lA,R hA,const Lado*P,R L,const R*q,int n,R*d,R*g,int*pc){
  Corpo C={{T,{nT[0],nT[1],nT[2]},{lT[0],lT[1],lT[2]},hT},{B,{nB[0],nB[1],nB[2]},{lB[0],lB[1],lB[2]},hB},{A,{nA[0],nA[1],nA[2]},{lA[0],lA[1],lA[2]},hA}};R I[72],M[72];quadros(P,L,I,M);for(int i=0;i<n;i++)d[i]=dist(&C,I,q+3*i,g?g+3*i:0,pc?pc+i:0);}
// anda `quadros_` quadros de 1/60 s da pose P0 à P1 e fica parado `fica` quadros. amortece: freio do ar (1/s)
void anda(const float*T,const int*nT,const R*lT,R hT,const float*B,const int*nB,const R*lB,R hB,const float*A,const int*nA,const R*lA,R hA,R L,
  int n,int ne,int nb,int np,const int*e,const R*l0,const R*ce,const int*b,const R*f0,const R*cb,const R*w,const int*pin,const int*ppeca,const R*ploc,
  const Lado*P0,const Lado*P1,int nq,int fica,int sub,R mu,R esp,R freio,R grav,R rep,R vmax,const R*rx,R*x,R*v){
  Corpo C={{T,{nT[0],nT[1],nT[2]},{lT[0],lT[1],lT[2]},hT},{B,{nB[0],nB[1],nB[2]},{lB[0],lB[1],lB[2]},hB},{A,{nA[0],nA[1],nA[2]},{lA[0],lA[1],lA[2]},hA}};
  R dt=1./60/sub;R*xo=malloc(24*(size_t)n);R*folga=calloc(n,8);R I[72],M[72],Ia[72],Ma[72];Lado P[2];mistura(P0,P1,0,P);quadros(P,L,Ia,Ma);int total=(nq+fica)*sub;R id2=1/(dt*dt);
  // vizinhança para o pano não atravessar o próprio pano
  int nh=1;while(nh<2*n)nh<<=1;int*cab=0,*prox=0;R cel=rep>0?rep*1.05:1;if(rep>0){cab=malloc(4*(size_t)nh);prox=malloc(4*(size_t)n);}
  for(int k=0;k<total;k++){
    R t=nq?(R)(k+1)/(nq*sub):1;if(t>1)t=1;t=t*t*(3-2*t);mistura(P0,P1,t,P);quadros(P,L,I,M);
    R fr=1-freio*dt;if(fr<0)fr=0;
    for(int i=0;i<n;i++){xo[3*i]=x[3*i];xo[3*i+1]=x[3*i+1];xo[3*i+2]=x[3*i+2];if(w[i]>0){v[3*i+1]-=grav*dt;for(int j=0;j<3;j++){v[3*i+j]*=fr;x[3*i+j]+=v[3*i+j]*dt;}}}
    for(int i=0;i<np;i++){R*q=x+3*pin[i];int c=ppeca[i];if(c==0)memcpy(q,ploc+3*i,24);else ap(M+12*(c-1),ploc+3*i,q);}
    for(int c=0;c<ne;c++){int i=e[2*c],j=e[2*c+1];R wi=w[i],wj=w[j];R ws=wi+wj;if(ws==0)continue;R dx=x[3*i]-x[3*j],dy=x[3*i+1]-x[3*j+1],dz=x[3*i+2]-x[3*j+2];R l=sqrt(dx*dx+dy*dy+dz*dz)+1e-12;R cc=l-l0[c];
      // malha: resiste a esticar; a amassar, bem menos
      R al=(cc>0?ce[c]:ce[c]*4)*id2;R s=-cc/(ws+al)/l;R a=s*wi,bb=s*wj;x[3*i]+=a*dx;x[3*i+1]+=a*dy;x[3*i+2]+=a*dz;x[3*j]-=bb*dx;x[3*j+1]-=bb*dy;x[3*j+2]-=bb*dz;}
    for(int c=0;c<nb;c++){const int*q=b+4*c;R*p0=x+3*q[0],*p1=x+3*q[1],*p2=x+3*q[2],*p3=x+3*q[3];R E[3],a2[3],a3[3],b2[3],b3[3];for(int j=0;j<3;j++){E[j]=p1[j]-p0[j];a2[j]=p2[j]-p0[j];a3[j]=p3[j]-p0[j];b2[j]=p2[j]-p1[j];b3[j]=p3[j]-p1[j];}
      R le=sqrt(esc(E,E));if(le<1e-9)continue;R n1[3],n2[3];cruz(a2,b2,n1);cruz(b3,a3,n2);R q1=esc(n1,n1),q2=esc(n2,n2);if(q1<1e-16||q2<1e-16)continue;
      R g2[3],g3[3],g0[3],g1[3];R k1=le/q1,k2=le/q2;R il=1/le;R s1=esc(b2,E)*il/q1,s2=esc(b3,E)*il/q2,s3=-esc(a2,E)*il/q1,s4=-esc(a3,E)*il/q2;
      for(int j=0;j<3;j++){g2[j]=k1*n1[j];g3[j]=k2*n2[j];g0[j]=s1*n1[j]+s2*n2[j];g1[j]=s3*n1[j]+s4*n2[j];}
      R i1=1/sqrt(q1),i2=1/sqrt(q2);R co=esc(n1,n2)*i1*i2;R cx[3];cruz(n1,n2,cx);R si=esc(cx,E)*il*i1*i2;R ph=atan2(si,co);R cc=ph-f0[c];if(cc>M_PI)cc-=2*M_PI;else if(cc<-M_PI)cc+=2*M_PI;
      R w0=w[q[0]],w1=w[q[1]],w2=w[q[2]],w3=w[q[3]];R ws=w0*esc(g0,g0)+w1*esc(g1,g1)+w2*esc(g2,g2)+w3*esc(g3,g3);if(ws<1e-12)continue;R s=cc/(ws+cb[c]*id2);
      for(int j=0;j<3;j++){p0[j]+=s*w0*g0[j];p1[j]+=s*w1*g1[j];p2[j]+=s*w2*g2[j];p3[j]+=s*w3*g3[j];}}
    if(rep>0&&k%2==0){memset(cab,-1,4*(size_t)nh);
      #define H(a,b,c) ((unsigned)((a)*73856093)^(unsigned)((b)*19349663)^(unsigned)((c)*83492791))&(nh-1)
      for(int i=0;i<n;i++){int a=(int)floor(x[3*i]/cel),bb=(int)floor(x[3*i+1]/cel),c=(int)floor(x[3*i+2]/cel);unsigned h=H(a,bb,c);prox[i]=cab[h];cab[h]=i;}
      for(int i=0;i<n;i++){int a=(int)floor(x[3*i]/cel),bb=(int)floor(x[3*i+1]/cel),c=(int)floor(x[3*i+2]/cel);
        for(int da=-1;da<=1;da++)for(int db=-1;db<=1;db++)for(int dc=-1;dc<=1;dc++){for(int j=cab[H(a+da,bb+db,c+dc)];j>=0;j=prox[j]){if(j<=i)continue;{R a0=rx[3*i]-rx[3*j],a1=rx[3*i+1]-rx[3*j+1],a2=rx[3*i+2]-rx[3*j+2];if(a0*a0+a1*a1+a2*a2<4*rep*rep)continue;}R dx=x[3*i]-x[3*j],dy=x[3*i+1]-x[3*j+1],dz=x[3*i+2]-x[3*j+2];R r2=dx*dx+dy*dy+dz*dz;if(r2>=rep*rep||r2<1e-14)continue;R ws=w[i]+w[j];if(ws==0)continue;R r=sqrt(r2);R s=.5*(rep-r)/r/ws;R p=s*w[i],q=s*w[j];x[3*i]+=p*dx;x[3*i+1]+=p*dy;x[3*i+2]+=p*dz;x[3*j]-=q*dx;x[3*j+1]-=q*dy;x[3*j+2]-=q*dz;}}}}
    for(int i=0;i<n;i++){if(w[i]==0)continue;R*p=x+3*i;R mv=fabs(p[0]-xo[3*i])+fabs(p[1]-xo[3*i+1])+fabs(p[2]-xo[3*i+2]);folga[i]-=mv+.0012;if(folga[i]>0)continue;
      R g[3];int pc;R d=dist(&C,I,p,g,&pc);if(d>esp){folga[i]=(d-esp)*.8;continue;}folga[i]=0;R gn=sqrt(esc(g,g))+1e-9;R f=(esp-d)/gn;if(f>.02)f=.02;R nn[3]={g[0]/gn,g[1]/gn,g[2]/gn};for(int j=0;j<3;j++)p[j]+=f*nn[j];
      // atrito: o pano acompanha a pele por baixo dele
      R q[3],l[3];if(pc==0)memcpy(q,xo+3*i,24);else{ap(Ia+12*(pc-1),xo+3*i,l);ap(M+12*(pc-1),l,q);}
      R r[3]={p[0]-q[0],p[1]-q[1],p[2]-q[2]};R rn=esc(r,nn);for(int j=0;j<3;j++)r[j]-=rn*nn[j];R rt=sqrt(esc(r,r));R lim=mu*f;R c=rt<=lim?1:lim/(rt+1e-12);for(int j=0;j<3;j++)p[j]-=c*r[j];}
    for(int i=0;i<n;i++){R q[3]={(x[3*i]-xo[3*i])/dt,(x[3*i+1]-xo[3*i+1])/dt,(x[3*i+2]-xo[3*i+2])/dt};R m=sqrt(esc(q,q));R c=folga[i]==0&&w[i]>0?.6:1;if(m>vmax)c*=vmax/m;v[3*i]=c*q[0];v[3*i+1]=c*q[1];v[3*i+2]=c*q[2];}
    memcpy(Ia,I,sizeof I);memcpy(Ma,M,sizeof M);
  }
  free(xo);free(folga);free(cab);free(prox);}
