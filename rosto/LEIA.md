# Mix Live com rosto (AMOSTRA)

Cópia separada da Mix Live web com o rosto de uma mulher que NÃO existe no lugar do círculo.
Endereço: https://mxgestao-lang.github.io/mix-live-web/rosto/  (a versão em uso, na raiz, não muda).

Como funciona (tudo no aparelho, grátis, sem servidor):
- `foto/rosto.jpg`: retrato com cara de foto feito por IA (Canva) de uma pessoa inventada.
- `foto/malha.json`: malha de triângulos por cima da foto + "bases" de deformação (abrir a boca, lábios
  esticados/redondos/apertados, sorriso, carranca, piscar, apertar os olhos, sobrancelhas, olhar,
  girar a cabeça). Gerada offline por `ferramentas/marcos.py` (478 pontos do MediaPipe FaceLandmarker)
  e `ferramentas/malha.py` (Delaunay + deformação harmônica).
- `foto.js`: WebGL puro, sem biblioteca. A cada quadro soma as bases e desenha; a boca por dentro
  (escuro, dentes) é desenhada atrás do buraco entre os lábios. Pisca, olha, mexe a cabeça e muda
  a expressão pelo assunto do texto dela e pelo estado (ouvindo, pensando, falando).
  Boca pelo áudio com HeadAudio; se falhar, a boca abre pelo volume do som.
- `index.html`: igual ao da raiz, com 3 mudanças: caminhos `../`, a caixa `#rosto` no círculo e
  `window.__mixVer` (o rosto só lê estado, texto e áudio; não muda nada da conversa).
- `?semrosto` no endereço desliga o rosto. Se o rosto falhar ao carregar, some e o app segue normal.

Trocar o rosto: gerar outra foto quadrada (rosto de frente, boca fechada), rodar
`python -I ferramentas/marcos.py foto.jpg marcos.json` e `python -I ferramentas/malha.py marcos.json foto/malha.json`
e trocar `foto/rosto.jpg`.

Licenças: HeadAudio 1.1.0 (MIT, Mika Suominen, `lib/headaudio/LICENSE.txt`). Foto gerada no Canva do dono.
