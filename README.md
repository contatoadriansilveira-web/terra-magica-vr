# Terra Mágica Florybal – Montanha-Russa VR (protótipo)

Passeio de 120 s (1,37 km, queda de ~31 m, pico ~80 km/h) em WebXR + Three.js. Cenário de dia com árvores/montanhas/nuvens 3D do pack gratuito do repositório `magia` (`assets/`), céu procedural, borboletas, arco-íris e poeira de fada. A pista, o carrinho e os efeitos são procedurais.

**Licença dos modelos em `assets/`**: confirmar a licença do pack antes de uso comercial.

## Rodar no PC
    cd terra-magica-vr && python3 -m http.server 8765
    # abrir http://localhost:8765 → "Ver prévia na tela" (arraste o mouse para olhar)

## Rodar no Meta Quest 3
WebXR exige HTTPS (ou localhost). Opções:
1. **USB + adb**: `adb reverse tcp:8765 tcp:8765`, depois no Meta Browser abrir `http://localhost:8765` → ENTER VR.
2. **Hospedar grátis** (GitHub Pages / Cloudflare Pages / Netlify Drop): suba a pasta e abra o link HTTPS no Meta Browser.

## IA (grátis, Kaggle/Colab) – pasta `ai-notebooks/`
- `01_panoramas_360.ipynb`: panoramas 360° do cenário (SDXL).
- `02_personagens_3d.ipynb`: personagens → .glb (SDXL + TripoSR).
Não testados ainda (sem GPU nesta máquina).

## Próximos passos
1. Trocar o céu procedural pelo panorama gerado.
2. Carregar os .glb (GLTFLoader) no lugar dos placeholders (mago = torre; fadas = clareira).
3. Trilha musical via modelo de licença comercial (ex.: ACE-Step, Apache 2.0) no lugar do sintetizador.
