#!/usr/bin/env bash
# Põe o braço de gente e a camiseta de pano na pessoa. Uso: refaz.sh pasta
# A pasta precisa ter obra/corpo.vrm e obra/corpo-leve.vrm (feitos pelo refaz.sh de cima) e mh/ (veja
# o README). Precisa de compilador C e de Python com numpy, scipy, numba, scikit-image, pymeshlab e
# opencv. Leva uns 20 minutos, quase tudo na física do pano.
set -euo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
export TF_OBRA="$(cd "${1:?diga a pasta de trabalho}" && pwd)"
cd "$aqui"
cc -O3 -march=native -ffast-math -shared -fPIC pano.c -o "$TF_OBRA/pano.so" -lm
[ -f "$TF_OBRA/solido.npz" ] || python3 solido.py
python3 - <<'PY'
from caminhos import OBRA
import proporcao
for nome in ("corpo", "corpo-leve"):
    proporcao.faz(f"{OBRA}/obra/{nome}.vrm", f"{OBRA}/obra/{nome.replace('corpo', 'longo')}.vrm")
PY
python3 solido2.py             # corpo sólido onde o pano encosta
python3 molde2.py              # molde da camiseta
python3 - <<'PY'
from caminhos import OBRA
import vestir2
vestir2.faz_modelo(f"{OBRA}/obra/longo.vrm", f"{OBRA}/novo.vrm")
vestir2.faz_modelo(f"{OBRA}/obra/longo-leve.vrm", f"{OBRA}/novo-leve.vrm", True)
PY
python3 exporta_bracos.py      # pele do braço em 16 dobras do cotovelo
python3 treino.py simula 0 2 & # a camiseta em cada direção do braço
python3 treino.py simula 1 2
wait
modelos="$aqui/../../../assets"
python3 junta.py refaz "$TF_OBRA/novo.vrm" "$TF_OBRA/vestida.vrm" "$TF_OBRA/novo-leve.vrm" "$TF_OBRA/vestida-leve.vrm"
python3 "$aqui/../lado.py" "$TF_OBRA/vestida.vrm" "$modelos/pessoa.vrm" "$TF_OBRA/vestida-leve.vrm" "$modelos/pessoa-leve.vrm"
