// Mix Live: rosto 3D de uma pessoa fictícia que fala junto com a voz dela.
// - Boca: HeadAudio (MIT) escuta o próprio áudio que sai do app e gera as formas da boca em tempo real.
// - Rosto: avatar Microsoft Rocketbox (MIT), com 52 expressões ARKit + 15 visemas.
// - Vida: pisca, mexe os olhos, respira, mexe a cabeça; expressão muda pelo assunto e pelo estado.
// - Seguro: qualquer erro faz o rosto sumir e o app segue com o círculo; nada aqui segura a conversa.
import * as THREE from "three";
import { GLTFLoader } from "./lib/three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "./lib/three/examples/jsm/libs/meshopt_decoder.module.js";
import { HeadAudio } from "./lib/headaudio/headaudio.min.mjs";

const BASE = new URL(".", import.meta.url).href;
const VIS = ["viseme_sil","viseme_PP","viseme_FF","viseme_TH","viseme_DD","viseme_kk","viseme_CH","viseme_SS","viseme_nn","viseme_RR","viseme_aa","viseme_E","viseme_I","viseme_O","viseme_U"];

// Expressões (ARKit), suaves para não ficar caricato
const EXPR = {
  neutra:     { mouthSmileLeft: .22, mouthSmileRight: .22, cheekSquintLeft: .1, cheekSquintRight: .1 },
  feliz:      { mouthSmileLeft: 1.6, mouthSmileRight: 1.6, cheekSquintLeft: .7, cheekSquintRight: .7, eyeSquintLeft: .35, eyeSquintRight: .35, mouthUpperUpLeft: .15, mouthUpperUpRight: .15, browOuterUpLeft: .15, browOuterUpRight: .15, mouthDimpleLeft: .2, mouthDimpleRight: .2 },
  animada:    { mouthSmileLeft: 1.9, mouthSmileRight: 1.9, cheekSquintLeft: .9, cheekSquintRight: .9, mouthUpperUpLeft: .3, mouthUpperUpRight: .3, jawOpen: .12, eyeSquintLeft: .3, eyeSquintRight: .3, browInnerUp: .3, browOuterUpLeft: .4, browOuterUpRight: .4 },
  preocupada: { browInnerUp: .9, browDownLeft: .25, browDownRight: .25, mouthFrownLeft: .5, mouthFrownRight: .5, mouthPressLeft: .25, mouthPressRight: .25, eyeSquintLeft: .1, eyeSquintRight: .1 },
  seria:      { browDownLeft: .45, browDownRight: .45, mouthPressLeft: .45, mouthPressRight: .45 },
  duvida:     { browOuterUpLeft: .55, browInnerUp: .3, browDownRight: .15, mouthLeft: .15, mouthPressRight: .2 },
  atenta:     { browInnerUp: .3, browOuterUpLeft: .3, browOuterUpRight: .3, eyeWideLeft: .15, eyeWideRight: .15, mouthSmileLeft: .3, mouthSmileRight: .3 },
  pensando:   { browInnerUp: .35, browDownLeft: .1, mouthPucker: .2, mouthRollLower: .25, eyeSquintLeft: .2, eyeSquintRight: .2, mouthLeft: .15 }
};
const CHAVES_EXPR = [...new Set(Object.values(EXPR).flatMap(o => Object.keys(o)))];
// postura da cabeça por expressão: [inclina p/ frente, gira, tomba]
const POSE = { neutra:[0,0,0], feliz:[-.03,0,.04], animada:[-.05,0,.06], preocupada:[.05,0,-.03], seria:[.04,0,0], duvida:[0,.05,.09], atenta:[.02,0,.05], pensando:[-.08,.1,.03] };

// Assunto -> expressão (pelo trecho que ela acabou de dizer)
const REGRAS = [
  [/\b(kkk+|haha+|rsrs|brincadeira|piada|engraçad)/i, "animada", 4500],
  [/\b(bateu|bater(am)?|superou|superamos|passou da meta|acima da meta|recorde|parab[eé]ns|excelente|[óo]tim[oa]|maravilh|show de bola|cresceu|crescimento|aumentou|subiu|melhor (dia|m[eê]s|semana)|lucro|vendeu bem|boa not[ií]cia|arretad|que beleza|beleza pura|deu certo|tudo certo|graças a deus)/i, "feliz", 6000],
  [/\b(cuidado|aten[cç][aã]o|alerta|urgente|perigo|grave|bloquead|vencid[oa]s?|atrasad[oa]s?|em atraso|negativ[oa]|preju[ií]zo|caiu|queda|despenc|abaixo da meta|n[aã]o (vai )?bat|faltou|parad[oa]s?|travad|erro|problema|ruptura|zerad[oa]|sem estoque|infelizmente|preocup)/i, "preocupada", 6000],
  [/\b(n[aã]o (tenho|consegui|achei|encontrei)|n[aã]o sei|sem dados|n[aã]o d[aá] pra saber|ser[aá] que)/i, "duvida", 4000],
  [/\b(importante|repara|veja bem|olha s[oó]|o certo [eé]|na verdade|presta aten)/i, "seria", 4000],
  [/\?\s*$/, "duvida", 2500]
];

