// Mix Live: rosto com cara de foto, animado em tempo real no próprio aparelho.
// - Uma foto de uma mulher que NÃO existe (feita por IA) + uma malha de triângulos por cima.
// - A malha é deformada a cada quadro (WebGL puro, sem biblioteca): boca, pálpebras, sobrancelhas,
//   olhar e cabeça. As "bases" de deformação vêm prontas em rosto/foto/malha.json (gerado offline
//   pelos 478 pontos do rosto).
// - Boca: HeadAudio (MIT) escuta o áudio que sai do app e dá as formas da boca na hora.
//   Se o HeadAudio falhar, a boca abre pelo volume do som (reserva).
// - Expressão: pelo assunto do que ela está falando (meta batida = sorri; atraso/queda = preocupada).
// - Se algo falhar, a função iniciar devolve false e a página segue com o círculo de sempre.
import { HeadAudio } from "./lib/headaudio/headaudio.min.mjs";

const BASE = new URL(".", import.meta.url).href;
const VIS = ["viseme_sil","viseme_PP","viseme_FF","viseme_TH","viseme_DD","viseme_kk","viseme_CH","viseme_SS","viseme_nn","viseme_RR","viseme_aa","viseme_E","viseme_I","viseme_O","viseme_U"];

// Expressões em cima das bases da malha (a foto já tem um sorriso leve de boca fechada)
const EXPR = {
  neutra:     {},
  feliz:      { smile: 1.1, squint: .6, browUp: .15 },
  animada:    { smile: 1.3, squint: .7, browUp: .5, jaw: .08 },
  preocupada: { browInner: 1.4, browDown: .35, frown: 1.2, press: .45, smile: -.35, squint: .15 },
  seria:      { browDown: .9, frown: .9, press: .55, smile: -.25 },
  duvida:     { browOutE: 1.2, browInner: .3, frown: .3, press: .2 },
  atenta:     { browUp: .45, smile: .15 },
  pensando:   { browInner: .45, round: .12, press: .25, squint: .25, frown: .15 }
};
const CHAVES = ["smile","frown","squint","browUp","browInner","browOutE","browOutD","browDown","press","round","jaw","wide","ff"];
// postura da cabeça por expressão: [acena (para baixo +), gira, tomba]
const POSE = { neutra:[0,0,0], feliz:[-.02,0,.03], animada:[-.04,0,.05], preocupada:[.04,0,-.03], seria:[.03,0,0], duvida:[0,.04,.07], atenta:[.02,0,.04], pensando:[-.06,.08,.02] };

// Assunto -> expressão (pelo trecho que ela acabou de dizer)
const REGRAS = [
  [/\b(kkk+|haha+|rsrs|brincadeira|piada|engraçad)/i, "animada", 4500],
  [/\b(bateu|bater(am)?|superou|superamos|passou da meta|acima da meta|recorde|parab[eé]ns|excelente|[óo]tim[oa]|maravilh|show de bola|cresceu|crescimento|aumentou|subiu|melhor (dia|m[eê]s|semana)|lucro|vendeu bem|boa not[ií]cia|arretad|que beleza|beleza pura|deu certo|tudo certo|graças a deus)/i, "feliz", 6000],
  [/\b(cuidado|aten[cç][aã]o|alerta|urgente|perigo|grave|bloquead|vencid[oa]s?|atrasad[oa]s?|em atraso|negativ[oa]|preju[ií]zo|caiu|queda|despenc|abaixo da meta|n[aã]o (vai )?bat|faltou|parad[oa]s?|travad|erro|problema|ruptura|zerad[oa]|sem estoque|infelizmente|preocup)/i, "preocupada", 6000],
  [/\b(n[aã]o (tenho|consegui|achei|encontrei)|n[aã]o sei|sem dados|n[aã]o d[aá] pra saber|ser[aá] que)/i, "duvida", 4000],
  [/\b(importante|repara|veja bem|olha s[oó]|o certo [eé]|na verdade|presta aten)/i, "seria", 4000],
  [/\?\s*$/, "duvida", 2500]
];

