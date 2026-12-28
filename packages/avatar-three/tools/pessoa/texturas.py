"""Tira do modelo original as duas texturas que os outros roteiros usam: olhos (1) e roupa (7)."""
import sys
from glb import *
g=Glb(sys.argv[1])
for i,nome in((1,'1.png'),(7,'7.jpeg')):
  v=g.j['bufferViews'][g.j['images'][i]['bufferView']]; o=v.get('byteOffset',0); open(nome,'wb').write(g.b[o:o+v['byteLength']])