let renderer, scene, camera, raf = 0, pronto = false, el = null;
let meshes = [], bones = {}, base = {};
const alvo = {}, atual = {}, vis = {};           // alvo/atual: expressões; vis: visemas (HeadAudio)
let estadoAtual = "idle", exprAtual = "neutra", exprAte = 0, ultTexto = "";
let ha = null, haCtx = null, falandoAudio = false, ultSom = 0, pausaSom = 0;
let olhar = { x: 0, y: 0, tx: 0, ty: 0, prox: 0 }, piscar = { t: 0, prox: 1500, dur: 0 };
let fpsAlvo = 60, ultFrame = 0, medirN = 0, medirT = 0, lentos = 0, focoFora = { ate: 0, x: 0, y: 0 };
let cabeca = { x: 0, y: 0, z: 0 }, aceno = 0;

function setMorph(nome, v){
  for(const m of meshes){ const i = m.morphTargetDictionary[nome]; if(i !== undefined) m.morphTargetInfluences[i] = v; }
}
const lerp = (a, b, k) => a + (b - a) * k;
const ruido = (t, s) => Math.sin(t*1.3*s+1.7)*.5 + Math.sin(t*2.1*s+.3)*.3 + Math.sin(t*3.7*s+2.2)*.2;

export function expressao(nome, dur = 5000){
  if(!EXPR[nome]) return;
  exprAtual = nome; exprAte = dur ? performance.now() + dur : Infinity;
  for(const k of CHAVES_EXPR) alvo[k] = EXPR[nome][k] || 0;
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
  if(s === "thinking"){ expressao("pensando", 0); focoFora = { ate: performance.now()+2200, x: .35, y: .3 }; }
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
  try{
    await ctx.audioWorklet.addModule(BASE + "lib/headaudio/headworklet.min.mjs");
    ha = new HeadAudio(ctx, { visemeMinMs: 80, visemeRampMs: 70, visemeMaxs: VIS.map((v,i)=> i===10||i===13 ? .9 : .75), parameterData: { vadGateActiveDb: -48, vadGateInactiveDb: -62 } });
    await ha.loadModel(BASE + "lib/headaudio/model-en-mixed.bin");
    ha.onvalue = (k, v) => { vis[k] = v; };
    ha.onstarted = () => { falandoAudio = true; if(performance.now() - ultSom > 500){ olhar.prox = 0; aceno = Math.max(aceno, .5); } };
    ha.onended = () => { falandoAudio = false; ultSom = performance.now(); };
    noSaida.connect(ha);
    console.info("rosto: boca ligada no áudio");
  }catch(e){ console.warn("rosto: boca sem áudio", e); haCtx = null; ha = null; }
}

function enquadrar(){
  const w = el.clientWidth || 300, h = el.clientHeight || 300;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}