let gl = null, cv = null, el = null, raf = 0, pronto = false;
let M = null, nV = 0, base = null, pos = null, bnames = [], bdata = {}, head = null;
let progFace, progBoca, bufPos, bufUV, bufIdx, nIdx, bufBoca, tex, view = { cx: 512, cy: 470, s: 640 };
const alvo = {}, atual = {}, vis = {};
let estadoAtual = "idle", exprAtual = "neutra", exprAte = 0, ultTexto = "";
let ha = null, haCtx = null, an = null, anBuf = null, falandoAudio = false, ultSom = 0;
let olhar = { x: 0, y: 0, tx: 0, ty: 0, prox: 0 }, piscar = { t: 0, prox: 1500, dur: 0 };
let fpsAlvo = 60, ultFrame = 0, medirN = 0, medirT = 0, lentos = 0, escala = 1, focoFora = { ate: 0, x: 0, y: 0 };
let cabeca = { x: 0, y: 0, z: 0 }, aceno = 0, bocaS = { jaw: 0, wide: 0, round: 0, press: 0, ff: 0 }, energia = 0;
let teste = null;   // para o teste automático: { tempo } congela o relógio

const lerp = (a, b, k) => a + (b - a) * k;
const ruido = (t, s) => Math.sin(t*1.3*s+1.7)*.5 + Math.sin(t*2.1*s+.3)*.3 + Math.sin(t*3.7*s+2.2)*.2;

export function expressao(nome, dur = 5000){
  if(!EXPR[nome]) return;
  exprAtual = nome; exprAte = dur ? performance.now() + dur : Infinity;
  for(const k of CHAVES) alvo[k] = EXPR[nome][k] || 0;
}
export function texto(t){
  t = String(t || "");
  const novo = t.startsWith(ultTexto) ? t.slice(ultTexto.length) : t;
  ultTexto = t;
  const trecho = novo.length > 3 ? novo : t.slice(-80);
  for(const [re, nome, dur] of REGRAS){ if(re.test(trecho)){ expressao(nome, dur); if(nome!=="duvida") aceno = 1; return; } }
}
export function novoTurno(){ ultTexto = ""; }
export function estado(s){
  const antes = estadoAtual; estadoAtual = s;
  if(s === "thinking"){ expressao("pensando", 0); focoFora = { ate: performance.now()+2200, x: .7, y: -.6 }; }
  else if(s === "listening"){ if(performance.now() > exprAte || exprAtual==="pensando") expressao("atenta", 0); }
  else if(s === "speaking"){ if(exprAtual==="pensando"||exprAtual==="atenta") expressao("neutra", 0); focoFora.ate = 0; }
  else if(s === "idle"){ expressao("neutra", 0); }
  else if(s === "connecting"){ expressao("atenta", 0); }
  if(antes !== s) olhar.prox = 0;
}

// Liga a boca no áudio que sai (mesmo AudioContext do app). Não muda o caminho do som.
export async function conectar(ctx, noSaida){
  if(!pronto || !ctx || !noSaida || haCtx === ctx) return;
  haCtx = ctx;
  // reserva: volume do som (sempre ligado; só é usado se o HeadAudio não der sinal)
  try{ an = ctx.createAnalyser(); an.fftSize = 512; anBuf = new Float32Array(an.fftSize); noSaida.connect(an); }catch{ an = null; }
  try{
    await ctx.audioWorklet.addModule(BASE + "lib/headaudio/headworklet.min.mjs");
    ha = new HeadAudio(ctx, { visemeMinMs: 70, visemeRampMs: 60, visemeMaxs: VIS.map((v,i)=> i===10||i===13 ? .95 : .8), parameterData: { vadGateActiveDb: -48, vadGateInactiveDb: -62 } });
    await ha.loadModel(BASE + "lib/headaudio/model-en-mixed.bin");
    ha.onvalue = (k, v) => { vis[k] = v; };
    ha.onstarted = () => { falandoAudio = true; if(performance.now() - ultSom > 500){ olhar.prox = 0; aceno = Math.max(aceno, .5); } };
    ha.onended = () => { falandoAudio = false; ultSom = performance.now(); };
    noSaida.connect(ha);
    console.info("rosto: boca ligada no áudio");
  }catch(e){ console.warn("rosto: boca pelo volume (HeadAudio falhou)", e); ha = null; }
}

