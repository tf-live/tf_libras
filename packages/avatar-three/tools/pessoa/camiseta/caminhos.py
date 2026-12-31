"""Onde ficam os arquivos grandes do trabalho (fora do repositório) e as fotos da pessoa."""
import os,sys
AQUI=os.path.dirname(os.path.abspath(__file__)); PESSOA=os.path.dirname(AQUI)
OBRA=os.environ.get('TF_OBRA',os.path.join(AQUI,'obra')); os.makedirs(OBRA,exist_ok=True)
if PESSOA not in sys.path: sys.path.append(PESSOA)