function quadro(agora){
  raf = requestAnimationFrame(quadro);
  if(agora - ultFrame < 1000/fpsAlvo - 2) return;
  const dt = Math.min(.1, (agora - (ultFrame || agora)) / 1000); ultFrame = agora;
  const t = agora / 1000;
  try{
    if(ha) ha.update(dt*1000);
    // expressão de fundo volta quando o tempo acaba
    if(agora > exprAte && exprAtual !== "neutra" && exprAtual !== "atenta" && exprAtual !== "pensando") expressao(estadoAtual==="listening"?"atenta":"neutra", 0);
    if(exprAtual === "pensando" && estadoAtual !== "thinking" && agora > focoFora.ate) expressao(estadoAtual==="listening"?"atenta":"neutra", 0);
    // expressões (suavizadas)
    for(const k of CHAVES_EXPR){ atual[k] = lerp(atual[k]||0, alvo[k]||0, Math.min(1, dt*5)); }
    // boca: visemas do áudio; enquanto fala, o sorriso fica mais fraco para não brigar com a boca
    const boca = VIS.reduce((s,k)=> s + (vis[k]||0), 0) - (vis.viseme_sil||0);
    const falando = boca > .05;
    for(const k of VIS) setMorph(k, vis[k] || 0);
    const abre = (vis.viseme_aa||0)*.55 + (vis.viseme_O||0)*.4 + (vis.viseme_E||0)*.25 + (vis.viseme_U||0)*.2 + (vis.viseme_I||0)*.15;
    setMorph("jawOpen", Math.min(.5, abre*.6 + (atual.jawOpen||0)));
    for(const k of CHAVES_EXPR){
      let v = atual[k];
      if(falando && /^mouth(Smile|Frown|Press|Pucker|Roll|Left|Right|Dimple)/.test(k)) v *= .55;
      if(k === "jawOpen") continue;
      setMorph(k, v);
    }
    // piscar (às vezes duplo), mais vezes quando ela está pensando
    piscar.t += dt*1000;
    if(piscar.dur === 0 && piscar.t > piscar.prox){ piscar.dur = 150 + Math.random()*60; piscar.t = 0; }
    let pisca = 0;
    if(piscar.dur){ const p = piscar.t / piscar.dur; pisca = p < .4 ? p/.4 : p < 1 ? 1-(p-.4)/.6 : 0;
      if(p >= 1){ piscar.dur = 0; piscar.t = 0; piscar.prox = Math.random() < .15 ? 180 : (estadoAtual==="thinking" ? 1200 : 2200) + Math.random()*3800; } }
    const squint = (atual.eyeSquintLeft||0)*.12;
    setMorph("eyeBlinkLeft", Math.min(1, pisca + squint)); setMorph("eyeBlinkRight", Math.min(1, pisca + squint));
    // olhar: na maior parte do tempo para você, com pequenas olhadas para os lados
    if(agora > olhar.prox){
      const comVoce = estadoAtual === "speaking" ? .8 : estadoAtual === "listening" ? .85 : .6;
      if(Math.random() < comVoce){ olhar.tx = (Math.random()-.5)*.06; olhar.ty = (Math.random()-.5)*.04; }
      else { olhar.tx = (Math.random()-.5)*.5; olhar.ty = (Math.random()-.3)*.25; }
      olhar.prox = agora + 700 + Math.random()*2600;
    }
    let ox = olhar.tx, oy = olhar.ty;
    if(agora < focoFora.ate){ ox = focoFora.x; oy = focoFora.y; }
    olhar.x = lerp(olhar.x, ox, Math.min(1, dt*14)); olhar.y = lerp(olhar.y, oy, Math.min(1, dt*14));
    for(const n of ["Bip01_REye","Bip01_LEye"]){ const b = bones[n]; if(b){ b.quaternion.copy(base[n]); b.rotateY(olhar.x*.5); b.rotateX(-olhar.y*.4); } }
    // cabeça: respiração e movimento natural; mais vivo quando fala; aceno nas frases de ênfase
    aceno = Math.max(0, aceno - dt*1.6);
    const vivo = falando ? 1 : estadoAtual === "listening" ? .55 : .35;
    const p = POSE[exprAtual] || POSE.neutra;
    const tx = p[0] + ruido(t,.35)*.025*vivo + (falando ? Math.sin(t*5.3)*.012*Math.min(1,boca*1.5) : 0) + Math.sin(aceno*Math.PI*2)*.05*aceno + (agora<focoFora.ate ? -.06 : 0);
    const ty = p[1] + ruido(t+7,.25)*.05*vivo + olhar.x*.15 + (agora<focoFora.ate ? .1 : 0);
    const tz = p[2] + ruido(t+3,.2)*.025*vivo;
    cabeca.x = lerp(cabeca.x, tx, Math.min(1, dt*4)); cabeca.y = lerp(cabeca.y, ty, Math.min(1, dt*3)); cabeca.z = lerp(cabeca.z, tz, Math.min(1, dt*3));
    const hb = bones.Head, nb = bones.Bip01_Neck;
    if(hb){ hb.quaternion.copy(base.Head); hb.rotateX(cabeca.x*.6); hb.rotateY(cabeca.y*.6); hb.rotateZ(cabeca.z*.6); }
    if(nb){ nb.quaternion.copy(base.Bip01_Neck); nb.rotateX(cabeca.x*.4); nb.rotateY(cabeca.y*.4); nb.rotateZ(cabeca.z*.4); }
    const sp = bones.Bip01_Spine2; if(sp){ sp.quaternion.copy(base.Bip01_Spine2); sp.rotateZ(Math.sin(t*1.6)*.006); }
    renderer.render(scene, camera);
    // aparelho lento: baixa a qualidade sozinho para não travar
    medirN++; if(agora - medirT > 2500){ const fps = medirN*1000/(agora-medirT); medirN = 0; medirT = agora;
      if(fps < fpsAlvo*.6 && ++lentos >= 2){ lentos = 0; const pr = renderer.getPixelRatio(); if(pr > .6){ renderer.setPixelRatio(Math.max(.6, pr*.75)); enquadrar(); } else if(fpsAlvo > 24){ fpsAlvo = 24; } console.info("rosto: qualidade reduzida", fps.toFixed(0)); } }
  }catch(e){ console.warn("rosto parou", e); parar(); }
}