// ---------- WebGL ----------
function shader(tipo, src){ const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s);
  if(!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
function programa(vs, fs){ const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, vs)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if(!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; }

const VS_FACE = `attribute vec2 p; attribute vec2 uv; uniform vec4 v; varying vec2 t;
void main(){ t = uv; gl_Position = vec4((p.x - v.x) / v.z, -(p.y - v.y) / v.w, 0., 1.); }`;
const FS_FACE = `precision mediump float; uniform sampler2D img; varying vec2 t;
void main(){ gl_FragColor = texture2D(img, t); }`;
// boca por dentro: escuro, dentes de cima logo abaixo do lábio, um pouco dos de baixo e língua
const VS_BOCA = `attribute vec2 p; attribute vec3 q; uniform vec4 v; varying vec3 r;
void main(){ r = q; gl_Position = vec4((p.x - v.x) / v.z, -(p.y - v.y) / v.w, 0., 1.); }`;
const FS_BOCA = `precision mediump float; varying vec3 r; uniform float un;
void main(){
  float u = r.x, dTop = r.y, dBot = r.z, gap = dTop + dBot;
  if(gap < 2.2) discard;
  float lado = abs(u - .5) * 2.;
  vec3 escuro = mix(vec3(.20,.07,.07), vec3(.06,.02,.02), smoothstep(.3, 1., lado));
  escuro = mix(escuro, vec3(.36,.13,.13), smoothstep(.55, 1., dTop / max(gap, 1.)) * (1. - lado) * .6);
  float largura = 1. - smoothstep(.6, .85, lado);
  float altura = min(12. * un, gap * .62) * (1. - .45 * lado * lado);
  float dente = (1. - smoothstep(altura - 1.5 * un, altura, dTop)) * largura;
  // dentes um a um: arredondados embaixo, cor e brilho variando, sombra do lábio em cima
  float f = u * 8. + .5, id = floor(f), fr = fract(f) - .5;
  float var = fract(sin(id * 12.9898) * 43758.5453);
  float borda = 1. - smoothstep(.36, .5, abs(fr));
  float ponta = altura * (1. - .22 * fr * fr * 4.);
  dente *= 1. - smoothstep(ponta - 1.2 * un, ponta, dTop);
  vec3 cor = mix(vec3(.74,.69,.62), vec3(.86,.82,.76), var * .6 + .4 * (1. - abs(fr) * 2.));
  cor *= (.55 + .45 * (1. - lado * lado)) * mix(.62, 1., borda) * mix(.55, 1., smoothstep(0., 2.2 * un, dTop)) * mix(1., .78, smoothstep(altura * .4, altura, dTop));
  cor *= mix(.75, 1., smoothstep(3. * un, 9. * un, gap));
  vec3 c = mix(escuro, cor, dente);
  float baixoD = (1. - smoothstep(2. * un, 3.2 * un, dBot)) * (1. - smoothstep(.45, .7, lado)) * smoothstep(16. * un, 24. * un, gap);
  c = mix(c, vec3(.78,.74,.68) * .75, baixoD * .8);
  gl_FragColor = vec4(c, 1.);
}`;

function enquadrar(){
  const w = el.clientWidth || 300, h = el.clientHeight || 300;
  const dpr = Math.min(devicePixelRatio || 1, 2) * escala;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  gl.viewport(0, 0, cv.width, cv.height);
  // recorte quadrado em volta do rosto; se a caixa não for quadrada, mostra mais de lado
  const a = w / h;
  view.ax = a >= 1 ? a : 1; view.ay = a >= 1 ? 1 : 1 / a;
}

function montar(img){
  gl = cv.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: !!teste }) || cv.getContext("experimental-webgl");
  if(!gl) throw new Error("sem WebGL");
  progFace = programa(VS_FACE, FS_FACE); progBoca = programa(VS_BOCA, FS_BOCA);
  nV = M.n; base = new Float32Array(M.pos); pos = new Float32Array(base);
  bnames = Object.keys(M.bases); for(const k of bnames) bdata[k] = new Float32Array(M.bases[k]);
  head = new Float32Array(M.head);
  const uv = new Float32Array(nV * 2); for(let i = 0; i < nV; i++){ uv[2*i] = base[2*i] / M.w; uv[2*i+1] = base[2*i+1] / M.h; }
  bufPos = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
  bufUV = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bufUV); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
  bufIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(M.tri), gl.STATIC_DRAW);
  nIdx = M.tri.length;
  bufBoca = gl.createBuffer();
  tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
  const pot = (M.w & (M.w-1)) === 0 && (M.h & (M.h-1)) === 0;
  if(pot){ gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
  else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // enquadramento: do alto da cabeça até o pescoço
  const P = i => [base[2*i], base[2*i+1]];
  const topo = P(10), queixo = P(152);
  const alt = queixo[1] - topo[1];
  view.cx = (topo[0] + queixo[0]) / 2; view.cy = topo[1] + alt * .5 + alt * (M.desce ?? .04);
  view.s = alt * (M.zoom ?? 1.55);
}

