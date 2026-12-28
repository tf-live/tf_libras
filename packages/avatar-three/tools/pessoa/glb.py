import json,struct,numpy as np
CT={5126:('f4',4),5123:('u2',2),5125:('u4',4),5121:('u1',1)};NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
class Glb:
  def __init__(s,p):
    d=open(p,'rb').read();n=struct.unpack('<I',d[12:16])[0];s.j=json.loads(d[20:20+n]);s.b=bytearray(d[28+n:])
  def acc(s,i):
    a=s.j['accessors'][i];t,z=CT[a['componentType']];c=NC[a['type']]
    if 'bufferView' not in a: out=np.zeros((a['count'],c),t)
    else:
      v=s.j['bufferViews'][a['bufferView']];o=v.get('byteOffset',0)+a.get('byteOffset',0);st=v.get('byteStride',z*c)
      out=np.array(np.ndarray((a['count'],c),'<'+t,s.b,o,(st,z)))
    if 'sparse' in a:
      q=a['sparse'];n=q['count'];it,iz=CT[q['indices']['componentType']];v=s.j['bufferViews'];o1=v[q['indices']['bufferView']].get('byteOffset',0)+q['indices'].get('byteOffset',0);o2=v[q['values']['bufferView']].get('byteOffset',0)+q['values'].get('byteOffset',0)
      out[np.ndarray((n,),'<'+it,s.b,o1)]=np.ndarray((n,c),'<'+t,s.b,o2)
    return out
  def prim(s,mat):
    for m in s.j['meshes']:
      for p in m['primitives']:
        if p['material']==mat:return p