export function parar(){ cancelAnimationFrame(raf); raf = 0; }
export function continuar(){ if(pronto && !raf){ ultFrame = 0; raf = requestAnimationFrame(quadro); } }

export async function iniciar(container, opt = {}){
  try{
    el = container;
    const fraco = (navigator.deviceMemory && navigator.deviceMemory <= 4) || /Android|iPhone|iPad/i.test(navigator.userAgent);
    fpsAlvo = opt.fps || (fraco ? 30 : 60);
    renderer = new THREE.WebGLRenderer({ antialias: !fraco, alpha: true, powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, fraco ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    Object.assign(renderer.domElement.style, { width: "100%", height: "100%", display: "block" });
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(opt.fov || 20, 1, .05, 20);
    // luz de retrato: principal quente, preenchimento frio, contorno laranja da marca
    scene.add(new THREE.HemisphereLight(0xfff4ea, 0x3a2418, 1.6));
    const key = new THREE.DirectionalLight(0xfff0e0, 2.4); key.position.set(.6, .8, 1.2); scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe8ff, .8); fill.position.set(-1, .2, .8); scene.add(fill);
    const rim = new THREE.DirectionalLight(0xff9a4a, 1.6); rim.position.set(-.4, .6, -1.2); scene.add(rim);
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(opt.url || (BASE + "avatar/mix.glb"));
    const root = gltf.scene; scene.add(root);
    root.traverse(o => {
      if(o.isBone || o.type === "Object3D") { if(o.name) bones[o.name] = o; }
      if(o.isMesh || o.isSkinnedMesh){ o.frustumCulled = false; if(o.morphTargetDictionary) meshes.push(o); if(o.name) bones[o.name] = bones[o.name] || o; }
    });
    root.updateMatrixWorld(true);
    for(const n of ["Head","Bip01_Neck","Bip01_Spine2","Bip01_REye","Bip01_LEye"]) if(bones[n]) base[n] = bones[n].quaternion.clone();
    // abaixa os braços (o modelo vem de braços abertos)
    for(const [n, s] of [["Bip01_L_UpperArm", 1], ["Bip01_R_UpperArm", -1]]){ const b = bones[n]; if(b){ b.rotateZ(0); } }
    // câmera no rosto
    const hp = new THREE.Vector3(); (bones.Head || root).getWorldPosition(hp);
    const alturaOlhos = opt.olhos ?? .06, dist = opt.dist ?? .95;
    camera.position.set(hp.x, hp.y + alturaOlhos, hp.z + dist);
    camera.lookAt(hp.x, hp.y + alturaOlhos - .015, hp.z);
    enquadrar();
    new ResizeObserver(enquadrar).observe(el);
    expressao("neutra", 0);
    for(const k of CHAVES_EXPR) atual[k] = alvo[k] || 0;
    pronto = true;
    medirT = performance.now();
    raf = requestAnimationFrame(quadro);
    document.addEventListener("visibilitychange", () => document.hidden ? parar() : continuar());
    renderer.domElement.addEventListener("webglcontextlost", e => { e.preventDefault(); parar(); console.warn("rosto: contexto WebGL perdido"); });
    return true;
  }catch(e){
    console.warn("rosto não carregou", e); pronto = false; parar();
    try{ renderer && renderer.domElement.remove(); }catch{}
    return false;
  }
}
export const ok = () => pronto;
export const _dbg = () => ({ bones: Object.keys(bones), meshes: meshes.map(m=>m.name), camera, scene });
export function _vis(o){ for(const k of VIS) vis[k] = 0; Object.assign(vis, o||{}); }