const coef = {};
function deformar(c, rot, tx, ty){
  pos.set(base);
  for(const k of bnames){ const w = c[k]; if(!w || Math.abs(w) < .002) continue; const b = bdata[k];
    for(let i = 0, n = nV*2; i < n; i++) pos[i] += w * b[i]; }
  // cabeça: gira/tomba em volta do pescoço, pesada pelo mapa da cabeça
  const px = M.pivot[0], py = M.pivot[1], cs = Math.cos(rot), sn = Math.sin(rot);
  for(let i = 0; i < nV; i++){ const h = head[i]; if(h < .001) continue;
    const x = pos[2*i] - px, y = pos[2*i+1] - py;
    const rx = cs*x - sn*y, ry = sn*x + cs*y;
    pos[2*i] += h * (rx - x + tx); pos[2*i+1] += h * (ry - y + ty); }
}

function desenhar(){
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  const vz = view.s / 2;
  const V = [view.cx, view.cy, vz * view.ax, 0];
  // boca por dentro (fica atrás do rosto, que tem um buraco entre os lábios)
  // contorno de dentro dos lábios, suavizado (Catmull-Rom) para não ficar com quinas
  const suave = ids => { const q = ids.map(i => [pos[2*i], pos[2*i+1]]), o = [];
    for(let k = 0; k < q.length - 1; k++){ const a = q[Math.max(0,k-1)], b = q[k], c = q[k+1], e = q[Math.min(q.length-1,k+2)];
      for(let s = 0; s < 4; s++){ const t = s/4, t2 = t*t, t3 = t2*t;
        o.push([.5*((2*b[0]) + (-a[0]+c[0])*t + (2*a[0]-5*b[0]+4*c[0]-e[0])*t2 + (-a[0]+3*b[0]-3*c[0]+e[0])*t3),
                .5*((2*b[1]) + (-a[1]+c[1])*t + (2*a[1]-5*b[1]+4*c[1]-e[1])*t2 + (-a[1]+3*b[1]-3*c[1]+e[1])*t3)]); } }
    o.push(q[q.length-1]); return o; };
  const cima = suave(M.ui), baixo = suave(M.li), nb = cima.length, d = [];
  for(let k = 0; k < nb; k++){
    const [ax, ay] = cima[k], [bx, by] = baixo[k];
    const gap = Math.hypot(bx-ax, by-ay), u = k/(nb-1);
    d.push(ax, ay - .4, u, 0, gap + .4,  bx, by + .4, u, gap + .4, 0);
  }
  const tri = [];
  for(let k = 0; k < nb-1; k++){ const a = 2*k, b = 2*k+1, c = 2*k+2, e = 2*k+3; tri.push(a,b,c, b,e,c); }
  const arr = new Float32Array(tri.length * 5);
  tri.forEach((v, j) => arr.set(d.slice(v*5, v*5+5), j*5));
  gl.useProgram(progBoca);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufBoca); gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
  let lp = gl.getAttribLocation(progBoca, "p"), lq = gl.getAttribLocation(progBoca, "q");
  gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(lq); gl.vertexAttribPointer(lq, 3, gl.FLOAT, false, 20, 8);
  gl.uniform4f(gl.getUniformLocation(progBoca, "v"), V[0], V[1], V[2], 0);
  gl.uniform1f(gl.getUniformLocation(progBoca, "un"), M.unit || 1);
  gl.uniform4f(gl.getUniformLocation(progBoca, "v"), V[0], V[1], vz * view.ax, 0);
  // eixo y com a proporção da caixa
  setVY(progBoca, vz);
  gl.drawArrays(gl.TRIANGLES, 0, tri.length);
  gl.disableVertexAttribArray(lq);
  // rosto
  gl.useProgram(progFace);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufPos); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
  lp = gl.getAttribLocation(progFace, "p"); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
  const lu = gl.getAttribLocation(progFace, "uv"); gl.bindBuffer(gl.ARRAY_BUFFER, bufUV); gl.enableVertexAttribArray(lu); gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 0, 0);
  setVY(progFace, vz);
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufIdx);
  gl.drawElements(gl.TRIANGLES, nIdx, gl.UNSIGNED_SHORT, 0);
  gl.disableVertexAttribArray(lu);
}
// a escala é separada em x e y para a foto não esticar quando a caixa não é quadrada
function setVY(p, vz){ gl.uniform4f(gl.getUniformLocation(p, "v"), view.cx, view.cy, vz * view.ax, 0);
  gl.uniform4f(gl.getUniformLocation(p, "v"), view.cx, view.cy, vz * view.ax, vz * view.ay); }

