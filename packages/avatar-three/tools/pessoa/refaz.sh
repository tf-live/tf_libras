#!/usr/bin/env bash
# Refaz a pessoa do programa. Uso: refaz.sh [pasta de trabalho]
# Precisa de Python com numpy, scipy e opencv-python-headless. Leva uns 2 minutos.
set -euo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
modelos="$aqui/../../assets"
obra="${1:-$(mktemp -d)}"
mkdir -p "$obra"
cp "$aqui"/{glb,texturas,pessoa,ombros,pintar,corpo,camiseta,gola,sobrancelha}.py "$aqui"/{foto.png,maos.jpg,base_careca.png} "$aqui"/*.json "$obra/"
cp "$modelos/autolibras.vrm" "$obra/base.vrm"
cd "$obra"
python3 texturas.py base.vrm
python3 pessoa.py       # cabeça no formato do rosto da foto
python3 pintar.py       # rosto, pescoço e olhos com a foto
python3 corpo.py        # mãos, roupa, sobrancelha e malha lisa
python3 corpo.py leve   # a mesma pessoa, com menos pontos, para PC sem placa de vídeo
cp corpo.vrm "$modelos/pessoa.vrm"
cp corpo-leve.vrm "$modelos/pessoa-leve.vrm"
echo "pronto: $obra"
