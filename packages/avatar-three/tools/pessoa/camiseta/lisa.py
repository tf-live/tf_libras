import numpy as np,scipy.sparse as sp
def loop_matriz(F,n):
    """Uma volta de subdivisão de Loop: triângulos novos e a conta de cada ponto novo a partir dos antigos."""
    e=np.sort(np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]),1); ue,ei,c=np.unique(e,axis=0,return_inverse=True,return_counts=True); ei=ei.ravel(); opp=np.concatenate([F[:,2],F[:,0],F[:,1]]); m=len(ue)
    A=sp.coo_matrix((np.ones(2*m),(np.r_[ue[:,0],ue[:,1]],np.r_[ue[:,1],ue[:,0]])),(n,n)).tocsr(); val=np.asarray(A.sum(1)).ravel(); be=ue[c==1]; bv=np.zeros(n,bool); bv[be.ravel()]=1; beta=np.where(val==3,3/16,3/(8*np.maximum(val,1)))
    Vi=sp.diags(1-val*beta)+sp.diags(beta)@A; B=sp.coo_matrix((np.ones(2*len(be)),(np.r_[be[:,0],be[:,1]],np.r_[be[:,1],be[:,0]])),(n,n)).tocsr(); bn=np.asarray(B.sum(1)).ravel(); Vb=sp.diags(np.where(bn==2,.75,1.))+sp.diags(np.where(bn==2,.125,0.))@B; SV=sp.diags((~bv).astype(float))@Vi+sp.diags(bv.astype(float))@Vb
    r=np.arange(m); inte=c==2; w=np.where(inte,3/8,.5); SE=sp.coo_matrix((np.r_[w,w],(np.r_[r,r],np.r_[ue[:,0],ue[:,1]])),(m,n)).tocsr(); so=inte[ei]; SE=SE+sp.coo_matrix((np.full(so.sum(),1/8),(ei[so],opp[so])),(m,n)).tocsr()
    t=len(F); M=ei.reshape(3,t).T+n; a,b,d=F.T; x,y,z=M.T; F2=np.concatenate([np.stack(k,1) for k in((a,x,z),(x,b,y),(z,y,d),(x,y,z))]); return F2,sp.vstack([SV,SE]).tocsr()