function quadro(agoraReal){
  raf = requestAnimationFrame(quadro);
  const agora = teste ? teste.tempo : agoraReal;
  if(!teste && agora - ultFrame < 1000/fpsAlvo - 2) return;
  const dt = teste ? (teste.dt || 1/30) : Math.min(.1, (agora - (ultFrame || agora)) / 1000); ultFrame = agora;
  try{ passo(agora, dt); desenhar(); medir(agora); }
  catch(e){ console.warn("rosto parou", e); parar(); }
}

function passo(agora, dt){
  const t = agora / 1000;
  if(ha) ha.update(dt*1000);
  if(agora > exprAte && exprAtual !== "neutra" && exprAtual !== "atenta" && exprAtual !== "pensando") expressao(estadoAtual==="listening"?"atenta":"neutra", 0);
  if(exprAtual === "pensando" && estadoAtual !== "thinking" && agora > focoFora.ate) expressao(estadoAtual==="listening"?"atenta":"neutra", 0);
  for(const k of CHAVES) atual[k] = lerp(atual[k]||0, alvo[k]||0, Math.min(1, dt*5));
  // boca: visemas do áudio (HeadAudio); reserva pelo volume
  const v = k => vis["viseme_" + k] || 0;
  let jaw = v("aa")*.8 + v("E")*.42 + v("I")*.3 + v("O")*.6 + v("U")*.28 + v("CH")*.3 + v("SS")*.14 + v("DD")*.32 + v("kk")*.36 + v("nn")*.22 + v("RR")*.3 + v("TH")*.26;
  let wide = v("E")*.55 + v("I")*.8 + v("SS")*.5 + v("CH")*.15;
  let round = v("O")*.6 + v("U")*1 + v("CH")*.45 + v("RR")*.25;
  let press = v("PP");
  let ff = v("FF") + v("TH")*.3;
  if(an && !teste){
    an.getFloatTimeDomainData(anBuf); let s = 0; for(let i = 0; i < anBuf.length; i++) s += anBuf[i]*anBuf[i];
    energia = lerp(energia, Math.min(1, Math.sqrt(s/anBuf.length) * 5), .5);
    const semVisema = jaw + wide + round + press + ff < .03;
    if(semVisema && energia > .04) jaw = Math.min(.75, energia * 1.1);
  }
  const k = Math.min(1, dt*22);
  bocaS.jaw = lerp(bocaS.jaw, Math.min(1, jaw), k); bocaS.wide = lerp(bocaS.wide, Math.min(1, wide), k);
  bocaS.round = lerp(bocaS.round, Math.min(1, round), k); bocaS.press = lerp(bocaS.press, Math.min(1, press), k); bocaS.ff = lerp(bocaS.ff, Math.min(1, ff), k);
  const falando = bocaS.jaw + bocaS.wide + bocaS.round + bocaS.press > .06;
  for(const c of CHAVES) coef[c] = atual[c] || 0;
  const amortece = falando ? .55 : 1;   // sorriso/carranca mais fracos enquanto a boca fala
  coef.smile *= amortece; coef.frown *= amortece; coef.press = coef.press * amortece + bocaS.press;
  coef.round += bocaS.round; coef.wide += bocaS.wide; coef.ff += bocaS.ff;
  coef.jaw += bocaS.jaw;
  coef.jaw = Math.min(1.05, coef.jaw);
  // piscar (às vezes duplo), mais vezes quando ela está pensando
  piscar.t += dt*1000;
  if(piscar.dur === 0 && piscar.t > piscar.prox){ piscar.dur = 140 + Math.random()*60; piscar.t = 0; }
  let pisca = 0;
  if(piscar.dur){ const p = piscar.t / piscar.dur; pisca = p < .4 ? p/.4 : p < 1 ? 1-(p-.4)/.6 : 0;
    if(p >= 1){ piscar.dur = 0; piscar.t = 0; piscar.prox = Math.random() < .15 ? 180 : (estadoAtual==="thinking" ? 1200 : 2200) + Math.random()*3800; } }
  if(teste && teste.pisca != null) pisca = teste.pisca;
  pisca = Math.max(pisca, (atual.squint||0) * .12);
  coef.blinkE = pisca; coef.blinkD = pisca;
  // olhar: quase sempre para você, com olhadas rápidas para os lados
  if(agora > olhar.prox){
    const comVoce = estadoAtual === "speaking" ? .8 : estadoAtual === "listening" ? .85 : .6;
    if(Math.random() < comVoce){ olhar.tx = (Math.random()-.5)*.25; olhar.ty = (Math.random()-.5)*.2; }
    else { olhar.tx = (Math.random()-.5)*1.4; olhar.ty = (Math.random()-.4)*.8; }
    olhar.prox = agora + 700 + Math.random()*2600;
  }
  let ox = olhar.tx, oy = olhar.ty;
  if(agora < focoFora.ate){ ox = focoFora.x; oy = focoFora.y; }
  if(teste && teste.olhar) [ox, oy] = teste.olhar;
  olhar.x = lerp(olhar.x, ox, Math.min(1, dt*16)); olhar.y = lerp(olhar.y, oy, Math.min(1, dt*16));
  coef.gazeX = olhar.x * (1 - pisca); coef.gazeY = olhar.y * (1 - pisca);
  // cabeça: respiração e movimento natural; mais vivo quando fala; aceno nas frases de ênfase
  aceno = Math.max(0, aceno - dt*1.6);
  const vivo = falando ? 1 : estadoAtual === "listening" ? .55 : .35;
  const p = POSE[exprAtual] || POSE.neutra;
  const px = p[0] + ruido(t,.35)*.03*vivo + (falando ? Math.sin(t*5.3)*.015*Math.min(1,bocaS.jaw*2) : 0) + Math.sin(aceno*Math.PI*2)*.05*aceno + (agora<focoFora.ate ? -.05 : 0);
  const py = p[1] + ruido(t+7,.25)*.05*vivo + olhar.x*.04 + (agora<focoFora.ate ? .06 : 0);
  const pz = p[2] + ruido(t+3,.2)*.03*vivo;
  cabeca.x = lerp(cabeca.x, px, Math.min(1, dt*4)); cabeca.y = lerp(cabeca.y, py, Math.min(1, dt*3)); cabeca.z = lerp(cabeca.z, pz, Math.min(1, dt*3));
  if(teste && teste.cabeca) Object.assign(cabeca, teste.cabeca);
  // gira (yaw) e acena (pitch) pela profundidade; tomba de verdade (roll)
  coef.yaw = cabeca.y * 9; coef.pitch = cabeca.x * 8;
  const resp = Math.sin(t * 1.6) * 1.2;
  if(teste && teste.coef) Object.assign(coef, teste.coef);
  deformar(coef, cabeca.z * .35, cabeca.y * 22, cabeca.x * 26 + resp);
}

