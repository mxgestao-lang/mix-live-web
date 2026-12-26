# Mix Live com rosto (AMOSTRA)

Cópia separada da Mix Live web com um rosto 3D de pessoa fictícia no lugar do círculo.
Endereço: https://mxgestao-lang.github.io/mix-live-web/rosto/  (a versão em uso, na raiz, não muda).

- `rosto.js`: desenha o rosto (three.js), pisca, mexe olhos e cabeça, muda a expressão pelo assunto
  do texto dela e pelo estado (ouvindo, pensando, falando). Boca pelo áudio com HeadAudio.
- `index.html`: igual ao da raiz, com 3 mudanças: caminhos `../`, a caixa `#rosto` no círculo e
  `window.__mixVer` (o rosto só lê estado, texto e áudio; não muda nada da conversa).
- `?semrosto` no endereço desliga o rosto. Se o rosto falhar ao carregar, some e o app segue normal.

Licenças (todas grátis, uso comercial permitido):
- Avatar: Microsoft Rocketbox "Business female 04" (MIT), via @interviewflowai/talking-avatar. `avatar/LICENSE.txt`.
- HeadAudio 1.1.0 (MIT), Mika Suominen. `lib/headaudio/LICENSE.txt`.
- three.js 0.188 (MIT). `lib/three/LICENSE.txt`.