function medir(agora){
  if(teste) return;
  medirN++; if(agora - medirT > 2500){ const fps = medirN*1000/(agora-medirT); medirN = 0; medirT = agora;
    if(fps < fpsAlvo*.6 && ++lentos >= 2){ lentos = 0;
      if(escala > .6){ escala = Math.max(.6, escala*.75); enquadrar(); } else if(fpsAlvo > 24){ fpsAlvo = 24; }
      console.info("rosto: qualidade reduzida", fps.toFixed(0)); } }
}

export function parar(){ cancelAnimationFrame(raf); raf = 0; }
export function continuar(){ if(pronto && !raf){ ultFrame = 0; raf = requestAnimationFrame(quadro); } }

export async function iniciar(container, opt = {}){
  try{
    el = container;
    if(opt.teste) teste = { tempo: 0 };
    const fraco = (navigator.deviceMemory && navigator.deviceMemory <= 4) || /Android|iPhone|iPad/i.test(navigator.userAgent);
    fpsAlvo = opt.fps || (fraco ? 30 : 60);
    const pasta = opt.pasta || (BASE + "foto/");
    const [m, img] = await Promise.all([
      fetch(pasta + "malha.json").then(r => { if(!r.ok) throw new Error("malha " + r.status); return r.json(); }),
      new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = pasta + "rosto.jpg"; })
    ]);
    M = m;
    cv = document.createElement("canvas");
    Object.assign(cv.style, { width: "100%", height: "100%", display: "block" });
    montar(img);
    el.appendChild(cv);
    enquadrar();
    new ResizeObserver(enquadrar).observe(el);
    expressao("neutra", 0);
    for(const k of CHAVES) atual[k] = alvo[k] || 0;
    pronto = true;
    medirT = performance.now();
    raf = requestAnimationFrame(quadro);
    document.addEventListener("visibilitychange", () => document.hidden ? parar() : continuar());
    cv.addEventListener("webglcontextlost", e => { e.preventDefault(); parar(); console.warn("rosto: contexto WebGL perdido"); });
    return true;
  }catch(e){
    console.warn("rosto não carregou", e); pronto = false; parar();
    try{ cv && cv.remove(); }catch{}
    return false;
  }
}
export const ok = () => pronto;
export function _vis(o){ for(const k of VIS) vis[k] = 0; Object.assign(vis, o||{}); }
// teste: desenha um quadro com valores fixos
export function _quadro(o = {}){
  teste = Object.assign(teste || {}, o);
  if(o.expr) { expressao(o.expr, 0); for(const k of CHAVES) atual[k] = alvo[k] || 0; }
  teste.tempo = (teste.tempo || 0) + 33;
  passo(teste.tempo, 1);   // dt=1: tudo chega no alvo de uma vez
  desenhar();
}
