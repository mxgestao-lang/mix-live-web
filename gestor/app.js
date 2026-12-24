// Mix Entregas — app dos motoboys e painel da loja (MIX Embalagens)
"use strict";
// Pedidos emitidos antes do primeiro dia de uso do app já foram entregues sem registro: não entram em Aguardando rota nem em rota automática.
const INICIO_APP = "2026-12-07";
let VERSAO = "1.0.0";
const N = window.Nucleo;
const CFG = Object.assign({ db: "", pinLoja: "" }, window.ENTREGAS_CONFIG || {});
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nativo = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const plugin = n => (nativo && window.Capacitor.registerPlugin) ? window.Capacitor.registerPlugin(n) : null;
const CENTRO = N.CENTRO; // Campina Grande
const HOJE_SQL = "(date_trunc('day', now() at time zone 'America/Fortaleza') at time zone 'America/Fortaleza')";
const log = (...a) => console.log("[entregas]", ...a);

/* ---------------- banco (Neon HTTP) ---------------- */
function conexao() { return CFG.db || localStorage.getItem("ent_db") || ""; }
class ErroRede extends Error {}
async function sql(query, params = []) {
  const conn = conexao();
  if (!conn) throw new Error("Banco não configurado neste aparelho.");
  const host = new URL(conn.replace(/^postgres(ql)?:/, "https:")).hostname;
  let r;
  try {
    r = await fetch(CFG.sqlUrl || ("https://" + host + "/sql"), { method: "POST",
      headers: { "Neon-Connection-String": conn, "Neon-Raw-Text-Output": "true", "Neon-Array-Mode": "false" },
      body: JSON.stringify({ query, params: params.map(p => p == null ? null : String(p)) }) });
  } catch (e) { throw new ErroRede("sem internet (" + (e && e.message || e) + ")"); }
  const j = await r.json().catch(() => ({ message: "resposta inválida" }));
  if (r.status >= 500 && !j.code) throw new ErroRede("banco fora do ar (" + r.status + ")");
  if (!r.ok) throw new Error(j.message || ("erro " + r.status));
  return j.rows || [];
}
// Gravações: se faltar internet, guarda no aparelho e manda depois (nada se perde na rua)
const FILA_K = "ent_fila";
const fila = () => JSON.parse(localStorage.getItem(FILA_K) || "[]");
function salvaFila(f) { localStorage.setItem(FILA_K, JSON.stringify(f)); mostraFila(); }
async function grava(query, params) {
  try { return await sql(query, params); }
  catch (e) {
    if (e instanceof ErroRede) { const f = fila(); f.push({ query, params, em: Date.now() }); salvaFila(f); return null; }
    throw e;
  }
}
let enviandoFila = false;
async function enviaFila() {
  if (enviandoFila) return; enviandoFila = true;
  try {
    let f = fila();
    while (f.length) {
      try { await sql(f[0].query, f[0].params); }
      catch (e) { if (e instanceof ErroRede) break; log("fila: descartado", e.message); }
      f.shift(); salvaFila(f);
    }
  } finally { enviandoFila = false; }
}
function mostraFila() {
  const n = fila().length, el = $("filaInfo");
  if (!el) return;
  el.textContent = n + " a enviar"; el.classList.toggle("oculto", !n);
}

/* ---------------- telinhas ---------------- */
function toast(t, ms = 3000) { const el = $("toast"); el.textContent = t; el.classList.remove("oculto"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add("oculto"), ms); }
let aoFecharJanela = null;
function janela(html, aoMontar, aoFechar) {
  if (aoFecharJanela) { const f = aoFecharJanela; aoFecharJanela = null; f(); } // janela anterior trocada: libera quem esperava por ela
  $("janelaCaixa").innerHTML = html; $("janela").classList.remove("oculto");
  aoFecharJanela = aoFechar || null;
  if (aoMontar) aoMontar($("janelaCaixa"));
}
function fechaJanela() {
  $("janela").classList.add("oculto"); $("janelaCaixa").innerHTML = "";
  if (aoFecharJanela) { const f = aoFecharJanela; aoFecharJanela = null; f(); }
}
$("janela").addEventListener("click", e => { if (e.target.id === "janela") fechaJanela(); });
/* visualizador de foto por cima de tudo: fecha no ✕, tocando fora ou no voltar do celular (antes abria aba nova / prendia o APK) */
function verImagem(jpeg, titulo) {
  fechaImagem();
  const d = document.createElement("div"); d.id = "fotoVer"; d.className = "foto-ver";
  d.innerHTML = `<div class="foto-topo"><span>${esc(titulo || "Foto")}</span><button class="foto-x" aria-label="Fechar">✕</button></div>
    <div class="foto-area"><img alt="foto" src="data:image/jpeg;base64,${jpeg}"></div><div class="foto-dica">Toque na foto para ampliar · ✕ ou voltar para fechar</div>`;
  d.querySelector(".foto-x").onclick = fechaImagem;
  d.querySelector(".foto-area").onclick = e => { if (e.target.tagName !== "IMG") fechaImagem(); };
  d.querySelector("img").onclick = e => { e.stopPropagation(); d.classList.toggle("zoom"); };
  document.body.appendChild(d);
}
function fechaImagem() { const d = $("fotoVer"); if (d) { d.remove(); return true; } return false; }
document.addEventListener("keydown", e => { if (e.key === "Escape" && !fechaImagem() && !$("janela").classList.contains("oculto")) fechaJanela(); });
(() => { const A = plugin("App"); if (A) A.addListener("backButton", ev => {
  if (fechaImagem()) return;
  if (!$("janela").classList.contains("oculto")) return fechaJanela();
  if (ev && ev.canGoBack) history.back(); else A.exitApp();
}); })();
async function fotoDe(tabela, id, titulo) {
  try {
    const r = await sql(`select jpeg from entregas.${tabela} where id = $1`, [Number(id)]);
    if (r[0] && r[0].jpeg) verImagem(r[0].jpeg, titulo); else toast("Foto não encontrada");
  } catch (e) { toast("Erro: " + e.message); }
}
function pergunta(titulo, texto, sim = "Sim", nao = "Cancelar") {
  return new Promise(res => janela(`<h2>${esc(titulo)}</h2><p>${esc(texto)}</p><div class="linha-bt"><button class="bt sec" id="jNao">${esc(nao)}</button><button class="bt pri" id="jSim">${esc(sim)}</button></div>`, c => {
    c.querySelector("#jNao").onclick = () => { fechaJanela(); res(false); };
    c.querySelector("#jSim").onclick = () => { aoFecharJanela = null; fechaJanela(); res(true); };
  }, () => res(false)));
}
function mostra(tela) { ["telaInicio", "telaMotoboy", "telaLoja"].forEach(t => $(t).classList.toggle("oculto", t !== tela)); }
const hora = ts => ts ? new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" }) : "";
function haQuanto(ts) {
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return "agora"; if (m < 60) return "há " + m + " min";
  const h = Math.floor(m / 60); return "há " + h + "h" + String(m % 60).padStart(2, "0");
}
function abreExterno(url) { if (nativo) window.location.href = url; else window.open(url, "_blank"); }

/* ---------------- início ---------------- */
let MOTOBOYS = [];
const ehTeste = m => m && (m.teste === true || m.teste === "t" || m.teste === "true");
// Versão web (link): a conexão vem cifrada no config.js e só abre com a senha de acesso da loja
async function abreConexaoCifrada() {
  const c = CFG.dbCifrado;
  if (!c || conexao()) return;
  const b = t => Uint8Array.from(atob(t), ch => ch.charCodeAt(0));
  for (;;) {
    const soRet = /[?&]retiradas\b/.test(location.search);
    const senha = await new Promise(res => janela(soRet
      ? `<h2>🔒 Mix Retiradas — senha da loja</h2><p>Só na primeira vez neste celular: digite a <b>senha da loja</b> (a mesma do gestor, quem tem é o Wellington).</p><p>Depois é só tocar no seu nome.</p>
      <input id="jSenha" type="password" autocomplete="off"><div class="linha-bt" style="grid-template-columns:1fr"><button class="bt pri" id="jSim">Entrar</button></div>`
      : `<h2>🔒 Mix Entregas — Gestão</h2><p>Digite a senha de acesso da loja (só na primeira vez neste computador).</p>
      <input id="jSenha" type="password" autocomplete="current-password"><div class="linha-bt" style="grid-template-columns:1fr"><button class="bt pri" id="jSim">Entrar</button></div>`, cx => {
      const i = cx.querySelector("#jSenha"); setTimeout(() => i.focus(), 50);
      const ok = () => { const v = i.value; aoFecharJanela = null; fechaJanela(); res(v); };
      cx.querySelector("#jSim").onclick = ok; i.onkeydown = e => { if (e.key === "Enter") ok(); };
    }, () => res("")));
    try {
      const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveKey"]);
      const chave = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b(c.salt), iterations: c.iter || 200000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      const txt = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b(c.iv) }, chave, b(c.ct)));
      localStorage.setItem("ent_db", txt); return;
    } catch (e) { toast(soRet && /^\d{4,6}$/.test(senha.trim()) ? "Senha da loja errada. Peça ao Wellington para digitar a senha da loja uma vez neste celular." : "Senha da loja errada", 6000); }
  }
}
async function inicio() {
  // Versão real do APK (versionName do build); o gestor mostra a versão de cada motoboy ao lado da bateria (Wellington 08/12)
  try { const A = plugin("App"); if (A) VERSAO = (await A.getInfo()).version || VERSAO; } catch (e) {}
  document.querySelectorAll(".v").forEach(e => e.textContent = VERSAO);
  await abreConexaoCifrada();
  if (!nativo && window.Notification && Notification.permission === "default") Notification.requestPermission().catch(() => {});
  mostraFila();
  if (CFG.autoteste && !localStorage.getItem("ent_eu")) localStorage.setItem("ent_eu", CFG.autoteste.motoboy);
  const eu = localStorage.getItem("ent_eu");
  // App/página só das retiradas para a expedição (Wellington 16/12): ?retiradas no endereço do gestor web, ou o APK MixRetiradas (CFG.modo "retiradas")
  if ((/[?&]retiradas\b/.test(location.search) || CFG.modo === "retiradas") && conexao()) return abreRetiradas();
  if (localStorage.getItem("ent_modo") === "loja") return abreLoja();
  if (CFG.modo === "loja" && !CFG.pinLoja && conexao()) { localStorage.setItem("ent_modo", "loja"); return abreLoja(); }
  if (CFG.modo === "loja") { mostra("telaInicio"); $("listaMotoboys").innerHTML = ""; return $("btLoja").onclick(); }
  try { MOTOBOYS = await sql("select nome, cor, teste from entregas.motoboy where ativo order by teste, nome"); localStorage.setItem("ent_mbs", JSON.stringify(MOTOBOYS)); }
  catch (e) { MOTOBOYS = JSON.parse(localStorage.getItem("ent_mbs") || "[]"); if (!conexao()) { $("msgInicio").textContent = "Este aparelho ainda não tem a conexão do banco. Toque em Painel da loja para configurar."; } else $("msgInicio").textContent = "Sem internet agora: " + e.message; }
  if (eu) return abreMotoboy(eu);
  $("listaMotoboys").innerHTML = MOTOBOYS.map(m => `<button class="bt mb" data-mb="${esc(m.nome)}"><span class="bolinha" style="background:${esc(m.cor)}"></span>${esc(m.nome)}${ehTeste(m) ? " (teste)" : ""}</button>`).join("");
  $("listaMotoboys").querySelectorAll("[data-mb]").forEach(b => b.onclick = async () => {
    if (await pergunta("Confirmar", "Você é " + b.dataset.mb + "? As entregas bipadas neste celular vão para a sua conta.", "Sou eu")) {
      localStorage.setItem("ent_eu", b.dataset.mb); abreMotoboy(b.dataset.mb);
    }
  });
  mostra("telaInicio");
}
$("btLoja").onclick = () => {
  janela(`<h2>Painel da loja</h2><label>PIN da loja</label><input id="jPin" type="password" inputmode="numeric" autocomplete="off">
    ${conexao() ? "" : `<label>Conexão do banco (postgresql://…)</label><input id="jDb" value="${esc(localStorage.getItem("ent_db") || "")}" style="font-size:13px">`}
    <div class="linha-bt"><button class="bt sec" id="jNao">Voltar</button><button class="bt pri" id="jSim">Entrar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jSim").onclick = () => {
      const pin = c.querySelector("#jPin").value.trim();
      if (CFG.pinLoja && pin !== CFG.pinLoja) return toast("PIN errado");
      const db = c.querySelector("#jDb"); if (db) localStorage.setItem("ent_db", db.value.trim());
      localStorage.setItem("ent_modo", "loja"); fechaJanela(); abreLoja();
    };
  });
};

/* =============== MOTOBOY =============== */
let EU = "", MINHAS = [], LOCAIS = {}, POS = null, mapaMb = null, camadaMb = null;
async function abreMotoboy(nome) {
  EU = nome; mostra("telaMotoboy");
  $("mbNome").textContent = "🛵 " + nome;
  MINHAS = JSON.parse(localStorage.getItem("ent_cache") || "[]");
  desenhaMotoboy();
  ligaGPS();
  await atualizaMinhas();
  confirmaPlaca();
  if (nativo) grava("update entregas.motoboy set versao_app = $2, versao_em = now() where nome = $1 and versao_app is distinct from $2", [EU, VERSAO]);
  setInterval(() => { enviaFila().then(atualizaMinhas); }, 60000);
  if (CFG.autoteste) autoteste(CFG.autoteste);
}
// Teste automático no emulador (só quando o config de teste pede)
async function autoteste(t) {
  try {
    log("AUTOTESTE inicio");
    for (const n of t.bipar) { await registraLido("PED" + n); await new Promise(r => setTimeout(r, 1500)); }
    const i = item(t.bipar[0]);
    for (let k = 0; k < 40 && !(POS && POS.precisao <= 150); k++) await new Promise(r => setTimeout(r, 1000)); // espera o GPS (até 40 s)
    await finaliza(i, "entregue", { forma: "dinheiro", valor: 100, troco: 10 });
    log("AUTOTESTE fim", JSON.stringify({ rota: MINHAS.map(x => x.pedido + ":" + x.status + ":" + x.nome), gps: POS }));
  } catch (e) { log("AUTOTESTE erro", e.message); }
}
async function atualizaMinhas() {
  try {
    carregaAprendido();
    await enviaFila();
    const rows = await sql(`select e.pedido, e.status, e.ordem, e.forma_pag, e.valor_recebido, e.troco, e.motivo, e.obs as obs_entrega,
        e.bipado_em, e.finalizado_em, e.pag_previsto, e.valor_pedido, e.lat as e_lat, e.lng as e_lng, e.troco_levado, e.acerto_em, e.acerto_valor, e.endereco_entrega, e.bairro_entrega, (select (ev.dados->>'on')::boolean from entregas.evento ev where ev.tipo = 'prioridade' and ev.pedido = e.pedido order by ev.em desc limit 1) as prio, (select (ev.dados->>'frete')::numeric from entregas.evento ev where ev.tipo = 'frete_informado' and ev.pedido = e.pedido order by ev.em desc limit 1) as frete_extra,
        (select ev.dados->>'para' from entregas.evento ev where ev.tipo = 'transf_oferta' and ev.pedido = e.pedido and ev.motoboy = e.motoboy and ev.em > now() - interval '3 hours' order by ev.em desc limit 1) as oferta_para,
        p.emissao, p.situacao, p.id_cliente, p.cliente, p.fantasia, p.telefone, p.endereco, p.numero, p.complemento, p.bairro, p.municipio, p.cep, p.observacao, p.vendedor, p.total, p.frete, p.volume,
        (select (ev.dados->>'com')::int from entregas.evento ev where ev.tipo = 'vai_junto' and ev.pedido = e.pedido order by ev.em desc limit 1) as junto_de, (select ev.dados from entregas.evento ev where ev.tipo = 'horario' and ev.pedido = e.pedido order by ev.id desc limit 1) as horario_loja,
        (select json_agg(json_build_object('id', r.id, 'em', r.recebido_em, 'tipo', r.tipo, 'texto', r.texto, 'lat', r.bruto->'payload'->'payload'->>'latitude', 'lng', r.bruto->'payload'->'payload'->>'longitude') order by r.id)
          from entregas.whats_resposta r where r.pedido = e.pedido and e.status = 'rota' and r.recebido_em >= e.bipado_em - interval '5 minutes') as respostas
      from entregas.entrega e left join entregas.v_pedidos_todos p on p.pedido = e.pedido
      where e.motoboy = $1 and e.status <> 'cancelada' and (e.status in ('rota','nao_entregue') and e.bipado_em > now() - interval '3 days' or e.bipado_em >= ${HOJE_SQL} or e.finalizado_em >= ${HOJE_SQL} or e.status = 'entregue' and e.acerto_em is null and coalesce(e.forma_pag, e.pag_previsto) in ('dinheiro','cartao','boleto') and e.finalizado_em > now() - interval '7 days')
      order by e.ordem nulls last, e.bipado_em`, [EU]);
    MINHAS = rows.map(montaItem);
    localStorage.setItem("ent_cache", JSON.stringify(MINHAS));
    await carregaLocais(MINHAS);
    desenhaMotoboy();
    geocodificaFaltando(MINHAS.filter(i => i.status === "rota"));
    verRecados();
    verRespostasCliente();
    verOleo();
  } catch (e) { log("atualizaMinhas", e.message); if (!(e instanceof ErroRede)) toast("Erro: " + e.message); }
}
// Recados da loja para o motoboy (pela tabela de eventos, grátis)
async function verRecados() {
  const ult = Number(localStorage.getItem("ent_recado_" + EU) || 0);
  const rs = await sql("select id, em, dados from entregas.evento where tipo = 'recado' and motoboy = $1 and id > $2 and em > now() - interval '1 day' order by id", [EU, ult]).catch(() => []);
  for (const r of rs) {
    const d = typeof r.dados === "string" ? JSON.parse(r.dados) : r.dados || {};
    localStorage.setItem("ent_recado_" + EU, r.id);
    const LN = plugin("LocalNotifications");
    if (LN && document.hidden) LN.schedule({ notifications: [{ id: Number(r.id) % 2000000000, title: d.de && d.de !== "loja" ? "Recado de " + d.de : "Recado da loja", body: d.texto || "" }] }).catch(() => {});
    await new Promise(res => janela(`<h2>✉️ ${d.de && d.de !== "loja" ? "Recado de " + esc(d.de) : "Recado da loja"}</h2><p style="font-size:18px">${esc(d.texto || "")}</p><p class="mini">${hora(r.em)}</p>
      <div class="linha-bt"><button class="bt pri" id="jSim">OK, vi</button></div>`, c => c.querySelector("#jSim").onclick = () => { fechaJanela(); res(); }));
    grava("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado_lido',$2::jsonb)", [EU, JSON.stringify({ recado: Number(r.id) })]);
  }
}
function montaItem(r) {
  const it = montaItem0(r);
  // Retirada que virou entrega: o frete informado na hora de bipar entra no valor a cobrar e a prestar
  if (it.freteExtra > 0) it.total = Math.round((Number(it.total || 0) + it.freteExtra) * 100) / 100;
  if (r.oferta_para) it.ofertaPara = r.oferta_para;
  if (r.junto_de) it.juntoDe = Number(r.junto_de);
  it.respostas = respostasDe(r.respostas);
  return it;
}
// 20/12 (Wellington): o que o cliente respondeu no WhatsApp ("deixa no vizinho", "é pra D. Silvana") chega ao motoboy
// enquanto a entrega está com ele. Obrigado, reação, figurinha e resposta automática ficam só no painel da loja.
function respostasDe(v) {
  let l = v; if (typeof l === "string") { try { l = JSON.parse(l); } catch { l = []; } }
  return (Array.isArray(l) ? l : []).map(r => ({ id: Number(r.id), em: r.em, txt: N.respostaParaMotoboy(r.tipo, r.texto),
    lat: r.lat != null && r.lat !== "" ? Number(r.lat) : null, lng: r.lng != null && r.lng !== "" ? Number(r.lng) : null })).filter(r => r.txt);
}
const respostasGrupo = i => membros(i).flatMap(x => (x.respostas || []).map(r => Object.assign({ pedido: x.pedido }, r)));
function htmlRespostas(i) {
  if (i.status !== "rota") return "";
  return respostasGrupo(i).map(r => `<div class="resp-cli">💬 <b>Cliente respondeu</b> ${hora(r.em)}${membros(i).length > 1 ? " (ped. " + r.pedido + ")" : ""}:<div class="resp-txt">${esc(r.txt)}</div>${r.lat != null ? `<button class="bt az" style="margin-top:6px;padding:6px 10px;font-size:14px" data-irloc="${r.lat},${r.lng}">📍 Ir para a localização</button>` : ""}</div>`).join("");
}
async function verRespostasCliente() {
  const K = "ent_resp_vista_" + EU;
  const ja = new Set(JSON.parse(localStorage.getItem(K) || "[]"));
  const primeira = !localStorage.getItem(K);
  const novas = MINHAS.filter(i => i.status === "rota").flatMap(i => (i.respostas || []).map(r => ({ i, r }))).filter(x => !ja.has(x.r.id));
  if (!novas.length) return;
  novas.forEach(x => ja.add(x.r.id));
  localStorage.setItem(K, JSON.stringify([...ja].slice(-300)));
  if (primeira) return; // primeira vez no aparelho: só marca, não dispara alerta do que já passou
  if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  const LN = plugin("LocalNotifications");
  for (const { i, r } of novas) {
    if (LN && document.hidden) LN.schedule({ notifications: [{ id: (900000000 + r.id) % 2000000000, title: "💬 Cliente respondeu · pedido " + i.pedido, body: (i.nome ? i.nome + ": " : "") + r.txt }] }).catch(() => {});
    await new Promise(res => janela(`<h2>💬 Cliente respondeu</h2><p class="mini">Pedido ${i.pedido}${i.nome ? " · " + esc(i.nome) : ""} · ${hora(r.em)}</p><p style="font-size:20px;font-weight:700">${esc(r.txt)}</p>
      <p class="mini">Fica escrito no cartão desse pedido até você entregar.</p>
      <div class="linha-bt">${r.lat != null ? `<button class="bt az" id="jLoc">📍 Ir para a localização</button>` : ""}<button class="bt pri" id="jSim">OK, vi</button></div>`, c => {
        c.querySelector("#jSim").onclick = () => { fechaJanela(); res(); };
        const l = c.querySelector("#jLoc"); if (l) l.onclick = () => { fechaJanela(); abreLocCliente(r.lat + "," + r.lng); res(); };
      }));
    grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'resposta_vista',$2,$3::jsonb)", [EU, i.pedido, JSON.stringify({ resposta: r.id })]);
  }
}
function abreLocCliente(ll) { abreExterno("https://www.google.com/maps/dir/?api=1&travelmode=" + modoMaps() + "&destination=" + encodeURIComponent(ll)); }
function montaItem0(r) {
  const d = N.lerPedido(Object.assign({}, r, { pedido: r.pedido }));
  // Endereço informado pelo motoboy na hora de bipar (pedido de retirada que virou entrega, ou sem endereço)
  if (r.endereco_entrega) { d.endereco = r.endereco_entrega; d.bairro = r.bairro_entrega || ""; d.retirada = false; d.endInformado = true; }
  return Object.assign(d, { status: r.status, ordem: r.ordem, forma_pag: r.forma_pag, valor_recebido: r.valor_recebido, troco: r.troco,
    motivo: r.motivo, obs_entrega: r.obs_entrega, bipado_em: r.bipado_em, finalizado_em: r.finalizado_em, motoboy: r.motoboy,
    pag: d.pag || r.pag_previsto || "", volume: Number(r.volume || 0), total: d.total || Number(r.valor_pedido || 0), semDados: !r.situacao,
    troco_levado: r.troco_levado != null ? Number(r.troco_levado) : d.trocoLevar, acerto_em: r.acerto_em || null, acerto_valor: r.acerto_valor != null ? Number(r.acerto_valor) : null,
    acerto_por: r.acerto_por || "", pelaLoja: r.dispositivo === "loja" || r.dispositivo === "gestao", foraDoApp: r.obs === OBS_FORA, prioridade: r.prio === true || r.prio === "t" || r.prio === "true",
    freteExtra: Number(r.frete_extra || 0),
    e_lat: r.e_lat != null ? Number(r.e_lat) : null, e_lng: r.e_lng != null ? Number(r.e_lng) : null });
}
async function carregaLocais(itens) {
  const chaves = [...new Set(itens.flatMap(i => N.chavesLocal(i)))];
  carregaRuas();
  if (!chaves.length) return;
  const rows = await sql("select chave, lat, lng, fonte, endereco from entregas.local_cliente where chave in (select jsonb_array_elements_text($1::jsonb))", [JSON.stringify(chaves)]);
  rows.forEach(r => LOCAIS[r.chave] = { lat: Number(r.lat), lng: Number(r.lng), fonte: r.fonte, endereco: r.endereco });
  await carregaInformados(itens);
  itens.forEach(posicionaItem);
}
// Localização que o próprio cliente mandou pelo link de rastreio (13/12): vale para aquele pedido, como local confirmado.
const INFORMADO = {};
async function carregaInformados(itens) {
  const peds = [...new Set(itens.filter(i => i.status !== "entregue").map(i => Number(i.pedido)).filter(Boolean))];
  if (!peds.length) return;
  try {
    (await sql(`select distinct on (pedido) pedido, lat, lng from entregas.local_informado where pedido in (select jsonb_array_elements_text($1::jsonb)::bigint) order by pedido, em desc`, [JSON.stringify(peds)]))
      .forEach(r => INFORMADO[r.pedido] = { lat: Number(r.lat), lng: Number(r.lng), fonte: "cliente" });
  } catch (e) { /* tabela ainda não criada */ }
}
// Entregas já feitas viram o "mapa" da MIX (análise 07–08/12): pontos de GPS de entrega com o endereço escrito.
// Servem para estimar a casa pela rua/número (N.localPelaRua) e o centro de cada bairro (confere o geocode).
let RUAS = [], ruasEm = 0;
const CENTROS = {};
async function carregaRuas(forca) {
  if (!forca && Date.now() - ruasEm < 15 * 60000) return;
  ruasEm = Date.now();
  try {
    RUAS = await sql(`select distinct on (endereco) endereco, lat, lng from entregas.local_cliente where fonte in ('gps_entrega','manual')
      and endereco is not null and chave like 'end:%' order by endereco, atualizado_em desc limit 5000`);
    Object.keys(CENTROS).forEach(k => delete CENTROS[k]);
    [...LOJA.pendTodos || [], ...MINHAS].forEach(posicionaItem);
  } catch (e) { ruasEm = 0; log("ruas", e.message); }
}
function bairroDe(i) { return N.partesEndereco(i.endereco, i.bairro && !/DIVERSOS/i.test(i.bairro) ? i.bairro : "").bairro; }
function centroDe(i) { const b = bairroDe(i); if (!b) return null; if (!(b in CENTROS)) CENTROS[b] = N.centroBairro(b, RUAS); return CENTROS[b]; }
function posicionaItem(i) {
  if (i.e_lat != null) { i.lat = i.e_lat; i.lng = i.e_lng; i.fonteLocal = "entrega"; return; }
  const inf = INFORMADO[i.pedido]; if (inf) { i.lat = inf.lat; i.lng = inf.lng; i.fonteLocal = "cliente"; return; }
  // Endereço mudado pela loja/motoboy: não usa o local antigo do cliente (cadastro/telefone), só o do endereço novo
  const ks = i.endInformado ? N.chavesLocal(i).filter(k => k.startsWith("end:")) : N.chavesLocal(i);
  const ruaPed = i.endereco ? N.partesEndereco(i.endereco, i.bairro).rua : "";
  // GPS de entrega anterior vale mais que endereço achado no mapa
  let best = null;
  for (const k of ks) {
    const l = LOCAIS[k]; if (!l) continue;
    // O ponto guardado pelo telefone/cliente é de outro endereço? A observação manda: vale o endereço do pedido (análise 07–08/12)
    if (!k.startsWith("end:") && ruaPed && l.endereco && !N.mesmaRua(ruaPed, N.partesEndereco(l.endereco).rua)) continue;
    if (!best || (N.localConfirmado(l.fonte) && !N.localConfirmado(best.fonte))
      || (l.fonte === "gps_baixa" && !N.localConfirmado(best.fonte) && best.fonte !== "gps_baixa")) best = l;
  }
  // Geocode longe do bairro do pedido (rua com o mesmo nome em outro bairro): não serve
  const cb = centroDe(i);
  if (best && best.fonte === "geocode" && cb && N.distM(best, cb) > 2500) best = null;
  // Sem local confirmado: estima pela rua usando as entregas já feitas (vizinho de número ou entre dois vizinhos)
  if (!best || !N.localConfirmado(best.fonte)) {
    const r = i.endereco ? N.localPelaRua({ endereco: i.endereco, bairro: i.bairro }, RUAS) : null;
    if (r && (!best || (best.fonte !== "gps_baixa" && r.dn <= 300))) best = r;
  }
  if (!best && cb && i.endereco) best = { lat: cb.lat, lng: cb.lng, fonte: "bairro" };
  if (best) { i.lat = best.lat; i.lng = best.lng; i.fonteLocal = best.fonte; } else { i.lat = null; i.lng = null; }
  // Sem endereço no pedido: usa o endereço de uma entrega anterior para o mesmo telefone
  if (!i.endereco) for (const k of ks) { const l = LOCAIS[k]; if (k.startsWith("tel:") && l && l.endereco) { i.endereco = l.endereco; i.endPeloFone = true; break; } }
}

// Pedidos do mesmo cliente na rota viram um cartão só, com um pagamento só (Wellington 08/12, ex.: 014985 + 014993 da KAILA).
// Cada pedido continua com o seu número, o seu valor e a sua prestação. O motoboy pode separar.
const SEPARADOS = new Set(JSON.parse(localStorage.getItem("ent_separados") || "[]"));
function agrupaRota() {
  MINHAS.forEach(i => { delete i.junto; delete i._membroDe; });
  N.juntarMesmoCliente(MINHAS.filter(i => i.status === "rota"), SEPARADOS).forEach(g => {
    if (g.length < 2) return;
    g[0].junto = g.slice(1).map(x => x.pedido);
    g.slice(1).forEach(x => x._membroDe = g[0].pedido);
  });
}
const membros = i => [i].concat((i.junto || []).map(p => item(p)).filter(Boolean));
const pagGrupo = i => N.aCobrar(membros(i))[0].pag;
const totalGrupo = i => Math.round(N.aCobrar(membros(i)).reduce((a, x) => a + Number(x.total || 0), 0) * 100) / 100;
const lider = i => i && i._membroDe ? item(i._membroDe) || i : i;
const naRota = () => MINHAS.filter(x => x.status === "rota" && !x._membroDe);
async function separaPedidos(i) {
  if (!await pergunta("Separar pedidos", `Os pedidos ${membros(i).map(x => x.pedido).join(" + ")} vão voltar a ser entregas separadas, cada uma com o seu pagamento.`, "Separar")) return;
  (i.junto || []).forEach(p => SEPARADOS.add(Number(p)));
  localStorage.setItem("ent_separados", JSON.stringify([...SEPARADOS].slice(-200)));
  desenhaMotoboy();
}
function desenhaMotoboy() {
  agrupaRota();
  const rota = MINHAS.filter(i => (i.status === "rota" && !i._membroDe) || i.status === "nao_entregue");
  const feitas = MINHAS.filter(i => i.status === "entregue");
  const a = N.acerto(MINHAS.filter(i => i.status !== "rota" || true));
  $("pcEntregues").textContent = feitas.length;
  $("pcRota").textContent = rota.filter(i => i.status === "rota").length;
  const pr = N.resumoPrestacao(MINHAS);
  $("pcCaixa").textContent = pr.totalFalta ? N.brl(pr.totalFalta) : "✓ R$ 0";
  $("pcCaixaRot").textContent = pr.totalFalta ? "em aberto" : pr.totalPrestar ? "tudo acertado" : "nada a prestar";
  $("pcCaixa").parentNode.className = pr.totalFalta ? "pc-aberto" : pr.totalPrestar ? "pc-ok" : "";
  avisaAcertos();
  const viagens = N.dividirViagens(rota);
  let n = 0;
  $("listaRota").innerHTML = rota.length ? viagens.map((v, k) => (viagens.length > 1 ? `<div class="viagem">Viagem ${k + 1} de ${viagens.length}${k ? " · volte à loja para carregar" : ""}</div>` : "") +
    v.map(i => cardEntrega(i, ++n, true)).join("")).join("") :
    (pr.totalFalta ? `<div class="vazio" style="padding:10px 0 4px">Rota terminada. <b>Acerte na loja</b> (o que entregou depois das 17h30 fica para amanhã cedo):</div>` + cardPrestacao() : "") +
    `<div class="vazio">Nenhuma entrega na rota.<br>Bipe o código do pedido para começar.</div>`;
  lembraPrestacao(rota.length, pr);
  $("listaFeitas").innerHTML = feitas.length ? resumoFeitas(a) + feitas.slice().reverse().map(i => cardEntrega(i, null, false)).join("") :
    `<div class="vazio">Nenhuma entrega feita hoje ainda.</div>`;
  ligaBotoesCards();
  if (mapaMb && !$("abaMapa").classList.contains("oculto")) desenhaMapaMb();
}
// Quando a loja confirma o recebimento, o motoboy vê na hora (e recebe aviso).
function avisaAcertos() {
  const k = "ent_acertos_" + EU, antes = JSON.parse(localStorage.getItem(k) || "null"), agora = {};
  MINHAS.forEach(i => { if (i.acerto_em && N.precisaPrestar(i)) agora[i.pedido] = Number(i.acerto_valor || 0); });
  localStorage.setItem(k, JSON.stringify(agora));
  if (!antes) return;
  const novos = Object.keys(agora).filter(p => antes[p] !== agora[p]);
  if (!novos.length) return;
  const tot = novos.reduce((s, p) => s + agora[p], 0), r = N.resumoPrestacao(MINHAS);
  const txt = `Loja confirmou ${novos.length === 1 ? "o pedido " + novos[0] : novos.length + " pedidos"}: ${N.brl(tot)}. ${r.totalFalta ? "Ainda em aberto: " + N.brl(r.totalFalta) : "Você não deve mais nada."}`;
  toast("✅ " + txt);
  const LN = plugin("LocalNotifications");
  if (LN) LN.schedule({ notifications: [{ id: Date.now() % 2000000000, title: "Prestação de contas", body: txt }] }).catch(() => {});
}
// Prestação no mesmo dia (Wellington 08/12): a partir das 17h, ou quando ele volta para a loja com a rota vazia,
// o app mostra o que falta acertar (uma vez por dia às 17h; na loja, no máximo de hora em hora).
function lembraPrestacao(naRota, pr, naLoja) {
  if (!pr || !pr.totalFalta || !$("janela").classList.contains("oculto")) return;
  const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Fortaleza" })) % 24, dia = new Date().toDateString();
  const cl = pr.falta.map(i => ({ i, pz: i.finalizado_em ? N.prazoPrestacao(i.finalizado_em) : "hoje" }));
  const antigas = cl.filter(x => x.pz === "cobrar" || x.pz === "atrasado"), deHoje = cl.filter(x => x.pz === "hoje");
  let lista, titulo;
  const kManha = "ent_lpman_" + EU, k17 = "ent_lp17_" + EU, kLoja = "ent_lploja_" + EU;
  if (antigas.length && localStorage.getItem(kManha) !== dia) { localStorage.setItem(kManha, dia); lista = antigas; titulo = "💰 Acerte agora: prestação de dias anteriores"; }
  else if (naLoja && !naRota && (antigas.length || deHoje.length) && Date.now() - Number(localStorage.getItem(kLoja) || 0) > 3600e3) { localStorage.setItem(kLoja, Date.now()); lista = antigas.concat(deHoje); titulo = "💰 Você está na loja: acerte a prestação"; }
  else if (!naRota && h >= 17 && deHoje.length && localStorage.getItem(k17) !== dia) { localStorage.setItem(k17, dia); lista = deHoje; titulo = "💰 Acerte antes de a loja fechar (18h)"; }
  else return;
  const tot = lista.reduce((a, x) => a + N.valorPrestar(x.i) - (x.i.acerto_em ? Number(x.i.acerto_valor || 0) : 0), 0);
  janela(`<h2>${titulo}</h2><p>Falta prestar <b>${N.brl(tot)}</b> de ${lista.length} pedido${lista.length === 1 ? "" : "s"}:</p>
    ${lista.map(x => `<div class="pl" style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid #eee"><span>Ped. ${x.i.pedido} · ${esc(N.PAG_ROTULO[N.formaDe(x.i)] || "")}${x.pz === "atrasado" ? ' <b style="color:#c62828">⚠️ atrasado</b>' : ""}</span><b>${N.brl(N.valorPrestar(x.i))}</b></div>`).join("")}
    <p class="mini">Entregue o dinheiro e os comprovantes no caixa. A loja bipa cada pedido para confirmar. O que você entregar depois das 17h30 fica para acertar amanhã cedo.</p>
    <div class="linha-bt"><button class="bt pri" id="jSim">OK, vou acertar</button></div>`, c => c.querySelector("#jSim").onclick = fechaJanela);
  const LN = plugin("LocalNotifications");
  if (LN && document.hidden) LN.schedule({ notifications: [{ id: 777001, title: "Acerte a prestação na loja", body: `Falta prestar ${N.brl(tot)} de ${lista.length} pedido(s).` }] }).catch(() => {});
}
function cardPrestacao() {
  const r = N.resumoPrestacao(MINHAS);
  if (!r.totalPrestar) return "";
  const ok = MINHAS.filter(i => i.acerto_em && N.precisaPrestar(i) && !r.falta.includes(i));
  const ult = ok.map(i => i.acerto_em).sort().pop();
  const linha = (i, txt) => `<div class="pl"><span>Ped. ${i.pedido} · ${esc(N.PAG_ROTULO[N.formaDe ? N.formaDe(i) : i.forma_pag] || i.forma_pag || "")}</span><b>${txt}</b></div>`;
  return `<div class="card prest ${r.totalFalta ? "aberto" : "ok"}">
    <div class="pt">${r.totalFalta ? `⏳ Em aberto: ${N.brl(r.totalFalta)}` : "✅ Tudo acertado com a loja"}</div>
    <div class="mini">${r.totalFalta ? `${r.falta.length} pedido${r.falta.length === 1 ? "" : "s"} ainda para prestar na loja.` : `Você não deve nada. Último acerto às ${hora(ult)}.`}</div>
    ${r.falta.map(i => { const v = N.valorPrestar(i), pago = i.acerto_em ? Number(i.acerto_valor || 0) : 0, pz = i.finalizado_em ? N.prazoPrestacao(i.finalizado_em) : "hoje";
      const tag = { amanha: ` <span class="mini">· acertar amanhã cedo</span>`, cobrar: ` <span class="mini" style="color:#c62828">· de ontem: acertar agora</span>`, atrasado: ` <b style="color:#c62828">· ⚠️ atrasado</b>` }[pz] || "";
      return linha(i, (pago ? `falta ${N.brl(v - pago)} (pagou ${N.brl(pago)})` : N.brl(v)) + tag); }).join("")}
    ${ok.length ? `<div class="mini" style="margin-top:6px">Já acertado na loja: <b>${N.brl(r.totalRecebido)}</b></div>` + ok.map(i => linha(i, "✅ " + N.brl(i.acerto_valor) + " · " + hora(i.acerto_em))).join("") : ""}
  </div>`;
}
function resumoFeitas(a) {
  const r = N.resumoPrestacao(MINHAS);
  return cardPrestacao() + `<div class="card"><b>Resumo do dia</b><div class="mini">Dinheiro recebido ${N.brl(a.dinheiro)} − troco ${N.brl(a.troco)}${a.trocoLevado ? " + troco que levou " + N.brl(a.trocoLevado) : ""} = <b>${N.brl(a.caixa)}</b> para o caixa<br>
    Cartão ${N.brl(a.cartao)} · PIX ${N.brl(a.pix)} · Boletos entregues ${a.boletos}</div>
    </div>`;
}
function rotuloPag(i) {
  if (i.status === "rota" && i.junto && i.junto.length) i = Object.assign({}, i, { pag: pagGrupo(i) });
  const p = i.pag || "x";
  let t = N.PAG_ROTULO[i.pag] || "Pagamento?";
  if (i.pag === "dinheiro" || i.pag === "cartao") t += " · cobrar " + N.brl(i.status === "rota" ? totalGrupo(i) : i.total);
  if (i.pag === "boleto") t += " · entregar boleto";
  if (i.pag === "pix") t += " · conferir pago";
  return `<span class="pag ${p}">${esc(t)}</span>`;
}
function cardEntrega(i, n, naRota) {
  const fone = i.fones[0];
  const local = i.lat != null ? (!N.localConfirmado(i.fonteLocal) ? (i.fonteLocal === "bairro" ? "📍 só o bairro" : i.fonteLocal === "rua" ? "📍 aproximado (vizinhos)" : i.fonteLocal === "gps_baixa" ? "📍 entrega anterior (sem conferir)" : "📍 aproximado") : i.fonteLocal === "cliente" ? "📍 local enviado pelo cliente" : "📍 local confirmado") : "📍 sem local no mapa";
  const st = i.status === "nao_entregue" ? `<div class="st nao_entregue">Não entregue: ${esc(i.motivo || "")}${N.precisaPrestar(i) && !i.acerto_em ? " · trazer de volta para a loja" : ""}</div>` :
    i.status === "rota" && i.motivo === "Voltar depois" ? `<div class="st rota">⏰ Voltar depois</div>` : "";
  const feito = i.status === "entregue" ? `<div class="st entregue">✔ Entregue ${hora(i.finalizado_em)} · ${esc(N.PAG_ROTULO[i.forma_pag] || i.forma_pag || "")} ${i.valor_recebido ? N.brl(i.valor_recebido) : ""}${Number(i.troco) ? " (troco " + N.brl(i.troco) + ")" : ""}</div>` : "";
  return `<div class="card ${esc(i.status)}" data-ped="${i.pedido}">
    <div class="l1"><div>${n ? `<span class="num">${n}</span> ` : ""}<span class="cli">${esc(i.nome)}</span>
      <div class="mini">Pedido ${i.pedido}${i.vendedor ? " · " + esc(i.vendedor) : ""}${i.total ? " · " + N.brl(i.total) : ""}${i.situacao && i.situacao !== "FINALIZADO" ? " · ⚠️ " + esc(i.situacao) + " no VR" : ""}</div></div>
      ${naRota && i.status === "rota" ? `<div class="mover"><button data-sobe="${i.pedido}">▲</button><button data-desce="${i.pedido}">▼</button></div>` : ""}</div>
    ${i.junto && i.junto.length && i.status === "rota" ? `<div class="st rota">🧾 Mesmo cliente: <b>${membros(i).length} pedidos juntos</b> (${membros(i).map(x => x.pedido + " " + N.brl(x.total)).join(" + ")}) · <b>cobrar ${N.brl(totalGrupo(i))}</b> numa passada só</div>` : ""}
    ${i.endDoPedido ? `<div class="ref">📦 Endereço do pedido ${i.endDoPedido} (mesmo cliente)</div>` : ""}
    ${membros(i).some(x => x.juntoDe) && i.status === "rota" ? `<div class="st rota">🔗 ${membros(i).filter(x => x.juntoDe).map(x => "Pedido " + x.pedido + " (era retirada) vai JUNTO do " + x.juntoDe).join(" · ")}: leve no mesmo pacote</div>` : ""}
    ${i.status === "rota" ? linhaHorarioMotoboy(i) : ""}
    ${htmlRespostas(i)}
    ${i.prioridade && i.status === "rota" ? `<div class="st nao_entregue">⭐ PRIORIDADE: o cliente pediu urgência, entregue primeiro.</div>` : ""}
    ${i.semDados ? `<div class="ref">Dados do pedido ainda não chegaram do VR (até 10 min).</div>` : ""}
    <div class="end">${esc(i.endereco || "Endereço não informado")}${i.bairro ? " — " + esc(i.bairro) : ""}</div>
    ${i.endPeloFone ? `<div class="ref">📞 Endereço de uma entrega anterior para este telefone</div>` : ""}
    ${i.endInformado && !i.juntoDe ? `<div class="ref">✏️ Endereço informado pelo motoboy</div>` : ""}
    ${i.freteExtra > 0 ? `<div class="ref">🛵 Frete combinado: ${N.brl(i.freteExtra)} (já somado no valor a cobrar)</div>` : ""}
    ${i.referencia ? `<div class="ref">${esc(i.referencia)}</div>` : ""}
    <div class="ref">${local}${POS && i.lat != null && i.status === "rota" ? " · a " + (N.distM(POS, i) / 1000).toFixed(1).replace(".", ",") + " km" : ""}${fone ? " · ☎ " + esc(fone.ddd + " " + fone.numero) : ""}</div>
    ${N.vagasPedido(i.volume) > 1 ? `<div class="st rota">📦 Pedido grande (~${Math.round(i.volume)} pacotes): ocupa ${N.vagasPedido(i.volume)} de ${N.VAGAS_ROTA} vagas da moto</div>` : ""}
    ${i.ofertaPara && i.status === "rota" ? `<div class="st rota">⇄ Passando para <b>${esc(i.ofertaPara)}</b>: continua com você até ele bipar o pedido no app dele.</div>` : ""}
    ${i.retirada ? `<div class="st nao_entregue">⚠️ A observação fala em RETIRADA: confirme com a loja se é entrega.</div>` : ""}
    ${i.troco && i.status !== "entregue" ? `<div class="st rota">💵 ${esc(i.troco)}${Number(i.troco_levado) ? ` · leve ${N.brl(i.troco_levado)} de troco da loja · na volta, prestar ${N.brl(i.total + Number(i.troco_levado))}` : ""}</div>` : ""}
    ${i.status === "entregue" && N.precisaPrestar(i) ? (() => { const v = N.valorPrestar(i), pago = i.acerto_em ? Number(i.acerto_valor != null ? i.acerto_valor : v) : 0;
      return !i.acerto_em ? `<div class="selo aberto">⏳ Em aberto: prestar ${N.brl(v)} na loja</div>`
        : v - pago > 0.009 ? `<div class="selo aberto">⚠️ Loja recebeu ${N.brl(pago)} · falta ${N.brl(v - pago)}</div>`
        : `<div class="selo ok">✅ Acertado na loja ${hora(i.acerto_em)} · ${N.brl(pago)} · nada a dever</div>`; })() : ""}
    ${i.status === "entregue" ? "" : rotuloPag(i)} ${st} ${feito}
    ${i.obs ? `<details><summary class="mini">Observação do pedido</summary><div class="obs">${esc(i.obs)}</div></details>` : ""}
    ${naRota ? `<div class="botoes">
      <button class="bt az" data-ir="${i.pedido}">Ir</button>
      <button class="bt sec" data-ligar="${i.pedido}" ${fone ? "" : "disabled"}>Ligar</button>
      <button class="bt sec" data-zap="${i.pedido}" ${fone ? "" : "disabled"}>Zap</button>
      <button class="bt pri" data-ok="${i.pedido}">Finalizar</button>
      <button class="bt ver" data-prob="${i.pedido}" style="grid-column:span 2">Fechado / Devolução…</button>
      <button class="bt sec" data-aqui="${i.pedido}">📍 É aqui</button>
      <button class="bt sec" data-end="${i.pedido}">✏️ Endereço</button>
      <button class="bt sec" data-ajusta="${i.pedido}" style="grid-column:span 2">✋ Ajustar no mapa</button>
      <button class="bt sec" data-passa="${i.pedido}" style="grid-column:span 2">⇄ Passar para colega</button>
      ${i.junto && i.junto.length ? `<button class="bt sec" data-separa="${i.pedido}" style="grid-column:span 2">✂️ Separar pedidos</button>` : ""}
    </div>` : ""}
    ${i.status === "entregue" ? `<div class="botoes"><button class="bt sec" data-ajusta="${i.pedido}" style="grid-column:span 2">✋ Ajustar local no mapa</button></div>` : ""}
  </div>`;
}
const item = p => MINHAS.find(i => i.pedido === Number(p));
function ligaBotoesCards() {
  const on = (attr, fn) => document.querySelectorAll(`[data-${attr}]`).forEach(b => b.onclick = () => fn(item(b.dataset[attr]), b));
  on("ir", i => irPara(i));
  on("ligar", i => abreExterno("tel:0" + i.fones[0].ddd + i.fones[0].numero));
  on("zap", i => abreExterno(N.linkWhats(i.fones[0], "Olá! Aqui é " + EU + ", entregador da MIX Embalagens. Estou a caminho com o seu pedido " + i.pedido + ".")));
  on("ok", i => dialogEntregue(i));
  on("prob", i => opcoesChegada(i, false));
  on("passa", i => oferecerTransferencia(i));
  on("separa", i => separaPedidos(i));
  on("aqui", i => clienteAqui(i));
  on("end", i => pedirEndereco(i, "", !(Number(i.frete) > 0) && !i.freteExtra && !i.juntoDe && (i.retirada || i.endInformado)));
  on("ajusta", i => ajustaNoMapa(i));
  document.querySelectorAll("[data-irloc]").forEach(b => b.onclick = () => abreLocCliente(b.dataset.irloc));
  on("sobe", i => mover(i, -1));
  on("desce", i => mover(i, +1));
}
async function irPara(i) {
  if (await mostraBolha(i) === "permissao") return; // foi pedir a permissão: ele volta e toca de novo
  if (i.lat != null) return abreExterno(N.linkMaps(POS, [i], modoMaps()));
  const q = [i.endereco, i.bairro, i.municipio || "Campina Grande", "PB"].filter(Boolean).join(", ");
  abreExterno("https://www.google.com/maps/dir/?api=1&travelmode=" + modoMaps() + "&destination=" + encodeURIComponent(q));
}
async function mover(i, d) {
  const rota = MINHAS.filter(x => x.status === "rota");
  const k = rota.indexOf(i), j = k + d;
  if (j < 0 || j >= rota.length) return;
  [rota[k], rota[j]] = [rota[j], rota[k]];
  await salvaOrdem(rota);
}
async function salvaOrdem(rota) {
  rota.forEach((x, n) => x.ordem = n + 1);
  const outros = MINHAS.filter(x => x.status !== "rota");
  MINHAS = rota.concat(outros);
  localStorage.setItem("ent_cache", JSON.stringify(MINHAS));
  desenhaMotoboy();
  const pares = rota.map(x => [x.pedido, x.ordem]);
  await grava(`update entregas.entrega e set ordem = (v->>1)::int, atualizado_em = now() from jsonb_array_elements($1::jsonb) v
    where e.pedido = (v->>0)::int and e.motoboy = $2 and e.status = 'rota'`, [JSON.stringify(pares), EU]);
}
$("btOrganizar").onclick = () => organizar(false);
async function organizar(auto) {
  const rota = MINHAS.filter(x => x.status === "rota");
  if (rota.length < 2) return auto ? null : toast("Precisa de 2 entregas ou mais na rota.");
  if (!POS && !auto) toast("Sem GPS agora: organizei a partir da loja.");
  const origem = POS || N.LOJA;
  let ordenada = await rotaOSRM(origem, rota).catch(() => null);
  if (!ordenada) ordenada = N.ordenarRota(origem, rota);
  ordenada = N.ordemHorario(N.prioridadeNaFrente(ordenada)); // "até X" na frente, "após X" que ainda não chegou a hora no fim (20/12)
  await salvaOrdem(ordenada);
  const sem = rota.filter(x => x.lat == null).length;
  toast((auto ? "🧭 Rota montada: " + rota.length + " entregas" : "Rota organizada") + (sem ? ". " + sem + " sem local ficaram no fim." : "."));
}
// Ordem pelas ruas de verdade (servidor público OSRM, grátis). Se falhar, usa a conta em linha reta.
async function rotaOSRM(origem, rota) {
  const com = rota.filter(x => x.lat != null), sem = rota.filter(x => x.lat == null);
  if (com.length < 2 || com.length > 20) return null;
  const pts = [origem].concat(com).map(p => p.lng.toFixed(6) + "," + p.lat.toFixed(6)).join(";");
  const ctl = new AbortController(); setTimeout(() => ctl.abort(), 7000);
  const r = await fetch("https://router.project-osrm.org/trip/v1/driving/" + pts + "?source=first&roundtrip=true&overview=false", { signal: ctl.signal });
  const j = await r.json();
  if (j.code !== "Ok") return null;
  const ord = j.waypoints.slice(1).map((w, k) => ({ k, pos: w.waypoint_index })).sort((a, b) => a.pos - b.pos).map(x => com[x.k]);
  return ord.concat(sem);
}
$("btNavegar").onclick = () => {
  const rota = MINHAS.filter(x => x.status === "rota");
  const u = N.linkMaps(POS, rota, modoMaps());
  if (!u) return toast("Nenhuma entrega com local no mapa. Use o botão Ir de cada uma.");
  if (rota.filter(x => x.lat != null).length > 10) toast("O Maps aceita 10 paradas: abri as 10 primeiras.");
  mostraBolha(rota[0]).then(r => { if (r !== "permissao") abreExterno(u); });
};

/* ----- bipar ----- */
// Bipar em sequência: a câmera reabre sozinha depois de cada pedido, até ele tocar em voltar/cancelar.
let bipando = 0;
$("btBipar").onclick = async () => {
  if (bipando && Date.now() - bipando < 20000) return; // câmera abrindo agora (evita abrir duas vezes)
  try {
    for (let n = 0; n < 40; n++) {
      bipando = Date.now();
      const lido = await lerCodigo();
      bipando = 0;
      if (!lido) break;
      await registraLido(lido);
      if (!$("janela").classList.contains("oculto")) break; // abriu uma pergunta: para e deixa ele responder
      await new Promise(r => setTimeout(r, 1200));
    }
  } finally { bipando = 0; }
};
$("btDigitar").onclick = () => digitarNumero();
function digitarNumero(pre = "", aviso = "") {
  janela(`<h2>Número do pedido</h2>${aviso ? `<p class="aviso">${esc(aviso)}</p>` : ""}<input id="jNum" type="number" inputmode="numeric" value="${esc(pre)}" placeholder="ex.: 14853">
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">Confirmar</button></div>`, c => {
    const inp = c.querySelector("#jNum"); setTimeout(() => inp.focus(), 50);
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jSim").onclick = () => { const v = inp.value.trim(); fechaJanela(); if (v) registraLido(v, true); };
    inp.onkeydown = e => { if (e.key === "Enter") c.querySelector("#jSim").onclick(); };
  });
}
// Expedição (Mix Retiradas) só lê o QR Code do pedido impresso: menos formatos = leitura mais rápida (Wellington 16/12)
function formatosLeitor() { return document.body.classList.contains("so-ret") ? ["QR_CODE"] : ["QR_CODE", "CODE_128", "EAN_13", "CODE_39", "ITF", "DATA_MATRIX"]; }
async function lerCodigo(paraLoja) {
  const BS = plugin("BarcodeScanner");
  // Navegador (iPhone do Lucas/Daniel, Wellington 16/12): câmera pelo próprio navegador (html5-qrcode, lê QR e código de barras)
  if (!BS && !nativo && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try { return await leitorWeb(); } catch (e) { log("leitor web", String(e && e.message || e)); toast("Não consegui abrir a câmera: digite o número", 4000); return null; }
  }
  if (!BS && paraLoja) { abaLoja("prest"); $("lojaBip").focus(); toast("Use o leitor USB ou digite o número no campo e aperte Enter"); return null; }
  if (!BS) { digitarNumero("", nativo ? "Leitor de QR Code indisponível neste aparelho. Digite o número." : "No navegador não tem câmera: digite o número."); return null; }
  try {
    // Celular sem o leitor do Google (Josenildo 13/12: "Google Barcode Scanner Module is not available"): usa o leitor
    // que vem dentro do app (câmera aberta pelo próprio app), que não precisa baixar nada.
    if (localStorage.getItem("ent_leitor_modo") === "interno") return await leitorInterno(BS);
    if (!localStorage.getItem("ent_leitor_ok")) {
      const disp = await BS.isGoogleBarcodeScannerModuleAvailable().catch(() => ({ available: true }));
      if (!disp.available) {
        toast("Baixando o leitor de código do Google (só na 1ª vez)…", 6000);
        BS.installGoogleBarcodeScannerModule().catch(() => {});
        let ok = false;
        for (let k = 0; k < 10 && !ok; k++) { await new Promise(r => setTimeout(r, 3000)); ok = (await BS.isGoogleBarcodeScannerModuleAvailable().catch(() => ({ available: false }))).available; }
        if (!ok) { localStorage.setItem("ent_leitor_modo", "interno"); return await leitorInterno(BS); }
      }
    }
    const r = await BS.scan({ formats: formatosLeitor() });
    localStorage.setItem("ent_leitor_ok", "1");
    const b = r && r.barcodes && r.barcodes[0];
    return b ? (b.rawValue || b.displayValue) : null;
  } catch (e) {
    const m = String(e && e.message || e);
    if (/cancel/i.test(m)) return null;
    log("scan", m);
    if (/not available|install/i.test(m)) {
      localStorage.removeItem("ent_leitor_ok"); localStorage.setItem("ent_leitor_modo", "interno");
      try { return await leitorInterno(BS); } catch (e2) { log("scan interno", String(e2 && e2.message || e2)); }
    }
    if (paraLoja) { toast("Não consegui abrir a câmera: digite o número"); return null; }
    digitarNumero("", "Não consegui abrir a câmera. Digite o número.");
    return null;
  }
}
// Leitor dentro do app (ML Kit embutido + câmera do app): a tela fica transparente e a câmera aparece atrás.
function leitorInterno(BS) {
  return new Promise(async (res, rej) => {
    try {
      const p = await BS.checkPermissions().catch(() => ({ camera: "prompt" }));
      if (p.camera !== "granted" && (await BS.requestPermissions()).camera !== "granted") return rej(new Error("sem permissão da câmera"));
      const ui = document.createElement("div"); ui.id = "leitorUI";
      ui.innerHTML = `<div class="leitor-mira"></div><p>Aponte para o código do pedido</p><button class="bt sec" id="leitorSair">Cancelar</button>`;
      document.body.appendChild(ui); document.documentElement.classList.add("leitor-ativo");
      let fim = false, h = null;
      const sair = async v => { if (fim) return; fim = true; try { if (h) await h.remove(); } catch (e) {} await BS.stopScan().catch(() => {});
        document.documentElement.classList.remove("leitor-ativo"); ui.remove(); res(v); };
      ui.querySelector("#leitorSair").onclick = () => sair(null);
      h = await BS.addListener("barcodesScanned", ev => { const b = ev && ev.barcodes && ev.barcodes[0]; if (b) { if (navigator.vibrate) navigator.vibrate(80); sair(b.rawValue || b.displayValue); } });
      await BS.startScan({ formats: formatosLeitor() });
    } catch (e) { document.documentElement.classList.remove("leitor-ativo"); const u = $("leitorUI"); if (u) u.remove(); rej(e); }
  });
}
async function registraLido(lido, digitado = false) {
  const cands = N.numerosCandidatos(lido);
  if (!cands.length) return digitarNumero("", "Não achei número no código lido: " + String(lido).slice(0, 60));
  let ped = null, numero = cands[0];
  try {
    const rows = await sql("select * from entregas.v_pedidos where pedido in (select (jsonb_array_elements_text($1::jsonb))::int)", [JSON.stringify(cands)]);
    for (const c of cands) { ped = rows.find(r => Number(r.pedido) === c); if (ped) { numero = c; break; } }
  } catch (e) {
    if (e instanceof ErroRede) {
      if (await pergunta("Sem internet", "Guardar o pedido " + numero + " na sua rota? Ele vai para a loja quando a internet voltar.", "Guardar")) return atribui(numero, null);
      return;
    }
    return toast("Erro: " + e.message);
  }
  if (!ped) {
    // Não está na lista de entregas (sem frete / feito como retirada): procura em todos os pedidos do VR
    try {
      const rows = await sql("select * from entregas.v_pedidos_todos where pedido in (select (jsonb_array_elements_text($1::jsonb))::int)", [JSON.stringify(cands)]);
      for (const c of cands) { const r = rows.find(x => Number(x.pedido) === c); if (r) { ped = Object.assign(r, { foraDaLista: true }); numero = c; break; } }
    } catch (e) { log("v_pedidos_todos", e.message); }
    if (ped) return atribui(numero, ped);
    const ok = await pergunta("Pedido " + numero + " não encontrado",
      "Não achei esse pedido com frete nos últimos dias. Se o pedido acabou de ser feito, o VR pode levar até 10 min para mandar. Registrar mesmo assim?", "Registrar", "Corrigir número");
    if (!ok) return digitarNumero(String(numero));
    return atribui(numero, null);
  }
  atribui(numero, ped);
}
// Volta um pedido "não entregue" para a rota (nova tentativa): zera o resultado anterior e a prestação da devolução.
const SQL_DE_NOVO = `update entregas.entrega set motoboy = $2, status = 'rota', motivo = null, obs = null, finalizado_em = null, forma_pag = null, valor_recebido = null, troco = null,
  lat = null, lng = null, precisao = null, ordem = null, bipado_em = now(), acerto_em = null, acerto_valor = null, acerto_por = null, atualizado_em = now()
  where pedido = $1 and status = 'nao_entregue'`;
async function atribui(numero, ped) {
  const d = ped ? N.lerPedido(ped) : null;
  try {
    const ja = await sql("select motoboy, status from entregas.entrega where pedido = $1 and status <> 'cancelada'", [numero]);
    if (ja.length) {
      const e = ja[0];
      if (e.motoboy === EU && e.status === "nao_entregue") {
        // Cliente estava fechado/pediu depois e agora quer receber (Wellington 08/12): bipar de novo põe o pedido de volta na rota
        if (!await pergunta("Entregar de novo?", "O pedido " + numero + " está como NÃO ENTREGUE. O cliente pediu para entregar agora? Ele volta para a sua rota.", "Sim, vai de novo")) return;
        await sql(SQL_DE_NOVO, [numero, EU]); PERGUNTADO.delete(numero);
        await grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'nova_tentativa',$2,$3::jsonb)", [EU, numero, JSON.stringify({ de: EU, para: EU, via: "bipe" })]);
        await atualizaMinhas(); return toast("↻ Pedido " + numero + " de volta na sua rota", 3500);
      }
      if (e.motoboy === EU) { toast(e.status === "entregue" ? "Esse pedido você já entregou." : "Esse pedido já está na sua rota."); return; }
      if (e.status === "entregue") return toast("Esse pedido já foi entregue por " + e.motoboy + ".");
      const of = await sql(`select id from entregas.evento where tipo = 'transf_oferta' and pedido = $1 and motoboy = $2 and dados->>'para' = $3
        and em > now() - interval '3 hours' order by em desc limit 1`, [numero, e.motoboy, EU]).catch(() => []);
      if (!of.length && !await pergunta("Pedido com " + e.motoboy, "O pedido " + numero + " está na rota de " + e.motoboy + ". Você pegou o pacote com ele? Passar para você?", "Passar para mim")) return;
      await sql("update entregas.entrega set motoboy = $2, status = 'rota', ordem = null, motivo = null, finalizado_em = null, lat = null, lng = null, atualizado_em = now() where pedido = $1 and status <> 'cancelada'", [numero, EU]);
      await grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'transferencia',$2,$3::jsonb)", [EU, numero, JSON.stringify({ de: e.motoboy, para: EU, via: "rua", combinado: !!of.length, pedidos: [numero] })]);
      await grava("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb)", [e.motoboy, JSON.stringify({ de: EU, texto: `${EU} bipou o pedido ${numero}: agora está com ele. Não precisa mais entregar.` })]);
      if (of.length) toast("⇄ Recebido de " + e.motoboy, 3000);
    } else {
      // Regra da saída: até 7 pedidos por moto (Wellington 07/12). Passou disso, confirma antes (08/12 saíram 8 a 11).
      const qt = naRota().length;
      // 20/12: cliente pediu dia/horário mais tarde: avisa antes de levar
      if (d && ped) {
        const hl = (await sql("select dados from entregas.evento where tipo = 'horario' and pedido = $1 order by id desc limit 1", [numero]).catch(() => []))[0];
        const eh = N.estadoHorario(N.horarioPedido(d.obs, ped.emissao, hl ? hl.dados : null));
        if (eh && eh.fase === "agendado" && !await pergunta("⏰ Cliente pediu horário", "O pedido " + numero + " é para " + eh.rotulo.replace(/^⏰\s*/, "") + ". Levar agora mesmo assim?", "Levar agora", "Deixar na loja")) return;
      }
      if (qt >= N.VAGAS_ROTA && !await pergunta("Já são " + qt + " pedidos", "A regra é até " + N.VAGAS_ROTA + " pedidos por saída. Levar o pedido " + numero + " também mesmo assim?", "Levar mesmo assim", "Deixar para a próxima")) return;
      await sql(`insert into entregas.entrega(pedido, motoboy, pag_previsto, valor_pedido, dispositivo, troco_levado)
        values ($1,$2,$3,$4,$5,$6) on conflict (pedido) where status <> 'cancelada' do nothing`,
        [numero, EU, d ? d.pag : null, d ? d.total : null, navigator.userAgent.slice(0, 120), d && d.trocoLevar ? d.trocoLevar : null]);
    }
    // Bipou um pedido que estava numa rota pronta: a rota passa a ser dele (ninguém mais pega). Os pedidos dela que ele não bipar voltam para Aguardando rota.
    await sql(`update entregas.rota set status = 'pega', motoboy = $2, pega_em = now() where status = 'aberta'
      and pedidos @> jsonb_build_array(jsonb_build_object('pedido', $1::int))`, [numero, EU]).catch(e => log("rota bipada", e.message));
  } catch (e) {
    if (!(e instanceof ErroRede)) return toast("Erro ao registrar: " + e.message);
    await grava(`insert into entregas.entrega(pedido, motoboy, pag_previsto, valor_pedido, dispositivo, bipado_em, troco_levado)
      values ($1,$2,$3,$4,$5,$6::timestamptz,$7) on conflict (pedido) where status <> 'cancelada' do nothing`,
      [numero, EU, d ? d.pag : null, d ? d.total : null, "offline", new Date().toISOString(), d && d.trocoLevar ? d.trocoLevar : null]);
  }
  const novo = d ? Object.assign(d, { status: "rota" }) : Object.assign(N.lerPedido({ pedido: numero }), { status: "rota", semDados: true, nome: "Pedido " + numero });
  // Retirada que virou entrega, ou sem endereço: o motoboy confirma o endereço certo (vem preenchido com o do cadastro)
  // Retirada do mesmo cliente de outro pedido com endereço (Wellington 15/12): vai junto, sem pedir endereço nem frete
  // Retirada que a LOJA já transformou em entrega (aba Retiradas, Wellington 16/12): endereço e frete já vêm prontos, não pergunta nada
  let daLoja = null;
  if (d && (d.retirada || !d.endereco || ped.foraDaLista)) daLoja = (await sql(`select ep.endereco, ep.bairro, ep.referencia, (select (ev.dados->>'frete')::numeric from entregas.evento ev
      where ev.tipo = 'frete_informado' and ev.pedido = ep.pedido order by ev.em desc limit 1) as frete from entregas.endereco_pedido ep where ep.pedido = $1`, [numero]).catch(() => []))[0] || null;
  if (daLoja) {
    const fr = Number(daLoja.frete || 0);
    Object.assign(novo, { endereco: daLoja.endereco, bairro: daLoja.bairro || "", retirada: false, endInformado: true, freteExtra: fr, total: Math.round((Number(novo.total || 0) + fr) * 100) / 100,
      referencia: [daLoja.referencia, novo.referencia].filter(Boolean).join(" · ") });
    geocodificaFaltando([novo]);
  } else if (d && (d.retirada || !d.endereco || ped.foraDaLista)) {
    const motivo = ped.foraDaLista ? "Esse pedido foi feito sem entrega (retirada/sem frete)." : d.retirada ? "A observação fala em RETIRADA." : "O pedido veio sem endereço.";
    if (!await vaiJunto(novo, ped)) await pedirEndereco(novo, motivo, !!(ped.foraDaLista || d.retirada));
  }
  MINHAS = MINHAS.filter(i => i.pedido !== numero); MINHAS.unshift(novo);
  posicionaItem(novo);
  desenhaMotoboy();
  toast("✔ Pedido " + numero + " na sua rota" + (d ? ": " + d.nome : ""), 3500);
  if (navigator.vibrate) navigator.vibrate(120);
  await atualizaMinhas();
  // A rota se monta sozinha conforme ele vai bipando (dá um tempinho para achar o endereço no mapa)
  clearTimeout(atribui.t); atribui.t = setTimeout(() => organizar(true), 4000);
  if (ped && !ped.semJunto) mesmoClienteEsperando(numero, ped);
}
// Pedido do mesmo cliente ainda esperando na loja (ex.: 14993 foi junto com 14985 sem bipe): pergunta se vai junto
async function mesmoClienteEsperando(numero, ped) {
  try {
    const rows = await sql(`select p.* from entregas.v_pedidos p where p.situacao = 'FINALIZADO' and p.emissao >= current_date - 3 and p.pedido <> $1
      and not exists (select 1 from entregas.entrega e where e.pedido = p.pedido and e.status <> 'cancelada')
      and ((p.id_cliente = $2 and p.id_cliente not in (1, 300, 800))
        or (entregas.fone_whats($3, $4) is not null and entregas.fone_whats(p.observacao, p.telefone) = entregas.fone_whats($3, $4)))
      order by p.pedido limit 5`, [numero, Number(ped.id_cliente) || 0, ped.observacao || "", ped.telefone || ""]);
    for (const r of rows) {
      const d = N.lerPedido(r);
      if (await pergunta("Mesmo cliente: pedido " + r.pedido, "O pedido " + r.pedido + " (" + d.nome + (d.total ? ", " + N.brl(d.total) : "") + ") é do mesmo cliente e ainda está na loja. Ele vai junto? Se for, bipe ou toque em Registrar.", "Registrar " + r.pedido, "Não vai"))
        await atribui(Number(r.pedido), Object.assign(r, { semJunto: true }));
    }
  } catch (e) { log("mesmo cliente", e.message); }
}

// Pedido de RETIRADA que vai junto de outro pedido do mesmo cliente (15/12): procura o parceiro na rota do motoboy;
// se o parceiro ainda está na loja sem bipe, registra os dois. Cliente 1/300/800 só pelo mesmo celular.
async function vaiJunto(i, ped) {
  const naMinha = N.parceiroJunto(i, MINHAS.filter(x => x.status === "rota" && x.pedido !== i.pedido));
  if (naMinha) {
    if (!await pergunta("🔗 Vai junto do pedido " + naMinha.pedido,
      `O pedido ${i.pedido} é do mesmo cliente do pedido ${naMinha.pedido} (${naMinha.nome} · ${naMinha.endereco}${naMinha.bairro ? " - " + naMinha.bairro : ""}). Não precisa de endereço nem de frete: LEVE JUNTO no mesmo pacote e entregue os dois de uma vez.`,
      "OK, vai junto", "Não, é outra entrega")) return false;
    await ligaJunto(i, naMinha, false); return true;
  }
  let esperando = [];
  try {
    const rows = await sql(`select p.* from entregas.v_pedidos p where p.situacao = 'FINALIZADO' and p.emissao >= current_date - 2 and p.pedido <> $1
      and not exists (select 1 from entregas.entrega e where e.pedido = p.pedido and e.status <> 'cancelada')
      and ((p.id_cliente = $2 and p.id_cliente not in (1, 300, 800))
        or (entregas.fone_whats($3, $4) is not null and entregas.fone_whats(p.observacao, p.telefone) = entregas.fone_whats($3, $4)))
      order by p.pedido limit 3`, [i.pedido, Number(ped.id_cliente) || 0, ped.observacao || "", ped.telefone || ""]);
    esperando = rows.map(r => Object.assign(N.lerPedido(r), { _row: r }));
  } catch (e) { log("vai junto", e.message); }
  const p = N.parceiroJunto(i, esperando);
  if (p) {
    if (!await pergunta("🔗 Vai junto do pedido " + p.pedido,
      `O pedido ${i.pedido} é do mesmo cliente do pedido ${p.pedido} (${p.nome} · ${p.endereco}${p.bairro ? " - " + p.bairro : ""}), que ainda está na loja. Os dois vão juntos: registre o ${p.pedido} também.`,
      "Registrar " + p.pedido + " e levar junto", "Não, é outra entrega")) return false;
    await atribui(Number(p.pedido), Object.assign(p._row, { semJunto: true }));
    const parceiro = item(Number(p.pedido)) || p;
    await ligaJunto(i, parceiro, false); return true;
  }
  // Não achou sozinho (ex.: consumidor final sem celular): o motoboy pode escolher de qual pedido da rota ele vai junto
  // 17/12: só oferece pedidos do mesmo nome/celular (ou todos, se a observação diz JUNTO); antes listava a rota inteira e juntava clientes diferentes
  const outros = N.opcoesJunto(i, MINHAS.filter(x => x.status === "rota" && x.pedido !== i.pedido));
  if (!outros.length || !(ped.foraDaLista || i.retirada)) return false;
  return await new Promise(res => janela(`<h2>📦 Pedido ${i.pedido} é de retirada</h2><div class="mini">${esc(i.nome)}${i.total ? " · " + N.brl(i.total) : ""}</div>
    ${N.vaiJuntoNaObs(i.obs) ? `<p class="aviso" style="text-align:left">A observação diz que vai <b>JUNTO</b> com outro pedido.</p>` : ""}
    <p>Ele vai junto de algum pedido da sua rota? Escolha qual, ou toque em "Outro endereço".</p>
    <div class="opcoes">${outros.map(x => `<button class="bt sec" data-jt="${x.pedido}" style="text-align:left">🔗 ${x.pedido} · ${esc(x.nome)}<br><span class="mini">${esc(x.endereco)}</span></button>`).join("")}</div>
    <div class="linha-bt"><button class="bt sec" id="jNao">Outro endereço</button></div>`, c => {
    c.querySelector("#jNao").onclick = () => { aoFecharJanela = null; fechaJanela(); res(false); };
    c.querySelectorAll("[data-jt]").forEach(b => b.onclick = async () => {
      aoFecharJanela = null; fechaJanela();
      const x = item(Number(b.dataset.jt));
      // nome diferente: confirma antes de juntar (cliente errado recebe o pacote do outro)
      if (x && !N.mesmoNome(i, x) && !await pergunta("⚠️ Clientes diferentes?",
        `O pedido ${i.pedido} é de ${i.nome} e o ${x.pedido} é de ${x.nome}. Só junte se for a MESMA pessoa e o MESMO endereço.`,
        "É a mesma pessoa, juntar", "Não, outro endereço")) { res(false); return; }
      await ligaJunto(i, x, false); res(true);
    });
  }, () => res(false)));
}
async function ligaJunto(i, p, quieto) {
  if (!p) return;
  // o evento vem antes do endereço: o banco só manda o aviso "saiu" de uma retirada quando ela ganha endereço e NÃO vai junto (1 aviso só)
  await grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'vai_junto',$2,$3::jsonb)", [EU, i.pedido, JSON.stringify({ com: Number(p.pedido) })]);
  await grava("update entregas.entrega set endereco_entrega = $2, bairro_entrega = $3, atualizado_em = now() where pedido = $1 and status <> 'cancelada'", [i.pedido, p.endereco, p.bairro || null]);
  Object.assign(i, { endereco: p.endereco, bairro: p.bairro || "", retirada: false, endInformado: true, juntoDe: Number(p.pedido), lat: p.lat != null ? p.lat : null, lng: p.lng != null ? p.lng : null, fonteLocal: p.fonteLocal });
  SEPARADOS.delete(Number(i.pedido)); SEPARADOS.delete(Number(p.pedido)); localStorage.setItem("ent_separados", JSON.stringify([...SEPARADOS].slice(-200)));
  if (!quieto) toast("🔗 Pedido " + i.pedido + " vai junto do " + p.pedido, 3500);
}

function pedirEndereco(i, motivo, comFrete) {
  return new Promise(res => janela(`<h2>📍 Endereço da entrega</h2><div class="mini">${esc(i.nome)} · pedido ${i.pedido}</div>
    ${motivo ? `<p class="aviso" style="text-align:left">${esc(motivo)} Confirme ou corrija o endereço onde vai entregar.</p>` : ""}
    <label>Endereço (rua, número, complemento)</label><input id="jEnd" style="font-size:17px" value="${esc(i.endereco || "")}">
    <label>Bairro</label><input id="jBai" style="font-size:17px" value="${esc(i.bairro || "")}">
    ${comFrete ? `<label>Valor do frete (R$) <span class="mini">combinado com o cliente; 0 se for grátis</span></label><input id="jFrete" type="text" inputmode="decimal" style="font-size:17px" placeholder="ex.: 5,00">` : ""}
    ${i.referencia ? `<div class="mini" style="margin-top:6px">Obs.: ${esc(i.referencia)}</div>` : ""}
    <div class="linha-bt"><button class="bt sec" id="jNao">Depois</button><button class="bt pri" id="jSim">Salvar endereço</button></div>`, c => {
    c.querySelector("#jNao").onclick = () => { fechaJanela(); res(false); };
    c.querySelector("#jSim").onclick = async () => {
      const end = c.querySelector("#jEnd").value.trim(), bai = c.querySelector("#jBai").value.trim();
      if (!end) return toast("Digite o endereço");
      const fEl = c.querySelector("#jFrete"), fTxt = fEl ? fEl.value.trim() : "";
      const frete = fTxt ? Number(fTxt.replace(/[^\d,]/g, "").replace(",", ".")) : NaN;
      if (fEl && !(frete >= 0 && frete <= 500)) return toast("Informe o valor do frete (0 se for grátis)");
      aoFecharJanela = null; fechaJanela();
      if (fEl) {
        const base = Number(i.total || 0) - Number(i.freteExtra || 0);
        await grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'frete_informado',$2,$3::jsonb)", [EU, i.pedido, JSON.stringify({ frete })]);
        Object.assign(i, { freteExtra: frete, total: Math.round((base + frete) * 100) / 100 });
      }
      await grava("update entregas.entrega set endereco_entrega = $2, bairro_entrega = $3, atualizado_em = now() where pedido = $1 and status <> 'cancelada'", [i.pedido, end, bai || null]);
      Object.assign(i, { endereco: end, bairro: bai, retirada: false, endInformado: true, lat: null, lng: null });
      grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'endereco_informado',$2,$3::jsonb)", [EU, i.pedido, JSON.stringify({ endereco: end, bairro: bai })]);
      geocodificaFaltando([i]);
      desenhaMotoboy(); toast("📍 Endereço salvo"); res(true);
    };
  }, () => res(false)));
}

/* ----- entregue / problema ----- */
function dialogEntregue(i0) {
  // Vários pedidos do mesmo cliente: a tela mostra o total somado e o troco somado; finalizaGrupo divide por pedido
  const ms = membros(i0), cob0 = N.aCobrar(ms), pagos = ms.filter(x => !cob0.includes(x));
  const i = Object.assign({}, i0, ms.length > 1 ? { total: totalGrupo(i0), pag: pagGrupo(i0), pedido: ms.map(x => x.pedido).join(" + "),
    troco_levado: ms.reduce((a, x) => a + Number(x.troco_levado || 0), 0) || i0.troco_levado } : {});
  let forma = { pix: "pix", cartao: "cartao", boleto: "boleto", dinheiro: "dinheiro", pago: "pago" }[i.pag] || "";
  // Baixa longe do cliente (análise 12/12: 13 entregas finalizadas a mais de 1 km do pino): o motoboy diz o porquê
  const pAqui = POS && POS.precisao <= 150 ? POS : null;
  // Só pergunta quando o local era confirmado: com pino aproximado (bairro/rua/geocode) a distância é erro do mapa, não do motoboy
  // (análise 16/12: 8 baixas do Arleudo em 2 dias, todas "o mapa estava errado", com pino aproximado)
  // Na loja (baixa atrasada) continua perguntando, para o mapa não aprender o ponto da loja.
  const dl0 = pAqui && i0.lat != null && i0.fonteLocal !== "entrega" ? Math.round(N.distM(i0, pAqui)) : null;
  const naLoja = pAqui && N.distM(pAqui, N.LOJA) < 300;
  const longe = N.baixaLonge(dl0) && (N.localConfirmado(i0.fonteLocal) || naLoja) ? dl0 : 0;
  const longeAprox = N.baixaLonge(dl0) && !longe ? "aprox" : undefined;
  janela(`<h2>Entrega finalizada — ${esc(i.nome)}</h2>
    <div class="mini">Pedido${ms.length > 1 ? "s" : ""} ${i.pedido} · ${pagos.length ? "a cobrar" : "total"} ${N.brl(i.total)} · combinado: <b>${esc(N.PAG_ROTULO[i.pag] || "não informado")}</b></div>
    ${pagos.filter(N.jaPago).length ? `<div class="mini">✅ Já pago: ${pagos.filter(N.jaPago).map(x => x.pedido + " (" + N.brl(x.total) + ")").join(", ")}: não cobrar.</div>` : ""}
    ${pagos.filter(x => x.pag === "boleto").length ? `<div class="mini">🧾 Boleto à parte: entregar o boleto do ${pagos.filter(x => x.pag === "boleto").map(x => x.pedido + " (" + N.brl(x.total) + ")").join(", ")}.</div>` : ""}
    <label>Como o cliente pagou?</label>
    <div class="opcoes">${["dinheiro", "cartao", "pix", "boleto", "pago", "outro"].map(f => `<button class="bt sec ${f === forma ? "marcado" : ""}" data-f="${f}">${esc({ dinheiro: "💵 Dinheiro", cartao: "💳 Cartão", pix: "PIX", boleto: "🧾 Boleto entregue", pago: "Já estava pago", outro: "Outro / não pagou" }[f])}</button>`).join("")}</div>
    <div id="jValores"></div>
    ${longe ? `<div class="aviso" style="margin-top:8px">📍 Você está a <b>${(longe / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km</b> do endereço no mapa. O que aconteceu?</div>
    <div class="opcoes">${[["pino", "Entreguei aqui (o mapa estava errado)"], ["depois", "Já tinha entregue, dando baixa agora"]].map(([k, t]) => `<button class="bt sec" data-lg="${k}">${t}</button>`).join("")}</div>` : ""}
    <label>Observação (opcional)</label><input id="jObs" style="font-size:16px" placeholder="ex.: deixei na portaria">
    <div class="linha-bt"><button class="bt sec" id="jNao">Voltar</button><button class="bt pri" id="jSim">✔ Entrega finalizada</button></div>`, c => {
    let motivoLonge = "";
    c.querySelectorAll("[data-lg]").forEach(b => b.onclick = () => { motivoLonge = b.dataset.lg; c.querySelectorAll("[data-lg]").forEach(x => x.classList.toggle("marcado", x === b)); });
    const vals = c.querySelector("#jValores");
    const desenha = () => {
      c.querySelectorAll("[data-f]").forEach(b => b.classList.toggle("marcado", b.dataset.f === forma));
      const recIni = Math.max(i.total || 0, i.trocoPara || 0, (i.total || 0) + Number(i.troco_levado || 0));
      vals.innerHTML = forma === "dinheiro" ? `<label>Valor recebido do cliente (R$)</label><input id="jRec" type="number" step="0.01" inputmode="decimal" value="${recIni ? recIni.toFixed(2) : ""}">
          <label>Troco devolvido (R$)</label><input id="jTroco" type="number" step="0.01" inputmode="decimal" value="${Math.max(0, recIni - (i.total || 0)).toFixed(2)}"><p class="aviso" id="jFalta"></p>
          ${Number(i.troco_levado) ? `<p class="mini">Você levou ${N.brl(i.troco_levado)} de troco da loja. Na volta, preste contas de ${N.brl(i.total + Number(i.troco_levado))}.</p>` : ""}`
        : (forma === "cartao" || forma === "pix") ? `<label>Valor (R$)</label><input id="jRec" type="number" step="0.01" inputmode="decimal" value="${i.total ? i.total.toFixed(2) : ""}">` : "";
      const rec = c.querySelector("#jRec"), tr = c.querySelector("#jTroco");
      if (rec && tr) rec.oninput = () => {
        const v = Number(rec.value || 0), t = Math.max(0, v - i.total); tr.value = i.total ? t.toFixed(2) : "0";
        c.querySelector("#jFalta").textContent = i.total && v + 0.009 < i.total ? "⚠️ Faltam " + N.brl(i.total - v) + " para o total do pedido." : "";
      };
    };
    c.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { forma = b.dataset.f; desenha(); });
    desenha();
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jSim").onclick = async () => {
      if (!forma) return toast("Escolha como o cliente pagou.");
      if (longe && !motivoLonge) return toast("Diga por que está longe do endereço do cliente.");
      const rec = c.querySelector("#jRec"), tr = c.querySelector("#jTroco");
      const valor = rec ? Number(rec.value || 0) : null, troco = tr ? Number(tr.value || 0) : null;
      const obs = c.querySelector("#jObs").value.trim();
      fechaJanela();
      await finalizaGrupo(i0, "entregue", { forma, valor, troco, obs, longe: motivoLonge || longeAprox });
    };
  });
}
async function finalizaGrupo(i, status, o) {
  const ms = membros(lider(i));
  // Finalizando no mesmo ponto da entrega anterior (outro cliente, menos de 3 min, até 40 m): confirma antes (análise 13/12:
  // a CLARA foi finalizada na porta da Delícia em Chocolate, 7,9 km da casa dela, e o mapa não aprende nada assim)
  if (status === "entregue") {
    const p = POS && POS.precisao <= 150 ? POS : null, junto = ms.map(x => x.pedido);
    if (p && ULT_FIN && !junto.includes(ULT_FIN.pedido) && Date.now() - ULT_FIN.em < 3 * 60000 && N.distM(ULT_FIN, p) < 40) {
      const ant = item(ULT_FIN.pedido);
      if (!await pergunta("Mesmo lugar da entrega anterior", `Você ainda está onde entregou ${ant ? ant.nome : "o pedido " + ULT_FIN.pedido}. Já está na porta de ${i.nome}?`, "Sim, estou aqui", "Ainda não")) {
        toast("Finalize quando chegar na casa do cliente: assim o mapa aprende o local certo.", 5000); return;
      }
      o = Object.assign({}, o, { mesmoPonto: true });
    }
  }
  if (ms.length < 2) await finaliza(i, status, o);
  else {
    // O que já estava pago no PIX (ou é boleto à parte) fica com a própria forma e o próprio valor; o pagamento recebido se divide entre os outros
    const cob = status === "entregue" ? N.aCobrar(ms) : ms, pagos = ms.filter(x => !cob.includes(x));
    const partes = status === "entregue" ? N.dividirPagamento(cob, o.valor, o.troco) : ms.map(() => ({ valor: o.valor, troco: o.troco }));
    const junto = ms.map(x => x.pedido);
    for (let k = 0; k < cob.length; k++) await finaliza(cob[k], status, Object.assign({}, o, partes[k], { junto }));
    for (const x of pagos) await finaliza(x, status, Object.assign({}, o, { forma: x.pag, valor: x.total, troco: 0, junto }));
  }
  if (status !== "nao_entregue" || o.motivo !== "Voltar depois") ofereceProxima();
}
// Navegação só pelo "Ir" (Wellington 13/12): o Maps vai a um cliente por vez; ao finalizar, o app oferece a próxima da rota.
async function ofereceProxima() {
  if (document.hidden) return;
  const n = naRota()[0];
  if (!n) { setTimeout(() => toast("🏁 Rota concluída. Volte para a loja.", 5000), 1500); return; }
  await new Promise(r => setTimeout(r, 1200));
  if (!$("janela").classList.contains("oculto")) return;
  if (await pergunta("Próxima entrega", `${n.nome}${n.endereco ? " · " + n.endereco : ""}${n.bairro ? " · " + n.bairro : ""}`, "▶ Ir para a próxima", "Agora não")) irPara(n);
}
// Última finalização (para não aprender o mesmo ponto para dois clientes diferentes) e finalizações recentes (contra gravação em dobro)
let ULT_FIN = null;
const FIN_RECENTE = JSON.parse(localStorage.getItem("ent_fin_recente") || "{}");
async function finaliza(i, status, o) {
  // "Entregue" gravado duas vezes (33 de 112 em 07–08/12; no 15060 a 2ª trocou PIX por "já pago"): a 2ª vez em 15 min é ignorada
  const rec = FIN_RECENTE[i.pedido];
  if (rec && rec.status === status && Date.now() - rec.em < 15 * 60000) { log("finaliza repetido ignorado", i.pedido); return; }
  FIN_RECENTE[i.pedido] = { status, em: Date.now() };
  Object.keys(FIN_RECENTE).forEach(k => { if (Date.now() - FIN_RECENTE[k].em > 3600e3) delete FIN_RECENTE[k]; });
  localStorage.setItem("ent_fin_recente", JSON.stringify(FIN_RECENTE));
  const p = POS && POS.precisao <= 150 ? POS : null;
  const fonteAntes = i.fonteLocal || (i.lat == null ? "sem_local" : null);
  const distAntes = p && i.lat != null && i.fonteLocal !== "entrega" ? Math.round(N.distM(i, p)) : null;
  await grava(`update entregas.entrega set status = $3, finalizado_em = $4::timestamptz, forma_pag = $5, valor_recebido = $6, troco = $7, motivo = $8, obs = $9,
      lat = $10, lng = $11, precisao = $12, troco_levado = coalesce(troco_levado, $13), atualizado_em = now() where pedido = $1 and motoboy = $2 and status <> 'cancelada'
      and not (status = $3 and finalizado_em > now() - interval '15 minutes')`,
    [i.pedido, EU, status, new Date().toISOString(), o.forma || null, o.valor, o.troco, o.motivo || null, o.obs || null, p && p.lat, p && p.lng, p && p.precisao, Number(i.troco_levado) || null]);
  // Só guarda o GPS como a casa do cliente quando dá para confiar (análise 07–08/12: finalizar longe ensinava o ponto errado)
  const junto = o.junto || [i.pedido];
  const outroAqui = !!(p && ULT_FIN && !junto.includes(ULT_FIN.pedido) && Date.now() - ULT_FIN.em < 3 * 60000 && N.distM(ULT_FIN, p) < 40);
  const ctx = { chegada: !!i.chegadaPerguntada, paradoSeg: N.tempoParado(POS_HIST), distAntes, fonteAntes, outroAqui };
  // "Entreguei aqui, o mapa estava errado" com GPS bom: o ponto certo do cliente é onde ele está
  const aprende = status === "entregue" && (N.deveAprender(p, ctx) || (o.longe === "pino" && !!p && p.precisao <= 50 && !outroAqui));
  if (aprende) aprendeLocal(i, p, "gps_entrega");
  // Não deu para conferir? Guarda assim mesmo como "gps_baixa" (Wellington 13/12: todo cliente entregue fica guardado),
  // sem apagar local já confirmado. Dois clientes no mesmo ponto: não guarda (um deles não é ali).
  // (vizinho no mesmo prédio confirmado pelo motoboy também fica guardado, mas sem conferir)
  else if (status === "entregue" && p && p.precisao <= 80 && (!outroAqui || o.mesmoPonto)) aprendeLocal(i, p, "gps_baixa");
  if (status === "entregue" && p) ULT_FIN = { pedido: i.pedido, lat: p.lat, lng: p.lng, em: Date.now() };
  grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,$2,$3,$4::jsonb)", [EU, status === "entregue" ? "entrega_finalizada" : "nao_entregue", i.pedido,
    JSON.stringify({ forma: o.forma || null, valor: o.valor, junto: o.junto || undefined, chegada: !!i.chegadaPerguntada,
      // conferência do endereço: distância entre onde o sistema achava que era o cliente e onde o motoboy entregou
      dist_m: status === "entregue" ? distAntes : null, fonte_antes: fonteAntes,
      aprendeu: status === "entregue" ? aprende : undefined, longe: o.longe || undefined, parado_s: status === "entregue" ? ctx.paradoSeg : undefined, outro_aqui: outroAqui || undefined, mesmo_ponto_ok: o.mesmoPonto || undefined,
      gps: status === "entregue" && p ? { lat: p.lat, lng: p.lng, precisao: Math.round(p.precisao || 0) } : null })]);
  if (status === "entregue" && (!p || p.precisao > 80)) setTimeout(() => toast("GPS fraco: o local do cliente não foi guardado. Toque em ✋ Ajustar local no mapa.", 6000), 3200);
  Object.assign(i, { status, forma_pag: o.forma, valor_recebido: o.valor, troco: o.troco, motivo: o.motivo, finalizado_em: new Date().toISOString() });
  if (status === "entregue" && p) { i.e_lat = p.lat; i.e_lng = p.lng; }
  localStorage.setItem("ent_cache", JSON.stringify(MINHAS));
  desenhaMotoboy();
  if (BOLHA.ativa) atualizaBolha();
  toast(status === "entregue" ? "✔ Entrega registrada" : "Registrado: " + o.motivo);
}
async function aprendeLocal(i, p, fonte) {
  const end = [i.endereco, i.bairro].filter(Boolean).join(" - ");
  const fraco = !N.localConfirmado(fonte);
  for (const k of N.chavesLocal(i)) {
    if (fraco && LOCAIS[k] && N.localConfirmado(LOCAIS[k].fonte)) continue;  // GPS não conferido nunca apaga local confirmado
    LOCAIS[k] = { lat: p.lat, lng: p.lng, fonte };
    await grava(`insert into entregas.local_cliente(chave, lat, lng, fonte, endereco) values ($1,$2,$3,$4,$5)
      on conflict (chave) do update set lat = excluded.lat, lng = excluded.lng, fonte = excluded.fonte, endereco = excluded.endereco,
      vezes = entregas.local_cliente.vezes + 1, atualizado_em = now()
      where $4 not in ('gps_baixa') or entregas.local_cliente.fonte not in ('gps_entrega','manual')`, [k, p.lat, p.lng, fonte, end]);
  }
}
async function clienteAqui(i) {
  if (!POS) return toast("Sem GPS agora. Ligue a localização.");
  if (POS.precisao > 60) return toast("GPS impreciso (" + Math.round(POS.precisao) + " m). Espere um pouco ao ar livre.");
  if (!await pergunta("Marcar local", "Você está na porta de " + i.nome + "? O mapa vai lembrar este ponto nas próximas entregas.", "Estou aqui")) return;
  await aprendeLocal(i, POS, "manual");
  i.lat = POS.lat; i.lng = POS.lng; i.fonteLocal = "manual"; desenhaMotoboy();
  toast("📍 Local do cliente guardado");
}

// O entregador arrasta o pino (ou toca no mapa) até a porta do cliente e salva: vale mais que o GPS e o endereço.
function ajustaNoMapa(i) {
  const ini = i.lat != null ? { lat: i.lat, lng: i.lng } : (POS || N.LOJA);
  janela(`<h2>Ajustar local de ${esc(i.nome || "cliente")}</h2>
    <p class="mini">Arraste o pino vermelho (ou toque no mapa) até a porta do cliente. O mapa vai lembrar este ponto nas próximas entregas.</p>
    <div id="mapaAjuste" style="height:55vh;border-radius:10px"></div>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button>${POS ? '<button class="bt sec" id="jGps">Onde estou</button>' : ""}<button class="bt pri" id="jSim">Salvar aqui</button></div>`, c => {
    const m = novoMapa("mapaAjuste");
    m.setView([ini.lat, ini.lng], 18);
    const pino = L.marker([ini.lat, ini.lng], { draggable: true, icon: iconeEntrega("#d32f2f", "📍") }).addTo(m);
    if (POS) L.circleMarker([POS.lat, POS.lng], { radius: 7, color: "#1565c0", fillOpacity: 0.8 }).addTo(m).bindTooltip("Você");
    m.on("click", e => pino.setLatLng(e.latlng));
    setTimeout(() => m.invalidateSize(), 60);
    c.querySelector("#jNao").onclick = fechaJanela;
    const g = c.querySelector("#jGps"); if (g) g.onclick = () => { pino.setLatLng([POS.lat, POS.lng]); m.setView([POS.lat, POS.lng], 18); };
    c.querySelector("#jSim").onclick = async () => {
      const ll = pino.getLatLng(), p = { lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6) };
      fechaJanela();
      await aprendeLocal(i, p, "manual");
      i.lat = p.lat; i.lng = p.lng; i.fonteLocal = "manual";
      if (i.e_lat != null) { i.e_lat = p.lat; i.e_lng = p.lng; }
      localStorage.setItem("ent_cache", JSON.stringify(MINHAS));
      desenhaMotoboy(); toast("📍 Local do cliente ajustado");
    };
  });
}

/* ----- achar endereço no mapa (grátis: Photon/OpenStreetMap, e Nominatim se o Photon falhar) ----- */
// Análise 07–08/12: o app tentava cada endereço uma vez só e desistia; no dia 08 quase nada foi localizado.
// Agora tenta de novo (5, 15, 30 min...), confere o bairro e registra o resultado em entregas.geo_tentativa.
const GEO_TENTADO = (() => { const v = JSON.parse(localStorage.getItem("ent_geo_tentado2") || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; })();
const textoBusca = N.textoBusca;
const buscarJson = async u => { const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(u, { signal: ctl.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); } finally { clearTimeout(t); } };
const nominatim = q => buscarJson("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=5&countrycodes=br&viewbox=-36.05,-7.05,-35.75,-7.40&bounded=1&q=" + encodeURIComponent(q));
async function geocodifica(i) { return N.geocodificar2(buscarJson, i, { centro: centroDe(i), nominatim }); }
let geoRodando = false;
async function geocodificaFaltando(itens) {
  if (geoRodando) return; geoRodando = true;
  try {
    for (const i of itens) {
      if (i.lat != null && i.fonteLocal !== "bairro") continue;
      const q = textoBusca(i); if (!q) continue;
      const t = GEO_TENTADO[q] || { n: 0, em: 0 };
      if (t.ok || Date.now() - t.em < [0, 5, 15, 30, 60, 120][Math.min(t.n, 5)] * 60000) continue;
      t.n++; t.em = Date.now(); GEO_TENTADO[q] = t;
      const ks = Object.keys(GEO_TENTADO); if (ks.length > 400) ks.slice(0, ks.length - 400).forEach(k => delete GEO_TENTADO[k]);
      localStorage.setItem("ent_geo_tentado2", JSON.stringify(GEO_TENTADO));
      let g = null, erro = null;
      try { g = await geocodifica(i); } catch (e) { erro = e.message || String(e); }
      grava(`insert into entregas.geo_tentativa(chave, texto, tentativas, resultado, conf, lat, lng, quem) values ($1,$2,1,$3,$4,$5,$6,$7)
        on conflict (chave) do update set tentativas = geo_tentativa.tentativas + 1, resultado = excluded.resultado, conf = excluded.conf, lat = excluded.lat, lng = excluded.lng, quem = excluded.quem, em = now()`,
        [N.chaveEndereco(i.endereco, i.bairro) || "q:" + q, q, g ? "achou" : erro ? "erro: " + erro.slice(0, 80) : "nao_achou", g ? g.conf : null, g ? g.lat : null, g ? g.lng : null, EU || "loja"]).catch(() => {});
      if (g && g.conf === "rua") {
        t.ok = 1; localStorage.setItem("ent_geo_tentado2", JSON.stringify(GEO_TENTADO));
        i.lat = g.lat; i.lng = g.lng; i.fonteLocal = "geocode";
        const k = N.chavesLocal(i).find(k => k.startsWith("end:"));
        if (k) { LOCAIS[k] = { lat: g.lat, lng: g.lng, fonte: "geocode", endereco: q };
          await grava("insert into entregas.local_cliente(chave, lat, lng, fonte, endereco) values ($1,$2,$3,'geocode',$4) on conflict (chave) do nothing", [k, g.lat, g.lng, q]); }
      } else if (g && i.lat == null) { i.lat = g.lat; i.lng = g.lng; i.fonteLocal = "bairro"; }
      await new Promise(r => setTimeout(r, 1200));
    }
    if (EU) desenhaMotoboy();
  } finally { geoRodando = false; }
}

/* ----- GPS e envio da posição para a loja ----- */
let ultimoEnvio = 0, ultimoEnviado = null;
const POS_HIST = []; // últimas posições boas (para saber se está parado no cliente)
async function ligaGPS() {
  const BG = plugin("BackgroundGeolocation");
  const aoMudar = (lat, lng, precisao, velocidade) => {
    POS = { lat, lng, precisao: precisao || 999, velocidade: velocidade || 0, em: Date.now() };
    if (POS.precisao <= 60) { POS_HIST.push({ lat, lng, em: POS.em }); if (POS_HIST.length > 40) POS_HIST.shift(); }
    $("gpsInfo").textContent = "GPS ligado · ±" + Math.round(POS.precisao) + " m";
    enviaPosicao(false);
    avisaVelocidade();
    verificaChegada();
    if (N.distM(POS, N.LOJA) < 200) lembraPrestacao(MINHAS.filter(i => i.status === "rota").length, N.resumoPrestacao(MINHAS), true);
  };
  if (BG) {
    try {
      const LN = plugin("LocalNotifications");
      if (LN) { await LN.requestPermissions().catch(() => {}); ligaAcoesChegada(LN); }
      await BG.addWatcher({ backgroundMessage: "Enviando sua localização para a loja durante as entregas.", backgroundTitle: "Mix Entregas ligado",
        requestPermissions: true, stale: false, distanceFilter: 15 }, (loc, err) => {
        if (err) {
          $("gpsInfo").textContent = "GPS sem permissão";
          if (err.code === "NOT_AUTHORIZED") pergunta("Localização", "O app precisa da localização para a loja ver a rota. Abrir as configurações?", "Abrir").then(ok => ok && BG.openSettings());
          return;
        }
        aoMudar(loc.latitude, loc.longitude, loc.accuracy, loc.speed);
      });
    } catch (e) { $("gpsInfo").textContent = "GPS com erro: " + e.message; }
  } else if (navigator.geolocation) {
    navigator.geolocation.watchPosition(p => aoMudar(p.coords.latitude, p.coords.longitude, p.coords.accuracy, p.coords.speed),
      e => $("gpsInfo").textContent = "GPS: " + e.message, { enableHighAccuracy: true, maximumAge: 10000 });
  }
  setInterval(() => enviaPosicao(true), 60000);
  garanteEnergia(false);
}
// Não deixar o Android pôr o app para dormir: CPU acordada durante o expediente e app sem restrição de bateria.
async function garanteEnergia(mostrar) {
  const E = plugin("Energia");
  if (!E) { if (mostrar) toast("Disponível só no app do celular"); return; }
  try {
    await E.manterAcordado({ ligar: true });
    const st = await E.status();
    const jaPerguntou = Number(localStorage.getItem("ent_energia_perg") || 0);
    if (!st.semRestricao && (mostrar || Date.now() - jaPerguntou > 6 * 3600000)) {
      localStorage.setItem("ent_energia_perg", Date.now());
      if (await pergunta("GPS sempre ligado", "Para o app não parar de mandar a localização com a tela apagada, permita que ele rode sem restrição de bateria. Na próxima tela, toque em Permitir.", "Continuar", "Agora não")) await E.pedirSemRestricao();
    } else if (mostrar) toast(st.semRestricao ? "✅ App já está sem restrição de bateria" : "App com restrição de bateria");
  } catch (e) { log("energia", e.message); }
}
// Chegou no endereço: o GPS pergunta "Entrega finalizada?" (uma vez por entrega). Com o app fechado, vem um aviso no celular.
const PERGUNTADO = new Set(JSON.parse(localStorage.getItem("ent_chegada") || "[]"));
let chegadaPendente = null;
// Aviso de velocidade (Wellington 13/12): 2 leituras seguidas de GPS a 60 km/h ou mais = vibra e avisa, mesmo com o Maps na frente.
// Depois espera 2 min (ou ele baixar de 50 km/h) para avisar de novo. Radar e limite da rua: o Google Maps do "Ir" já avisa.
const VEL_AVISO = 60;
let velAcima = 0, velAvisoEm = 0, velArmado = true;
function avisaVelocidade() {
  if (!EU || !POS || POS.precisao > 30) return;
  const k = Math.round(Number(POS.velocidade || 0) * 3.6);
  if (k < 50) { velAcima = 0; velArmado = true; return; }
  if (k < VEL_AVISO) { velAcima = 0; return; }
  if (++velAcima < 2) return;
  if (!velArmado && Date.now() - velAvisoEm < 2 * 60000) return;
  velArmado = false; velAvisoEm = Date.now();
  if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 400]);
  const LN = plugin("LocalNotifications");
  if (LN) LN.schedule({ notifications: [{ id: 777300, title: "⚠️ " + k + " km/h: diminua a velocidade", body: "O limite na cidade é " + VEL_AVISO + " km/h. Atenção aos radares." }] }).catch(() => {});
  if (!document.hidden) toast("⚠️ " + k + " km/h: diminua! Limite " + VEL_AVISO + " km/h.", 5000);
}
function verificaChegada() {
  if (!POS || POS.precisao > 120 || !$("janela").classList.contains("oculto") && !document.hidden) return;
  const i = naRota().find(x => x.lat != null && !PERGUNTADO.has(x.pedido) && N.chegou(POS, x));
  if (!i) return;
  PERGUNTADO.add(i.pedido); localStorage.setItem("ent_chegada", JSON.stringify([...PERGUNTADO].slice(-200)));
  i.chegadaPerguntada = true;
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  const LN = plugin("LocalNotifications");
  if (document.hidden) {
    chegadaPendente = i;
    if (LN) LN.schedule({ notifications: [{ id: i.pedido % 2000000000, title: "Chegou em " + i.nome + "?", body: "Pedido " + i.pedido + ": toque em Entregue, Fechado ou Voltar depois",
      actionTypeId: "chegada", extra: { pedido: i.pedido } }] }).catch(() => {});
    return;
  }
  perguntaChegada(i);
}
function perguntaChegada(i) {
  chegadaPendente = null;
  if (i.status !== "rota") return;
  opcoesChegada(i, true);
}
// ---- Botão flutuante por cima do Google Maps (Wellington 07/12) ----
// O motoboy finaliza sem sair do mapa: "✅ Entregue ▶ Próxima" grava a entrega com a forma de pagamento combinada e já abre o
// Maps no próximo cliente. "⋯" abre o app nas opções (cliente fechado com foto, recusou, voltar depois...).
const BOLHA = { ativa: false, pedido: 0 };
async function mostraBolha(i) {
  const B = plugin("Bolha"); if (!B || !i) return null;
  let pode = false; try { pode = (await B.pode()).ok; } catch (e) { return null; }
  const resto = naRota().length;
  const pg = pagGrupo(i), pag = N.PAG_ROTULO[pg] || "Pagamento?";
  const titulo = (i.nome || "Pedido " + i.pedido) + (i.junto && i.junto.length ? " (" + (i.junto.length + 1) + " pedidos)" : "");
  const texto = `Pedido ${[i.pedido].concat(i.junto || []).join(" + ")} · ${pag}${pg === "dinheiro" || pg === "cartao" ? " · cobrar " + N.brl(totalGrupo(i)) : ""}${i.troco ? " · " + i.troco : ""}\n${resto} entrega${resto === 1 ? "" : "s"} na rota`;
  if (!pode) {
    // 1.0.73: em muitos celulares o Android bloqueia "sobrepor a outros apps" para app instalado fora da Play Store
    // ("Acesso negado ao app / permissão restrita"). Sem a permissão, o mesmo botão vai numa notificação fixa:
    // ele puxa a barra de cima por cima do Maps e toca "✅ Entregue ▶ Próxima". Pede a sobreposição só uma vez.
    if (!localStorage.getItem("ent_bolha_nao")) {
      localStorage.setItem("ent_bolha_nao", "1");
      if (await pergunta("Botão por cima do mapa", "Para finalizar a entrega sem sair do Google Maps, permita que o Mix Entregas apareça sobre outros apps. Se o Android mostrar \"Acesso negado\", toque em Fechar: o botão fica na barra de notificações (puxe a barra de cima).", "Permitir", "Usar notificação")) {
        await B.pedirPermissao().catch(() => {}); return "permissao";
      }
    }
    if (!await notificaBolha(i, titulo, texto)) return null;
    BOLHA.ativa = true; BOLHA.pedido = i.pedido; BOLHA.notif = true;
    return "ok";
  }
  await B.mostrar({ pedido: i.pedido, titulo, texto }).catch(() => {});
  BOLHA.ativa = true; BOLHA.pedido = i.pedido; BOLHA.notif = false;
  return "ok";
}
// Botão "Entregue ▶ Próxima" numa notificação fixa (não precisa de permissão restrita)
async function notificaBolha(i, titulo, texto) {
  const LN = plugin("LocalNotifications"); if (!LN) return false;
  try {
    ligaAcoesChegada(LN);
    await LN.cancel({ notifications: [{ id: 777100 }] }).catch(() => {});
    await LN.schedule({ notifications: [{ id: 777100, title: "🛵 " + titulo, body: texto.replace("\n", " · "), largeBody: texto, ongoing: true, autoCancel: false,
      actionTypeId: "rota", extra: { pedido: i.pedido } }] });
    return true;
  } catch (e) { log("notificaBolha", e.message); return false; }
}
function escondeBolha() {
  const B = plugin("Bolha"); if (B) B.esconder().catch(() => {});
  const LN = plugin("LocalNotifications"); if (LN) LN.cancel({ notifications: [{ id: 777100 }] }).catch(() => {});
  BOLHA.ativa = false;
}
function atualizaBolha() {
  const B = plugin("Bolha"); if (!B) return;
  const n = naRota()[0];
  if (n) mostraBolha(n); else escondeBolha();
}
// Entrega com um toque: usa a forma combinada no pedido. Sem forma no pedido, abre a tela normal para escolher.
async function entregaRapida(i) {
  const f = { pix: "pix", cartao: "cartao", boleto: "boleto", dinheiro: "dinheiro", pago: "pago" }[pagGrupo(i)];
  if (!f) { toast("Escolha como o cliente pagou", 4000); dialogEntregue(i); return false; }
  let valor = null, troco = null;
  const T = totalGrupo(i), TL = membros(i).reduce((a, x) => a + Number(x.troco_levado || 0), 0);
  if (f === "dinheiro") { valor = Math.max(T, i.trocoPara || 0, T + TL); troco = Math.max(0, Math.round((valor - T) * 100) / 100); }
  await finalizaGrupo(i, "entregue", { forma: f, valor, troco, obs: "finalizado pelo botão sobre o mapa" });
  return true;
}
function seguirProxima() {
  const n = naRota()[0];
  if (n) { toast("▶ Próxima: " + (n.nome || "pedido " + n.pedido), 2500); setTimeout(() => irPara(n), 700); }
  else { escondeBolha(); toast("🎉 Rota concluída! Pode voltar para a loja.", 6000); }
}
async function acaoNoMapa(acao, pedido) {
  fechaJanela(); chegadaPendente = null;
  const i = lider(MINHAS.find(x => x.pedido === Number(pedido)));
  if (!i || i.status !== "rota") return seguirProxima();
  PERGUNTADO.add(i.pedido);
  if (acao === "entregue") { if (await entregaRapida(i)) seguirProxima(); }
  else if (acao === "fechado") ocorrencia(i, "fechado");
  else if (acao === "depois") ocorrencia(i, "depois");
  else opcoesChegada(i, false);
}
(() => { const B = plugin("Bolha"); if (B) B.addListener("acao", d => { const t = () => EU ? acaoNoMapa(d.acao, d.pedido) : setTimeout(t, 800); t(); }); })();
let acoesLigadas = false;
function ligaAcoesChegada(LN) {
  if (acoesLigadas) return; acoesLigadas = true;
  LN.registerActionTypes({ types: [{ id: "chegada", actions: [{ id: "entregue", title: "✅ Entregue" }, { id: "fechado", title: "🔒 Fechado" }, { id: "depois", title: "⏰ Voltar depois" }] },
    { id: "rota", actions: [{ id: "entregue", title: "✅ Entregue ▶ Próxima" }, { id: "abrir", title: "⋯ Opções" }] }] }).catch(() => {});
  LN.addListener("localNotificationActionPerformed", a => {
    const p = a && a.notification && a.notification.extra && a.notification.extra.pedido;
    if (!p) return;
    if (a.actionId === "tap") { const i = MINHAS.find(x => x.pedido === Number(p)); if (i) { chegadaPendente = null; perguntaChegada(i); } return; }
    acaoNoMapa(a.actionId, p);
  });
}
// O que aconteceu no cliente. Abre sozinho quando o GPS vê que ele chegou, ou pelo botão Problema.
const OCORRENCIAS = {
  fechado: { rotulo: "🔒 Cliente fechado", motivo: "Cliente fechado", foto: true },
  recusou: { rotulo: "✋ Cliente recusou", motivo: "Cliente recusou" },
  devolucao: { rotulo: "📦 Devolução", motivo: "Devolução" },
  depois: { rotulo: "⏰ Voltar depois", motivo: "Voltar depois" },
  endereco: { rotulo: "❓ Endereço não encontrado", motivo: "Endereço não encontrado" },
  ausente: { rotulo: "🚪 Ninguém atendeu", motivo: "Cliente ausente", foto: true }
};
function opcoesChegada(i, chegada) {
  janela(`<h2>${chegada ? "📍 Você chegou" : "O que aconteceu?"}</h2><div class="mini">${esc(i.nome)} · pedido ${i.pedido}${i.endereco ? " · " + esc(i.endereco) : ""}</div>
    ${i.troco ? `<div class="st rota" style="margin-top:6px">💵 ${esc(i.troco)}</div>` : ""} ${i.status === "rota" ? rotuloPag(i) : ""}
    <button class="bt pri" id="jOk" style="width:100%;margin-top:12px;padding:18px;font-size:20px">✔ Entrega finalizada</button>
    <div class="opcoes" style="margin-top:8px">${Object.entries(OCORRENCIAS).map(([k, o]) => `<button class="bt sec" data-oc="${k}">${o.rotulo}</button>`).join("")}</div>
    ${chegada || i.status !== "rota" ? "" : `<button class="bt sec" id="jPassa" style="width:100%;margin-top:8px">⇄ Passar para um colega</button>`}
    <div class="linha-bt" style="grid-template-columns:1fr${chegada ? "" : " 1fr"}">${chegada ? "" : `<button class="bt sec" id="jTira">Tirar da rota</button>`}<button class="bt sec" id="jNao">${chegada ? "Ainda não cheguei" : "Voltar"}</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    const tira = c.querySelector("#jTira");
    if (tira) tira.onclick = async () => {
      fechaJanela();
      if (!await pergunta("Tirar da rota", "Tirar o pedido " + i.pedido + " da sua rota? Ele volta para a lista da loja.", "Tirar")) return;
      await grava("update entregas.entrega set status = 'cancelada', motivo = 'tirado pelo motoboy', atualizado_em = now() where pedido = $1 and motoboy = $2 and status = 'rota'", [i.pedido, EU]);
      MINHAS = MINHAS.filter(x => x !== i); desenhaMotoboy();
    };
    c.querySelector("#jOk").onclick = () => { fechaJanela(); dialogEntregue(i); };
    const passa = c.querySelector("#jPassa");
    if (passa) passa.onclick = () => { fechaJanela(); oferecerTransferencia(i); };
    c.querySelectorAll("[data-oc]").forEach(b => b.onclick = () => { fechaJanela(); ocorrencia(i, b.dataset.oc); });
  });
}
// Motoboys se encontram na rua e um passa a entrega para o outro (Wellington 07/12).
// Quem passa escolhe o colega aqui; a entrega só muda de dono quando o colega BIPA o pedido no app dele (atribui).
// Assim não some pedido: sem bipe, continua com quem estava. A prestação vai junto (fica na entrega de quem bipou).
function oferecerTransferencia(i) {
  const outros = MOTOBOYS.filter(m => m.nome !== EU && !ehTeste(m));
  if (!outros.length) return toast("Não achei outros entregadores. Abra o app com internet e tente de novo.");
  janela(`<h2>⇄ Passar o pedido ${i.pedido}</h2><div class="mini">${esc(i.nome)}${i.endereco ? " · " + esc(i.endereco) : ""}</div>
    <p style="margin:10px 0 6px">Para quem você vai entregar o pacote?</p>
    <div class="opcoes" style="grid-template-columns:1fr">${outros.map(m => `<button class="bt sec" data-para="${esc(m.nome)}"><span class="bolinha" style="background:${esc(m.cor)}"></span>${esc(m.nome)}</button>`).join("")}</div>
    <p class="mini">Depois que você entregar o pacote, ele precisa <b>bipar o pedido</b> no app dele. Só aí a entrega sai da sua rota.</p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelectorAll("[data-para]").forEach(b => b.onclick = async () => {
      const para = b.dataset.para; fechaJanela();
      const troco = Number(i.troco_levado) ? ` Ele levou ${N.brl(Number(i.troco_levado))} de troco da loja: pegue o troco com ele.` : "";
      await grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'transf_oferta',$2,$3::jsonb)", [EU, i.pedido, JSON.stringify({ para })]);
      await grava("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb)", [para, JSON.stringify({ de: EU, texto: `${EU} vai te passar o pedido ${i.pedido} (${i.nome || "cliente"}). Quando pegar o pacote, bipe o pedido no app para confirmar.${troco}` })]);
      i.ofertaPara = para; desenhaMotoboy();
      toast(`Peça para ${para} bipar o pedido ${i.pedido}. Até ele bipar, continua com você.`, 6000);
    });
  });
}
async function ocorrencia(i, k) {
  const o = OCORRENCIAS[k];
  let foto = null;
  if (o.foto) {
    toast("📷 Tire uma foto do local fechado", 4000);
    foto = await tirarFoto();
    if (!foto && !await pergunta("Sem foto", "Não veio a foto. Registrar mesmo assim?", "Registrar sem foto", "Tentar de novo")) return ocorrencia(i, k);
  }
  const det = await new Promise(res => janela(`<h2>${o.rotulo}</h2><div class="mini">${esc(i.nome)} · pedido ${i.pedido}</div>
    ${foto ? `<img src="data:image/jpeg;base64,${foto}" style="width:100%;border-radius:10px;margin-top:8px">` : ""}
    <label>${k === "devolucao" ? "O que voltou e por quê?" : k === "depois" ? "Quando voltar? (opcional)" : "Detalhe (opcional)"}</label><input id="jObs" style="font-size:16px">
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">Registrar</button></div>`, c => {
    c.querySelector("#jNao").onclick = () => { fechaJanela(); res(null); };
    c.querySelector("#jSim").onclick = () => { const v = c.querySelector("#jObs").value.trim(); fechaJanela(); res(v); };
  }));
  if (det === null) return;
  if (foto) grava("insert into entregas.foto(pedido, motoboy, tipo, lat, lng, jpeg) values ($1,$2,$3,$4,$5,$6)", [i.pedido, EU, k, POS && POS.lat, POS && POS.lng, foto]);
  if (k === "depois") {
    // Continua na rota, vai para o fim, e pode perguntar de novo quando ele voltar aqui
    PERGUNTADO.delete(i.pedido); localStorage.setItem("ent_chegada", JSON.stringify([...PERGUNTADO]));
    await grava("update entregas.entrega set motivo = $3, obs = $4, atualizado_em = now() where pedido = $1 and motoboy = $2 and status = 'rota'", [i.pedido, EU, o.motivo, det || null]);
    grava("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'voltar_depois',$2,$3::jsonb)", [EU, i.pedido, JSON.stringify({ obs: det })]);
    i.motivo = o.motivo;
    const rota = MINHAS.filter(x => x.status === "rota" && x !== i).concat([i]);
    await salvaOrdem(rota);
    return toast("⏰ " + i.nome + " foi para o fim da rota");
  }
  await finalizaGrupo(i, "nao_entregue", { motivo: o.motivo, obs: det, foto: !!foto });
}
// Foto pela câmera do celular (input de arquivo com captura). Volta JPEG pequeno em base64.
function tirarFoto() {
  return new Promise(res => {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = "image/*"; inp.capture = "environment"; inp.style.display = "none";
    document.body.appendChild(inp);
    let feito = false;
    const fim = v => { if (feito) return; feito = true; inp.remove(); res(v); };
    inp.onchange = () => {
      const f = inp.files && inp.files[0]; if (!f) return fim(null);
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = () => {
        const k = Math.min(1, 900 / Math.max(img.width, img.height)), cv = document.createElement("canvas");
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        fim(cv.toDataURL("image/jpeg", 0.6).split(",")[1]);
      };
      img.onerror = () => fim(null);
      img.src = url;
    };
    window.addEventListener("focus", () => setTimeout(() => { if (!inp.files || !inp.files.length) fim(null); }, 1500), { once: true });
    inp.click();
  });
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && chegadaPendente && EU) perguntaChegada(chegadaPendente); });

async function enviaPosicao(batida) {
  if (!POS || !EU) return;
  const agora = Date.now();
  const longe = !ultimoEnviado || N.distM(ultimoEnviado, POS) > 40;
  if (!batida && !(longe && agora - ultimoEnvio > 10000)) return;  // andando: a cada 10 s (velocidade quase em tempo real no gestor)
  if (batida && agora - ultimoEnvio < 50000) return;
  ultimoEnvio = agora; ultimoEnviado = { lat: POS.lat, lng: POS.lng };
  let bat = null;
  try { if (navigator.getBattery) bat = (await navigator.getBattery()).level; } catch (e) {}
  try {
    await sql("insert into entregas.posicao(motoboy, lat, lng, precisao, velocidade, bateria) values ($1,$2,$3,$4,$5,$6)",
      [EU, POS.lat, POS.lng, POS.precisao, POS.velocidade, bat]);
    $("gpsInfo").textContent = "GPS ligado · enviado " + hora(new Date());
  } catch (e) { $("gpsInfo").textContent = "GPS ligado · sem internet"; }
}

/* ----- abas, mapa e menu do motoboy ----- */
document.querySelectorAll(".abas button").forEach(b => b.onclick = () => {
  document.querySelectorAll(".abas button").forEach(x => x.classList.toggle("ativa", x === b));
  ["rota", "mapa", "feitas"].forEach(a => $("aba" + a[0].toUpperCase() + a.slice(1)).classList.toggle("oculto", a !== b.dataset.aba));
  if (b.dataset.aba === "mapa") desenhaMapaMb();
});
// Mapa de Campina Grande guardado dentro do app (OpenStreetMap, grátis): funciona sem internet.
// Se o arquivo não existir, usa o mapa da internet.
let MAPA_LOCAL = null;
async function mapaLocal() {
  if (MAPA_LOCAL !== null) return MAPA_LOCAL;
  try {
    let buf;
    if (window.MAPA_B64) { const b = atob(window.MAPA_B64); buf = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) buf[k] = b.charCodeAt(k); }
    else { const r = await fetch("mapa/cg.pmtiles"); if (!r.ok) throw new Error(r.status); buf = await r.arrayBuffer(); }
    MAPA_LOCAL = new pmtiles.PMTiles(new pmtiles.FileSource(new File([buf], "cg.pmtiles")));
    await MAPA_LOCAL.getHeader();
  } catch (e) { log("mapa offline indisponível", e.message); MAPA_LOCAL = false; }
  return MAPA_LOCAL;
}
// Mapa da loja: satélite (Esri, grátis, sem chave) com nomes de ruas por cima; botão para trocar para ruas.
function mapaSatelite(m) {
  const sat = L.layerGroup([
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 18, attribution: "Imagens © Esri, Maxar" }),
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 18, opacity: .9 }),
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, maxNativeZoom: 18 })
  ]);
  const ruas = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" });
  const qual = localStorage.getItem("ent_mapa_base") === "ruas" ? ruas : sat;
  qual.addTo(m);
  L.control.layers({ "🛰️ Satélite": sat, "🗺️ Ruas": ruas }, null, { position: "topright", collapsed: false }).addTo(m);
  m.on("baselayerchange", ev => localStorage.setItem("ent_mapa_base", ev.layer === ruas ? "ruas" : "sat"));
}
function novoMapa(id, satelite) {
  const m = L.map(id, { zoomControl: true, maxZoom: 19 }).setView([N.LOJA.lat, N.LOJA.lng], 13);
  // Loja MIX no mapa: logomarca 3D flutuando sobre o endereço
  L.marker([N.LOJA.lat, N.LOJA.lng], { zIndexOffset: 2000, interactive: true, keyboard: false, icon: L.divIcon({ className: "mix-loja", iconSize: [140, 70], iconAnchor: [70, 66],
    html: '<div class="mix-flutua"><img src="mix-logo-3d.png" alt="MIX"></div><div class="mix-sombra"></div><div class="mix-ponto"></div>' }) })
    .addTo(m).bindPopup("<b>MIX Embalagens e Descartáveis</b><br>Av. Mal. Floriano Peixoto, 2900 · Dinamérica");
  if (satelite) { mapaSatelite(m); return m; }
  mapaLocal().then(p => {
    if (p && window.protomapsL) protomapsL.leafletLayer({ url: p, flavor: "light", lang: "pt", maxDataZoom: 15, attribution: "© OpenStreetMap" }).addTo(m);
    else L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
  });
  return m;
}
function iconeEntrega(cor, texto) {
  return L.divIcon({ className: "", html: `<div class="pin-ent" style="background:${cor};width:28px;height:28px"><span>${esc(texto)}</span></div>`, iconSize: [28, 28], iconAnchor: [14, 28] });
}
function iconeMotoboy(cor, texto, vel) {
  const etq = vel ? `<div class="etq-vel ${vel.cls}">${vel.txt}</div>` : "";
  return L.divIcon({ className: "", html: `<div class="pin-mb" style="background:${cor};width:34px;height:34px">${esc(texto)}${etq}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] });
}
function desenhaMapaMb() {
  if (!mapaMb) { mapaMb = novoMapa("mapaMb"); camadaMb = L.layerGroup().addTo(mapaMb); }
  setTimeout(() => mapaMb.invalidateSize(), 50);
  camadaMb.clearLayers();
  const pts = [];
  const faltam = naRota();
  faltam.forEach(i => { if (i.lat != null) pts.push([i.lat, i.lng]); });
  desenhaFaltam(camadaMb, POS ? { lat: POS.lat, lng: POS.lng } : null, faltam, (i, dist) => `<b>${esc(i.nome)}</b><br>${esc(i.endereco)}<br>Pedido ${[i.pedido].concat(i.junto || []).join(" + ")}${dist ? `<br><b>A ${dist}</b>` : ""}`);
  if (POS) { pts.push([POS.lat, POS.lng]); L.marker([POS.lat, POS.lng], { icon: iconeMotoboy("#305186", "🛵") }).addTo(camadaMb); }
  if (pts.length) mapaMb.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
}
$("mbMenu").onclick = () => janela(`<h2>Menu</h2>
  <div class="opcoes" style="grid-template-columns:1fr">
    <button class="bt sec" id="mAtu">🔄 Atualizar agora</button>
    <button class="bt sec" id="mFila">📤 Enviar pendências (${fila().length})</button>
    <button class="bt pri" id="mAbast">⛽ Abastecimento</button>
    <button class="bt pri" id="mManut">🔧 Manutenção / troca de óleo</button>
    <button class="bt sec" id="mPlaca">🏍️ Placa da moto${localStorage.getItem("ent_placa") ? ": " + esc(localStorage.getItem("ent_placa")) : ""}</button>
    <button class="bt sec" id="mEnergia">🔋 GPS sempre ligado (bateria)</button>
    <button class="bt sec" id="mTroca">👤 Trocar de motoboy</button>
    <button class="bt sec" id="mFecha">Fechar</button>
  </div><p class="versao">Mix Entregas ${VERSAO}</p>`, c => {
  c.querySelector("#mAtu").onclick = () => { fechaJanela(); atualizaMinhas(); };
  c.querySelector("#mFila").onclick = async () => { fechaJanela(); await enviaFila(); toast(fila().length ? "Ainda sem internet" : "Tudo enviado"); };
  c.querySelector("#mTroca").onclick = async () => { fechaJanela(); if (await pergunta("Trocar de motoboy", "Este celular vai deixar de ser de " + EU + ".", "Trocar")) { localStorage.removeItem("ent_eu"); localStorage.removeItem("ent_cache"); location.reload(); } };
  c.querySelector("#mFecha").onclick = fechaJanela;
  c.querySelector("#mAbast").onclick = () => { fechaJanela(); abastecimento(); };
  c.querySelector("#mManut").onclick = () => { fechaJanela(); manutencao(); };
  c.querySelector("#mPlaca").onclick = () => { fechaJanela(); pedePlaca(true); };
  c.querySelector("#mEnergia").onclick = () => { fechaJanela(); garanteEnergia(true); };
});
/* ----- placa da moto (uma vez por celular) e abastecimento ----- */
function normPlaca(t) { return String(t || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
// Van (JOSENILDO) abre o Maps em modo carro; motoboys em modo moto (cadastro entregas.motoboy.veiculo).
function modoMaps() { return localStorage.getItem("ent_veiculo") === "van" ? "driving" : "two-wheeler"; }
async function confirmaPlaca() {
  if (localStorage.getItem("ent_placa") && localStorage.getItem("ent_veiculo")) return;
  try {
    const r = await sql("select placa, veiculo from entregas.motoboy where nome = $1", [EU]);
    if (r[0]) localStorage.setItem("ent_veiculo", r[0].veiculo || "moto");
    if (r[0] && r[0].placa) return localStorage.setItem("ent_placa", r[0].placa);
  } catch (e) { return; }
  pedePlaca(false);
}
function pedePlaca(trocar) {
  janela(`<h2>🏍️ Placa da moto</h2><p class="mini">${trocar ? "Só troque se mudou de moto." : "Informe uma vez só. Fica guardada neste celular."}</p>
    <input id="jPlaca" maxlength="8" placeholder="ABC1D23" style="text-transform:uppercase;font-size:24px;text-align:center;letter-spacing:2px" value="${esc(localStorage.getItem("ent_placa") || "")}">
    <p class="aviso" id="jErr"></p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Depois</button><button class="bt pri" id="jSim">Salvar</button></div>`, c => {
    const inp = c.querySelector("#jPlaca"); setTimeout(() => inp.focus(), 50);
    c.querySelector("#jNao").onclick = fechaJanela;
    const salvar = async () => {
      const pl = normPlaca(inp.value);
      if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(pl)) return c.querySelector("#jErr").textContent = "Placa inválida. Ex.: ABC1234 ou ABC1D23";
      try { await sql("update entregas.motoboy set placa = $2 where nome = $1", [EU, pl]); } catch (e) { return c.querySelector("#jErr").textContent = "Sem internet. Tente de novo."; }
      localStorage.setItem("ent_placa", pl); fechaJanela(); toast("Placa " + pl + " salva");
    };
    c.querySelector("#jSim").onclick = salvar; inp.onkeydown = e => { if (e.key === "Enter") salvar(); };
  });
}
function abastecimento() {
  let foto = null;
  janela(`<h2>⛽ Abastecimento</h2><div class="mini">Moto ${esc(localStorage.getItem("ent_placa") || "sem placa")} · data: hoje, ${new Date().toLocaleDateString("pt-BR")} ${hora(new Date())}</div>
    <label>Nº do cupom fiscal *</label><input id="aCupom" inputmode="numeric" autocomplete="off">
    <label>KM do painel da moto (hodômetro) *</label><input id="aKm" type="number" step="0.1" inputmode="decimal">
    <label>Valor pago (R$) *</label><input id="aValor" type="number" step="0.01" inputmode="decimal">
    <label>Litros</label><input id="aLitros" type="number" step="0.001" inputmode="decimal">
    <button class="bt sec" id="aFoto" style="margin-top:8px;width:100%">📷 Foto do cupom *</button>
    <p class="aviso" id="aErr"></p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">Salvar</button></div>`, c => {
    setTimeout(() => c.querySelector("#aCupom").focus(), 50);
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#aFoto").onclick = async () => { foto = await tirarFoto(); c.querySelector("#aFoto").textContent = foto ? "✅ Foto do cupom tirada" : "📷 Foto do cupom *"; };
    c.querySelector("#jSim").onclick = async () => {
      const v = id => c.querySelector(id).value.trim(), err = t => c.querySelector("#aErr").textContent = t;
      const cupom = v("#aCupom").replace(/\D/g, ""), km = Number(v("#aKm").replace(",", ".")), valor = v("#aValor") ? Number(v("#aValor").replace(",", ".")) : null, litros = v("#aLitros") ? Number(v("#aLitros").replace(",", ".")) : null;
      if (!cupom) return err("Informe o número do cupom.");
      if (!(valor > 0)) return err("Informe o valor pago.");
      if (!(km > 0)) return err("Informe o KM do painel.");
      if (!foto) return err("Tire a foto do cupom.");
      try {
        const rep = await sql("select motoboy, em from entregas.abastecimento where cupom = $1 limit 1", [cupom]);
        if (rep[0]) return err(`Este cupom já foi lançado por ${rep[0].motoboy} em ${new Date(rep[0].em).toLocaleDateString("pt-BR")}.`);
        const ult = await sql("select km from entregas.abastecimento where motoboy = $1 order by em desc limit 1", [EU]);
        if (ult[0] && km < Number(ult[0].km) && !await pergunta("KM menor", `O último KM informado foi ${ult[0].km}. Confirma ${km}?`, "Confirmo", "Corrigir")) return;
      } catch (e) {}
      const par = [EU, localStorage.getItem("ent_placa") || null, cupom, km, litros, valor, POS && POS.lat, POS && POS.lng, foto];
      fechaJanela();
      try { await grava("insert into entregas.abastecimento(motoboy, placa, cupom, km, litros, valor, lat, lng, jpeg) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", par); toast("⛽ Abastecimento salvo"); verOleo(true, true); }
      catch (e) { toast("Erro ao salvar: " + e.message, 5000); }
    };
  });
}

/* ----- Manutenção da moto e troca de óleo (Wellington 09/12) -----
   Óleo: ideal a cada 1.500 km, no máximo 2.000 km (N.OLEO). O KM atual vem do que o motoboy informa no abastecimento e na manutenção.
   Tudo vai para entregas.manutencao e aparece no gestor (frota, relatório e custo por entrega). */
const SQL_VEIC = "coalesce(nullif(regexp_replace(upper(coalesce(placa,'')),'[^A-Z0-9]','','g'),''), 'MB:'||motoboy)";
const meuVeiculo = () => N.chaveVeiculo(localStorage.getItem("ent_placa"), EU);
async function dadosVeiculo(chave) {
  const [a, m] = await Promise.all([
    sql(`select motoboy, placa, em, km from entregas.abastecimento where ${SQL_VEIC} = $1 order by em`, [chave]),
    sql(`select id, motoboy, placa, em, km, tipo, proxima_km, valor, descricao, oficina, por, jpeg is not null as tem_foto from entregas.manutencao where ${SQL_VEIC} = $1 order by em`, [chave])]);
  const f = N.frotaOleo(a, m)[0] || { chave, kmAtual: 0, troca: null, status: N.statusOleo(0, null) };
  f.manut = m; return f;
}
let OLEO_EM = 0;
async function verOleo(forca, avisar) {
  if (!EU) return;
  if (!forca && Date.now() - OLEO_EM < 10 * 60000) { const st = JSON.parse(localStorage.getItem("ent_oleo") || "null"); return mostraOleo(st); }
  OLEO_EM = Date.now();
  try {
    const f = await dadosVeiculo(meuVeiculo());
    localStorage.setItem("ent_oleo", JSON.stringify(f.status)); mostraOleo(f.status);
    const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    if (["perto", "trocar", "atrasado"].includes(f.status.nivel) && (avisar || localStorage.getItem("ent_oleo_av") !== hoje)) {
      localStorage.setItem("ent_oleo_av", hoje); toast("🛢️ " + f.status.texto, 7000);
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    }
  } catch (e) {}
}
function mostraOleo(st) {
  const el = $("oleoAviso"); if (!el) return;
  if (!st || st.nivel === "ok") return el.classList.add("oculto");
  el.style.background = st.cor;
  el.textContent = st.nivel === "sem" ? "🛢️ Registre a última troca de óleo da moto (toque aqui)" : "🛢️ " + st.texto + " · toque para registrar";
  el.classList.remove("oculto");
  el.onclick = () => manutencao(st.nivel === "ok" ? null : "oleo");
}
// ctx (gestor): { motoboy, placa, gestor: true } — sem ctx é o motoboy deste celular
async function manutencao(tipo, ctx) {
  ctx = ctx || { motoboy: EU, placa: localStorage.getItem("ent_placa") || null };
  const chave = N.chaveVeiculo(ctx.placa, ctx.motoboy);
  let f = null;
  try { f = await dadosVeiculo(chave); } catch (e) {}
  const st = f ? f.status : JSON.parse(localStorage.getItem("ent_oleo") || "null");
  const moto = ctx.placa ? "Moto " + esc(ctx.placa) : esc(ctx.motoboy) + " (sem placa)";
  const linhaOleo = st ? `<div class="oleo-aviso" style="background:${st.cor};cursor:default">🛢️ ${esc(st.texto)}${f && f.kmAtual ? ` · KM atual ${Number(f.kmAtual).toLocaleString("pt-BR")}` : ""}</div>` : "";
  if (!tipo) return janela(`<h2>🔧 Manutenção</h2><div class="mini">${moto}${ctx.gestor ? " · " + esc(ctx.motoboy) : ""}</div>${linhaOleo}
    <div class="manut-tipos">${N.TIPOS_MANUT.filter(t => !t.soKm || ctx.gestor).map(t => `<button class="bt ${t.id === "oleo" ? "pri" : "sec"}" data-tipo="${t.id}">${t.ic} ${esc(t.rotulo)}</button>`).join("")}</div>
    <div class="linha-bt"><button class="bt sec" id="jHist">📋 Histórico da moto</button><button class="bt sec" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jHist").onclick = () => historicoManut(f, ctx);
    c.querySelectorAll("[data-tipo]").forEach(b => b.onclick = () => manutencao(b.dataset.tipo, ctx));
  });
  if (tipo === "km") return ctx.gestor ? atualizaKm(ctx, f) : manutencao(null, ctx); // só o gestor atualiza KM (Wellington 09/12)
  const T = N.tipoManut(tipo), oleo = tipo === "oleo", kmSug = f && f.kmAtual ? f.kmAtual : "";
  let foto = null;
  janela(`<h2>${T.ic} ${esc(T.rotulo)}</h2><div class="mini">${moto}${ctx.gestor ? " · " + esc(ctx.motoboy) : ""} · hoje, ${new Date().toLocaleDateString("pt-BR")}</div>${oleo ? linhaOleo : ""}
    <label>KM do painel da moto (hodômetro) *</label><input id="mKm" type="number" step="1" inputmode="numeric" placeholder="${kmSug ? "último informado: " + kmSug : ""}">
    ${oleo ? `<label>Próxima troca no KM</label><input id="mProx" type="number" step="1" inputmode="numeric"><div class="mini">Ideal: ${(N.OLEO.intervalo).toLocaleString("pt-BR")} km depois. No máximo ${(N.OLEO.intervalo + N.OLEO.tolerancia).toLocaleString("pt-BR")} km.</div>` : ""}
    <label>Valor pago (R$) *</label><input id="mValor" type="number" step="0.01" inputmode="decimal">
    <label>${oleo ? "Óleo / o que foi feito (ex.: óleo 20W50 + filtro)" : "O que foi feito" + (tipo === "outro" ? " *" : "")}</label><input id="mDesc" maxlength="200">
    <label>Oficina / loja</label><input id="mOfic" maxlength="80">
    <label>Nº da nota ou cupom</label><input id="mCupom" inputmode="numeric" autocomplete="off">
    <button class="bt sec" id="mFoto" style="margin-top:8px;width:100%">📷 Foto da nota / cupom${ctx.gestor ? "" : " *"}</button>
    <p class="aviso" id="mErr"></p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Voltar</button><button class="bt pri" id="jSim">Salvar</button></div>`, c => {
    const kmEl = c.querySelector("#mKm"), proxEl = c.querySelector("#mProx");
    setTimeout(() => kmEl.focus(), 50);
    if (proxEl) kmEl.oninput = () => { const k = Number(kmEl.value); if (k > 0 && !proxEl.dataset.mexeu) proxEl.value = Math.round(k + N.OLEO.intervalo); };
    if (proxEl) proxEl.oninput = () => proxEl.dataset.mexeu = "1";
    c.querySelector("#jNao").onclick = () => manutencao(null, ctx);
    c.querySelector("#mFoto").onclick = async () => { foto = await tirarFoto(); c.querySelector("#mFoto").textContent = foto ? "✅ Foto tirada" : "📷 Foto da nota / cupom" + (ctx.gestor ? "" : " *"); };
    c.querySelector("#jSim").onclick = async () => {
      const v = id => (c.querySelector(id) || { value: "" }).value.trim(), err = t => c.querySelector("#mErr").textContent = t;
      const km = Number(v("#mKm").replace(",", ".")), valor = v("#mValor") === "" ? NaN : Number(v("#mValor").replace(",", "."));
      const desc = v("#mDesc"), prox = oleo ? (Number(v("#mProx")) || Math.round(km + N.OLEO.intervalo)) : null;
      if (!(km > 0)) return err("Informe o KM do painel.");
      if (!(valor >= 0)) return err("Informe o valor pago (0 se não pagou).");
      if (tipo === "outro" && !desc) return err("Escreva o que foi feito.");
      if (oleo && prox <= km) return err("A próxima troca tem que ser depois do KM atual.");
      if (!foto && !ctx.gestor) return err("Tire a foto da nota ou do cupom.");
      if (f && f.kmAtual && km < f.kmAtual - 50 && !await pergunta("KM menor", `O último KM informado desta moto foi ${f.kmAtual}. Confirma ${km}?`, "Confirmo", "Corrigir")) return manutencao(tipo, ctx);
      const par = [ctx.motoboy, ctx.placa || null, tipo, desc || null, km, valor, v("#mCupom").replace(/\D/g, "") || null, v("#mOfic") || null, prox, ctx.gestor ? null : POS && POS.lat, ctx.gestor ? null : POS && POS.lng, foto, ctx.gestor ? "gestor" : "app"];
      fechaJanela();
      try {
        await grava("insert into entregas.manutencao(motoboy, placa, tipo, descricao, km, valor, cupom, oficina, proxima_km, lat, lng, jpeg, por) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)", par);
        toast(T.ic + " " + T.rotulo + " salva");
        if (ctx.gestor) { FROTA_EM = 0; carregaFrota().then(() => { if (typeof desenhaLoja === "function") desenhaLoja(); }); }
        else { if (oleo) mostraOleo(N.statusOleo(km, { km, proxima_km: prox })); verOleo(true); }
        if (ctx.depois) ctx.depois();
      } catch (e) { toast("Erro ao salvar: " + e.message, 5000); }
    };
  });
}
// Só o KM do painel (sem custo): mantém o aviso de óleo certo entre um abastecimento e outro
function atualizaKm(ctx, f) {
  janela(`<h2>📏 Atualizar KM</h2><div class="mini">${ctx.placa ? "Moto " + esc(ctx.placa) : esc(ctx.motoboy)}${f && f.kmAtual ? " · último: " + Number(f.kmAtual).toLocaleString("pt-BR") : ""}</div>
    <label>KM do painel agora *</label><input id="mKm" type="number" step="1" inputmode="numeric"><p class="aviso" id="mErr"></p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Voltar</button><button class="bt pri" id="jSim">Salvar</button></div>`, c => {
    setTimeout(() => c.querySelector("#mKm").focus(), 50);
    c.querySelector("#jNao").onclick = () => manutencao(null, ctx);
    c.querySelector("#jSim").onclick = async () => {
      const km = Number(c.querySelector("#mKm").value);
      if (!(km > 0)) return c.querySelector("#mErr").textContent = "Informe o KM do painel.";
      if (f && f.kmAtual && km < f.kmAtual - 50 && !await pergunta("KM menor", `O último KM desta moto foi ${f.kmAtual}. Confirma ${km}?`, "Confirmo", "Corrigir")) return atualizaKm(ctx, f);
      fechaJanela();
      try {
        await grava("insert into entregas.manutencao(motoboy, placa, tipo, km, valor, por) values ($1,$2,'km',$3,0,$4)", [ctx.motoboy, ctx.placa || null, km, ctx.gestor ? "gestor" : "app"]);
        toast("📏 KM salvo");
        if (ctx.gestor) { FROTA_EM = 0; carregaFrota().then(() => desenhaLoja()); } else verOleo(true);
        if (ctx.depois) ctx.depois();
      } catch (e) { toast("Erro ao salvar: " + e.message, 5000); }
    };
  });
}
function historicoManut(f, ctx) {
  const ls = f && f.manut ? f.manut.slice().reverse() : [];
  janela(`<h2>📋 Histórico da moto</h2><div class="mini">${ctx.placa ? "Moto " + esc(ctx.placa) : esc(ctx.motoboy)}${f && f.kmAtual ? " · KM atual " + Number(f.kmAtual).toLocaleString("pt-BR") : ""}</div>
    ${ls.length ? `<table class="tab rel"><tr><th>Data</th><th>Serviço</th><th>KM</th><th>Valor</th></tr>${ls.map(r => `<tr><td>${new Date(r.em).toLocaleDateString("pt-BR")}</td>
      <td>${N.tipoManut(r.tipo).ic} ${esc(N.tipoManut(r.tipo).rotulo)}${r.descricao ? `<div class="mini">${esc(r.descricao)}</div>` : ""}</td><td>${Number(r.km || 0).toLocaleString("pt-BR")}</td><td>${N.brl(r.valor || 0)}</td></tr>`).join("")}</table>
      <div class="mini">Total: <b>${N.brl(ls.reduce((t, r) => t + Number(r.valor || 0), 0))}</b></div>` : `<p class="mini">Nada registrado ainda.</p>`}
    <div class="linha-bt"><button class="bt sec" id="jNao">Voltar</button></div>`, c => c.querySelector("#jNao").onclick = () => manutencao(null, ctx));
}

/* =============== LOJA =============== */
let FOCO_MIN = localStorage.getItem("ent_focoMin") === "1", TV = false, tvCtl = null, TOQUE_MAPA = 0;
const MAIS_MB = new Set();
const ROTA_ESPERA_MIN = 20; // pedido esperando 20+ min fica em vermelho em Aguardando rota
let COMPARA = null, compCtl = null, FOCO_MB = null, focoCtl = null, PAUSAS = {}, MAPA_DIA = false, modoCtl = null;
let mapaLoja = null, camLoja = null, lojaTimer = null, LOJA = { ents: [], pend: [], pos: [], trilha: [] }, primeiraVista = true;
function diaLoja() { return $("lojaDia").value; }
function abreLoja() {
  mostra("telaLoja");
  if (!$("lojaDia").value) $("lojaDia").value = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  if (!mapaLoja) { mapaLoja = novoMapa("mapaLoja", true); camLoja = L.layerGroup().addTo(mapaLoja); criaFocoMapa(); criaTelaCheia(); ligaBotoesPino(mapaLoja); }
  setTimeout(() => mapaLoja.invalidateSize(), 100);
  atualizaLoja();
  clearInterval(lojaTimer); lojaTimer = setInterval(atualizaLoja, 15000);
}
$("lojaDia").onchange = () => { primeiraVista = true; atualizaLoja(); };
async function atualizaLoja() {
  const dia = diaLoja();
  const ini = `($1::date::timestamp at time zone 'America/Fortaleza')`, fim = `(($1::date + 1)::timestamp at time zone 'America/Fortaleza')`;
  try {
    const [mbs, ents, pend, pos, trilha, fotos] = await Promise.all([
      sql("select nome, cor, teste, placa, veiculo, telefone, versao_app from entregas.motoboy where ativo order by teste, nome"),
      sql(`select e.*, e.lat as e_lat, e.lng as e_lng, (select (ev.dados->>'frete')::numeric from entregas.evento ev where ev.tipo = 'frete_informado' and ev.pedido = e.pedido order by ev.em desc limit 1) as frete_extra, (select (ev.dados->>'com')::int from entregas.evento ev where ev.tipo = 'vai_junto' and ev.pedido = e.pedido order by ev.em desc limit 1) as junto_de, (select ev.dados from entregas.evento ev where ev.tipo = 'horario' and ev.pedido = e.pedido order by ev.id desc limit 1) as horario_loja, p.emissao, p.situacao, p.id_cliente, p.cliente, p.fantasia, p.telefone, p.endereco, p.numero, p.complemento, p.bairro,
          p.municipio, p.cep, p.observacao, p.vendedor, p.total, p.frete, p.volume
        from entregas.entrega e left join entregas.v_pedidos_todos p on p.pedido = e.pedido
        where e.status <> 'cancelada' and ((e.bipado_em >= ${ini} and e.bipado_em < ${fim}) or (e.finalizado_em >= ${ini} and e.finalizado_em < ${fim})
          or (e.status = 'rota' and $1::date = (now() at time zone 'America/Fortaleza')::date))
        order by e.bipado_em`, [dia]),
      sql(`select p.*, (select (ev.dados->>'on')::boolean from entregas.evento ev where ev.tipo = 'prioridade' and ev.pedido = p.pedido order by ev.em desc limit 1) as prio, (select ev.dados from entregas.evento ev where ev.tipo = 'horario' and ev.pedido = p.pedido order by ev.id desc limit 1) as horario_loja, ep.endereco as end_novo, ep.bairro as bai_novo from (select * from entregas.v_pedidos
          union all select t.* from entregas.v_pedidos_todos t where t.pedido not in (select pedido from entregas.v_pedidos)
            and (select (ev.dados->>'on')::boolean from entregas.evento ev where ev.tipo = 'virou_entrega' and ev.pedido = t.pedido order by ev.em desc limit 1) is true) p left join entregas.endereco_pedido ep on ep.pedido = p.pedido where p.emissao >= greatest($1::date - 3, $2::date) and p.emissao < $1::date + 1 and p.situacao = 'FINALIZADO'
        and not exists (select 1 from entregas.entrega e where e.pedido = p.pedido and e.status <> 'cancelada')
        and (select (ev.dados->>'on')::boolean from entregas.evento ev where ev.tipo = 'virou_retirada' and ev.pedido = p.pedido order by ev.em desc limit 1) is not true
        order by p.emissao`, [dia, INICIO_APP]),
      sql(`select distinct on (motoboy) motoboy, lat, lng, precisao, velocidade, bateria, em from entregas.posicao
        where em >= ${ini} and em < ${fim} order by motoboy, em desc`, [dia]),
      sql(`select motoboy, lat, lng, velocidade, em from entregas.posicao where em >= ${ini} and em < ${fim} order by em limit 20000`, [dia]),
      sql(`select id, pedido, tipo, em from entregas.foto where em >= ${ini} and em < ${fim} order by id`, [dia]).catch(() => [])
    ]);
    LOJA.fotos = fotos;
    PAUSAS = {};
    (await sql(`select distinct on (motoboy) motoboy, tipo, em from entregas.evento where tipo in ('pausa_inicio','pausa_fim') and em >= ${ini} and em < ${fim} order by motoboy, em desc`, [dia]).catch(() => []))
      .forEach(r => { if (r.tipo === "pausa_inicio") PAUSAS[r.motoboy] = r.em; });
    setTimeout(aprendeSaidas, 3000);
    LOJA.prestAntigas = await sql(`select pedido, motoboy, status, troco, forma_pag, pag_previsto, valor_recebido, valor_pedido, troco_levado, finalizado_em, acerto_em, acerto_valor from entregas.entrega
      where status = 'entregue' and acerto_em is null and coalesce(forma_pag, pag_previsto) in ('dinheiro','cartao','boleto')
      and finalizado_em < ${ini} and finalizado_em > now() - interval '7 days' order by finalizado_em`, [dia]).catch(() => LOJA.prestAntigas || []);
    LOJA.transf = await sql(`select id, em, motoboy, pedido, tipo, dados from entregas.evento where tipo in ('transferencia','transf_oferta') and pedido is not null
      and em > now() - interval '12 hours' and em >= $1::date order by em desc limit 30`, [dia]).catch(() => LOJA.transf || []);
    // Aviso que não chegou ao cliente (número sem WhatsApp / pedido sem celular): a loja corrige o telefone e o chip da loja reenvia
    LOJA.avisoErros = await sql(`select x.pedido, max(x.erro) as erro, max(x.fone) as fone, bool_or(x.t = 'saiu') as saiu, bool_or(x.t = 'entregue') as entregue,
        (select e.status from entregas.entrega e where e.pedido = x.pedido and e.status <> 'cancelada' order by e.bipado_em desc limit 1) as status
      from (select pedido, erro, fone, 'saiu' as t from entregas.aviso_cliente where erro in ('numero sem whatsapp','sem celular no pedido') and criado_em >= $1::date
        union all select pedido, erro, fone, 'entregue' from entregas.aviso_entregue where erro in ('numero sem whatsapp','sem celular no pedido') and criado_em >= $1::date) x
      group by x.pedido order by x.pedido`, [dia]).catch(() => LOJA.avisoErros || []);
    // 17/12: respostas dos clientes ao aviso oficial (o programa do caixa grava em entregas.whats_resposta)
    LOJA.respostas = await sql(`select id, recebido_em, fone, nome, texto, pedido, avisado from entregas.whats_resposta
      where recebido_em > now() - interval '3 days' order by id desc limit 60`).catch(() => LOJA.respostas || []);
    // Wellington 11/12: avisar quando o WhatsApp da loja (programa no PC do caixa) parar. O programa grava entregas.whats_status a cada ~1 min.
    LOJA.whats = (await sql(`select s.estado, s.numero, extract(epoch from now() - s.atualizado_em)::int as idade_s,
        (select count(*) from (select criado_em from entregas.aviso_cliente where enviado_em is null and erro is null and fone is not null and criado_em > now() - interval '40 minutes'
          union all select criado_em from entregas.aviso_entregue where enviado_em is null and erro is null and fone is not null and status = 'entregue' and criado_em > now() - interval '2 hours') f
          where f.criado_em < now() - interval '10 minutes')::int as presos
      from (select 1) x left join entregas.whats_status s on true`).catch(() => [null]))[0];
    // Baixa longe do cliente (análise 12/12: 13 entregas finalizadas a mais de 1 km do pino)
    LOJA.longe = await sql(`select motoboy, pedido, (dados->>'dist_m')::int as dist, dados->>'longe' as motivo, dados->>'fonte_antes' as fonte from entregas.evento
      where tipo = 'entrega_finalizada' and em >= ${ini} and em < ${fim} and (dados->>'dist_m')::numeric > $2 order by em`, [dia, N.LONGE_M]).catch(() => LOJA.longe || []);
    MOTOBOYS = mbs;
    await carregaFrota();
    LOJA.ents = ents.map(r => Object.assign(montaItem(r), { motoboy: r.motoboy, bipado_em: r.bipado_em }));
    // retiradas não entram em Aguardando rota (só se o motoboy bipar)
    LOJA.pendTodos = pend.map(r => Object.assign(N.lerPedido(r), r.end_novo ? { endereco: r.end_novo, bairro: r.bai_novo || "", endInformado: true, retirada: false } : {}, { volume: Number(r.volume || 0), emissao: r.emissao, prioridade: r.prio === true || r.prio === "t" || r.prio === "true" })).filter(d => !d.retirada);
    // Pedido antigo (24 h úteis sem motoboy) vai para "Conferir": sai da rota automática e dos alertas (análise 12/12)
    const agoraConf = Date.now();
    LOJA.conferir = dia === hojeLocal() ? LOJA.pendTodos.filter(d => N.precisaConferir(d, agoraConf)) : [];
    if (LOJA.conferir.length) { const fora = new Set(LOJA.conferir.map(d => d.pedido)); LOJA.pendTodos = LOJA.pendTodos.filter(d => !fora.has(d.pedido)); }
    // 20/12 (Wellington): cliente pediu dia/horário na observação (ou a loja marcou): fica em "Agendados" até ~40 min antes
    const agoraH = Date.now();
    LOJA.agendados = dia === hojeLocal() ? LOJA.pendTodos.filter(d => { const e = estHor(d, agoraH); return e && e.fase === "agendado"; }) : [];
    if (LOJA.agendados.length) { const ag = new Set(LOJA.agendados.map(d => d.pedido)); LOJA.pendTodos = LOJA.pendTodos.filter(d => !ag.has(d.pedido)); }
    LOJA.pend = LOJA.pendTodos;
    LOJA.pos = pos; LOJA.trilha = trilha; indexaTrilha();
    avisaMudancas(dia);
    await carregaLocais(LOJA.ents.concat(LOJA.pendTodos));
    geocodificaFaltando(LOJA.pendTodos);
    $("lojaAtual").textContent = "atualizado " + hora(new Date()) + " · a cada 15 s";
    if (TV && Date.now() - TOQUE_MAPA > 90000) primeiraVista = true; // na TV o mapa se ajusta sozinho aos motoboys (se ninguém mexeu há 1,5 min)
    desenhaLoja();
    carregaRetiradas();
    // 16/12 (Wellington): sem rotas prontas. Os motoboys bipam e o app ordena as entregas; o alerta de espera continua.
  } catch (e) { $("lojaAtual").textContent = "⚠️ " + e.message; log("loja", e.message); }
}
// Aviso no painel quando o motoboy finaliza, ou marca fechado / devolução (em tempo real, a cada 15 s)
let ESTADO_ANT = null, DIA_ANT = "", AVISOS = [];
function avisaMudancas(dia) {
  const agora = {};
  LOJA.ents.forEach(e => agora[e.pedido] = e.status + "|" + (e.motivo || ""));
  if (ESTADO_ANT && DIA_ANT === dia) {
    const novos = LOJA.ents.filter(e => ESTADO_ANT[e.pedido] !== agora[e.pedido] && (e.status === "entregue" || e.status === "nao_entregue" || e.motivo === "Voltar depois"));
    novos.forEach(e => {
      const ok = e.status === "entregue";
      const txt = ok ? `✔ ${e.motoboy} entregou ${e.nome} (ped. ${e.pedido})${e.forma_pag ? " · " + (N.PAG_ROTULO[e.forma_pag] || e.forma_pag) + (e.valor_recebido ? " " + N.brl(e.valor_recebido) : "") : ""}`
        : `⚠️ ${e.motoboy}: ${e.motivo || "não entregue"} · ${e.nome} (ped. ${e.pedido})`;
      AVISOS.unshift({ txt, ok, em: new Date(), pedido: e.pedido });
      const LN = plugin("LocalNotifications");
      if (LN) LN.schedule({ notifications: [{ id: (e.pedido * 10 + (ok ? 1 : 2)) % 2000000000, title: ok ? "Entrega finalizada" : "Entrega com problema", body: txt }] }).catch(() => {});
      else if (window.Notification && Notification.permission === "granted") new Notification(ok ? "Entrega finalizada" : "Entrega com problema", { body: txt });
    });
    if (novos.length) { toast(AVISOS[0].txt, 5000); bip(); if (navigator.vibrate) navigator.vibrate(300); }
    AVISOS = AVISOS.slice(0, 30);
  }
  ESTADO_ANT = agora; DIA_ANT = dia;
}
function bip() {
  try { const ac = new (window.AudioContext || window.webkitAudioContext)(), o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(ac.destination); g.gain.value = 0.15; o.start(); o.stop(ac.currentTime + 0.25); } catch (e) {}
}
async function verFoto(id) {
  try {
    const r = await sql("select pedido, motoboy, tipo, em, lat, lng, jpeg from entregas.foto where id = $1", [id]);
    if (!r.length) return toast("Foto não encontrada");
    const f = r[0];
    janela(`<h2>📷 ${esc((OCORRENCIAS[f.tipo] || {}).rotulo || f.tipo)}</h2><div class="mini">Pedido ${f.pedido} · ${esc(f.motoboy)} · ${hora(f.em)}</div>
      <img src="data:image/jpeg;base64,${f.jpeg}" id="jFoto" style="width:100%;border-radius:10px;margin-top:8px;cursor:zoom-in">
      <div class="linha-bt">${f.lat ? `<button class="bt sec" id="jMapa">Ver no mapa</button>` : "<span></span>"}<button class="bt pri" id="jNao">Fechar</button></div>`, c => {
      c.querySelector("#jNao").onclick = fechaJanela;
      c.querySelector("#jFoto").onclick = () => verImagem(f.jpeg, "Pedido " + f.pedido);
      const m = c.querySelector("#jMapa"); if (m) m.onclick = () => { fechaJanela(); mapaLoja.setView([Number(f.lat), Number(f.lng)], 17); };
    });
  } catch (e) { toast("Erro: " + e.message); }
}
function tabelaPrestacao(r) {
  const linhas = [["dinheiro", "💵 Dinheiro"], ["cartao", "💳 Cartão"], ["boleto", "🧾 Boleto"], ["devolver", "↩️ Voltando p/ loja"]];
  const f = r.formas;
  return `<table class="tabp"><tr><th>Saiu com</th><th>Qtd</th><th>Valor</th><th>Prestado</th><th>Falta</th></tr>
    ${linhas.filter(([k]) => f[k].qtd).map(([k, n]) => `<tr><td>${n}</td><td>${f[k].qtd}</td><td>${N.brl(f[k].valor)}</td>
      <td class="ok">${f[k].recQtd} · ${N.brl(f[k].recValor)}</td><td class="${f[k].faltaQtd ? "falta" : "ok"}">${f[k].faltaQtd ? f[k].faltaQtd + " · " + N.brl(f[k].faltaValor) : "✔"}</td></tr>`).join("")}
    ${f.pix.qtd ? `<tr><td>PIX</td><td>${f.pix.qtd}</td><td>${N.brl(f.pix.valor)}</td><td colspan="2" class="ok">já pago</td></tr>` : ""}
    <tr><td><b>Total a prestar</b></td><td></td><td><b>${N.brl(r.totalPrestar)}</b></td><td class="ok">${N.brl(r.totalRecebido)}</td><td class="${r.totalFalta ? "falta" : "ok"}">${N.brl(r.totalFalta)}</td></tr></table>`;
}
/* ----- prestação de contas: a loja bipa o pedido quando o motoboy volta ----- */
$("btPrestar").onclick = async () => { const lido = await lerCodigo(true); if (lido) prestarLido(lido); };
$("btDigPrestar").onclick = () => digitarPrestar();
// Leitor USB (funciona como teclado: digita o número e aperta Enter) ou digitação no computador da expedição
$("lojaBip").addEventListener("keydown", e => {
  if (e.key !== "Enter") return;
  const v = e.target.value.trim(); e.target.value = "";
  if (v) prestarLido(v);
});
function digitarPrestar(pre = "") {
  janela(`<h2>Prestação de contas</h2><label>Número do pedido</label><input id="jNum" type="number" inputmode="numeric" value="${esc(pre)}">
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">Buscar</button></div>`, c => {
    const inp = c.querySelector("#jNum"); setTimeout(() => inp.focus(), 50);
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jSim").onclick = () => { const v = inp.value.trim(); fechaJanela(); if (v) prestarLido(v); };
    inp.onkeydown = e => { if (e.key === "Enter") c.querySelector("#jSim").onclick(); };
  });
}
async function prestarLido(lido) {
  const cands = N.numerosCandidatos(lido);
  if (!cands.length) return toast("Não achei número no código");
  let e = null;
  for (const c of cands) { e = LOJA.ents.find(x => x.pedido === c); if (e) break; }
  if (!e) {
    try {
      const rows = await sql(`select e.*, e.lat as e_lat, e.lng as e_lng, (select (ev.dados->>'frete')::numeric from entregas.evento ev where ev.tipo = 'frete_informado' and ev.pedido = e.pedido order by ev.em desc limit 1) as frete_extra, (select (ev.dados->>'com')::int from entregas.evento ev where ev.tipo = 'vai_junto' and ev.pedido = e.pedido order by ev.em desc limit 1) as junto_de, (select ev.dados from entregas.evento ev where ev.tipo = 'horario' and ev.pedido = e.pedido order by ev.id desc limit 1) as horario_loja, p.emissao, p.situacao, p.id_cliente, p.cliente, p.fantasia, p.telefone, p.endereco, p.numero, p.complemento, p.bairro,
          p.municipio, p.cep, p.observacao, p.vendedor, p.total, p.frete, p.volume
        from entregas.entrega e left join entregas.v_pedidos_todos p on p.pedido = e.pedido
        where e.status <> 'cancelada' and e.pedido in (select (jsonb_array_elements_text($1::jsonb))::int)`, [JSON.stringify(cands)]);
      for (const c of cands) { const r = rows.find(x => Number(x.pedido) === c); if (r) { e = Object.assign(montaItem(r), { motoboy: r.motoboy, bipado_em: r.bipado_em }); break; } }
    } catch (err) { return toast("Erro: " + err.message); }
  }
  if (!e) return escolherMotorista(cands);
  dialogPrestar(e);
}
// Bipou no gestor um pedido que ainda não está com ninguém: a loja indica o motorista (Wellington 12/12)
async function escolherMotorista(cands) {
  let p = null;
  try {
    const rows = await sql("select * from entregas.v_pedidos_todos where pedido in (select (jsonb_array_elements_text($1::jsonb))::int)", [JSON.stringify(cands)]);
    for (const c of cands) { p = rows.find(x => Number(x.pedido) === c); if (p) break; }
  } catch (err) { return toast("Erro: " + err.message); }
  if (!p) return toast("Pedido " + cands[0] + " não encontrado (últimos 10 dias).", 4000);
  const d = N.lerPedido(p), n = Number(p.pedido);
  const mbs = MOTOBOYS.filter(m => !ehTeste(m));
  janela(`<h2>🛵 Pedido ${n}: quem vai levar?</h2>
    <div class="mini"><b>${esc(d.nome || p.cliente || "")}</b> · ${esc(d.endereco || d.referencia || "sem endereço")}${d.bairro ? " · " + esc(d.bairro) : ""}</div>
    <div class="mini">${esc(N.PAG_ROTULO[d.pag] || "")} · ${N.brl(d.total)}${p.situacao && p.situacao !== "FINALIZADO" ? ` · <b style="color:#c62828">no VR: ${esc(p.situacao)}</b>` : ""}</div>
    <div class="opcoes" style="grid-template-columns:1fr">${mbs.map(m => `<button class="bt sec" data-mot="${esc(m.nome)}"><span class="bolinha" style="background:${esc(m.cor)}"></span>${esc(m.nome)}${m.veiculo === "van" ? " 🚐" : ""}</button>`).join("")}</div>
    <div class="mini" style="margin-top:8px">Sem o app (o cliente recebe o aviso "saiu para entrega" quando o WhatsApp estiver ligado; na volta, bipe de novo para dar baixa):</div>
    <div class="opcoes" style="grid-template-columns:1fr 1fr 1fr">${FORA_DO_APP.map(m => `<button class="bt sec" data-mot="${esc(m)}">🛵 ${esc(m)}</button>`).join("")}</div>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt sec" id="jFora">✔ Já foi entregue (baixa direto)</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jFora").onclick = () => { fechaJanela(); entreguePorFora(n, d.pag, d.total); };
    c.querySelectorAll("[data-mot]").forEach(b => b.onclick = async () => {
      const mb = b.dataset.mot; fechaJanela();
      try {
        const r = await sql(`insert into entregas.entrega(pedido, motoboy, pag_previsto, valor_pedido, dispositivo, troco_levado) values ($1,$2,$3,$4,'loja',$5)
          on conflict (pedido) where status <> 'cancelada' do nothing returning id`, [n, mb, d.pag || null, d.total || null, d.trocoLevar || null]);
        if (!r.length) return toast("Esse pedido já está com um motoboy.", 4000);
        await sql("insert into entregas.evento(motoboy, tipo, pedido) values ($1,'atribuido_pela_loja',$2)", [mb, n]);
        await sql("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb)", [mb, JSON.stringify({ de: "loja", texto: `A loja colocou o pedido ${n} (${d.nome || ""}) na sua rota.` })]);
        toast("🛵 Pedido " + n + " com " + mb, 4000); atualizaLoja(); setTimeout(() => $("lojaBip").focus(), 100);
      } catch (err) { toast("Erro: " + err.message); }
    });
  });
}
function dialogPrestar(e) {
  const forma = N.formaDe(e), v = N.valorPrestar(e), precisa = N.precisaPrestar(e);
  const devolver = e.status === "nao_entregue";
  const jaPago = e.acerto_em && e.acerto_valor != null ? Number(e.acerto_valor) : 0;
  const faltaPagar = e.acerto_em && e.acerto_valor != null && v - jaPago > 0.009 ? Math.round((v - jaPago) * 100) / 100 : 0;
  const oQue = devolver ? "Mercadoria voltou para a loja" + (Number(e.troco_levado) ? " + troco de " + N.brl(e.troco_levado) : "")
    : forma === "dinheiro" ? "Dinheiro" + (Number(e.troco_levado) ? ` (pedido ${N.brl(e.total)} + troco que levou ${N.brl(e.troco_levado)})` : "")
    : forma === "cartao" ? "Comprovante do cartão" : forma === "boleto" ? "Boleto / canhoto assinado" : (N.PAG_ROTULO[forma] || forma);
  janela(`<h2>Prestação — pedido ${e.pedido}</h2>
    <div class="mini"><span class="bolinha" style="background:${esc(corMb(e.motoboy))}"></span><b>${esc(e.motoboy)}</b> · ${esc(e.nome)} · ${esc({ rota: "Na rota", entregue: "Entregue " + hora(e.finalizado_em), nao_entregue: "Não entregue: " + (e.motivo || "") }[e.status] || e.status)}</div>
    ${e.status === "rota" ? `<p class="aviso">${semApp(e.motoboy) ? "Saiu com " + esc(e.motoboy) + " (sem o app). Ele voltou? Dê a baixa aqui." : "Este pedido ainda está na rota. O motoboy finaliza no app; use os botões abaixo só se ele não conseguir."}</p>
         <label>Quando foi entregue / voltou</label><input id="jQuando" type="datetime-local" value="${horaSugeridaBaixa(e)}" style="width:100%;padding:6px;font-size:15px">
         ${e.bipado_em && paraCampoHora(e.bipado_em).slice(0, 10) !== hojeLocal() ? `<p class="mini" style="color:#b26a00">Saiu em ${esc(paraCampoHora(e.bipado_em).slice(0, 10).split("-").reverse().join("/"))}: confira o dia e a hora antes de dar a baixa.</p>` : ""}
         <div class="opcoes" style="grid-template-columns:1fr 1fr"><button class="bt pri" id="jBxEnt">✔ Entregue</button><button class="bt sec" id="jBxVolta">↩ Voltou sem entregar</button></div>
         <button class="bt sec" id="jTroca" style="width:100%;margin-top:6px">⇄ Trocar o motorista</button>`
      : !precisa ? `<p>${esc(N.PAG_ROTULO[forma] || "Pagamento")}: não precisa de prestação de contas.</p>`
      : e.acerto_em ? `<p class="st entregue">${faltaPagar ? "Recebido até agora" : "✅ Já prestado"} ${hora(e.acerto_em)}${e.acerto_valor != null ? " · " + N.brl(e.acerto_valor) : ""}</p>${faltaPagar ? `<p class="aviso">Falta receber ${N.brl(faltaPagar)} (o certo era ${N.brl(v)}).</p>
         <label>Valor TOTAL recebido do motoboy neste pedido (R$)</label><input id="jVal" type="number" step="0.01" inputmode="decimal" value="${v.toFixed(2)}"><p class="aviso" id="jDif"></p>` : ""}`
      : `<p><b>${esc(oQue)}</b></p>${devolver && !Number(e.troco_levado) ? "" : `<label>Valor recebido do motoboy (R$)</label><input id="jVal" type="number" step="0.01" inputmode="decimal" value="${v.toFixed(2)}">`}
         <p class="aviso" id="jDif"></p>`}
    ${e.status === "entregue" || e.status === "nao_entregue" ? `<button class="bt sec" id="jHora" style="width:100%;margin-top:6px;font-size:13px">🕒 Corrigir data/hora da entrega</button>` : ""}
    <p class="mini" id="jJunto"></p>
    <div class="linha-bt">${e.acerto_em ? `<button class="bt sec" id="jDesf">Desfazer</button>` : `<button class="bt sec" id="jNao">Fechar</button>`}
      ${precisa && (!e.acerto_em || faltaPagar) && e.status !== "rota" ? `<button class="bt pri" id="jSim">✔ ${faltaPagar ? "Receber o que falta" : "Recebido"}</button>` : `<button class="bt pri" id="jFecha">OK</button>`}</div>`, c => {
    const fecha = c.querySelector("#jNao") || c.querySelector("#jFecha"); if (fecha) fecha.onclick = fechaJanela;
    const troca = c.querySelector("#jTroca"); if (troca) troca.onclick = () => { fechaJanela(); passarEntregas(e.motoboy, [e.pedido]); };
    const quandoBx = () => doCampoHora((c.querySelector("#jQuando") || {}).value) || new Date();
    const bxE = c.querySelector("#jBxEnt"); if (bxE) { bxE.onclick = () => baixaPelaLoja(e, true, quandoBx()); if (semApp(e.motoboy)) setTimeout(() => bxE.focus(), 50); }
    const bxV = c.querySelector("#jBxVolta"); if (bxV) bxV.onclick = () => baixaPelaLoja(e, false, quandoBx());
    const bxH = c.querySelector("#jHora"); if (bxH) bxH.onclick = () => corrigeHoraEntrega(e);
    // Pago junto com outro pedido do mesmo cliente (1.0.73): avisa para a loja conferir os dois
    sql("select dados->>'junto' as j from entregas.evento where tipo = 'entrega_finalizada' and pedido = $1 and dados ? 'junto' order by em desc limit 1", [e.pedido]).then(r => {
      const j = r[0] && JSON.parse(r[0].j || "[]").filter(p => Number(p) !== Number(e.pedido)); const el = c.querySelector("#jJunto");
      if (j && j.length && el) el.innerHTML = `🧾 Cliente pagou junto com o${j.length > 1 ? "s pedidos" : " pedido"} <b>${j.join(", ")}</b> (um comprovante só). Bipe ${j.length > 1 ? "eles" : "ele"} também.`;
    }).catch(() => {});
    const f2 = c.querySelector("#jFecha"); if (f2) f2.onclick = fechaJanela;
    const val = c.querySelector("#jVal");
    if (val) val.oninput = () => { const d = Number(val.value || 0) - v; c.querySelector("#jDif").textContent = Math.abs(d) >= 0.01 ? (d < 0 ? "⚠️ Faltando " : "Sobrando ") + N.brl(Math.abs(d)) : ""; };
    const sim = c.querySelector("#jSim");
    if (val && sim) { val.onkeydown = e => { if (e.key === "Enter") sim.onclick(); }; setTimeout(() => { val.focus(); val.select(); }, 50); }
    else if (sim) setTimeout(() => sim.focus(), 50);
    if (sim) sim.onclick = async () => {
      const valor = val ? Math.round(Number(val.value || 0) * 100) / 100 : 0, agora = Math.round((valor - jaPago) * 100) / 100; // o campo é sempre o total do pedido
      try {
        await sql("update entregas.entrega set acerto_em = now(), acerto_valor = $2, acerto_por = 'loja', atualizado_em = now() where pedido = $1 and status <> 'cancelada'", [e.pedido, valor]);
        await sql("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'prestacao',$2,$3::jsonb)", [e.motoboy, e.pedido, JSON.stringify({ valor, recebido_agora: agora, ja_tinha: jaPago, esperado: v })]);
        e.acerto_em = new Date().toISOString(); e.acerto_valor = valor;
        fechaJanela(); toast("✅ Pedido " + e.pedido + " prestado" + (Math.abs(valor - v) >= 0.01 ? " (diferença " + N.brl(valor - v) + ")" : ""), 4000);
        if (navigator.vibrate) navigator.vibrate(120);
        atualizaLoja(); setTimeout(() => $("lojaBip").focus(), 100);
      } catch (err) { toast("Erro: " + err.message); }
    };
    const desf = c.querySelector("#jDesf");
    if (desf) desf.onclick = async () => {
      if (!await pergunta("Desfazer prestação", "Voltar o pedido " + e.pedido + " para 'falta prestar'?", "Desfazer", "Voltar")) return;
      try {
        await sql("update entregas.entrega set acerto_em = null, acerto_valor = null, acerto_por = null, atualizado_em = now() where pedido = $1 and status <> 'cancelada'", [e.pedido]);
        e.acerto_em = null; e.acerto_valor = null;
        atualizaLoja(); dialogPrestar(e); // já abre de novo para receber o valor certo
      } catch (err) { toast("Erro: " + err.message); }
    };
  });
}
function pendentesPrestar(mb) {
  const r = N.resumoPrestacao(LOJA.ents.filter(e => e.motoboy === mb));
  janela(`<h2>Falta prestar — ${esc(mb)}</h2>${r.falta.length ? `<table class="tab"><tr><th>Pedido</th><th>Cliente</th><th>O quê</th><th>Valor</th><th></th></tr>${r.falta.map(e => `<tr>
    <td>${e.pedido}</td><td>${esc(e.nome)}</td><td>${e.status === "nao_entregue" ? "↩️ " + esc(e.motivo || "volta") : esc(N.PAG_ROTULO[N.formaDe(e)] || "")}</td><td>${N.brl(N.valorPrestar(e))}</td>
    <td><button class="bt sec" style="padding:4px 6px;font-size:12px" data-pp="${e.pedido}">Receber</button></td></tr>`).join("")}</table>` : `<p>Nada pendente. ✔</p>`}
    <div class="linha-bt" style="grid-template-columns:1fr"><button class="bt sec" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelectorAll("[data-pp]").forEach(b => b.onclick = () => { fechaJanela(); dialogPrestar(LOJA.ents.find(x => x.pedido === Number(b.dataset.pp))); });
  });
}
const corMb = n => (MOTOBOYS.find(m => m.nome === n) || {}).cor || "#555";
function desenhaLoja() {
  const { ents, pend, pos, trilha } = LOJA;
  try { desenhaLegendaTv(); } catch (e) {}
  try { desenhaTopoLoja(); } catch (e) { log("topo", e.message); }
  // cartões por motoboy
  $("lojaMotoboys").innerHTML = MOTOBOYS.map(m => {
    const minhas = ents.filter(e => e.motoboy === m.nome), a = N.acerto(minhas), p = pos.find(x => x.motoboy === m.nome);
    return `<div class="mbcard${FOCO_MB === m.nome ? " foco" : ""}" data-focomb="${esc(m.nome)}" title="Clique para ver só ${esc(m.nome)} no mapa"><div class="tit"><span><span class="bolinha" style="background:${esc(m.cor)}"></span>${esc(m.nome)}${ehTeste(m) ? ' <span class="mini">(teste)</span>' : ""}${m.veiculo === "van" ? ' <span class="mini">🚐 van</span>' : ""}</span>
      <span class="mini">${online(p) ? '<span class="online">● online</span> ' : p ? '<span class="offline">○ sem sinal</span> ' : ""}${seloVel(p)}${seloVel(p) ? " " : ""}${p ? "📍 " + haQuanto(p.em) + (p.bateria ? " · 🔋" + Math.round(p.bateria * 100) + "%" : "") : "sem GPS hoje"}${seloVersao(m)}${seloOleo(m)}</span></div>
      ${PAUSAS[m.nome] ? `<div class="linha" style="color:#e65100;font-weight:700">🍽️ Em almoço desde ${hora(PAUSAS[m.nome])}</div>` : ""}<div class="linha"><span>Entregues <b>${a.entregues}</b></span><span>Na rota <b>${a.rota}</b></span><span>Problema <b>${a.problema}</b></span></div>
      ${(() => { const r = N.resumoPrestacao(minhas); return r.formas.pix.qtd || r.totalPrestar ? tabelaPrestacao(r) + (r.falta.length ? `<div class="linha"><button class="bt sec" style="padding:4px 8px;font-size:13px;color:#c62828" data-faltamb="${esc(m.nome)}">⏳ ${r.falta.length} pedido(s) faltando prestar</button></div>` : "") : `<div class="linha">Nada a prestar ainda.</div>`; })()}
      <div class="linha"><button class="bt sec" style="padding:4px 8px;font-size:13px" data-zapmb="${esc(m.nome)}" title="${esc(m.telefone ? "Fone: " + m.telefone + " (clique direito para trocar)" : "Cadastrar o celular")}">WhatsApp${m.telefone ? "" : " ⚠️"}</button>
      ${p ? `<button class="bt sec" style="padding:4px 8px;font-size:13px" data-vermb="${esc(m.nome)}">${FOCO_MB === m.nome ? "Ver todos" : "Ver no mapa"}</button>` : ""}
      <button class="bt sec" style="padding:4px 8px;font-size:13px" data-maismb="${esc(m.nome)}" title="Recado no app e passar rota">⋯</button>
      <span class="${MAIS_MB.has(m.nome) ? "" : "oculto"}" data-maisde="${esc(m.nome)}"><button class="bt sec" style="padding:4px 8px;font-size:13px" data-recado="${esc(m.nome)}">✉️ Recado no app</button>
      ${a.rota ? `<button class="bt sec" style="padding:4px 8px;font-size:13px" data-passarota="${esc(m.nome)}">⇄ Passar rota (${a.rota})</button>` : ""}</span></div></div>`;
  }).join("");
  // pendentes
  $("qtPend").textContent = "(" + pend.length + ((LOJA.agendados || []).length ? " + ⏰" + LOJA.agendados.length : "") + ")";
  $("lojaPend").innerHTML = (pend.length > 1 ? `<button class="bt sec" id="btVariosEnt" style="padding:5px 10px;font-size:13px;margin:4px 0;color:#0E7C3A;border-color:#0E7C3A">✔ Vários já foram entregues</button>` : "") + (pend.length ? `<table class="tab"><tr><th>Pedido</th><th>Cliente / endereço</th><th></th></tr>${ordemPendHorario(N.prioridadeNaFrente(pend)).map(d => `<tr${d.prioridade ? ' style="background:#fff3e0"' : ""}>
    <td><b data-verped="${d.pedido}" style="cursor:pointer;color:#305186;text-decoration:underline dotted" title="Tocar para ver o pedido completo">${d.pedido}</b><div class="mini">${esc(N.PAG_ROTULO[d.pag] || "")}</div>
      <button class="bt sec" style="padding:2px 6px;font-size:12px;margin-top:3px${d.prioridade ? ";background:#ffb300;color:#000" : ""}" data-prio="${d.pedido}">${d.prioridade ? "⭐ Prioridade" : "☆ Prioridade"}</button><button class="bt sec" style="padding:2px 6px;font-size:12px;margin-top:3px" data-pret="${d.pedido}" title="Cliente vai buscar na loja">🏬 Retirada</button><button class="bt sec" style="padding:2px 6px;font-size:12px;margin-top:3px" data-hor="${d.pedido}" title="Dia ou horário que o cliente pediu">⏰ Horário</button>${esperaMin(d) >= ROTA_ESPERA_MIN ? `<div class="mini" style="color:#c62828;font-weight:700">⏰ ${esperaMin(d)} min</div>` : ""}</td><td><b>${esc(d.nome)}</b>${d.retirada ? ' <span class="mini" style="color:#c62828">(retirada?)</span>' : ""}${chipHorario(d) ? "<br>" + chipHorario(d) : ""}${N.vagasPedido(d.volume) > 1 ? ' <span class="mini" style="color:#e65100">📦 grande (' + N.vagasPedido(d.volume) + " vagas)</span>" : ""}<div class="mini">${esc(d.endereco || d.referencia)}</div></td>
    <td>${MOTOBOYS.filter(m => !ehTeste(m)).map(m => `<button class="bt sec" style="padding:4px 6px;font-size:12px;margin:1px" data-atr="${d.pedido}" data-mb="${esc(m.nome)}">${esc(m.nome.slice(0, 7))}</button>`).join("")}
      <div><button class="bt sec" style="padding:4px 8px;font-size:12px;margin:3px 1px 1px;color:#0E7C3A;border-color:#0E7C3A" data-jaent="${d.pedido}" title="Entregue sem bipar: escolha quem levou e a hora">✔ Já foi entregue</button></div></td></tr>`).join("")}</table>`
    : `<div class="mini">Nenhum pedido de entrega esperando (pedidos FINALIZADOS com frete ou ENTREGA na observação).</div>`) + tabelaAgendados();
  document.querySelectorAll("[data-pret]").forEach(b => b.onclick = () => { const d = (LOJA.pend || []).find(x => x.pedido === Number(b.dataset.pret)) || {}; virouRetirada(Number(b.dataset.pret), d.nome || ""); });
  document.querySelectorAll("[data-jaent]").forEach(b => b.onclick = () => jaEntregues([Number(b.dataset.jaent)]));
  if ($("btVariosEnt")) $("btVariosEnt").onclick = () => jaEntregues((LOJA.pend || []).map(d => d.pedido));
  desenhaConferir();
  // lista do dia
  $("qtDia").textContent = "(" + ents.filter(e => e.status === "entregue").length + ")";
  desenhaAbasLoja();
  const tabEnts = (lista, vazio) => lista.length ? `<table class="tab"><tr><th>Hora</th><th>Motoboy</th><th>Cliente</th><th>Pagamento</th><th>Status</th><th></th></tr>${lista.slice().reverse().map(e => `<tr>
    <td>${hora(e.bipado_em)}${e.finalizado_em ? "<div class=mini>→ " + hora(e.finalizado_em) + "</div>" : ""}</td>
    <td><span class="bolinha" style="background:${esc(corMb(e.motoboy))}"></span>${esc(e.motoboy)}</td>
    <td data-verped="${e.pedido}" style="cursor:pointer" title="Tocar para ver o pedido completo"><b style="color:#305186;text-decoration:underline dotted">${esc(e.nome)}</b><div class="mini"><b>Ped. ${e.pedido}</b> · ${esc(e.endereco || e.referencia || "")}</div>${e.juntoDe ? `<div class="mini" style="color:#305186">🔗 era retirada, foi junto do ${e.juntoDe}</div>` : ""}</td>
    <td>${esc(N.PAG_ROTULO[e.forma_pag] || N.PAG_ROTULO[e.pag] || "")}<div class="mini">${e.valor_recebido ? N.brl(e.valor_recebido) : (e.total ? N.brl(e.total) : "")}${Number(e.troco) ? " · troco " + N.brl(e.troco) : ""}</div></td>
    <td class="st ${esc(e.status)}">${esc({ rota: "Na rota", entregue: "Entregue", nao_entregue: "Não entregue" }[e.status] || e.status)}${e.motivo ? "<div class=mini>" + esc(e.motivo) + "</div>" : ""}
      ${(LOJA.fotos || []).filter(f => Number(f.pedido) === e.pedido).map(f => `<button class="bt sec" style="padding:2px 6px;font-size:12px" data-foto="${f.id}">📷 foto</button>`).join("")}
      ${N.precisaPrestar(e) ? (e.acerto_em ? `<div class="mini" style="color:#0E7C3A">✅ prestado</div>` : `<button class="bt sec" style="padding:2px 6px;font-size:12px;color:#c62828" data-prest="${e.pedido}">⏳ prestar</button>`) : ""}</td>
    <td>${e.status === "rota" ? `<button class="bt ${semApp(e.motoboy) ? "pri" : "sec"}" style="padding:4px 6px;font-size:12px" data-bxloja="${e.pedido}" title="Já foi entregue e não foi finalizado no app: dar baixa pela loja">✔ Baixa</button>` : ""}${e.status === "rota" ? `<button class="bt sec" style="padding:4px 6px;font-size:12px" data-passa="${e.pedido}" title="Passar para outro motoboy">⇄</button>` : ""}${e.status === "nao_entregue" ? `<button class="bt sec" style="padding:4px 6px;font-size:12px" data-denovo="${e.pedido}" title="Cliente pediu para entregar agora">↻ Entregar de novo</button>` : ""}${e.status !== "entregue" ? `<button class="bt sec" style="padding:4px 6px;font-size:12px" data-canc="${e.pedido}">✖</button>` : ""}</td></tr>`).join("")}</table>`
    : `<div class="mini">${vazio}</div>`;
  const naRua = ents.filter(e => e.status !== "entregue"), entregues = ents.filter(e => e.status === "entregue");
  $("lojaRua").innerHTML = tabEnts(naRua, "Nenhum pedido na rua agora.");
  $("lojaLista").innerHTML = tabEnts(entregues, "Nenhuma entrega feita neste dia.");
  // 17/12 (Wellington): tocar no nome abre o pedido com todos os detalhes, igual ao bipar o número
  document.querySelectorAll("[data-verped]").forEach(t => t.onclick = () => { usoTela("ver_pedido_lista"); buscaPedido(t.dataset.verped); });
  $("qtRua").textContent = "(" + naRua.length + ")"; $("bdRua").textContent = naRua.length || "";
  desenhaWhats();
  desenhaAvisos();
  document.querySelectorAll("[data-atr]").forEach(b => b.onclick = () => lojaAtribui(Number(b.dataset.atr), b.dataset.mb));
  document.querySelectorAll("[data-prio]").forEach(b => b.onclick = () => marcaPrioridade(Number(b.dataset.prio)));
  document.querySelectorAll("[data-canc]").forEach(b => b.onclick = () => lojaCancela(Number(b.dataset.canc)));
  document.querySelectorAll("[data-bxloja]").forEach(b => b.onclick = () => { const e = LOJA.ents.find(x => x.pedido === Number(b.dataset.bxloja)); if (e) dialogPrestar(e); });
  document.querySelectorAll("[data-denovo]").forEach(b => b.onclick = () => entregarDeNovo(LOJA.ents.find(x => x.pedido === Number(b.dataset.denovo))));
  document.querySelectorAll("[data-passa]").forEach(b => b.onclick = () => { const e = LOJA.ents.find(x => x.pedido === Number(b.dataset.passa)); passarEntregas(e.motoboy, [e.pedido]); });
  document.querySelectorAll("[data-passarota]").forEach(b => b.onclick = () => passarEntregas(b.dataset.passarota, LOJA.ents.filter(e => e.motoboy === b.dataset.passarota && e.status === "rota").map(e => e.pedido)));
  document.querySelectorAll("[data-zapmb]").forEach(b => { b.onclick = () => zapMotoboy(b.dataset.zapmb); b.oncontextmenu = ev => { ev.preventDefault(); zapMotoboy(b.dataset.zapmb, true); }; });
  document.querySelectorAll("[data-recado]").forEach(b => b.onclick = () => mandaRecado(b.dataset.recado));
  // 17/12: recado e passar rota quase não são usados (último em 11/12): ficam atrás do ⋯
  document.querySelectorAll("[data-maismb]").forEach(b => b.onclick = () => { const n = b.dataset.maismb; MAIS_MB.has(n) ? MAIS_MB.delete(n) : MAIS_MB.add(n); const x = document.querySelector(`[data-maisde="${CSS.escape(n)}"]`); if (x) x.classList.toggle("oculto", !MAIS_MB.has(n)); });
  document.querySelectorAll("[data-faltamb]").forEach(b => b.onclick = () => pendentesPrestar(b.dataset.faltamb));
  document.querySelectorAll("[data-foto]").forEach(b => b.onclick = () => verFoto(Number(b.dataset.foto)));
  document.querySelectorAll("[data-prest]").forEach(b => b.onclick = () => dialogPrestar(LOJA.ents.find(x => x.pedido === Number(b.dataset.prest))));
  $("lojaAvisos").innerHTML = AVISOS.length ? `<h3 style="margin-top:0">🔔 Avisos</h3>` + AVISOS.slice(0, 6).map(a => `<div class="aviso-item ${a.ok ? "" : "ruim"}">${esc(a.txt)} <span class="mini">${hora(a.em)}</span></div>`).join("") : "";
  document.querySelectorAll("[data-focomb]").forEach(c => c.onclick = ev => { if (ev.target.closest("button")) return; focaMotoboy(c.dataset.focomb); });
  document.querySelectorAll("[data-vermb]").forEach(b => b.onclick = () => focaMotoboy(b.dataset.vermb));
  desenhaModoMapa();
  // Balão de um pino aberto (para mudar endereço / mover pino): não redesenha o mapa embaixo dele
  if (!primeiraVista && mapaLoja._popup && mapaLoja.hasLayer(mapaLoja._popup)) return;
  if (COMPARA) return desenhaCompara();
  if (compCtl) compCtl.getContainer().classList.add("oculto");
  if (FOCO_MB) return desenhaFoco();
  if (focoCtl) focoCtl.getContainer().classList.add("oculto");
  // mapa: "Rota atual" mostra só o que está na rua agora; "Dia todo" mostra tudo do dia
  camLoja.clearLayers();
  const pts = [];
  MOTOBOYS.forEach(m => {
    const ini = MAPA_DIA ? null : inicioRotaAtual(m.nome);
    if (!MAPA_DIA && !ini) return;
    const t = trilha.filter(x => x.motoboy === m.nome && (!ini || new Date(x.em) >= ini)).map(x => [Number(x.lat), Number(x.lng)]);
    if (t.length > 1) L.polyline(t, { color: m.cor, weight: 4, opacity: .6 }).addTo(camLoja);
  });
  ents.filter(e => MAPA_DIA || daRotaAtual(e)).forEach(e => {
    if (e.lat == null) return;
    const cor = e.status === "entregue" ? "#0E7C3A" : e.status === "rota" ? "#e67e00" : "#c62828";
    pts.push([e.lat, e.lng]);
    L.marker([e.lat, e.lng], { icon: iconeEntrega(cor, e.motoboy ? e.motoboy[0] : "?") }).addTo(camLoja)
      .bindPopup(`<b>${esc(e.nome)}</b><br>${esc(e.endereco)}<br>Pedido ${e.pedido} · ${esc(e.motoboy)}<br>${esc({ rota: "Na rota", entregue: "Entregue " + hora(e.finalizado_em), nao_entregue: "Não entregue" }[e.status] || "")}` + botoesPino(e));
  });
  pend.forEach(d => {
    if (d.lat == null) return;
    pts.push([d.lat, d.lng]);
    L.marker([d.lat, d.lng], { icon: iconeEntrega("#607d8b", "•") }).addTo(camLoja).bindPopup(`<b>${esc(d.nome)}</b><br>${esc(d.endereco)}<br>Pedido ${d.pedido} · aguardando motoboy` + botoesPino(d));
  });
  pos.forEach(p => {
    const ll = [Number(p.lat), Number(p.lng)]; pts.push(ll);
    L.marker(ll, { icon: iconeMotoboy(corMb(p.motoboy), p.motoboy[0], velMb(p)), zIndexOffset: 1000 }).addTo(camLoja)
      .bindPopup(popMb(p.motoboy, p));
  });
  if (primeiraVista && pts.length) { mapaLoja.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); primeiraVista = false; }
}
// Velocidade do motoboy (o GPS do celular manda em m/s). Só vale se a posição é recente (até 2 min);
// acima de VEL_LIMITE fica vermelho. Na cidade o limite das avenidas é 60 km/h.
const VEL_LIMITE = 60;
function velMb(p) {
  if (!p || Date.now() - new Date(p.em).getTime() > 2 * 60000) return null;
  const k = Math.round(Number(p.velocidade || 0) * 3.6);
  return { kmh: k, txt: k < 5 ? "parado" : k + " km/h", cls: k >= VEL_LIMITE ? "rapido" : k < 5 ? "parado" : "" };
}
function seloVel(p) { const v = velMb(p); return v ? `<span class="vel ${v.cls}">${v.cls === "rapido" ? "⚠️ " : ""}${v.txt}</span>` : ""; }
// Máxima do dia e quantas vezes passou do limite (pontos seguidos acima contam 1 vez).
function velDia(nome, desde) {
  let max = 0, acima = 0, antes = false;
  LOJA.trilha.forEach(x => { if (x.motoboy !== nome || (desde && new Date(x.em) < desde)) return;
    const k = Number(x.velocidade || 0) * 3.6; if (k > max) max = k;
    const a = k >= VEL_LIMITE; if (a && !antes) acima++; antes = a; });
  return { max: Math.round(max), acima };
}
function popMb(nome, p) { const v = velMb(p);
  return `<b>${esc(nome)}</b><br>${haQuanto(p.em)} (${hora(p.em)})${v ? "<br>" + seloVel(p) : ""}`; }
// Online = o celular mandou GPS nos últimos 5 minutos (o app manda pelo menos 1 vez por minuto enquanto está aberto ou em segundo plano).
function online(p) { return !!p && Date.now() - new Date(p.em).getTime() < 5 * 60000; }
// Quadro do motoboy no mapa pode ser diminuído (Wellington 16/12: atrapalhava a visão); abre de novo tocando no nome.
function mudaFocoMin(min, semDesenhar) {
  FOCO_MIN = min; localStorage.setItem("ent_focoMin", min ? "1" : "0");
  if (!semDesenhar) desenhaLoja();
}
// Tela cheia só com o mapa e os motoboys em tempo real (TV da loja / apresentação).
function criaTelaCheia() {
  const C = L.Control.extend({ onAdd() { const d = L.DomUtil.create("div", "tv-ctl"); L.DomEvent.disableClickPropagation(d);
    d.innerHTML = `<button class="tv-bt" title="Mostrar só o mapa, em tela cheia">⛶ Tela cheia</button>`; d.querySelector("button").onclick = () => telaCheia(!TV); return d; } });
  tvCtl = new C({ position: "topright" }).addTo(mapaLoja);
  const L2 = L.Control.extend({ onAdd() { const d = L.DomUtil.create("div", "tv-legenda oculto"); L.DomEvent.disableClickPropagation(d); return d; } });
  tvCtl.legenda = new L2({ position: "bottomright" }).addTo(mapaLoja);
  const toque = () => { TOQUE_MAPA = Date.now(); };
  mapaLoja.on("dragstart", toque); mapaLoja.getContainer().addEventListener("wheel", toque, { passive: true }); mapaLoja.getContainer().addEventListener("touchstart", toque, { passive: true });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && TV) telaCheia(false, true); });
}
function telaCheia(on, jaSaiu) {
  TV = on; $("telaLoja").classList.toggle("tv", on);
  if (on) { FOCO_MB = null; COMPARA = null; } // tela cheia começa com todos os motoboys
  tvCtl.getContainer().querySelector("button").textContent = on ? "✕ Sair da tela cheia" : "⛶ Tela cheia";
  try {
    if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && !jaSaiu && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  } catch (e) {}
  TOQUE_MAPA = 0; primeiraVista = true;
  setTimeout(() => { mapaLoja.invalidateSize(); desenhaLoja(); }, 150);
}
// Legenda da tela cheia: um botão por motoboy (cor, entregues, na rota, online); tocar mostra só ele.
function desenhaLegendaTv() {
  if (!tvCtl) return;
  const d = tvCtl.legenda.getContainer(); d.classList.toggle("oculto", !TV);
  if (!TV) return;
  const mbs = MOTOBOYS.filter(m => !ehTeste(m) && (LOJA.ents.some(e => e.motoboy === m.nome) || LOJA.pos.some(p => p.motoboy === m.nome)));
  const tot = LOJA.ents.filter(e => e.status === "entregue").length, rua = LOJA.ents.filter(e => e.status === "rota").length;
  d.innerHTML = `<div class="tv-tot"><b>${tot}</b> entregues hoje · <b>${rua}</b> na rua · <b>${LOJA.pend.length}</b> aguardando · ${hora(new Date())}</div>`
    + mbs.map(m => { const p = LOJA.pos.find(x => x.motoboy === m.nome), minhas = LOJA.ents.filter(e => e.motoboy === m.nome);
      return `<button class="tv-mb${FOCO_MB === m.nome ? " ativo" : ""}" data-tvmb="${esc(m.nome)}"><span class="bolinha" style="background:${esc(m.cor)}"></span><b>${esc(m.nome)}</b>
        <span>${minhas.filter(e => e.status === "entregue").length} ✓ · ${minhas.filter(e => e.status === "rota").length} na rua</span>${online(p) ? '<span class="online">●</span>' : '<span class="offline">○</span>'}</button>`; }).join("");
  d.querySelectorAll("[data-tvmb]").forEach(b => b.onclick = () => focaMotoboy(b.dataset.tvmb));
}
function criaFocoMapa() {
  const C = L.Control.extend({ onAdd() { const d = L.DomUtil.create("div", "foco-mapa oculto"); L.DomEvent.disableClickPropagation(d); return d; } });
  focoCtl = new C({ position: "topleft" }).addTo(mapaLoja);
}
// Rota atual de um motoboy = desde o bipe mais antigo do que ainda está na rua com ele.
function inicioRotaAtual(nome) {
  const r = LOJA.ents.filter(e => e.motoboy === nome && e.status === "rota" && e.bipado_em).map(e => new Date(e.bipado_em).getTime());
  return r.length ? new Date(Math.min(...r) - 2 * 60000) : null;
}
function daRotaAtual(e) { const ini = inicioRotaAtual(e.motoboy); return !!ini && e.bipado_em && new Date(e.bipado_em) >= ini; }
function desenhaModoMapa() {
  if (!modoCtl) {
    const C = L.Control.extend({ onAdd() { const d = L.DomUtil.create("div", "modo-mapa"); L.DomEvent.disableClickPropagation(d); return d; } });
    modoCtl = new C({ position: "bottomleft" }).addTo(mapaLoja);
  }
  const d = modoCtl.getContainer();
  d.innerHTML = `<button class="${MAPA_DIA ? "" : "ativo"}" data-modo="rota">🛵 Rota atual</button><button class="${MAPA_DIA ? "ativo" : ""}" data-modo="dia">📅 Entregas do dia</button>`;
  d.querySelectorAll("[data-modo]").forEach(b => b.onclick = () => mudaModoMapa(b.dataset.modo === "dia"));
}
function mudaModoMapa(dia) { MAPA_DIA = dia; primeiraVista = true; desenhaLoja(); }
function focaMotoboy(nome) {
  COMPARA = null;
  FOCO_MB = FOCO_MB === nome ? null : nome;
  if (FOCO_MB) mudaFocoMin(false, true);
  primeiraVista = true; desenhaLoja();
}
// Mapa só de um motoboy: entregas feitas (verde), problema (vermelho), rota que falta na ordem (laranja numerada), caminho do dia e onde ele está.
function desenhaFoco() {
  const nome = FOCO_MB, cor = corMb(nome);
  const doDia = LOJA.ents.filter(e => e.motoboy === nome), p = LOJA.pos.find(x => x.motoboy === nome);
  const ini = MAPA_DIA ? null : inicioRotaAtual(nome);
  const minhas = MAPA_DIA ? doDia : doDia.filter(e => ini && e.bipado_em && new Date(e.bipado_em) >= ini);
  const feitas = minhas.filter(e => e.status === "entregue"), prob = minhas.filter(e => e.status === "nao_entregue");
  const faltam = minhas.filter(e => e.status === "rota").sort((a, b) => (a.ordem || 999) - (b.ordem || 999) || String(a.bipado_em).localeCompare(String(b.bipado_em)));
  camLoja.clearLayers();
  const pts = [];
  const t = MAPA_DIA || ini ? LOJA.trilha.filter(x => x.motoboy === nome && (!ini || new Date(x.em) >= ini)).map(x => [Number(x.lat), Number(x.lng)]) : [];
  if (t.length > 1) { L.polyline(t, { color: "#fff", weight: 7, opacity: .7 }).addTo(camLoja); L.polyline(t, { color: cor, weight: 4, opacity: .95 }).addTo(camLoja).bindPopup("Caminho que " + esc(nome) + " fez hoje"); t.forEach(x => pts.push(x)); }
  const pop = e => `<b>${esc(e.nome)}</b><br>${esc(e.endereco || "")}<br>Pedido ${e.pedido} · ${esc(N.PAG_ROTULO[e.forma_pag] || N.PAG_ROTULO[e.pag] || "")}<br>${esc({ rota: "Falta entregar", entregue: "Entregue " + hora(e.finalizado_em), nao_entregue: "Não entregue: " + (e.motivo || "") }[e.status] || "")}`;
  feitas.concat(prob).forEach(e => { if (e.lat == null) return; pts.push([e.lat, e.lng]);
    L.marker([e.lat, e.lng], { icon: iconeEntrega(e.status === "entregue" ? "#0E7C3A" : "#c62828", e.status === "entregue" ? "✓" : "!") }).addTo(camLoja).bindPopup(pop(e)); });
  faltam.forEach(e => { if (e.lat != null) pts.push([e.lat, e.lng]); });
  desenhaFaltam(camLoja, p ? { lat: Number(p.lat), lng: Number(p.lng) } : null, faltam, (e, dist) => pop(e) + (dist ? `<br><b>A ${dist}</b> de onde ele está` : "") + botoesPino(e));
  if (p) { const ll = [Number(p.lat), Number(p.lng)]; pts.push(ll);
    L.marker(ll, { icon: iconeMotoboy(cor, "🛵", velMb(p)), zIndexOffset: 1000 }).addTo(camLoja).bindPopup(popMb(nome, p)); }
  const sem = minhas.filter(e => e.lat == null).length;
  const d = focoCtl.getContainer(); d.classList.remove("oculto"); d.classList.toggle("min", FOCO_MIN);
  if (FOCO_MIN) {
    d.innerHTML = `<button class="foco-abre" title="Abrir os dados de ${esc(nome)}"><span class="bolinha" style="background:${esc(cor)}"></span><b>${esc(nome)}</b> <span class="mini">${feitas.length} ✓ · ${faltam.length} faltam</span> ▸</button>`;
    d.querySelector(".foco-abre").onclick = () => mudaFocoMin(false);
  } else {
  d.innerHTML = `<div class="tit"><span class="bolinha" style="background:${esc(cor)}"></span><b>${esc(nome)}</b> ${online(p) ? '<span class="online">● online</span>' : '<span class="offline">○ sem sinal</span>'}<button class="foco-min" title="Diminuir">–</button></div>
    <div class="mini"><b>${MAPA_DIA ? "Dia todo" : ini ? "Rota atual (saiu " + hora(ini.getTime() + 2 * 60000) + ")" : "Sem rota na rua agora"}</b>${MAPA_DIA ? "" : ` · no dia: ${doDia.filter(e => e.status === "entregue").length} entregues`}</div>
    ${(() => { const vd = velDia(nome, ini); return p ? `<div class="mini">${online(p) ? "Agora: " + (seloVel(p) || "sem leitura") + " · " : ""}máx ${MAPA_DIA ? "do dia" : "da rota"}: <b>${vd.max} km/h</b>${vd.acima ? ` · <span style="color:#c62828;font-weight:700">${vd.acima}x acima de ${VEL_LIMITE}</span>` : ""}</div>` : ""; })()}
    <div class="nums"><span><b>${feitas.length}</b> entregues</span><span><b>${faltam.length}</b> faltam</span>${prob.length ? `<span style="color:#c62828"><b>${prob.length}</b> problema</span>` : ""}</div>
    ${faltam[0] ? `<div class="mini">Próxima: ${esc(faltam[0].nome)}</div>` : ""}${sem ? `<div class="mini">${sem} pedido(s) sem local no mapa</div>` : ""}
    <div class="mini">${p ? "GPS " + haQuanto(p.em) : "sem GPS hoje"} · — caminho feito · <span style="color:#e69500">━ rota que falta</span> · toque no pino para mudar</div>
    <div class="linha"><button class="bt sec" id="focoTodos">Ver todos os motoboys</button><button class="bt sec" id="focoSeguiu">🧭 Seguiu a rota?</button></div>`;
  d.querySelector("#focoTodos").onclick = () => focaMotoboy(nome);
  d.querySelector("#focoSeguiu").onclick = () => abrirSeguiu(nome);
  d.querySelector(".foco-min").onclick = () => mudaFocoMin(true);
  }
  if (primeiraVista && pts.length) { mapaLoja.fitBounds(pts, { padding: [50, 50], maxZoom: 16 }); primeiraVista = false; }
}
// Prioridade (pedido do Alessandro, 07/12): o cliente pediu urgência. O pedido sai na próxima rota automática na hora
// (sem esperar 7 pedidos nem 20 min) e fica em 1º na ordem, também no app do motoboy. Fica gravado em entregas.evento.
// "Conferir": pedidos FINALIZADOS há mais de 24 h úteis sem motoboy (12/12: 11 pedidos de 09–11/12 rodavam nas rotas automáticas).
// A loja diz o que aconteceu: entregue por fora, virou retirada, ou manda na rota (⭐ prioridade traz de volta).
function desenhaConferir() {
  const box = $("lojaConferir"); if (!box) return;
  const l = LOJA.conferir || [];
  box.innerHTML = !l.length ? "" : `<details class="mbcard" style="border-left:4px solid #e65100"><summary style="cursor:pointer"><b>🔎 Conferir: ${l.length} pedido${l.length > 1 ? "s" : ""} antigo${l.length > 1 ? "s" : ""} sem motoboy</b>
    <span class="mini">(finalizado${l.length > 1 ? "s" : ""} há mais de ${N.CONFERIR_HORAS} h, fora das rotas automáticas)</span></summary>
    ${l.length > 1 ? `<button class="bt sec" id="btConfEnt" style="padding:5px 10px;font-size:13px;margin:6px 0;color:#0E7C3A;border-color:#0E7C3A">✔ Vários já foram entregues</button>` : ""}
    <table class="tab"><tr><th>Pedido</th><th>Cliente / endereço</th><th>O que aconteceu?</th></tr>${l.map(d => `<tr>
      <td>${d.pedido}<div class="mini">${esc(String(d.emissao || "").slice(8, 10) + "/" + String(d.emissao || "").slice(5, 7))} · ${esc(N.PAG_ROTULO[d.pag] || "")}</div></td>
      <td><b>${esc(d.nome)}</b><div class="mini">${esc(d.endereco || d.referencia || "")}</div></td>
      <td><button class="bt sec" style="padding:3px 6px;font-size:12px;margin:1px" data-cfent="${d.pedido}">✔ Já foi entregue</button><button class="bt sec" style="padding:3px 6px;font-size:12px;margin:1px" data-cfret="${d.pedido}">🏬 Retirada</button><button class="bt pri" style="padding:3px 6px;font-size:12px;margin:1px" data-cfrota="${d.pedido}">⭐ Mandar na rota</button></td></tr>`).join("")}</table></details>`;
  const ach = n => l.find(d => d.pedido === Number(n));
  if ($("btConfEnt")) $("btConfEnt").onclick = () => jaEntregues(l.map(d => d.pedido));
  box.querySelectorAll("[data-cfent]").forEach(b => b.onclick = () => { const d = ach(b.dataset.cfent); entreguePorFora(d.pedido, d.pag, d.total); });
  box.querySelectorAll("[data-cfret]").forEach(b => b.onclick = () => { const d = ach(b.dataset.cfret); virouRetirada(d.pedido, d.nome || ""); });
  box.querySelectorAll("[data-cfrota]").forEach(b => b.onclick = () => marcaPrioridade(Number(b.dataset.cfrota)));
}
// ---- Dia/horário que o cliente pediu (Wellington 20/12) ----
// Vem da observação ("ATE AS 11H", "APOS 15:00", "AMANHA PRIMEIRA ROTA"...) ou a loja marca no botão ⏰ (evento 'horario').
function estHor(d, agora) { return d && d.horario ? N.estadoHorario(d.horario, agora || Date.now()) : null; }
const COR_HOR = { atrasado: "#c62828", urgente: "#e65100", agendado: "#305186", liberado: "#6a1b9a" };
function chipHorario(d) {
  const e = estHor(d); if (!e) return "";
  const pill = (txt, fundo, cor) => `<span style="display:inline-block;background:${fundo};color:${cor || "#fff"};border-radius:10px;padding:1px 8px;font-size:12px;font-weight:700;margin:2px 3px 0 0">${txt}</span>`;
  return pill(esc(e.rotulo) + (e.fase === "atrasado" ? " · passou" : e.fase === "urgente" ? " · vence logo" : ""), COR_HOR[e.fase] || "#305186") +
    (e.duvida ? pill("conferir horário", "#ffb300", "#000") : "");
}
// Lista da loja: o que tem hora para chegar ("até X") vai para cima, o que vence primeiro antes
function ordemPendHorario(l) {
  const agora = Date.now(), v = d => { const e = estHor(d, agora); return e && e.venceEm != null ? e.venceEm : null; };
  const com = l.filter(d => v(d) != null).sort((a, b) => v(a) - v(b));
  return com.concat(l.filter(d => v(d) == null));
}
function quandoLibera(ms) {
  const d = new Date(ms - 3 * 3600e3), hoje = hojeLocal(), dia = d.toISOString().slice(0, 10);
  const hh = String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
  const amanha = new Date(Date.parse(hoje) + 864e5).toISOString().slice(0, 10);
  return dia === hoje ? "hoje " + hh : dia === amanha ? "amanhã " + hh : dia.slice(8, 10) + "/" + dia.slice(5, 7) + " " + hh;
}
function tabelaAgendados() {
  const ag = (LOJA.agendados || []).slice().sort((a, b) => estHor(a).liberaEm - estHor(b).liberaEm);
  if (!ag.length) return "";
  return `<div style="margin-top:12px;padding:8px;border:1px dashed #305186;border-radius:8px;background:#f4f6fb">
    <b style="color:#305186">⏰ Agendados (${ag.length})</b> <span class="mini">o cliente pediu dia/horário mais tarde. Entram sozinhos em "Aguardando rota" ${N.HORARIO.ANTES} min antes.</span>
    <table class="tab" style="margin-top:6px"><tr><th>Pedido</th><th>Cliente / horário</th><th></th></tr>${ag.map(d => { const e = estHor(d); return `<tr>
      <td data-verped="${d.pedido}" style="cursor:pointer"><b style="color:#305186;text-decoration:underline dotted">${d.pedido}</b><div class="mini">${esc(N.PAG_ROTULO[d.pag] || "")}</div></td>
      <td><b>${esc(d.nome)}</b><br>${chipHorario(d)}<div class="mini">Entra na fila ${esc(quandoLibera(e.liberaEm))} · ${esc(d.endereco || d.referencia || "")}</div></td>
      <td><button class="bt sec" style="padding:3px 6px;font-size:12px;margin:1px" data-hor="${d.pedido}">✏️ Ajustar</button><button class="bt sec" style="padding:3px 6px;font-size:12px;margin:1px" data-horlibera="${d.pedido}" title="Tira o horário: o pedido vai já para Aguardando rota">Sai já</button></td></tr>`; }).join("")}</table></div>`;
}
function linhaHorarioMotoboy(i) {
  const e = estHor(i); if (!e) return "";
  const forte = e.fase === "urgente" || e.fase === "atrasado";
  return `<div class="st ${forte ? "nao_entregue" : "rota"}">⏰ Cliente pediu: <b>${esc(e.rotulo.replace(/^⏰\s*/, ""))}</b>${e.fase === "atrasado" ? " · já passou, avise o cliente" : e.fase === "urgente" ? " · entregue primeiro" : e.fase === "agendado" ? " · ainda é cedo, deixe para o fim" : ""}</div>`;
}
async function gravaHorario(n, dados) {
  await sql("insert into entregas.evento(tipo, pedido, dados) values ('horario', $1, $2::jsonb)", [n, JSON.stringify(Object.assign({ de: "loja" }, dados))]);
}
async function ajustaHorario(n) {
  const todos = [].concat(LOJA.pendTodos || [], LOJA.agendados || [], LOJA.conferir || [], LOJA.ents || []);
  let d = todos.find(x => x.pedido === n);
  if (!d) { const r = (await sql(`select p.*, (select ev.dados from entregas.evento ev where ev.tipo = 'horario' and ev.pedido = p.pedido order by ev.id desc limit 1) as horario_loja
      from entregas.v_pedidos_todos p where p.pedido = $1`, [n]).catch(() => []))[0]; d = r ? N.lerPedido(r) : { pedido: n }; }
  const h = d.horario || {}, hoje = hojeLocal(), amanha = new Date(Date.parse(hoje) + 864e5).toISOString().slice(0, 10);
  const hm = m => m == null ? "" : String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  const tipo0 = h.tipo === "periodo" ? (h.fim != null ? "ate" : "apos") : h.tipo || "dia";
  janela(`<h2>⏰ Dia e horário do pedido ${n}</h2>
    <p class="mini">${esc(d.nome || "")}${h.fonte === "obs" ? " · lido da observação" : h.fonte === "loja" ? " · marcado pela loja" : ""}</p>
    ${d.obs ? `<details${h.fonte === "obs" || h.duvida ? " open" : ""}><summary class="mini">Observação do pedido</summary><pre style="white-space:pre-wrap;font-size:13px">${esc(d.obs)}</pre></details>` : ""}
    <label>Dia</label><div class="opcoes"><button class="bt sec" data-hd="${hoje}">Hoje</button><button class="bt sec" data-hd="${amanha}">Amanhã</button><input type="date" id="hDia" value="${esc(h.dia || hoje)}" style="font-size:16px;padding:6px"></div>
    <label>Horário</label><select id="hTipo" style="font-size:16px;padding:6px;width:100%">
      <option value="dia">Qualquer hora do dia</option><option value="ate">Até (chegar até)</option><option value="apos">Depois de</option><option value="as">Às (hora marcada)</option><option value="entre">Entre</option></select>
    <div id="hHoras" style="margin-top:6px"><input type="time" id="hH1" value="${hm(tipo0 === "ate" ? h.fim : h.ini)}" style="font-size:16px;padding:6px"> <span id="hE">e</span> <input type="time" id="hH2" value="${hm(h.fim)}" style="font-size:16px;padding:6px"></div>
    <p class="mini">Depois de / às / entre: o pedido fica em ⏰ Agendados e entra em Aguardando rota ${N.HORARIO.ANTES} min antes. Até: vai para o topo da lista e o painel avisa se estiver perto de vencer.</p>
    <div class="linha-bt" style="flex-wrap:wrap"><button class="bt pri" id="hSalva">Salvar</button><button class="bt sec" id="hLimpa">Sem horário (sai já)</button>${h.fonte === "loja" ? `<button class="bt sec" id="hObs">Usar o da observação</button>` : ""}<button class="bt sec" id="jNao">Cancelar</button></div>`, c => {
    const tp = c.querySelector("#hTipo"); tp.value = tipo0;
    const mostra = () => { const t = tp.value; c.querySelector("#hHoras").style.display = t === "dia" ? "none" : "";
      c.querySelector("#hH2").style.display = c.querySelector("#hE").style.display = t === "entre" ? "" : "none"; };
    tp.onchange = mostra; mostra();
    c.querySelectorAll("[data-hd]").forEach(b => b.onclick = () => c.querySelector("#hDia").value = b.dataset.hd);
    c.querySelector("#jNao").onclick = fechaJanela;
    const fim = async (dados, msg) => { try { await gravaHorario(n, dados); fechaJanela(); toast(msg, 4500); atualizaLoja(); } catch (e) { toast("Erro: " + e.message); } };
    c.querySelector("#hLimpa").onclick = () => fim({ limpar: true }, "Pedido " + n + " sem horário: vai para Aguardando rota");
    if (c.querySelector("#hObs")) c.querySelector("#hObs").onclick = () => fim({ obs: true }, "Pedido " + n + ": voltou a valer o horário da observação");
    c.querySelector("#hSalva").onclick = () => {
      const t = tp.value, dia = c.querySelector("#hDia").value, min = v => { const m = /^(\d\d):(\d\d)/.exec(v || ""); return m ? +m[1] * 60 + +m[2] : null; };
      const a = min(c.querySelector("#hH1").value), b = min(c.querySelector("#hH2").value);
      if (!/^\d{4}-\d\d-\d\d$/.test(dia)) return toast("Escolha o dia");
      if (t !== "dia" && a == null) return toast("Preencha o horário");
      if (t === "entre" && (b == null || b <= a)) return toast("No 'entre', o segundo horário tem que ser depois do primeiro");
      const dados = { tipo: t, dia, ini: t === "ate" || t === "dia" ? null : a, fim: t === "ate" ? a : t === "as" ? a + 15 : t === "entre" ? b : null };
      const e = N.estadoHorario(dados);
      fim(dados, "⏰ Pedido " + n + ": " + e.rotulo.replace(/^⏰\s*/, "") + (e.fase === "agendado" ? " · fica em Agendados até " + quandoLibera(e.liberaEm) : ""));
    };
  });
}
document.addEventListener("click", ev => {
  const b = ev.target.closest && ev.target.closest("[data-hor],[data-horlibera]"); if (!b) return;
  if (b.dataset.hor) return ajustaHorario(Number(b.dataset.hor));
  const n = Number(b.dataset.horlibera);
  pergunta("Sair já?", "Tirar o horário do pedido " + n + " e mandar já para Aguardando rota?", "Sair já").then(ok => ok && gravaHorario(n, { limpar: true }).then(() => { toast("Pedido " + n + " foi para Aguardando rota"); atualizaLoja(); }).catch(e => toast("Erro: " + e.message)));
});
async function marcaPrioridade(pedido) {
  const d = (LOJA.pendTodos || LOJA.pend).concat(LOJA.conferir || []).find(x => x.pedido === pedido); if (!d) return;
  const on = !d.prioridade;
  try {
    await sql("insert into entregas.evento(tipo, pedido, dados) values ('prioridade', $1, $2::jsonb)", [pedido, JSON.stringify({ on, de: "loja" })]);
    d.prioridade = on; toast(on ? "⭐ Pedido " + pedido + " com prioridade: sai primeiro na rota" : "Prioridade tirada do pedido " + pedido);
    atualizaLoja();
  } catch (e) { toast("Erro: " + e.message); }
}
async function lojaAtribui(pedido, mb) {
  const d = LOJA.pend.find(x => x.pedido === pedido);
  if (!await pergunta("Passar para " + mb, "Colocar o pedido " + pedido + (d ? " (" + d.nome + ")" : "") + " na rota de " + mb + "? O cliente recebe o aviso de que saiu para entrega. Se já foi entregue, volte e use o botão verde \"Já foi entregue\".", "Colocar")) return;
  try {
    await sql(`insert into entregas.entrega(pedido, motoboy, pag_previsto, valor_pedido, dispositivo, troco_levado) values ($1,$2,$3,$4,'loja',$5)
      on conflict (pedido) where status <> 'cancelada' do nothing`, [pedido, mb, d ? d.pag : null, d ? d.total : null, d && d.trocoLevar ? d.trocoLevar : null]);
    await sql("insert into entregas.evento(motoboy, tipo, pedido) values ($1,'atribuido_pela_loja',$2)", [mb, pedido]);
    toast("Pedido " + pedido + " com " + mb); atualizaLoja();
  } catch (e) { toast("Erro: " + e.message); }
}
/* ----- gestor: WhatsApp, recado e montar rotas ----- */
// Telefone do motoboy fica no banco (entregas.motoboy.telefone): o gestor usa no botão WhatsApp e a 1ª mensagem ao cliente
// ("saiu para entrega") leva o nome e o telefone dele (Wellington 08/12).
// Versão do app de cada motoboy: laranja quando está atrás da mais nova em uso. Apps até 1.0.75 não mandavam a versão.
const cmpVersao = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let k = 0; k < 3; k++) { if ((x[k] || 0) !== (y[k] || 0)) return (x[k] || 0) - (y[k] || 0); } return 0; };
function seloVersao(m) {
  if (ehTeste(m)) return "";
  const mais = MOTOBOYS.map(x => x.versao_app).filter(Boolean).sort(cmpVersao).pop();
  if (!m.versao_app) return mais ? ` · <b style="color:#e65100" title="App antigo: atualize para a ${esc(mais)}">⚠️ app antigo</b>` : "";
  const velho = mais && cmpVersao(m.versao_app, mais) < 0;
  return ` · <span ${velho ? `style="color:#e65100;font-weight:bold" title="Desatualizado: a mais nova em uso é a ${esc(mais)}"` : 'title="Versão do app"'}>${velho ? "⚠️ " : ""}v${esc(m.versao_app)}</span>`;
}
function zapMotoboy(mb, trocar) {
  const m = MOTOBOYS.find(x => x.nome === mb) || {};
  let f = trocar ? "" : (m.telefone || localStorage.getItem("ent_fone_" + mb) || "");
  if (f && !m.telefone) salvaFoneMotoboy(mb, f);
  if (!f) return janela(`<h2>WhatsApp de ${esc(mb)}</h2><p>Digite o celular com DDD. Fica guardado no sistema e vai na mensagem de "saiu para entrega" que o cliente recebe.</p><input id="jFone" type="tel" placeholder="83 9 9999-9999" value="${esc(m.telefone || "")}">
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">Guardar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jSim").onclick = async () => { const v = c.querySelector("#jFone").value.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, ""); if (v.length < 10) return toast("Número incompleto");
      await salvaFoneMotoboy(mb, v); fechaJanela(); toast("📞 Telefone de " + mb + " guardado"); if (!trocar) zapMotoboy(mb); };
  });
  abreExterno("https://wa.me/55" + f.replace(/^55/, ""));
}
async function salvaFoneMotoboy(mb, v) {
  localStorage.setItem("ent_fone_" + mb, v);
  const m = MOTOBOYS.find(x => x.nome === mb); if (m) m.telefone = v;
  await sql("update entregas.motoboy set telefone = $2 where nome = $1", [mb, v]).catch(e => toast("Erro ao guardar: " + e.message));
}
function mandaRecado(mb) {
  janela(`<h2>Recado para ${esc(mb)}</h2><p class="mini">Aparece na tela do app dele, mesmo com o app fechado (aviso no celular).</p><textarea id="jTxt" rows="3" style="width:100%"></textarea>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">Mandar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jSim").onclick = async () => {
      const t = c.querySelector("#jTxt").value.trim(); if (!t) return;
      try { await sql("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb)", [mb, JSON.stringify({ texto: t, de: "loja" })]); fechaJanela(); toast("Recado enviado para " + mb); }
      catch (e) { toast("Erro: " + e.message); }
    };
  });
}
async function lojaCancela(pedido) {
  if (!await pergunta("Tirar da rota", "Cancelar o registro do pedido " + pedido + "? Ele volta para a lista de espera.", "Cancelar registro", "Voltar")) return;
  try {
    await sql("update entregas.entrega set status = 'cancelada', motivo = 'cancelado pela loja', atualizado_em = now() where pedido = $1 and status <> 'cancelada'", [pedido]);
    toast("Registro cancelado"); atualizaLoja();
  } catch (e) { toast("Erro: " + e.message); }
}
/* ----- Gestor: óleo e manutenção da frota (o gestor acompanha tudo) ----- */
let FROTA = [], FROTA_EM = 0;
async function carregaFrota() {
  if (Date.now() - FROTA_EM < 5 * 60000) return; FROTA_EM = Date.now();
  try {
    const [a, m] = await Promise.all([sql("select motoboy, placa, em, km from entregas.abastecimento where km > 0"),
      sql("select motoboy, placa, em, km, tipo, proxima_km, valor from entregas.manutencao")]);
    FROTA = N.frotaOleo(a, m);
  } catch (e) { FROTA_EM = 0; }
}
const frotaDe = m => FROTA.find(f => f.chave === N.chaveVeiculo(m.placa, m.nome)) || FROTA.find(f => f.motoboy === m.nome && !f.placa);
function seloOleo(m) {
  if (ehTeste(m)) return "";
  const f = frotaDe(m); if (!f || !["perto", "trocar", "atrasado"].includes(f.status.nivel)) return "";
  return ` · <b style="color:${f.status.cor}" title="${esc(f.status.texto)}">🛢️ ${f.status.nivel === "perto" ? "óleo: faltam " + Math.round(f.status.faltam) + " km" : f.status.nivel === "trocar" ? "trocar óleo" : "óleo atrasado"}</b>`;
}
async function frotaJanela() {
  FROTA_EM = 0; await carregaFrota();
  const mbs = MOTOBOYS.filter(m => !ehTeste(m));
  let ls = [];
  try { ls = await sql("select id, motoboy, placa, em, tipo, descricao, km, valor, cupom, oficina, proxima_km, por, jpeg is not null as tem_foto from entregas.manutencao where tipo <> 'km' and em > now() - interval '120 days' order by em desc limit 300"); } catch (e) {}
  const linhas = mbs.map(m => ({ m, f: frotaDe(m) })).concat(FROTA.filter(f => !mbs.some(m => frotaDe(m) === f)).map(f => ({ m: { nome: f.motoboy, placa: f.placa }, f })));
  const km = v => v ? Number(v).toLocaleString("pt-BR") : "—";
  janela(`<h2>🔧 Manutenção e óleo das motos</h2>
    <div class="mini">Óleo: ideal a cada ${km(N.OLEO.intervalo)} km, no máximo ${km(N.OLEO.intervalo + N.OLEO.tolerancia)} km; aviso quando faltam ${N.OLEO.aviso} km. KM atual = último KM que o motoboy informou (abastecimento ou manutenção).</div>
    <table class="tab rel"><tr><th>Moto</th><th>Motoboy</th><th>KM atual</th><th>Última troca de óleo</th><th>Próxima</th><th>Situação</th><th></th></tr>
    ${linhas.map(({ m, f }) => { const st = f ? f.status : N.statusOleo(0, null); return `<tr><td><b>${esc(m.placa || (m.veiculo === "van" ? "van" : "—"))}</b></td><td>${esc(m.nome)}</td>
      <td>${f && f.kmAtual ? km(f.kmAtual) + `<div class="mini">${new Date(f.kmEm).toLocaleDateString("pt-BR")}</div>` : "—"}</td>
      <td>${f && f.troca ? km(f.troca.km) + `<div class="mini">${new Date(f.troca.em).toLocaleDateString("pt-BR")}</div>` : "—"}</td><td>${st.proxima ? km(st.proxima) : "—"}</td>
      <td><b style="color:${st.cor}">${esc(st.texto)}</b></td><td><button class="bt sec" style="padding:2px 8px;font-size:12px" data-lanca="${esc(m.nome)}" data-placa="${esc(m.placa || "")}">+ Lançar</button></td></tr>`; }).join("")}</table>
    <h3>Serviços registrados (120 dias)</h3>
    ${ls.length ? `<table class="tab rel"><tr><th>Data</th><th>Moto</th><th>Motoboy</th><th>Serviço</th><th>KM</th><th>Valor</th><th>Oficina / nota</th><th></th></tr>
      ${ls.map(r => `<tr><td>${new Date(r.em).toLocaleDateString("pt-BR")} ${hora(r.em)}</td><td>${esc(r.placa || "")}</td><td>${esc(r.motoboy)}${r.por === "gestor" ? '<div class="mini">lançado pela loja</div>' : ""}</td>
        <td>${N.tipoManut(r.tipo).ic} ${esc(N.tipoManut(r.tipo).rotulo)}${r.descricao ? `<div class="mini">${esc(r.descricao)}</div>` : ""}${r.tipo === "oleo" && r.proxima_km ? `<div class="mini">próxima: ${km(r.proxima_km)}</div>` : ""}</td>
        <td>${km(r.km)}</td><td>${N.brl(r.valor || 0)}</td><td class="mini">${esc([r.oficina, r.cupom && "nº " + r.cupom].filter(Boolean).join(" · "))}</td>
        <td>${r.tem_foto === true || r.tem_foto === "t" || r.tem_foto === "true" ? `<button class="bt sec" style="padding:2px 6px;font-size:12px" data-fotoman="${r.id}">📷</button>` : ""}</td></tr>`).join("")}</table>
      <div class="mini">Total: <b>${N.brl(ls.reduce((t, r) => t + Number(r.valor || 0), 0))}</b>. Custo por entrega (combustível + manutenção) fica no Relatório por motoboy.</div>` : `<p class="mini">Nenhum serviço registrado ainda.</p>`}
    <div class="linha-bt"><button class="bt sec" id="jRel">📊 Custo por entrega</button><button class="bt sec" id="jNao">Fechar</button></div>`, c => {
    $("janelaCaixa").classList.add("larga");
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jRel").onclick = () => relatorio();
    c.querySelectorAll("[data-lanca]").forEach(b => b.onclick = () => manutencao(null, { motoboy: b.dataset.lanca, placa: b.dataset.placa || null, gestor: true, depois: frotaJanela }));
    c.querySelectorAll("[data-fotoman]").forEach(b => b.onclick = () => verFotoManut(b.dataset.fotoman));
  }, () => $("janelaCaixa").classList.remove("larga"));
}
async function verFotoManut(id) {
  return fotoDe("manutencao", id, "🔧 Manutenção");
}
$("lojaSair").onclick = () => janela(`<h2>Painel da loja</h2><div class="opcoes" style="grid-template-columns:1fr">
  <button class="bt pri" id="lCustos">💰 Custos e frota</button><button class="bt sec" id="lResp">💬 Respostas dos clientes</button><button class="bt sec" id="lConf">📍 Conferência de endereços</button>
  <button class="bt sec" id="lAtu">🔄 Atualizar agora</button><button class="bt sec" id="lSai">Sair do painel</button><button class="bt sec" id="lF">Fechar</button></div>`, c => {
  c.querySelector("#lAtu").onclick = () => { fechaJanela(); atualizaLoja(); };
  c.querySelector("#lCustos").onclick = () => custosJanela();
  c.querySelector("#lConf").onclick = () => conferenciaEnderecos();
  c.querySelector("#lResp").onclick = () => verRespostas();
  c.querySelector("#lSai").onclick = () => { localStorage.removeItem("ent_modo"); location.reload(); };
  c.querySelector("#lF").onclick = fechaJanela;
});

window.addEventListener("online", () => enviaFila());
inicio();

/* ----- Relatório de aproveitamento por motoboy (dia ou período) ----- */
const dataBR = d => d ? String(d).slice(0, 10).split("-").reverse().join("/") : "";
const num = (v, c = 1) => v == null || !isFinite(v) ? "—" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
let REL = { de: null, ate: null };
// ======== Custos e despesas (Wellington 16/12: "acompanhamento melhor das despesas e gastos") ========
// Tela própria com Hoje / 7 dias / Mês: combustível, manutenção, outras despesas, R$ por entrega e por km,
// frete cobrado x custo, gráfico por dia, alertas de despesa, óleo de cada moto e galeria das fotos dos cupons.
let CUSTO = { de: "", ate: "", per: "mes" };
async function custosJanela() {
  const hoje = diaLoja();
  const periodo = per => { const fim = new Date(hoje + "T12:00:00"), ini = new Date(fim); if (per === "mes") ini.setDate(1); else ini.setDate(ini.getDate() - Number(per)); return [ini.toISOString().slice(0, 10), hoje]; };
  if (!CUSTO.de) [CUSTO.de, CUSTO.ate] = periodo("mes");
  // 17/12 (Wellington): Custos, Relatório, Abastecimentos e Manutenção/óleo juntos numa tela só (antes eram 4 botões no menu ⋮)
  janela(`<h2>💰 Custos e frota</h2>
    <div class="linha" style="margin-bottom:8px"><button class="bt sec" id="cRel2">📊 Relatório por motoboy</button><button class="bt sec" id="cAbast">⛽ Abastecimentos</button><button class="bt sec" id="cManut">🔧 Manutenção e óleo</button><button class="bt sec" id="cReal">🔒 Custo real</button></div>
    <div class="rel-filtro"><button class="bt sec" data-cper="0">Hoje</button><button class="bt sec" data-cper="6">7 dias</button><button class="bt sec" data-cper="mes">Mês</button><button class="bt sec" data-cper="29">30 dias</button>
      <label>De</label><input type="date" id="cDe" value="${CUSTO.de}"><label>Até</label><input type="date" id="cAte" value="${CUSTO.ate}"><button class="bt sec" id="cVer">Ver</button>
      <button class="bt pri" id="cLanca">＋ Lançar despesa</button></div>
    <div id="cCorpo" class="mini">carregando…</div>
    <div class="linha-bt"><button class="bt sec" id="jNao">Fechar</button></div>`, c => {
    $("janelaCaixa").classList.add("larga");
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#cRel2").onclick = () => { REL.de = CUSTO.de; REL.ate = CUSTO.ate; relatorio(); };
    c.querySelector("#cAbast").onclick = () => relatorio(true);
    c.querySelector("#cManut").onclick = () => frotaJanela();
    c.querySelector("#cReal").onclick = () => custoRealJanela();
    c.querySelector("#cLanca").onclick = () => lancaDespesa({ depois: custosJanela });
    const marca = () => c.querySelectorAll("[data-cper]").forEach(b => b.classList.toggle("pri", b.dataset.cper === CUSTO.per));
    const ver = () => { CUSTO.de = c.querySelector("#cDe").value; CUSTO.ate = c.querySelector("#cAte").value; marca(); carregaCustos(c); };
    c.querySelector("#cVer").onclick = () => { CUSTO.per = ""; ver(); };
    c.querySelectorAll("[data-cper]").forEach(b => b.onclick = () => { CUSTO.per = b.dataset.cper; const [d, a] = periodo(b.dataset.cper); c.querySelector("#cDe").value = d; c.querySelector("#cAte").value = a; ver(); });
    ver();
  }, () => $("janelaCaixa").classList.remove("larga"));
}
// ======== 🔒 Custo real (Wellington 24/12): custo por entrega COM salário, só para ele ========
// A senha da loja abre a conexão do banco, então esconder na tela não basta: salários e encargos são cifrados aqui no navegador com a
// senha dele e o banco (entregas.cofre) só guarda o texto cifrado. A senha e os valores abertos ficam só na memória, enquanto a janela está aberta.
const COFRE = { iter: 600000, minimo: 10, ocioso: 5 * 60000 };
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u))), deB64 = t => Uint8Array.from(atob(t), ch => ch.charCodeAt(0));
async function chaveCofre(senha, salt, iter) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
const novaChaveCofre = async senha => { const salt = crypto.getRandomValues(new Uint8Array(16)); return { salt: b64(salt), iter: COFRE.iter, k: await chaveCofre(senha, salt, COFRE.iter) }; };
async function abreCofre(l, senha) {
  const k = await chaveCofre(senha, deB64(l.salt), Number(l.iter));
  const t = new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(l.iv) }, k, deB64(l.ct)));
  return { dados: JSON.parse(t), chave: { salt: l.salt, iter: Number(l.iter), k } };
}
// Texto sempre com tamanho fixo (completa com espaços), para o tamanho do cifrado não dar pista dos valores
async function salvaCofre(chave, dados, saltAntigo) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), t = JSON.stringify(dados);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, chave.k, new TextEncoder().encode(t.padEnd(Math.ceil((t.length + 1) / 4096) * 4096)));
  await sql("insert into entregas.cofre (salt, iter, iv, ct) values ($1, $2, $3, $4)", [chave.salt, chave.iter, b64(iv), b64(ct)]);
  if (saltAntigo) await sql("delete from entregas.cofre where salt = $1", [saltAntigo]); // as versões antigas abririam com a senha antiga
}
async function senhaFraca(s) {
  if (s.length < COFRE.minimo) return `Use pelo menos ${COFRE.minimo} letras e números.`;
  if (!/\d/.test(s) || !/\p{L}/u.test(s)) return "Misture letras e números.";
  if (/mix.?embal|mix.?entreg|wellington|senha|123456/i.test(s) || new Set(s).size < 5) return "Essa é fácil de adivinhar. Escolha outra.";
  if (CFG.dbCifrado) { try { const c = CFG.dbCifrado, k = await chaveCofre(s, deB64(c.salt), c.iter || 200000); await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(c.iv) }, k, deB64(c.ct)); return "Essa é a senha da loja. Escolha uma diferente, que só você saiba."; } catch (e) {} }
  return "";
}
// Campo de texto mascarado (não type=password): o navegador do PC da loja não oferece guardar a senha
const campoSenha = (id, rot) => `<label for="${id}">${rot}</label><input id="${id}" class="segredo" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">`;
async function custoRealJanela() {
  if (!(window.crypto && crypto.subtle)) return toast("Este navegador não consegue abrir a tela protegida.");
  let linhas; // a versão mais nova de cada senha: se alguém "começar de novo" com outra senha, a do Wellington continua abrindo a dele
  try { linhas = await sql("select * from (select distinct on (salt) id, salt, iter, iv, ct from entregas.cofre order by salt, id desc) x order by id desc limit 6"); } catch (e) { return toast("Erro: " + e.message, 5000); }
  const S = { chave: null, dados: null, vivo: true, t: 0 }; // tudo o que é secreto mora aqui e some ao fechar
  const apaga = () => { S.vivo = false; S.chave = S.dados = null; clearTimeout(S.t); ["pointerdown", "keydown", "wheel", "touchmove"].forEach(ev => document.removeEventListener(ev, mexeu, true)); $("janelaCaixa").classList.remove("larga"); };
  const mexeu = () => { clearTimeout(S.t); S.t = setTimeout(() => { if (S.vivo) { fechaJanela(); toast("🔒 Custo real fechado por falta de uso"); } }, COFRE.ocioso); };
  ["pointerdown", "keydown", "wheel", "touchmove"].forEach(ev => document.addEventListener(ev, mexeu, true)); mexeu();
  const enter = (el, f) => el.querySelectorAll("input.segredo").forEach(i => i.onkeydown = e => { if (e.key === "Enter") f(); });
  const erro = (el, t) => { const m = el.querySelector("#rMsg"); if (m) m.textContent = t; };
  janela(`<div id="rCorpo"></div>`, c => linhas.length ? pedeSenha(c.querySelector("#rCorpo")) : criaSenha(c.querySelector("#rCorpo")), apaga);

  function pedeSenha(el) {
    el.innerHTML = `<h2>🔒 Custo real</h2><p>Digite a <b>sua</b> senha (não é a senha da loja).</p>${campoSenha("rS", "Senha")}<div id="rMsg" class="aviso"></div>
      <div class="linha-bt"><button class="bt sec" id="rN">Fechar</button><button class="bt pri" id="rOk">Abrir</button></div><button class="bt sec" id="rEsq" style="margin-top:10px;font-size:13px">Esqueci a senha</button>`;
    const bt = el.querySelector("#rOk");
    const abre = async () => {
      if (bt.disabled) return; bt.disabled = true; erro(el, "Abrindo…");
      try { let r = null; const s = el.querySelector("#rS").value; for (const l of linhas) { try { r = await abreCofre(l, s); break; } catch (e) {} } if (!r) throw new Error("senha"); if (!S.vivo) return; S.chave = r.chave; S.dados = r.dados; tela(el); }
      catch (e) { bt.disabled = false; erro(el, "Senha errada."); }
    };
    bt.onclick = abre; enter(el, abre); el.querySelector("#rN").onclick = fechaJanela; setTimeout(() => { const i = el.querySelector("#rS"); if (i) i.focus(); }, 50);
    el.querySelector("#rEsq").onclick = () => { el.innerHTML = `<h2>Esqueceu a senha?</h2><p>Ninguém consegue recuperar, nem o programa: é isso que protege os salários. Dá para começar de novo com outra senha e digitar os salários outra vez.</p>
        <div class="linha-bt"><button class="bt sec" id="rN">Voltar</button><button class="bt pri" id="rOk">Começar de novo</button></div>`;
      el.querySelector("#rN").onclick = () => pedeSenha(el); el.querySelector("#rOk").onclick = () => criaSenha(el); };
  }
  function criaSenha(el, troca) {
    el.innerHTML = `<h2>🔒 ${troca ? "Trocar a senha" : "Criar a sua senha"}</h2><p>Só quem tem esta senha vê os salários e o custo real. Use pelo menos ${COFRE.minimo} letras e números, diferente da senha da loja.</p>
      ${campoSenha("rS", "Senha nova")}${campoSenha("rS2", "Repita a senha")}<div class="mini" style="margin-top:6px">⚠️ Anote num lugar seguro. Se esquecer, não dá para recuperar: tem que digitar os salários de novo.</div><div id="rMsg" class="aviso"></div>
      <div class="linha-bt"><button class="bt sec" id="rN">${troca ? "Voltar" : "Fechar"}</button><button class="bt pri" id="rOk">Continuar</button></div>`;
    const bt = el.querySelector("#rOk");
    const vai = async () => {
      if (bt.disabled) return; const s = el.querySelector("#rS").value;
      if (s !== el.querySelector("#rS2").value) return erro(el, "As duas senhas estão diferentes.");
      bt.disabled = true; erro(el, "Conferindo…");
      try {
        const f = await senhaFraca(s); if (f) { bt.disabled = false; return erro(el, f); }
        const ch = await novaChaveCofre(s); if (!S.vivo) return;
        if (troca) { await salvaCofre(ch, S.dados, S.chave.salt); S.chave = ch; toast("Senha trocada"); return tela(el); }
        S.chave = ch; S.dados = { v: 1, hist: [] }; ajusta(el);
      } catch (e) { bt.disabled = false; erro(el, "Erro: " + e.message); }
    };
    bt.onclick = vai; enter(el, vai); el.querySelector("#rN").onclick = () => troca ? tela(el) : fechaJanela(); setTimeout(() => { const i = el.querySelector("#rS"); if (i) i.focus(); }, 50);
  }
  function ajusta(el) {
    const h = S.dados.hist, ult = h[h.length - 1] || { salarios: {}, encargos: 0 }, mesHoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
    const nomes = [...new Set(MOTOBOYS.filter(m => !ehTeste(m)).map(m => m.nome).concat(Object.keys(ult.salarios)))];
    const val = v => v ? Number(v).toFixed(2).replace(".", ",") : "";
    el.innerHTML = `<h2>🔒 Salários e encargos</h2>${nomes.map((n, i) => `<label for="rSal${i}">${esc(n)} — salário por mês (R$)</label><input id="rSal${i}" inputmode="decimal" autocomplete="off" value="${val(ult.salarios[n])}">`).join("")}
      <label for="rEnc">Encargos a somar (%)</label><input id="rEnc" inputmode="decimal" autocomplete="off" value="${String(ult.encargos || 0).replace(".", ",")}">
      <div class="mini">Deixe 0 se o valor já inclui os encargos. <button class="bt sec" id="r29" style="padding:2px 8px;font-size:12px">Usar 29%</button> cobre FGTS, 13º e férias com 1/3 (estimativa para empresa do Simples; confirme com o contador).</div>
      <label for="rDesde">Vale a partir do mês</label><input id="rDesde" type="month" value="${h.length ? mesHoje : INICIO_APP.slice(0, 7)}">
      <div class="mini">Quando o salário mudar, escolha o mês da mudança: os meses antigos continuam com o valor antigo.</div><div id="rMsg" class="aviso"></div>
      <div class="linha-bt"><button class="bt sec" id="rN">${h.length ? "Voltar" : "Fechar"}</button><button class="bt pri" id="rOk">Salvar</button></div>`;
    el.querySelector("#r29").onclick = () => { el.querySelector("#rEnc").value = "29"; };
    el.querySelector("#rN").onclick = () => h.length ? tela(el) : fechaJanela();
    const leNum = t => { t = String(t).trim().replace(/^R\$\s*/, ""); if (!t) return 0; if (/,/.test(t)) t = t.replace(/\./g, "").replace(",", "."); else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN; };
    el.querySelector("#rOk").onclick = async ev => {
      const sal = {}, enc = leNum(el.querySelector("#rEnc").value), desde = el.querySelector("#rDesde").value;
      for (let i = 0; i < nomes.length; i++) { const v = leNum(el.querySelector("#rSal" + i).value); if (isNaN(v)) return erro(el, "Confira o valor de " + nomes[i] + "."); sal[nomes[i]] = v; }
      if (!Object.values(sal).some(v => v > 0)) return erro(el, "Digite pelo menos um salário.");
      if (isNaN(enc) || enc > 200) return erro(el, "Confira os encargos.");
      if (!/^\d{4}-\d{2}$/.test(desde)) return erro(el, "Escolha o mês.");
      const bt = ev.target, novo = { v: 1, hist: h.filter(x => x.desde !== desde).concat({ desde, encargos: enc, salarios: sal }).sort((a, b) => a.desde < b.desde ? -1 : 1) };
      bt.disabled = true; erro(el, "Salvando…");
      try { await salvaCofre(S.chave, novo); if (!S.vivo) return; S.dados = novo; toast("Salvo e protegido 🔒"); tela(el); } catch (e) { bt.disabled = false; erro(el, "Não salvou: " + e.message); }
    };
  }
  function tela(el) {
    if (!S.dados.hist.length) return ajusta(el);
    $("janelaCaixa").classList.add("larga");
    const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10), menos = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - n); return x.toISOString().slice(0, 10); };
    const per = { mes: [hoje.slice(0, 8) + "01", hoje], d30: [menos(hoje, 29), hoje], ant: (() => { const f = menos(hoje.slice(0, 8) + "01", 1); return [f.slice(0, 8) + "01", f]; })() };
    S.de = S.de || per.mes[0]; S.ate = S.ate || per.mes[1];
    el.innerHTML = `<h2>🔒 Custo real por entrega</h2><div class="rel-filtro"><button class="bt sec" data-rper="mes">Mês</button><button class="bt sec" data-rper="ant">Mês passado</button><button class="bt sec" data-rper="d30">30 dias</button>
        <label>De</label><input type="date" id="rDe"><label>Até</label><input type="date" id="rAte"><button class="bt sec" id="rVer">Ver</button></div>
      <div id="rConta" class="mini">carregando…</div>
      <div class="linha" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px"><button class="bt sec" id="rAj">✏️ Salários e encargos</button><button class="bt sec" id="rTs">🔑 Trocar a senha</button></div>
      <div class="linha-bt" style="grid-template-columns:1fr"><button class="bt pri" id="rN">🔒 Fechar</button></div>`;
    const de = el.querySelector("#rDe"), ate = el.querySelector("#rAte"); de.value = S.de; ate.value = S.ate;
    const ver = () => { S.de = de.value; S.ate = ate.value; el.querySelectorAll("[data-rper]").forEach(b => { const on = per[b.dataset.rper][0] === S.de && per[b.dataset.rper][1] === S.ate; b.classList.toggle("pri", on); b.classList.toggle("sec", !on); }); conta(el.querySelector("#rConta"), hoje); };
    el.querySelectorAll("[data-rper]").forEach(b => b.onclick = () => { [de.value, ate.value] = per[b.dataset.rper]; ver(); });
    el.querySelector("#rVer").onclick = ver; el.querySelector("#rN").onclick = fechaJanela;
    el.querySelector("#rAj").onclick = () => { $("janelaCaixa").classList.remove("larga"); ajusta(el); };
    el.querySelector("#rTs").onclick = () => { $("janelaCaixa").classList.remove("larga"); criaSenha(el, true); };
    ver();
  }
  async function conta(corpo, hoje) {
    // antes do app não há entregas registradas e depois de hoje elas ainda não aconteceram: o salário conta só os dias do meio
    const de = S.de < INICIO_APP ? INICIO_APP : S.de, ate = S.ate > hoje ? hoje : S.ate, vez = S.vez = (S.vez || 0) + 1;
    if (!de || !ate || de > ate) { corpo.textContent = "Escolha um período a partir de " + dataBR(INICIO_APP) + " (início do app) até hoje."; return; }
    corpo.textContent = "carregando…";
    const ini = `($1::date::timestamp at time zone 'America/Fortaleza')`, fim = `(($2::date + 1)::timestamp at time zone 'America/Fortaleza')`, P = [de, ate];
    try {
      const [van, ent0, gas0] = await Promise.all([contaVan(ate),
        sql(`select e.motoboy, (e.finalizado_em at time zone 'America/Fortaleza')::date::text as dia, count(*) as entregues,
            coalesce(sum((select sum(i.valortotal) from vr.ped_atac_item i where i.id_venda = e.pedido and i.descricao ilike 'FRETE%')), 0) as frete
          from entregas.entrega e where e.status = 'entregue' and e.motoboy <> 'BAIXA' and e.finalizado_em >= ${ini} and e.finalizado_em < ${fim} group by 1, 2 order by 2 desc, 1`, P),
        sql(`select motoboy, placa, em, 'abastecimento' as tipo, null as descricao, valor from entregas.abastecimento where em >= ${ini} and em < ${fim}
          union all select motoboy, placa, em, tipo, descricao, valor from entregas.manutencao where tipo <> 'km' and em >= ${ini} and em < ${fim} order by em desc`, P)]);
      if (!S.vivo || vez !== S.vez) return;
      const ehT = n => ehTeste(MOTOBOYS.find(m => m.nome === n)) || van.teste(n), ent = ent0.filter(r => !ehT(r.motoboy)), gas = gas0.filter(r => !ehT(r.motoboy));
      const nomes = [...new Set(S.dados.hist.flatMap(h => Object.keys(h.salarios)))], sal = Object.fromEntries(nomes.map(n => [n, N.salarioPeriodo(S.dados.hist, n, de, ate)]));
      const r = N.custoReal({ regra: van, mediaGastos: van.media, entregas: ent, gastos: gas, salarios: sal }), L = r.loja2;
      const dias = Math.round((new Date(ate) - new Date(de)) / 86400000) + 1, por = v => r.entregues ? N.brl(v / r.entregues) : "—", cor = v => v >= 0 ? "#0E7C3A" : "#c62828";
      const vig = S.dados.hist.filter(h => h.desde <= ate.slice(0, 7)).pop() || S.dados.hist[0];
      const kpi = (id, v, rot, cr, sub) => `<button class="kpi clicavel" data-rdet="${id}" style="border-top-color:${cr}"><b>${v}</b><span>${rot}</span><small>${sub}</small></button>`;
      const lin = (id, rot, v, forte) => `<tr class="clicavel" data-rdet="${id}"><td>${forte ? `<b>${rot}</b>` : rot}</td><td>${N.brl(v)}</td><td>${forte ? `<b>${por(v)}</b>` : por(v)}</td></tr>`;
      const tab = (cab, ls) => ls.length ? `<table class="tab rel"><tr>${cab.map(x => `<th>${x}</th>`).join("")}</tr>${ls.map(l => `<tr>${l.map(x => `<td>${x}</td>`).join("")}</tr>`).join("")}</table>` : `<div class="mini">Nada no período.</div>`;
      const tGas = f => tab(["Data", "Quem", "Gasto", "Valor"], gas.filter(f).map(g => [new Date(g.em).toLocaleDateString("pt-BR", { timeZone: "America/Fortaleza" }), esc(g.motoboy || "—"), (g.tipo === "abastecimento" ? "⛽ Abastecimento" : N.tipoManut(g.tipo).ic + " " + esc(N.tipoManut(g.tipo).rotulo)) + (g.descricao ? `<div class="mini">${esc(g.descricao)}</div>` : ""), N.brl(g.valor || 0)]));
      const tEnt = f => tab(["Dia", "Quem", "Entregas", "Frete cobrado"], ent.filter(f).map(e => [dataBR(e.dia), esc(e.motoboy), e.entregues, N.brl(e.frete)]));
      const tSal = f => tab(["Motoboy", "Conta", "No período"], Object.entries(sal).filter(([n, v]) => v > 0 && f(n)).map(([n, v]) => [esc(n), van.motorista(n) ? "Loja 2" : "Entregas", N.brl(v)])) + `<div class="mini">${dias} dia${dias > 1 ? "s" : ""} do salário mensal${Number(vig.encargos) ? ` + ${num(vig.encargos, 1)}% de encargos` : ", sem somar encargos"}.</div>`;
      const det = { sal: ["Salários das entregas", () => tSal(n => !van.motorista(n))], gas: ["Combustível, manutenção e outras despesas", () => tGas(g => !van.gasto(g))], ent: ["Entregas por dia", () => tEnt(() => true)], frete: ["Frete cobrado por dia", () => tEnt(() => true)],
        van: ["Entregas feitas pela van", () => `<p class="mini">Cada uma vale a média real das motos: ${N.brl(r.mediaReal)}.</p>` + tEnt(e => van.motorista(e.motoboy))], l2: ["Transferência loja 2", () => tSal(n => van.motorista(n)) + tGas(g => van.gasto(g))] };
      corpo.innerHTML = `${S.de < INICIO_APP ? `<div class="mini">Conta desde ${dataBR(INICIO_APP)}, quando o app começou a registrar as entregas.</div>` : ""}
        <div class="kpis">${kpi("conta", r.porEntrega == null ? "—" : N.brl(r.porEntrega), "custo real por entrega", "#ED2788", `${r.entregues} entregas em ${dias} dia${dias > 1 ? "s" : ""}`)}
          ${kpi("frete", por(r.frete), "frete médio cobrado", "#0E7C3A", N.brl(r.frete) + " no período")}
          ${kpi("conta", r.entregues ? N.brl(Math.abs(r.saldo / r.entregues)) : "—", r.saldo >= 0 ? "sobra por entrega" : "falta por entrega", cor(r.saldo), N.brl(Math.abs(r.saldo)) + " no período")}</div>
        <h3 id="rTab">A conta</h3><table class="tab rel conta"><tr><th>Item</th><th>No período</th><th>Por entrega</th></tr>
          ${lin("sal", "👤 Salários" + (Number(vig.encargos) ? " e encargos" : ""), r.salarios)}${lin("gas", "⛽ Combustível, manutenção e outras", r.gastos)}${r.entVan ? lin("van", `🚐 ${r.entVan} entrega${r.entVan > 1 ? "s" : ""} da van`, r.fixo) : ""}${lin("ent", "Custo real", r.total, true)}</table>
        ${Number(vig.encargos) ? "" : `<div class="mini">Encargos (FGTS, 13º, férias) não estão somados. Se o salário não os inclui, coloque em "Salários e encargos".</div>`}
        <div id="rDet"></div>
        <h3>Por motoboy</h3><table class="tab rel"><tr><th>Motoboy</th><th>Entregas</th><th>Salário</th><th>Gastos</th><th>Por entrega</th><th>Frete médio</th></tr>
          ${r.pessoas.filter(p => p.entregues || p.gastos || p.salario).map((p, i) => `<tr class="clicavel" data-rmb="${esc(p.nome)}"><td><b>${esc(p.nome)}</b>${p.van ? ` <span class="mini">van</span>` : ""}</td><td style="text-align:right">${p.entregues}</td><td>${p.van ? "loja 2" : p.salario ? N.brl(p.salario) : "—"}</td><td>${p.van && !p.gastos ? "loja 2" : N.brl(p.gastos)}</td><td><b>${p.porEntrega == null ? "—" : N.brl(p.porEntrega)}</b></td><td>${p.entregues ? N.brl(p.frete / p.entregues) : "—"}</td></tr>`).join("")}</table>
        ${L.gastos || L.salario || r.entVan ? `<h3>🚐 Transferência loja 2 <small class="mini">(fora do custo das entregas)</small></h3><div class="kpis">${kpi("l2", N.brl(L.gastos), "gastos da van", "#305186", "combustível, manutenção e outras")}${kpi("l2", N.brl(L.salario), "salário do motorista", "#305186", "no período")}
          ${kpi("van", "− " + N.brl(L.fixo), "entregas feitas pela van", "#305186", `${r.entVan} × ${N.brl(r.mediaReal)}`)}${kpi("l2", N.brl(L.total), "custo da transferência", "#1A3263", "trazer mercadoria da loja 2")}</div>` : ""}`;
      const abre = (t, h) => { const d = corpo.querySelector("#rDet"); d.innerHTML = `<h3>🔎 ${t} <button class="bt sec" id="rDx" style="padding:2px 8px;font-size:12px">✕ fechar</button></h3>${h}`; d.querySelector("#rDx").onclick = () => { d.innerHTML = ""; }; d.scrollIntoView({ block: "start", behavior: "smooth" }); };
      corpo.querySelectorAll("[data-rdet]").forEach(b => b.onclick = () => { const x = det[b.dataset.rdet]; if (x) abre(x[0], x[1]()); else corpo.querySelector("#rTab").scrollIntoView({ block: "start", behavior: "smooth" }); });
      corpo.querySelectorAll("[data-rmb]").forEach(b => b.onclick = () => { const n = b.dataset.rmb; abre(esc(n), (sal[n] ? tSal(x => x === n) : "") + tGas(g => (g.motoboy || "—") === n) + tEnt(e => e.motoboy === n)); });
    } catch (e) { if (S.vivo && vez === S.vez) corpo.textContent = "Erro: " + e.message; }
  }
}
// Conta "Transferência loja 2" (Wellington 24/12): quem é van e quanto vale cada entrega dela (média das motos nos 30 dias até a data final)
async function contaVan(ate) {
  const ini = `(($1::date - 29)::timestamp at time zone 'America/Fortaleza')`, fim = `(($1::date + 1)::timestamp at time zone 'America/Fortaleza')`;
  const [veics, ent, gas] = await Promise.all([
    sql("select nome, placa, veiculo, teste from entregas.motoboy"),
    sql(`select motoboy, count(*) as entregues from entregas.entrega where status = 'entregue' and finalizado_em >= ${ini} and finalizado_em < ${fim} group by 1`, [ate]),
    sql(`select motoboy, placa, valor from entregas.abastecimento where em >= ${ini} and em < ${fim}
      union all select motoboy, placa, valor from entregas.manutencao where tipo <> 'km' and em >= ${ini} and em < ${fim}`, [ate])]);
  const regra = N.regraVan(veics);
  return Object.assign(regra, { media: N.mediaMotos(regra, ent, gas) || 0, teste: n => ehTeste(veics.find(v => v.nome === n)) });
}
async function carregaCustos(c) {
  const corpo = c.querySelector("#cCorpo"); corpo.innerHTML = `<div class="mini">carregando…</div>`;
  const ini = `($1::date::timestamp at time zone 'America/Fortaleza')`, fim = `(($2::date + 1)::timestamp at time zone 'America/Fortaleza')`;
  const dia = col => `(${col} at time zone 'America/Fortaleza')::date`, P = [CUSTO.de, CUSTO.ate];
  try {
    const [van, ent, km, ab, mt, abTodos, gps, fotos] = await Promise.all([
      contaVan(CUSTO.ate),
      // entregas e frete cobrado (itens FRETE do pedido no VR)
      sql(`select e.motoboy, ${dia("e.finalizado_em")}::text as dia, count(*) as entregues,
          coalesce(sum((select sum(i.valortotal) from vr.ped_atac_item i where i.id_venda = e.pedido and i.descricao ilike 'FRETE%')), 0) as frete
        from entregas.entrega e where e.status = 'entregue' and e.motoboy <> 'BAIXA' and e.finalizado_em >= ${ini} and e.finalizado_em < ${fim} group by 1, 2`, P),
      sql(`with p as (select motoboy, em, lat, lng, lag(lat) over w as lat0, lag(lng) over w as lng0, lag(em) over w as em0
          from entregas.posicao where em >= ${ini} and em < ${fim} and coalesce(precisao, 0) < 100 window w as (partition by motoboy, ${dia("em")} order by em)),
        t as (select motoboy, em, em0, 6371000 * 2 * asin(sqrt(power(sin(radians(lat - lat0) / 2), 2) + cos(radians(lat0)) * cos(radians(lat)) * power(sin(radians(lng - lng0) / 2), 2))) as m from p where lat0 is not null)
        select motoboy, round((sum(m) / 1000)::numeric, 1) as km from t where m < 5000 and m / greatest(extract(epoch from em - em0), 1) < 35 group by 1`, P),
      sql(`select id, motoboy, placa, em, ${dia("em")}::text as dia, km, litros, valor from entregas.abastecimento where em >= ${ini} and em < ${fim} order by em`, P),
      sql(`select id, motoboy, placa, em, ${dia("em")}::text as dia, tipo, descricao, km, valor, oficina, por, jpeg is not null as tem_foto from entregas.manutencao
        where tipo <> 'km' and em >= ${ini} and em < ${fim} order by em`, P),
      // para os alertas: todos os abastecimentos dos últimos 60 dias
      sql(`select id, motoboy, placa, em, km, litros, valor, jpeg is not null as tem_foto from entregas.abastecimento where em > now() - interval '60 days'`),
      // km no GPS desde o último abastecimento lançado de cada motoboy (até 20 dias)
      sql(`with u as (select m.nome as motoboy, greatest(coalesce((select max(em) from entregas.abastecimento a where a.motoboy = m.nome), now() - interval '20 days'), now() - interval '20 days') as desde
            from entregas.motoboy m where m.ativo and not coalesce(m.teste, false)),
          p as (select p.motoboy, p.em, p.lat, p.lng, lag(p.lat) over w as lat0, lag(p.lng) over w as lng0, lag(p.em) over w as em0
            from entregas.posicao p join u on u.motoboy = p.motoboy and p.em >= u.desde where coalesce(p.precisao, 0) < 100 window w as (partition by p.motoboy order by p.em)),
          t as (select motoboy, em, em0, 6371000 * 2 * asin(sqrt(power(sin(radians(lat - lat0) / 2), 2) + cos(radians(lat0)) * cos(radians(lat)) * power(sin(radians(lng - lng0) / 2), 2))) as m from p where lat0 is not null)
        select u.motoboy, u.desde, coalesce((select round((sum(m) / 1000)::numeric, 0) from t where t.motoboy = u.motoboy and m < 5000 and m / greatest(extract(epoch from em - em0), 1) < 35), 0) as km from u`).catch(() => []),
      // galeria: fotos dos cupons do período (as 24 mais recentes)
      sql(`select * from (select 'abastecimento' as tab, id, motoboy, em, valor, 'Abastecimento' as rotulo, jpeg from entregas.abastecimento where jpeg is not null and em >= ${ini} and em < ${fim}
          union all select 'manutencao', id, motoboy, em, valor, tipo, jpeg from entregas.manutencao where jpeg is not null and em >= ${ini} and em < ${fim}) x order by em desc limit 24`, P).catch(() => [])
    ]);
    FROTA_EM = 0; await carregaFrota();
    const mbs = {}, dias = {};
    const M = n => mbs[n] = mbs[n] || { nome: n, entregues: 0, frete: 0, comb: 0, litros: 0, manut: 0, desp: 0, km: 0, fixo: 0 };
    const V = { comb: 0, manut: 0, desp: 0, fixo: 0, entregues: 0, itens: [] }; // conta da van
    const D = d => dias[d] = dias[d] || { comb: 0, manut: 0, desp: 0, fixo: 0, entregues: 0, frete: 0 };
    ent.forEach(r => { const m = M(r.motoboy); m.entregues += Number(r.entregues); m.frete += Number(r.frete); const d = D(r.dia); d.entregues += Number(r.entregues); d.frete += Number(r.frete);
      if (van.motorista(r.motoboy)) { const f = Number(r.entregues) * van.media; m.fixo += f; d.fixo += f; V.fixo += f; V.entregues += Number(r.entregues); } });
    km.forEach(r => { if (mbs[r.motoboy] || Number(r.km) > 1) M(r.motoboy).km += Number(r.km); });
    ab.forEach(r => { if (van.gasto(r)) { V.comb += Number(r.valor || 0); V.itens.push(Object.assign({ rotulo: "⛽ Abastecimento", sec: "ab" }, r)); return; }
      const m = M(r.motoboy); m.comb += Number(r.valor || 0); m.litros += Number(r.litros || 0); D(r.dia).comb += Number(r.valor || 0); });
    mt.forEach(r => { const k = N.ehDespesa(r.tipo) ? "desp" : "manut"; if (van.gasto(r)) { V[k] += Number(r.valor || 0); V.itens.push(Object.assign({ rotulo: N.tipoManut(r.tipo).ic + " " + N.tipoManut(r.tipo).rotulo, sec: "man" }, r)); return; }
      M(r.motoboy || "—")[k] += Number(r.valor || 0); D(r.dia)[k] += Number(r.valor || 0); });
    const ehT = n => ehTeste(MOTOBOYS.find(m => m.nome === n));
    // KM/L pelo painel: KM rodados entre um abastecimento e o anterior ÷ litros colocados (só os abastecimentos do período)
    const noPer = new Set(ab.map(r => Number(r.id))), porV = {};
    abTodos.forEach(r => (porV[N.chaveVeiculo(r.placa, r.motoboy)] = porV[N.chaveVeiculo(r.placa, r.motoboy)] || []).push(r));
    Object.values(porV).forEach(l => { l.sort((x, y) => new Date(x.em) - new Date(y.em)); for (let i = 1; i < l.length; i++) {
      const a0 = l[i - 1], b0 = l[i], d = Number(b0.km) - Number(a0.km);
      if (noPer.has(Number(b0.id)) && d > 0 && d < 2000 && Number(b0.litros) > 0) { const m = M(b0.motoboy); m.kmPainel = (m.kmPainel || 0) + d; m.litrosKm = (m.litrosKm || 0) + Number(b0.litros); } } });
    const lista = Object.values(mbs).filter(m => !ehT(m.nome) && (m.entregues || m.comb || m.manut || m.desp)).map(m => Object.assign(m, { custo: m.comb + m.manut + m.desp + m.fixo }))
      .sort((a, b) => b.entregues - a.entregues);
    const T = lista.reduce((t, m) => { ["entregues", "frete", "comb", "litros", "manut", "desp", "fixo", "custo"].forEach(k => t[k] += m[k]); if (!van.motorista(m.nome)) t.km += m.km; return t; }, { fixo: 0, entregues: 0, frete: 0, comb: 0, litros: 0, manut: 0, desp: 0, km: 0, custo: 0 });
    const rs = (v, n) => n > 0 && v ? N.brl(v / n) : "—";
    const kpi = (v, rot, cor, sub) => `<div class="kpi"${cor ? ` style="border-top-color:${cor}"` : ""}><b>${v}</b><span>${rot}</span>${sub ? `<small>${sub}</small>` : ""}</div>`;
    const saldo = T.frete - T.custo;
    const html = [];
    html.push(`<div class="kpis">
      ${kpi(N.brl(T.custo), "gasto das entregas", "#ED2788", `${N.brl(T.comb)} combustível · ${N.brl(T.manut)} manutenção${T.desp ? " · " + N.brl(T.desp) + " outras" : ""}${T.fixo ? " · " + N.brl(T.fixo) + " entregas da van" : ""}`)}
      ${kpi(rs(T.custo, T.entregues), "custo por entrega", "#305186", `${T.entregues} entregas`)}
      ${kpi(T.km ? rs(T.custo, T.km) : "—", "custo por km", "#305186", `${num(T.km, 0)} km no GPS${V.entregues ? ", sem a van" : ""}`)}
      ${kpi(N.brl(T.frete), "frete cobrado", "#0E7C3A", `média ${rs(T.frete, T.entregues)} por entrega`)}
      ${kpi(N.brl(saldo), "frete − gastos", saldo >= 0 ? "#0E7C3A" : "#c62828", "sem salário dos motoboys")}
    </div>${V.itens.length || V.entregues ? `<div class="mini">🚐 Os gastos da van não entram aqui: ficam na conta <b>Transferência loja 2</b>, mais abaixo.</div>` : ""}`);
    // por motoboy
    html.push(`<h3>Por motoboy</h3><div class="custo-mbs">${lista.map(m => `<div class="custo-mb" style="border-left-color:${esc(corMb(m.nome))}">
      <div class="tit"><b>${esc(m.nome)}</b><span class="mini">${m.entregues} entregas · ${num(m.km, 0)} km</span></div>
      <div class="grade">${m.fixo ? `<span>🚐 Valor fixo<b>${N.brl(m.fixo)}</b></span>` : ""}<span>Combustível<b>${N.brl(m.comb)}</b></span><span>Manutenção<b>${N.brl(m.manut)}</b></span>${m.desp ? `<span>Outras<b>${N.brl(m.desp)}</b></span>` : ""}
        <span>Por entrega<b>${rs(m.custo, m.entregues)}</b></span><span>Por km<b>${van.motorista(m.nome) ? "—" : rs(m.custo, m.km)}</b></span><span>KM/L<b>${m.litrosKm ? num(m.kmPainel / m.litrosKm, 1) : "—"}</b></span>
        <span>Frete cobrado<b style="color:#0E7C3A">${N.brl(m.frete)}</b></span></div>
      ${(() => { const mx = Math.max(m.frete, m.custo, 1); return `<div class="barra2"><i style="width:${Math.round(m.custo / mx * 100)}%;background:#ED2788"></i></div><div class="barra2"><i style="width:${Math.round(m.frete / mx * 100)}%;background:#0E7C3A"></i></div><div class="mini">rosa = gastos · verde = frete cobrado</div>`; })()}
    </div>`).join("") || `<div class="mini">Nada no período.</div>`}</div>`);
    // conta da van: gastos − valor fixo das entregas que ela fez = custo de trazer a mercadoria da loja 2
    const vt = V.comb + V.manut + V.desp, motoristas = [...new Set(V.itens.map(r => r.motoboy).concat(lista.filter(m => van.motorista(m.nome)).map(m => m.nome)))].filter(Boolean);
    if (V.itens.length || V.entregues) html.push(`<h3>🚐 Transferência loja 2 <small class="mini">(fora do custo das entregas)</small></h3>
      <div class="kpis"><button class="kpi clicavel" data-van="ab" style="border-top-color:#ED2788"><b>${N.brl(vt)}</b><span>gastos da van</span><small>${N.brl(V.comb)} combustível · ${N.brl(V.manut)} manutenção${V.desp ? " · " + N.brl(V.desp) + " outras" : ""}</small></button>
        <button class="kpi clicavel" data-van="ent" style="border-top-color:#305186"><b>− ${N.brl(V.fixo)}</b><span>entregas feitas pela van</span><small>${V.entregues} × ${N.brl(van.media)} (média das motos em 30 dias)</small></button>
        <button class="kpi clicavel" data-van="ab" style="border-top-color:#1A3263"><b>${N.brl(vt - V.fixo)}</b><span>custo da transferência</span><small>trazer mercadoria da loja 2</small></button></div>
      ${V.itens.length ? `<table class="tab rel"><tr><th>Data</th><th>Motorista</th><th>Placa</th><th>Gasto</th><th>Valor</th></tr>${V.itens.sort((a, b) => new Date(b.em) - new Date(a.em)).map(r => `<tr class="clicavel" data-vanmb="${esc(r.motoboy || "")}" data-vansec="${r.sec}"><td>${dataBR(r.dia)}</td><td>${esc(r.motoboy || "—")}</td><td>${esc(r.placa || "—")}</td><td>${r.rotulo}${r.descricao ? `<div class="mini">${esc(r.descricao)}</div>` : ""}</td><td>${N.brl(r.valor || 0)}</td></tr>`).join("")}</table>` : `<div class="mini">Nenhum gasto da van no período.</div>`}`);
    // gráfico por dia (barras empilhadas: combustível, manutenção, outras; número de entregas embaixo)
    const ds = Object.keys(dias).sort();
    if (ds.length > 1) {
      const mx = Math.max(...ds.map(d => dias[d].comb + dias[d].manut + dias[d].desp + dias[d].fixo), 1);
      html.push(`<h3>Gastos por dia</h3><div class="grafico">${ds.map(d => { const x = dias[d], tot = x.comb + x.manut + x.desp + x.fixo;
        return `<div class="gcol" title="${dataBR(d)}: ${N.brl(tot)} (combustível ${N.brl(x.comb)}, manutenção ${N.brl(x.manut)}${x.desp ? ", outras " + N.brl(x.desp) : ""}${x.fixo ? ", entregas da van " + N.brl(x.fixo) : ""}) · ${x.entregues} entregas">
          <div class="gval">${tot ? Math.round(tot) : ""}</div><div class="gpilha" style="height:${Math.round(tot / mx * 120)}px">${x.fixo ? `<i style="flex:${x.fixo};background:#00838f"></i>` : ""}${x.desp ? `<i style="flex:${x.desp};background:#8e24aa"></i>` : ""}${x.manut ? `<i style="flex:${x.manut};background:#f9a825"></i>` : ""}${x.comb ? `<i style="flex:${x.comb};background:#305186"></i>` : ""}</div>
          <div class="gdia">${d.slice(8, 10)}/${d.slice(5, 7)}</div><div class="gent">${x.entregues || ""}</div></div>`; }).join("")}</div>
        <div class="mini"><span class="leg" style="background:#305186"></span>combustível <span class="leg" style="background:#f9a825"></span>manutenção <span class="leg" style="background:#8e24aa"></span>outras${V.fixo ? ` <span class="leg" style="background:#00838f"></span>entregas da van` : ""} · número embaixo = entregas do dia</div>`);
    }
    // alertas de despesa
    const gpsDesde = {}; gps.forEach(g => gpsDesde[g.motoboy] = { km: Number(g.km), desde: g.desde });
    const al = N.alertasDespesa(abTodos.filter(a => !ehT(a.motoboy)), gpsDesde);
    html.push(`<h3>⚠️ Alertas de despesa ${al.length ? `<small class="mini">(${al.length})</small>` : ""}</h3>${al.length ? al.map(a => `<div class="alerta-desp ${a.nivel}"><b>${esc(a.motoboy)}</b>: ${esc(a.texto)}${a.id ? ` <button class="bt sec" style="padding:2px 6px;font-size:12px" data-cfoto="abastecimento:${a.id}">📷</button>` : ""}</div>`).join("") : `<div class="mini">Nenhum alerta: KM, consumo e lançamentos estão coerentes.</div>`}`);
    // óleo de cada moto
    html.push(`<h3>🛢️ Óleo das motos</h3>${barrasOleo(true) || `<div class="mini">Nenhuma troca de óleo registrada.</div>`}`);
    // despesas lançadas no período
    if (mt.length) html.push(`<h3>🔧 Manutenção e outras despesas (${mt.length})</h3><table class="tab rel"><tr><th>Data</th><th>Motoboy</th><th>Tipo</th><th>Valor</th><th>KM</th><th></th></tr>${mt.slice().reverse().map(r => `<tr>
      <td>${dataBR(r.dia)}</td><td>${esc(r.motoboy || "—")}</td><td>${N.tipoManut(r.tipo).ic} ${esc(N.tipoManut(r.tipo).rotulo)}${r.descricao ? `<div class="mini">${esc(r.descricao)}</div>` : ""}</td>
      <td>${N.brl(r.valor || 0)}</td><td>${r.km ? num(r.km, 0) : "—"}</td><td>${r.tem_foto === true || r.tem_foto === "t" || r.tem_foto === "true" ? `<button class="bt sec" style="padding:2px 6px;font-size:12px" data-cfoto="manutencao:${r.id}">📷</button>` : ""}<button class="bt sec" style="padding:2px 6px;font-size:12px" data-edesp="${r.id}" title="Corrigir motoboy, valor ou data">✏️</button></td></tr>`).join("")}</table>`);
    // galeria dos cupons
    html.push(`<h3>📷 Fotos dos cupons ${fotos.length ? `<small class="mini">(${fotos.length} mais recentes)</small>` : ""}</h3>${fotos.length ? `<div class="galeria">${fotos.map(f => `<button class="gfoto" data-gal="${f.tab}:${f.id}">
      <img loading="lazy" alt="" src="data:image/jpeg;base64,${f.jpeg}"><span>${f.tab === "abastecimento" ? "⛽" : N.tipoManut(f.rotulo).ic} ${esc(f.motoboy || "")} · ${new Date(f.em).toLocaleDateString("pt-BR").slice(0, 5)}${f.valor ? " · " + N.brl(f.valor) : ""}</span></button>`).join("")}</div>` : `<div class="mini">Nenhuma foto no período.</div>`}`);
    corpo.innerHTML = html.join("");
    const FOT = {}; fotos.forEach(f => FOT[f.tab + ":" + f.id] = f);
    corpo.querySelectorAll("[data-gal]").forEach(b => b.onclick = () => { const f = FOT[b.dataset.gal]; verImagem(f.jpeg, (f.tab === "abastecimento" ? "⛽ Abastecimento" : N.tipoManut(f.rotulo).ic + " " + N.tipoManut(f.rotulo).rotulo) + " · " + f.motoboy + " · " + new Date(f.em).toLocaleDateString("pt-BR")); });
    corpo.querySelectorAll("[data-cfoto]").forEach(b => b.onclick = () => { const [t, id] = b.dataset.cfoto.split(":"); fotoDe(t, id, t === "abastecimento" ? "⛽ Abastecimento" : "🔧 Manutenção"); });
    corpo.querySelectorAll("[data-oleomb]").forEach(b => b.onclick = () => frotaJanela());
    const detVan = (mb, sec) => mb && relDetalhe(mb, CUSTO.de, CUSTO.ate, sec, false, custosJanela);
    corpo.querySelectorAll("[data-van]").forEach(b => b.onclick = () => detVan(motoristas[0], b.dataset.van));
    corpo.querySelectorAll("[data-vanmb]").forEach(b => b.onclick = () => detVan(b.dataset.vanmb, b.dataset.vansec));
    corpo.querySelectorAll("[data-edesp]").forEach(b => b.onclick = () => { const r = mt.find(x => String(x.id) === b.dataset.edesp); if (r) editaDespesa(r, () => custosJanela()); });
  } catch (e) { corpo.textContent = "Erro: " + e.message; }
}
// Corrigir uma despesa/manutenção já lançada (Wellington 20/12: lançou na Loja o pagamento do terceirizado e não conseguia passar para ele)
function editaDespesa(r, depois) {
  const mbs = MOTOBOYS.filter(m => !ehTeste(m)).map(m => m.nome).concat(FORA_DO_APP, ["LOJA"]);
  if (r.motoboy && !mbs.includes(r.motoboy)) mbs.unshift(r.motoboy);
  const dia = paraCampoHora(r.em).slice(0, 10);
  janela(`<h2>✏️ Corrigir despesa</h2>
    <div class="mini">${N.tipoManut(r.tipo).ic} ${esc(N.tipoManut(r.tipo).rotulo)}${r.placa ? " · " + esc(r.placa) : ""}</div>
    <label>Motoboy / veículo</label><select id="edMb">${mbs.map(n => `<option value="${esc(n)}"${n === r.motoboy ? " selected" : ""}>${n === "LOJA" ? "Loja (geral)" : esc(n)}${FORA_DO_APP.includes(n) ? " (sem o app)" : ""}</option>`).join("")}</select>
    <label>Valor (R$)</label><input id="edValor" type="number" step="0.01" inputmode="decimal" value="${Number(r.valor || 0).toFixed(2)}">
    <label>Data</label><input id="edData" type="date" value="${dia}">
    <label>Descrição</label><input id="edDesc" maxlength="200" value="${esc(r.descricao || "")}">
    <p class="aviso" id="edErr"></p>
    <div class="linha-bt"><button class="bt sec" id="edApaga" style="color:#c62828">🗑 Apagar</button><button class="bt sec" id="jNao">Voltar</button><button class="bt pri" id="jSim">Salvar</button></div>`, c => {
    const err = t => c.querySelector("#edErr").textContent = t, volta = () => depois ? depois() : fechaJanela();
    c.querySelector("#jNao").onclick = volta;
    c.querySelector("#jSim").onclick = async () => {
      const mb = c.querySelector("#edMb").value, valor = Number(c.querySelector("#edValor").value.replace(",", ".")), data = c.querySelector("#edData").value || dia;
      if (!(valor >= 0)) return err("Informe o valor.");
      const em = data === dia ? r.em : new Date(data + "T12:00:00-03:00").toISOString();
      const placa = mb === r.motoboy ? r.placa || null : (MOTOBOYS.find(m => m.nome === mb) || {}).placa || null;
      try {
        await sql("update entregas.manutencao set motoboy = $2, placa = $3, valor = $4, em = $5, descricao = $6 where id = $1", [r.id, mb, placa, valor, em, c.querySelector("#edDesc").value.trim() || null]);
        await sql("insert into entregas.evento(motoboy, tipo, dados) values ($1, 'despesa_corrigida', $2::jsonb)", [mb, JSON.stringify({ id: r.id, por: "gestao", antes: { motoboy: r.motoboy, valor: r.valor, em: r.em } })]);
        toast("✏️ Despesa corrigida"); volta();
      } catch (e) { err("Erro: " + e.message); }
    };
    c.querySelector("#edApaga").onclick = async () => {
      if (!await pergunta("Apagar despesa", `Apagar ${N.tipoManut(r.tipo).rotulo} de ${N.brl(r.valor || 0)} (${r.motoboy || "—"})?`, "Apagar", "Voltar")) return editaDespesa(r, depois);
      try {
        await sql("delete from entregas.manutencao where id = $1", [r.id]);
        await sql("insert into entregas.evento(motoboy, tipo, dados) values ($1, 'despesa_apagada', $2::jsonb)", [r.motoboy, JSON.stringify({ id: r.id, por: "gestao", tipo: r.tipo, valor: r.valor, em: r.em, descricao: r.descricao })]);
        toast("🗑 Despesa apagada"); volta();
      } catch (e) { err("Erro: " + e.message); }
    };
  });
}
// Barras do óleo de cada moto (topo do painel e tela de custos): quanto rodou desde a troca, até 1.500 (ideal) / 2.000 (máximo).
function barrasOleo(grande) {
  const mbs = MOTOBOYS.filter(m => !ehTeste(m));
  const l = mbs.map(m => ({ m, f: frotaDe(m) })).filter(x => x.f && x.f.status && x.f.status.nivel !== "sem");
  if (!l.length) return "";
  return `<div class="oleos${grande ? " grande" : ""}">${l.map(({ m, f }) => { const b = N.barraOleo(f.status), st = f.status;
    const pct = Math.min(100, Math.round(b.pct / (b.maximo / b.intervalo) * 100)), ideal = Math.round(100 / (b.maximo / b.intervalo));
    return `<button class="oleo-linha" data-oleomb="${esc(m.nome)}" title="${esc(st.texto)}"><span class="nm">${esc(m.nome)}${m.placa ? ` <small>${esc(m.placa)}</small>` : ""}</span>
      <span class="ob"><i style="width:${pct}%;background:${st.cor}"></i><u style="left:${ideal}%"></u></span><span class="okm" style="color:${st.cor}">${Math.round(b.rodou).toLocaleString("pt-BR")} / ${b.intervalo.toLocaleString("pt-BR")} km</span></button>`; }).join("")}</div>`;
}
// Lançar outra despesa (só o gestor): lavagem, peça, multa, documento, ajuda de custo… (KM e foto opcionais)
function lancaDespesa(ctx) {
  const mbs = MOTOBOYS.filter(m => !ehTeste(m));
  let tipo = "", foto = null;
  janela(`<h2>＋ Lançar despesa</h2>
    <label>Motoboy / veículo *</label><select id="dMb"><option value="">— escolha —</option>${mbs.map(m => `<option value="${esc(m.nome)}">${esc(m.nome)}${m.placa ? " · " + esc(m.placa) : ""}${m.veiculo === "van" ? " · 🚐 Transferência loja 2" : ""}</option>`).join("")}${FORA_DO_APP.map(m => `<option value="${esc(m)}">${esc(m)} (sem o app)</option>`).join("")}<option value="LOJA">Loja (geral)</option></select>
    <label>Tipo *</label><div class="manut-tipos">${N.TIPOS_DESPESA.concat(N.TIPOS_MANUT.filter(t => !t.soKm && t.id !== "oleo")).map(t => `<button class="bt sec" data-dtipo="${t.id}">${t.ic} ${esc(t.rotulo)}</button>`).join("")}</div>
    <div class="mini">Troca de óleo: use 🔧 Manutenção e óleo (ela calcula a próxima troca).</div>
    <label>Valor (R$) *</label><input id="dValor" type="number" step="0.01" inputmode="decimal">
    <label>Data</label><input id="dData" type="date" value="${diaLoja()}">
    <label>Descrição</label><input id="dDesc" maxlength="200" placeholder="ex.: lavagem completa, multa de velocidade…">
    <label>KM do painel (opcional)</label><input id="dKm" type="number" step="1" inputmode="numeric">
    <button class="bt sec" id="dFoto" style="margin-top:8px;width:100%">📷 Foto do cupom / nota (opcional)</button>
    <p class="aviso" id="dErr"></p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Voltar</button><button class="bt pri" id="jSim">Salvar</button></div>`, c => {
    c.querySelectorAll("[data-dtipo]").forEach(b => b.onclick = () => { tipo = b.dataset.dtipo; c.querySelectorAll("[data-dtipo]").forEach(x => x.classList.toggle("pri", x === b)); });
    c.querySelector("#jNao").onclick = () => ctx && ctx.depois ? ctx.depois() : fechaJanela();
    c.querySelector("#dFoto").onclick = async () => { foto = await tirarFoto(); c.querySelector("#dFoto").textContent = foto ? "✅ Foto anexada" : "📷 Foto do cupom / nota (opcional)"; };
    c.querySelector("#jSim").onclick = async () => {
      const v = id => c.querySelector(id).value.trim(), err = t => c.querySelector("#dErr").textContent = t;
      const mb = v("#dMb"), valor = Number(v("#dValor").replace(",", ".")), km = Number(v("#dKm")) || null, data = v("#dData") || diaLoja();
      if (!mb) return err("Escolha o motoboy (ou Loja).");
      if (!tipo) return err("Escolha o tipo da despesa.");
      if (!(valor > 0)) return err("Informe o valor.");
      if ((tipo === "despesa" || tipo === "outro") && !v("#dDesc")) return err("Escreva o que foi.");
      const m = MOTOBOYS.find(x => x.nome === mb) || {};
      const em = data === hojeLocal() ? new Date().toISOString() : new Date(data + "T12:00:00-03:00").toISOString();
      try {
        await sql("insert into entregas.manutencao(motoboy, placa, em, tipo, descricao, km, valor, jpeg, por) values ($1,$2,$3,$4,$5,$6,$7,$8,'gestor')", [mb, m.placa || null, em, tipo, v("#dDesc") || null, km, valor, foto]);
        toast(N.tipoManut(tipo).ic + " Despesa lançada");
        if (ctx && ctx.depois) ctx.depois(); else fechaJanela();
      } catch (e) { err("Erro ao salvar: " + e.message); }
    };
  });
}
// Topo do painel (Wellington 16/12): resumo do dia + a receber por forma + óleo das motos + atalho para Custos.
function desenhaTopoLoja() {
  const box = $("lojaTopo"); if (!box) return;
  const { ents, pend } = LOJA, ehT = n => ehTeste(MOTOBOYS.find(m => m.nome === n));
  const reais = ents.filter(e => !ehT(e.motoboy));
  const ent = reais.filter(e => e.status === "entregue"), rua = reais.filter(e => e.status === "rota");
  const mins = ent.filter(e => e.finalizado_em && e.bipado_em).map(e => (new Date(e.finalizado_em) - new Date(e.bipado_em)) / 60000).filter(x => x > 0 && x < 600).sort((a, b) => a - b);
  const med = mins.length ? Math.round(mins[Math.floor(mins.length / 2)]) : null;
  const r = N.resumoPrestacao(reais), F = r.formas;
  const parte = (ic, rot, x) => x.faltaValor > 0.009 ? `<span title="${x.faltaQtd} pedido(s)">${ic} ${rot} <b>${N.brl(x.faltaValor)}</b></span>` : "";
  box.innerHTML = `<div class="topo-kpis">
      <button class="tk" data-tk="dia" title="Ver as entregas do dia"><b>${ent.length}</b><span>entregues</span></button><button class="tk" data-tk="rua" title="Ver quem está na rua"><b>${rua.length}</b><span>na rua</span></button>
      <button class="tk${pend.length >= 5 ? " alerta" : ""}" data-tk="pend" title="Ver pedidos aguardando motoboy"><b>${pend.length}</b><span>aguardando</span></button><button class="tk" data-tk="tempo" title="Tempo de cada motoboy"><b>${med != null ? med + "′" : "—"}</b><span>tempo médio</span></button>
      <button class="tk receber${r.totalFalta > 0.009 ? " alerta" : ""}" data-tk="prest" title="Ver o que falta prestar"><b>${N.brl(r.totalFalta)}</b><span>falta prestar</span></button>
      <button class="tk bt-custos" id="topoCustos"><b>💰</b><span>Custos</span></button></div>
    ${r.totalFalta > 0.009 ? `<div class="topo-receber" data-tk="prest" style="cursor:pointer" title="Ver o que falta prestar">${[parte("💵", "dinheiro", F.dinheiro), parte("💳", "cartão", F.cartao), parte("🧾", "boleto", F.boleto), parte("↩️", "devolver", F.devolver)].filter(Boolean).join(" · ")}</div>` : ""}
    ${barrasOleo()}`;
  $("topoCustos").onclick = () => custosJanela();
  box.querySelectorAll("[data-oleomb]").forEach(b => b.onclick = () => frotaJanela());
  // Wellington 20/12: "todo botão deve ser dinâmico" — cada quadro do topo abre o que ele resume
  box.querySelectorAll("[data-tk]").forEach(b => b.onclick = () => topoClique(b.dataset.tk));
}
function topoClique(o) {
  if (o === "tempo") return tempoJanela();
  abaLoja(o);
  const abas = $("abasLoja"); if (abas) abas.scrollIntoView({ behavior: "smooth", block: "start" });
  // na rua / entregues: mostra esses pedidos no mapa também
  const pts = LOJA.ents.filter(e => o === "rua" ? e.status === "rota" : o === "dia" ? e.status === "entregue" : false)
    .map(e => e.lat != null && e.lng != null ? [Number(e.lat), Number(e.lng)] : null).filter(Boolean);
  if (mapaLoja && pts.length) mapaLoja.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
}
// Tempo médio do topo aberto por motoboy (bipe → entregue), com as entregas mais demoradas
function tempoJanela() {
  const ehT = n => ehTeste(MOTOBOYS.find(m => m.nome === n));
  const l = LOJA.ents.filter(e => !ehT(e.motoboy) && e.status === "entregue" && e.finalizado_em && e.bipado_em)
    .map(e => Object.assign({ min: (new Date(e.finalizado_em) - new Date(e.bipado_em)) / 60000 }, { e })).filter(x => x.min > 0 && x.min < 600);
  const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? Math.round(s[Math.floor(s.length / 2)]) : null; };
  const por = {}; l.forEach(x => (por[x.e.motoboy] = por[x.e.motoboy] || []).push(x));
  const linhas = Object.entries(por).sort((a, b) => b[1].length - a[1].length);
  const lentos = l.slice().sort((a, b) => b.min - a.min).slice(0, 8);
  janela(`<h2>⏱️ Tempo de entrega — ${dataBR(diaLoja())}</h2>
    <p class="mini">Do bipe na loja até a baixa de entregue (mediana). Geral: <b>${med(l.map(x => x.min)) ?? "—"} min</b> em ${l.length} entregas.</p>
    ${linhas.length ? `<table class="tab rel"><tr><th>Motoboy</th><th>Entregas</th><th>Tempo médio</th><th>Mais rápida</th><th>Mais demorada</th></tr>${linhas.map(([n, a]) => `<tr>
      <td><span class="bolinha" style="background:${esc(corMb(n))}"></span><b>${esc(n)}</b></td><td>${a.length}</td><td><b>${med(a.map(x => x.min))} min</b></td>
      <td>${Math.round(Math.min(...a.map(x => x.min)))} min</td><td>${Math.round(Math.max(...a.map(x => x.min)))} min</td></tr>`).join("")}</table>
    <h3>Mais demoradas</h3><table class="tab rel"><tr><th>Pedido</th><th>Motoboy</th><th>Cliente</th><th>Saiu</th><th>Entregue</th><th>Tempo</th></tr>${lentos.map(x => `<tr data-tpped="${x.e.pedido}" style="cursor:pointer">
      <td><b>${x.e.pedido}</b></td><td>${esc(x.e.motoboy)}</td><td>${esc(x.e.nome || "")}${x.e.bairro ? `<div class="mini">${esc(x.e.bairro)}</div>` : ""}</td><td>${hora(x.e.bipado_em)}</td><td>${hora(x.e.finalizado_em)}</td><td><b>${Math.round(x.min)} min</b></td></tr>`).join("")}</table>`
    : `<p>Nenhuma entrega finalizada neste dia ainda.</p>`}
    <div class="linha-bt"><button class="bt pri" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelectorAll("[data-tpped]").forEach(t => t.onclick = () => { const e = LOJA.ents.find(x => x.pedido === Number(t.dataset.tpped)); if (e) dialogPrestar(e); });
  });
}
async function relatorio(soAbast) {
  const hoje = diaLoja();
  REL.de = REL.de || hoje; REL.ate = REL.ate || hoje;
  janela(`<h2>📊 Relatório por motoboy</h2>
    <div class="rel-filtro"><label>De</label><input type="date" id="rDe" value="${REL.de}"><label>Até</label><input type="date" id="rAte" value="${REL.ate}">
      <button class="bt sec" data-per="0">Hoje</button><button class="bt sec" data-per="6">7 dias</button><button class="bt sec" data-per="mes">Mês</button>
      <button class="bt pri" id="rVer">Ver</button><button class="bt sec" id="rCsv">⬇️ Planilha</button></div>
    <div id="rCorpo" class="mini">carregando…</div>
    <div class="linha-bt"><button class="bt sec" id="jNao">Fechar</button></div>`, c => {
    $("janelaCaixa").classList.add("larga");
    c.querySelector("#jNao").onclick = fechaJanela;
    const ver = () => { REL.de = c.querySelector("#rDe").value; REL.ate = c.querySelector("#rAte").value; carregaRelatorio(c, soAbast); };
    c.querySelector("#rVer").onclick = ver;
    c.querySelectorAll("[data-per]").forEach(b => b.onclick = () => {
      const fim = new Date(hoje + "T12:00:00"), ini = new Date(fim);
      if (b.dataset.per === "mes") ini.setDate(1); else ini.setDate(ini.getDate() - Number(b.dataset.per));
      c.querySelector("#rDe").value = ini.toISOString().slice(0, 10); c.querySelector("#rAte").value = hoje; ver();
    });
    c.querySelector("#rCsv").onclick = () => baixaCsvRelatorio();
    ver();
  }, () => $("janelaCaixa").classList.remove("larga"));
}
let REL_DADOS = null;
// Detalhe de um motoboy no relatório: cada entrega (clica para abrir o pedido), abastecimentos, manutenções/despesas e almoços
async function relDetalhe(mb, de, ate, secao, soAbast, volta) {
  const ini = `($2::date::timestamp at time zone 'America/Fortaleza')`, fim = `(($3::date + 1)::timestamp at time zone 'America/Fortaleza')`, P = [mb, de, ate];
  const titulo = `${esc(mb)} · ${de === ate ? dataBR(de) : dataBR(de) + " a " + dataBR(ate)}`;
  janela(`<h2>🛵 ${titulo}</h2><p class="mini">carregando…</p>`, c => $("janelaCaixa").classList.add("larga"), () => $("janelaCaixa").classList.remove("larga"));
  try {
    const [ents, abs, mts, pzs] = await Promise.all([
      sql(`select e.pedido, e.status, e.bipado_em, e.finalizado_em, coalesce(e.forma_pag, e.pag_previsto) as forma, coalesce(e.valor_recebido, e.valor_pedido) as valor, e.motivo, e.acerto_em,
          p.cliente, p.fantasia, p.id_cliente, p.observacao, p.telefone, p.endereco, p.numero, p.complemento, p.municipio, p.total, coalesce(e.bairro_entrega, p.bairro) as bairro
        from entregas.entrega e left join entregas.v_pedidos_todos p on p.pedido = e.pedido
        where e.motoboy = $1 and e.status <> 'cancelada' and coalesce(e.finalizado_em, e.bipado_em) >= ${ini} and coalesce(e.finalizado_em, e.bipado_em) < ${fim}
        order by coalesce(e.finalizado_em, e.bipado_em)`, P),
      sql(`select id, em, placa, cupom, km, litros, valor, jpeg is not null as tem_foto from entregas.abastecimento where motoboy = $1 and em >= ${ini} and em < ${fim} order by em`, P).catch(() => []),
      sql(`select id, em, placa, tipo, descricao, km, valor, oficina, jpeg is not null as tem_foto from entregas.manutencao where motoboy = $1 and tipo <> 'km' and em >= ${ini} and em < ${fim} order by em`, P).catch(() => []),
      sql(`select tipo, em from entregas.evento where motoboy = $1 and tipo in ('pausa_inicio','pausa_fim') and em >= ${ini} and em < ${fim} order by em`, P).catch(() => [])]);
    ents.forEach(e => { try { e.nome = e.cliente ? N.lerPedido(e).nome : ""; } catch (_) { e.nome = e.fantasia || e.cliente || ""; } });
    const dh = t => t ? dataBR(paraCampoHora(t)) + " " + hora(t) : "—", ok = v => v === true || v === "t" || v === "true";
    const ent = ents.filter(e => e.status === "entregue"), mins = ent.filter(e => e.finalizado_em && e.bipado_em).map(e => (new Date(e.finalizado_em) - new Date(e.bipado_em)) / 60000).filter(m => m > 0 && m < 600);
    const pausas = []; pzs.forEach(z => { if (z.tipo === "pausa_inicio") pausas.push({ ini: z.em }); else if (pausas.length && !pausas[pausas.length - 1].fim) pausas[pausas.length - 1].fim = z.em; });
    const stx = e => e.status === "entregue" ? `<span style="color:#0E7C3A">✅ entregue</span>` : e.status === "nao_entregue" ? `<span style="color:#c62828">✖ ${esc(e.motivo || "não entregue")}</span>` : esc(e.status === "rota" ? "na rua" : e.status);
    const soma = (l, k) => l.reduce((t, x) => t + Number(x[k] || 0), 0);
    janela(`<h2>🛵 ${titulo}</h2>
      <div class="rel-filtro">${[["ent", `📦 Entregas (${ents.length})`], ["ab", `⛽ Abastecimentos (${abs.length})`], ["man", `🔧 Manutenção/despesas (${mts.length})`], ["pausa", `🍽️ Almoço (${pausas.length})`]].map(([k, r]) => `<button class="bt ${k === secao ? "pri" : "sec"}" data-ir="${k}">${r}</button>`).join("")}</div>
      <div class="mini" style="margin:6px 0">${ent.length} entregues · ${ents.length - ent.length} outras · tempo médio ${mins.length ? Math.round(mins.reduce((a, b) => a + b, 0) / mins.length) + " min" : "—"} · valor ${N.brl(soma(ent, "valor"))} · gastos ${N.brl(soma(abs, "valor") + soma(mts, "valor"))}</div>
      <div id="rdSec"></div>
      <div class="linha-bt"><button class="bt sec" id="rdVolta">← Voltar${volta ? " aos custos" : " ao relatório"}</button><button class="bt pri" id="jNao">Fechar</button></div>`, c => {
      $("janelaCaixa").classList.add("larga");
      const secs = {
        ent: () => ents.length ? `<table class="tab rel"><tr><th>Pedido</th><th>Cliente</th><th>Bairro</th><th>Saiu</th><th>Entregue</th><th>Tempo</th><th>Pagamento</th><th>Valor</th><th>Situação</th></tr>${ents.map(e => { const m = e.finalizado_em && e.bipado_em ? Math.round((new Date(e.finalizado_em) - new Date(e.bipado_em)) / 60000) : null;
            return `<tr class="clicavel" data-rdped="${e.pedido}"><td><b>${e.pedido}</b></td><td style="text-align:left">${esc(e.nome || "")}</td><td style="text-align:left">${esc(e.bairro || "")}</td><td>${dh(e.bipado_em)}</td><td>${e.finalizado_em ? hora(e.finalizado_em) : "—"}</td><td>${m != null && m > 0 ? m + " min" : "—"}</td>
              <td>${esc(N.PAG_ROTULO[e.forma] || e.forma || "—")}${N.precisaPrestar({ status: e.status, forma_pag: e.forma, pag: e.forma }) ? (e.acerto_em ? ` <span style="color:#0E7C3A">✅</span>` : ` <span style="color:#c62828">⏳</span>`) : ""}</td><td>${e.valor != null ? N.brl(e.valor) : "—"}</td><td>${stx(e)}</td></tr>`; }).join("")}</table>` : `<p>Nenhuma entrega no período.</p>`,
        ab: () => abs.length ? `<table class="tab rel"><tr><th>Data</th><th>Placa</th><th>Cupom</th><th>KM painel</th><th>Litros</th><th>Valor</th><th></th></tr>${abs.map(a => `<tr><td>${dh(a.em)}</td><td>${esc(a.placa || "")}</td><td>${esc(a.cupom || "")}</td><td>${num(a.km, 0)}</td><td>${a.litros ? num(a.litros, 2) : "—"}</td><td>${N.brl(a.valor || 0)}</td><td>${ok(a.tem_foto) ? `<button class="bt sec" style="padding:2px 6px;font-size:12px" data-rdfoto="abastecimento:${a.id}">📷</button>` : ""}</td></tr>`).join("")}</table>` : `<p>Nenhum abastecimento no período.</p>`,
        man: () => mts.length ? `<table class="tab rel"><tr><th>Data</th><th>Serviço</th><th>KM</th><th>Valor</th><th></th></tr>${mts.map(a => `<tr><td>${dh(a.em)}</td><td style="text-align:left">${N.tipoManut(a.tipo).ic} ${esc(N.tipoManut(a.tipo).rotulo)}${a.descricao ? `<div class="mini">${esc(a.descricao)}</div>` : ""}</td><td>${a.km ? num(a.km, 0) : "—"}</td><td>${N.brl(a.valor || 0)}</td><td>${ok(a.tem_foto) ? `<button class="bt sec" style="padding:2px 6px;font-size:12px" data-rdfoto="manutencao:${a.id}">📷</button>` : ""}<button class="bt sec" style="padding:2px 6px;font-size:12px" data-rdedit="${a.id}" title="Corrigir ou apagar">✏️</button></td></tr>`).join("")}</table>` : `<p>Nenhuma manutenção ou despesa no período.</p>`,
        pausa: () => pausas.length ? `<table class="tab rel"><tr><th>Dia</th><th>Parou</th><th>Voltou</th><th>Tempo</th></tr>${pausas.map(z => `<tr><td>${dataBR(paraCampoHora(z.ini))}</td><td>${hora(z.ini)}</td><td>${z.fim ? hora(z.fim) : "—"}</td><td>${z.fim ? Math.round((new Date(z.fim) - new Date(z.ini)) / 60000) + " min" : "sem volta"}</td></tr>`).join("")}</table>` : `<p>Nenhum almoço registrado no período.</p>`
      };
      const mostra = k => {
        c.querySelectorAll("[data-ir]").forEach(b => { b.classList.toggle("pri", b.dataset.ir === k); b.classList.toggle("sec", b.dataset.ir !== k); });
        const box = c.querySelector("#rdSec"); box.innerHTML = secs[k]();
        box.querySelectorAll("[data-rdped]").forEach(t => t.onclick = () => buscaPedido(t.dataset.rdped));
        box.querySelectorAll("[data-rdfoto]").forEach(b => b.onclick = () => { const [t, id] = b.dataset.rdfoto.split(":"); fotoDe(t, id, t === "abastecimento" ? "⛽ Abastecimento" : "🔧 Manutenção"); });
        box.querySelectorAll("[data-rdedit]").forEach(b => b.onclick = () => { const r = mts.find(x => String(x.id) === b.dataset.rdedit); if (r) editaDespesa(Object.assign({ motoboy: mb }, r), () => relDetalhe(mb, de, ate, "man", soAbast, volta)); });
      };
      c.querySelectorAll("[data-ir]").forEach(b => b.onclick = () => mostra(b.dataset.ir));
      c.querySelector("#jNao").onclick = fechaJanela;
      c.querySelector("#rdVolta").onclick = () => volta ? volta() : relatorio(soAbast);
      mostra(secs[secao] ? secao : "ent");
    }, () => $("janelaCaixa").classList.remove("larga"));
  } catch (e) { janela(`<h2>🛵 ${titulo}</h2><p class="aviso">Erro: ${esc(e.message)}</p><div class="linha-bt"><button class="bt sec" id="rdVolta">← Voltar</button></div>`, c => c.querySelector("#rdVolta").onclick = () => volta ? volta() : relatorio(soAbast)); }
}
async function carregaRelatorio(c, soAbast) {
  const corpo = c.querySelector("#rCorpo"); corpo.textContent = "carregando…";
  const ini = `($1::date::timestamp at time zone 'America/Fortaleza')`, fim = `(($2::date + 1)::timestamp at time zone 'America/Fortaleza')`;
  const dia = col => `(${col} at time zone 'America/Fortaleza')::date`;
  try {
    const [van, ent, km, ab, pz, mt] = await Promise.all([
      contaVan(REL.ate),
      sql(`select motoboy, ${dia("coalesce(finalizado_em, bipado_em)")} as dia,
          count(*) filter (where status = 'entregue') as entregues, count(*) filter (where status = 'nao_entregue') as problemas,
          count(*) filter (where status = 'rota') as rota,
          coalesce(sum(coalesce(valor_recebido, valor_pedido)) filter (where status = 'entregue'), 0) as valor,
          avg(extract(epoch from finalizado_em - bipado_em) / 60) filter (where status = 'entregue' and finalizado_em > bipado_em) as min_medio,
          min(bipado_em) as primeira, max(finalizado_em) as ultima
        from entregas.entrega where status <> 'cancelada' and motoboy <> 'BAIXA' and coalesce(finalizado_em, bipado_em) >= ${ini} and coalesce(finalizado_em, bipado_em) < ${fim}
        group by 1, 2`, [REL.de, REL.ate]),
      // km pelo GPS: soma dos trechos entre posições, descartando saltos impossíveis (erro de GPS)
      sql(`with p as (select motoboy, ${dia("em")} as dia, em, lat, lng,
            lag(lat) over w as lat0, lag(lng) over w as lng0, lag(em) over w as em0
          from entregas.posicao where em >= ${ini} and em < ${fim} and coalesce(precisao, 0) < 100
          window w as (partition by motoboy, ${dia("em")} order by em)),
        t as (select motoboy, dia, em, em0, 6371000 * 2 * asin(sqrt(power(sin(radians(lat - lat0) / 2), 2) + cos(radians(lat0)) * cos(radians(lat)) * power(sin(radians(lng - lng0) / 2), 2))) as m
          from p where lat0 is not null)
        select motoboy, dia, round((sum(m) / 1000)::numeric, 2) as km, min(em0) as liga, max(em) as desliga from t
        where m < 5000 and m / greatest(extract(epoch from em - em0), 1) < 35 group by 1, 2`, [REL.de, REL.ate]),
      sql(`select id, motoboy, placa, em, cupom, km, litros, valor, jpeg is not null as tem_foto from entregas.abastecimento
        where em >= ${ini} and em < ${fim} order by em`, [REL.de, REL.ate]),
      // almoço: cada "parei" até o "voltei" seguinte (sem volta: conta até 1 h)
      sql(`with e as (select motoboy, tipo, em, ${dia("em")} as dia, lead(tipo) over w as t2, lead(em) over w as em2 from entregas.evento
          where tipo in ('pausa_inicio','pausa_fim') and em >= ${ini} and em < ${fim} window w as (partition by motoboy, ${dia("em")} order by em))
        select motoboy, dia, round(sum(extract(epoch from (case when t2 = 'pausa_fim' then em2 else least(em + interval '1 hour', now()) end) - em) / 60)::numeric) as min
        from e where tipo = 'pausa_inicio' group by 1, 2`, [REL.de, REL.ate]).catch(() => []),
      sql(`select id, motoboy, placa, em, tipo, descricao, km, valor, oficina, cupom, por, jpeg is not null as tem_foto from entregas.manutencao
        where tipo <> 'km' and em >= ${ini} and em < ${fim} order by em`, [REL.de, REL.ate]).catch(() => [])
    ]);
    // km pelo hodômetro: diferença entre o primeiro e o último KM informado no período (precisa de 2 abastecimentos)
    ent.forEach(r => r.dia = String(r.dia).slice(0, 10)); km.forEach(r => r.dia = String(r.dia).slice(0, 10)); pz.forEach(r => r.dia = String(r.dia).slice(0, 10));
    const porMb = {};
    const mb = n => porMb[n] = porMb[n] || { nome: n, dias: new Set(), entregues: 0, problemas: 0, rota: 0, valor: 0, minSoma: 0, minQtd: 0, km: 0, abast: [], gasto: 0, litros: 0, manut: 0, manutQtd: 0, vanAb: 0, vanMan: 0, fixo: 0 };
    ent.forEach(r => { const x = mb(r.motoboy); x.dias.add(r.dia); x.entregues += Number(r.entregues); x.problemas += Number(r.problemas); x.rota += Number(r.rota); x.valor += Number(r.valor);
      if (r.min_medio != null) { x.minSoma += Number(r.min_medio) * Number(r.entregues); x.minQtd += Number(r.entregues); } });
    km.forEach(r => { const x = mb(r.motoboy); x.km += Number(r.km); x.dias.add(r.dia); });
    pz.forEach(r => { mb(r.motoboy).pausa = (mb(r.motoboy).pausa || 0) + Number(r.min); });
    ab.forEach(r => { const x = mb(r.motoboy); x.abast.push(r); x[van.gasto(r) ? "vanAb" : "gasto"] += Number(r.valor || 0); x.litros += Number(r.litros || 0); });
    mt.forEach(r => { const x = mb(r.motoboy); x[van.gasto(r) ? "vanMan" : "manut"] += Number(r.valor || 0); if (r.tipo !== "km") x.manutQtd++; });
    const linhas = Object.values(porMb).filter(x => x.entregues || x.problemas || x.km || x.abast.length || x.manutQtd).sort((a, b) => b.entregues - a.entregues).map(x => {
      const kms = x.abast.map(a => Number(a.km)).filter(k => k > 0), kmOdo = kms.length > 1 ? Math.max(...kms) - Math.min(...kms) : null;
      const placa = (x.abast.find(a => a.placa) || {}).placa || ((MOTOBOYS.find(m => m.nome === x.nome) || {}).placa) || "";
      const ehVan = van.motorista(x.nome); x.fixo = ehVan ? x.entregues * van.media : 0;
      const cu = N.custoEntrega(x.gasto + x.fixo, x.manut, x.entregues, ehVan ? 0 : kmOdo || x.km);
      return Object.assign(x, { placa, kmOdo, custo: cu.total, rsEnt: cu.porEntrega, rsKm: cu.porKm, aproveit: x.entregues + x.problemas ? x.entregues / (x.entregues + x.problemas) * 100 : null,
        kmEnt: x.entregues ? x.km / x.entregues : null,
        minMedio: x.minQtd ? x.minSoma / x.minQtd : null, kmL: kmOdo && x.abast.length > 1 ? (l => l ? kmOdo / l : null)(x.abast.slice(1).reduce((t, a) => t + Number(a.litros || 0), 0)) : null }); // KM/L: litros depois do 1º abastecimento
    });
    REL_DADOS = { linhas, ent, km, ab, mt };
    const periodo = REL.de === REL.ate ? dataBR(REL.de) : dataBR(REL.de) + " a " + dataBR(REL.ate);
    const tabMb = `<table class="tab rel"><tr><th>Motoboy</th><th>Dias</th><th>Entregues</th><th>Problema</th><th>Aproveit.</th><th>KM (GPS)</th><th>KM por entrega</th><th>Tempo médio</th><th>Almoço</th><th>Combustível</th><th>Manutenção</th><th>Gasto total</th><th title="(combustível + manutenção) ÷ entregues. Van: cada entrega vale a média das motos; os gastos dela ficam em Transferência loja 2">R$ por entrega</th><th>R$ por km</th><th>KM/L</th></tr>
      ${linhas.map(x => `<tr class="clicavel" data-relmb="${esc(x.nome)}" title="Ver as entregas e gastos de ${esc(x.nome)}"><td><span class="bolinha" style="background:${esc(corMb(x.nome))}"></span><b>${esc(x.nome)}</b>${x.placa ? `<div class="mini">${esc(x.placa)}</div>` : ""}</td>
        <td>${x.dias.size}</td><td><b>${x.entregues}</b>${x.rota ? `<div class="mini">+${x.rota} na rota</div>` : ""}</td><td>${x.problemas}</td>
        <td>${x.aproveit == null ? "—" : num(x.aproveit, 0) + "%"}</td><td>${num(x.km)}${x.kmOdo != null ? `<div class="mini">painel ${num(x.kmOdo)}</div>` : ""}</td>
        <td>${num(x.kmEnt)}</td><td>${x.minMedio == null ? "—" : num(x.minMedio, 0) + " min"}</td><td data-sec="pausa">${x.pausa ? num(x.pausa, 0) + " min" : "—"}</td>
        <td data-sec="ab">${x.gasto ? N.brl(x.gasto) : "—"}${x.vanAb ? `<div class="mini">🚐 ${N.brl(x.vanAb)} na conta da van</div>` : ""}${x.litros ? `<div class="mini">${num(x.litros, 2)} L</div>` : ""}</td><td data-sec="man">${x.manut ? N.brl(x.manut) + `<div class="mini">${x.manutQtd} serviço(s)</div>` : "—"}${x.vanMan ? `<div class="mini">🚐 ${N.brl(x.vanMan)} na conta da van</div>` : ""}</td><td>${x.custo ? "<b>" + N.brl(x.custo) + "</b>" : "—"}${x.fixo ? `<div class="mini">${x.entregues} × ${N.brl(van.media)} (média das motos)</div>` : ""}</td>
        <td><b>${x.rsEnt == null ? "—" : N.brl(x.rsEnt)}</b></td><td>${x.rsKm == null ? "—" : N.brl(x.rsKm)}</td><td>${num(x.kmL)}</td></tr>`).join("")
      || `<tr><td colspan="15">Nada neste período.</td></tr>`}</table>
      ${(t => t.custo ? `<div class="mini" style="margin-top:4px">Total: combustível <b>${N.brl(t.gasto)}</b> + manutenção <b>${N.brl(t.manut)}</b>${t.fixo ? ` + entregas da van <b>${N.brl(t.fixo)}</b>` : ""} = <b>${N.brl(t.custo)}</b> · ${t.entregues} entregas · <b>${t.entregues ? N.brl(t.custo / t.entregues) : "—"} por entrega</b></div>` : "")(linhas.reduce((t, x) => ({ gasto: t.gasto + x.gasto, manut: t.manut + x.manut, custo: t.custo + x.custo, entregues: t.entregues + x.entregues, fixo: t.fixo + x.fixo }), { fixo: 0, gasto: 0, manut: 0, custo: 0, entregues: 0 }))}
      ${(t => t.g ? `<div class="mini">🚐 Transferência loja 2 (fora do custo das entregas): gastos da van <b>${N.brl(t.g)}</b> − entregas da van <b>${N.brl(t.f)}</b> = <b>${N.brl(t.g - t.f)}</b></div>` : "")(linhas.reduce((t, x) => ({ g: t.g + x.vanAb + x.vanMan, f: t.f + x.fixo }), { g: 0, f: 0 }))}`;
    const dias = {}; ent.forEach(r => { (dias[r.dia] = dias[r.dia] || {})[r.motoboy] = Object.assign((dias[r.dia] || {})[r.motoboy] || {}, { e: Number(r.entregues), p: Number(r.problemas), ini: r.primeira, fim: r.ultima }); });
    km.forEach(r => { (dias[r.dia] = dias[r.dia] || {})[r.motoboy] = Object.assign((dias[r.dia] || {})[r.motoboy] || {}, { km: Number(r.km) }); });
    pz.forEach(r => { (dias[r.dia] = dias[r.dia] || {})[r.motoboy] = Object.assign((dias[r.dia] || {})[r.motoboy] || {}, { pausa: Number(r.min) }); });
    ab.forEach(r => { const d = new Date(new Date(r.em).getTime() - 3 * 3600000).toISOString().slice(0, 10); const o = (dias[d] = dias[d] || {})[r.motoboy] = (dias[d] || {})[r.motoboy] || {}; o.gasto = (o.gasto || 0) + Number(r.valor || 0); if (van.gasto(r)) o.gastoVan = true; });
    mt.forEach(r => { const d = new Date(new Date(r.em).getTime() - 3 * 3600000).toISOString().slice(0, 10); const o = (dias[d] = dias[d] || {})[r.motoboy] = (dias[d] || {})[r.motoboy] || {}; o.manut = (o.manut || 0) + Number(r.valor || 0); if (van.gasto(r)) o.manutVan = true; });
    const tabDia = REL.de === REL.ate ? "" : `<h3>Dia a dia</h3><table class="tab rel"><tr><th>Dia</th><th>Motoboy</th><th>Entregues</th><th>Problema</th><th>KM (GPS)</th><th>KM por entrega</th><th>Combustível</th><th>Manutenção</th><th>Almoço</th><th>Horário</th></tr>
      ${Object.keys(dias).sort().reverse().map(d => Object.entries(dias[d]).filter(([n]) => n !== "BAIXA").map(([n, o]) => `<tr class="clicavel" data-relmb="${esc(n)}" data-reldia="${d}" title="Ver o dia de ${esc(n)}"><td>${dataBR(d)}</td><td><span class="bolinha" style="background:${esc(corMb(n))}"></span>${esc(n)}</td>
        <td>${o.e || 0}</td><td>${o.p || 0}</td><td>${num(o.km)}</td><td>${o.e && o.km ? num(o.km / o.e) : "—"}</td><td data-sec="ab">${o.gasto ? N.brl(o.gasto) + (o.gastoVan ? " 🚐" : "") : "—"}</td><td data-sec="man">${o.manut ? N.brl(o.manut) + (o.manutVan ? " 🚐" : "") : "—"}</td><td data-sec="pausa">${o.pausa ? o.pausa + " min" : "—"}</td><td class="mini">${o.ini ? hora(o.ini) + " → " + (o.fim ? hora(o.fim) : "…") : ""}</td></tr>`).join("")).join("")}</table>`;
    const tabAb = `<h3>⛽ Abastecimentos (${ab.length})</h3>${ab.length ? `<table class="tab rel"><tr><th>Data</th><th>Motoboy</th><th>Placa</th><th>Cupom</th><th>KM painel</th><th>Litros</th><th>Valor</th><th></th></tr>
      ${ab.map(a => `<tr><td>${dataBR(new Date(new Date(a.em).getTime() - 3 * 3600000).toISOString())} ${hora(a.em)}</td><td>${esc(a.motoboy)}</td><td>${esc(a.placa || "")}</td><td>${esc(a.cupom)}</td><td>${num(a.km)}</td><td>${a.litros ? num(a.litros, 2) : "—"}</td><td>${a.valor ? N.brl(a.valor) : "—"}</td>
        <td>${a.tem_foto === true || a.tem_foto === "true" || a.tem_foto === "t" ? `<button class="bt sec" style="padding:2px 6px;font-size:12px" data-fotoab="${a.id}">📷</button>` : ""}</td></tr>`).join("")}</table>` : `<div class="mini">Nenhum abastecimento informado no período.</div>`}`;
    const tabMan = `<h3>🔧 Manutenções (${mt.length})</h3>${mt.length ? `<table class="tab rel"><tr><th>Data</th><th>Motoboy</th><th>Placa</th><th>Serviço</th><th>KM painel</th><th>Valor</th><th></th></tr>
      ${mt.map(a => `<tr><td>${dataBR(new Date(new Date(a.em).getTime() - 3 * 3600000).toISOString())} ${hora(a.em)}</td><td>${esc(a.motoboy)}</td><td>${esc(a.placa || "")}</td>
        <td>${N.tipoManut(a.tipo).ic} ${esc(N.tipoManut(a.tipo).rotulo)}${a.descricao ? `<div class="mini">${esc(a.descricao)}</div>` : ""}</td><td>${num(a.km, 0)}</td><td>${N.brl(a.valor || 0)}</td>
        <td>${a.tem_foto === true || a.tem_foto === "true" || a.tem_foto === "t" ? `<button class="bt sec" style="padding:2px 6px;font-size:12px" data-fotoman="${a.id}">📷</button>` : ""}</td></tr>`).join("")}</table>` : `<div class="mini">Nenhuma manutenção no período.</div>`}`;
    corpo.innerHTML = `<div class="mini" style="margin:6px 0">Período: <b>${periodo}</b> · KM pelo GPS do celular (trechos com erro de GPS descartados). Aproveitamento = entregues ÷ (entregues + problemas).</div>`
      + (soAbast ? tabAb + tabMan + tabMb : tabMb + tabDia + tabAb + tabMan);
    corpo.querySelectorAll("[data-fotoman]").forEach(b => b.onclick = () => verFotoManut(b.dataset.fotoman));
    // Wellington 20/12: "cada botão dinâmico" — clicar no motoboy (ou num dia dele) abre as entregas, abastecimentos, manutenções e almoços
    corpo.querySelectorAll("[data-relmb]").forEach(tr => tr.onclick = ev => {
      if (ev.target.closest("button")) return;
      const td = ev.target.closest("[data-sec]"), d = tr.dataset.reldia;
      relDetalhe(tr.dataset.relmb, d || REL.de, d || REL.ate, td ? td.dataset.sec : "ent", soAbast);
    });
    corpo.querySelectorAll("[data-fotoab]").forEach(b => b.onclick = () => fotoDe("abastecimento", b.dataset.fotoab, "⛽ Abastecimento"));
  } catch (e) { corpo.textContent = "Erro: " + e.message; }
}
function baixaCsvRelatorio() {
  if (!REL_DADOS) return;
  const q = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"', n2 = v => v == null || !isFinite(v) ? "" : String(Math.round(v * 100) / 100).replace(".", ",");
  const lin = [["Motoboy", "Placa", "Dias", "Entregues", "Problemas", "Aproveitamento %", "KM GPS", "KM painel", "KM por entrega", "Tempo medio min", "Almoco min", "Combustivel R$", "Litros", "Manutencao R$", "Entregas da van R$ (media das motos)", "Conta Transferencia loja 2 R$", "Gasto total R$", "R$ por entrega", "R$ por km", "KM/L"].map(q).join(";")]
    .concat(REL_DADOS.linhas.map(x => [x.nome, x.placa, x.dias.size, x.entregues, x.problemas, n2(x.aproveit), n2(x.km), n2(x.kmOdo), n2(x.kmEnt), n2(x.minMedio), n2(x.pausa), n2(x.gasto), n2(x.litros), n2(x.manut), n2(x.fixo), n2(x.vanAb + x.vanMan), n2(x.custo), n2(x.rsEnt), n2(x.rsKm), n2(x.kmL)].map(q).join(";")));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + lin.join("\r\n")], { type: "text/csv" }));
  a.download = `relatorio-entregas-${REL.de}-a-${REL.ate}.csv`; a.click();
}
$("mbAbast").onclick = () => abastecimento();
$("mbManut").onclick = () => manutencao();

/* ----- Conferência de endereços: GPS da entrega x local que o sistema tinha do cliente ----- */
async function conferenciaEnderecos() {
  janela(`<h2>📍 Conferência de endereços (7 dias)</h2><div id="cfCorpo" class="mini">carregando…</div><div class="linha-bt"><button class="bt sec" id="jNao">Fechar</button></div>`, async c => {
    $("janelaCaixa").classList.add("larga");
    c.querySelector("#jNao").onclick = fechaJanela;
    try {
      const rows = await sql(`select ev.em, ev.motoboy, ev.pedido, (ev.dados->>'dist_m')::int as dist, ev.dados->>'fonte_antes' as fonte, ev.dados->'gps'->>'lat' as lat, ev.dados->'gps'->>'lng' as lng,
          p.cliente, p.fantasia, p.endereco, p.numero, p.bairro from entregas.evento ev left join entregas.v_pedidos_todos p on p.pedido = ev.pedido
        where ev.tipo = 'entrega_finalizada' and ev.em > now() - interval '7 days' and ev.dados ? 'gps' and ev.dados->'gps' <> 'null'::jsonb order by ev.em desc limit 300`);
      const ok = rows.filter(r => r.dist != null && Number(r.dist) <= 150), longe = rows.filter(r => r.dist != null && Number(r.dist) > 150), novo = rows.filter(r => r.dist == null);
      const FONTE = { cliente: "enviado pelo cliente", gps_entrega: "entrega anterior", gps_baixa: "entrega anterior (sem conferir)", geocode: "achado pelo endereço", sem_local: "sem local", manual: "marcado pelo motoboy" };
      const linha = r => `<tr><td>${dataBR(new Date(new Date(r.em).getTime() - 3 * 3600000).toISOString())} ${hora(r.em)}</td><td>${r.pedido}</td><td><b>${esc(r.fantasia || r.cliente || "")}</b><div class="mini">${esc([r.endereco, r.numero, r.bairro].filter(Boolean).join(", "))}</div></td>
        <td>${esc(r.motoboy)}</td><td>${r.dist == null ? "—" : (Number(r.dist) >= 1000 ? (Number(r.dist) / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " km" : r.dist + " m")}</td><td class="mini">${esc(FONTE[r.fonte] || r.fonte || "")}</td>
        <td>${r.lat ? `<a href="https://www.google.com/maps?q=${r.lat},${r.lng}" target="_blank">ver</a>` : ""}</td></tr>`;
      const tab = l => `<table class="tab rel"><tr><th>Quando</th><th>Pedido</th><th>Cliente / endereço do cadastro</th><th>Motoboy</th><th>Diferença</th><th>Local que tínhamos</th><th>GPS</th></tr>${l.map(linha).join("")}</table>`;
      c.querySelector("#cfCorpo").innerHTML = `<p>Em toda entrega confirmada com GPS bom, o sistema guarda o local certo do cliente e usa nas próximas rotas.</p>
        <div class="linha" style="gap:16px;font-size:15px"><span>✅ <b>${ok.length}</b> no lugar certo (até 150 m)</span><span style="color:#c62828">⚠️ <b>${longe.length}</b> longe do endereço</span><span>🆕 <b>${novo.length}</b> clientes sem local antes (aprendido agora)</span></div>
        ${longe.length ? `<h3>⚠️ Entregues longe do local que tínhamos (já corrigido para as próximas)</h3>${tab(longe)}` : ""}
        ${novo.length ? `<h3>🆕 Local aprendido na entrega</h3>${tab(novo)}` : ""}
        ${ok.length ? `<h3>✅ Conferidos</h3>${tab(ok)}` : ""}${rows.length ? "" : "<p>Nenhuma entrega com GPS nos últimos 7 dias ainda.</p>"}`;
    } catch (e) { c.querySelector("#cfCorpo").textContent = "Erro: " + e.message; }
  }, () => $("janelaCaixa").classList.remove("larga"));
}

/* ----- Passar entregas de um motoboy para outro (uma ou a rota toda) ----- */
function passarEntregas(de, pedidos) {
  if (!pedidos.length) return toast("Nada na rota para passar.");
  const outros = MOTOBOYS.filter(m => m.nome !== de);
  janela(`<h2>⇄ Passar ${pedidos.length > 1 ? pedidos.length + " entregas" : "o pedido " + pedidos[0]}</h2><p class="mini">De <b>${esc(de)}</b> para:</p>
    <div class="opcoes" style="grid-template-columns:1fr">${outros.map(m => `<button class="bt sec" data-para="${esc(m.nome)}"><span class="bolinha" style="background:${esc(m.cor)}"></span>${esc(m.nome)}${ehTeste(m) ? " (teste)" : ""}</button>`).join("")}</div>
    <p class="mini">Os dois recebem um recado no app. Pedidos: ${pedidos.join(", ")}</p><div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelectorAll("[data-para]").forEach(b => b.onclick = async () => {
      const para = b.dataset.para; fechaJanela();
      try {
        const r = await sql(`update entregas.entrega set motoboy = $2, ordem = null, atualizado_em = now() where motoboy = $1 and status = 'rota'
          and pedido in (select (jsonb_array_elements_text($3::jsonb))::int) returning pedido`, [de, para, JSON.stringify(pedidos)]);
        const ok = r.map(x => Number(x.pedido));
        if (!ok.length) return toast("Nenhuma entrega passada (já foi finalizada?)", 4000);
        await sql(`insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb), ($3,'recado',$4::jsonb), ($3,'transferencia',$5::jsonb)`,
          [de, JSON.stringify({ de: "loja", texto: `Os pedidos ${ok.join(", ")} passaram para ${para}. Não precisa mais entregar.` }),
           para, JSON.stringify({ de: "loja", texto: `Você recebeu ${ok.length} entrega(s) de ${de}: pedidos ${ok.join(", ")}. Toque em Organizar rota.` }),
           JSON.stringify({ de, para, pedidos: ok })]);
        toast(`✅ ${ok.length} entrega(s) passadas para ${para}`); atualizaLoja();
      } catch (e) { toast("Erro: " + e.message); }
    });
  });
}
/* ----- Pausa para almoço (app do motoboy) ----- */
function emPausa() { const p = JSON.parse(localStorage.getItem("ent_pausa") || "null"); return p && p.dia === new Date().toDateString() ? p : null; }
function desenhaPausa() {
  const p = emPausa(), b = $("btAlmoco"); if (!b) return;
  b.textContent = p ? `▶ Voltar do almoço (desde ${hora(p.em)})` : "🍽️ Parar para almoço";
  b.classList.toggle("pri", !!p); b.classList.toggle("sec", !p);
  $("telaMotoboy").classList.toggle("pausado", !!p);
}
async function alternaPausa() {
  const p = emPausa();
  if (!p && !await pergunta("Almoço", "Avisar a loja que você parou para almoçar?", "Parar agora", "Cancelar")) return;
  const tipo = p ? "pausa_fim" : "pausa_inicio", agora = new Date().toISOString();
  await grava("insert into entregas.evento(motoboy, tipo, dados) values ($1,$2,$3::jsonb)", [EU, tipo, JSON.stringify({ lat: POS && POS.lat, lng: POS && POS.lng })]).catch(() => {});
  if (p) { localStorage.removeItem("ent_pausa"); toast("Bom trabalho! Voltou às " + hora(agora)); }
  else { localStorage.setItem("ent_pausa", JSON.stringify({ em: agora, dia: new Date().toDateString() })); toast("🍽️ Bom almoço! A loja foi avisada."); }
  desenhaPausa();
}
$("btAlmoco").onclick = () => alternaPausa();
desenhaPausa();

function hojeLocal() { return new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); }
$("btDiaMapa").onclick = () => { FOCO_MB = null; mudaModoMapa(true); document.getElementById("mapaLoja").scrollIntoView({ behavior: "smooth" }); };
$("pcPrest").onclick = () => { const b = document.querySelector('[data-aba="feitas"]'); if (b) b.click(); };


// ---- Seguiu a rota? (pedido do Wellington 07/12) ----
// Verde = rota que o sistema planejou (pelas ruas), azul = caminho que o GPS do motoboy fez, vermelho = desvios.
const RUAS_CACHE = {};
async function linhaPelasRuas(pontos) {
  const k = pontos.map(p => p.lat.toFixed(5) + "," + p.lng.toFixed(5)).join(";");
  if (RUAS_CACHE[k]) return RUAS_CACHE[k];
  let r = null;
  try {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 8000);
    const j = await (await fetch("https://router.project-osrm.org/route/v1/driving/" + pontos.map(p => p.lng.toFixed(6) + "," + p.lat.toFixed(6)).join(";") + "?overview=full&geometries=geojson", { signal: ctl.signal })).json();
    clearTimeout(to);
    if (j.routes && j.routes[0]) r = { linha: j.routes[0].geometry.coordinates.map(c => ({ lat: c[1], lng: c[0] })), km: j.routes[0].distance / 1000, ruas: true,
      trechos: (j.routes[0].legs || []).map(l => ({ km: l.distance / 1000, min: l.duration / 60 })) };
  } catch (e) { log("osrm", e.message); }
  if (!r) { const trechos = []; for (let i = 1; i < pontos.length; i++) { const km = N.distM(pontos[i - 1], pontos[i]) / 1000 * 1.3; trechos.push({ km, min: km / 25 * 60 }); }
    r = { linha: pontos, km: trechos.reduce((a, t) => a + t.km, 0), ruas: false, trechos }; }
  return RUAS_CACHE[k] = r;
}
// Rota que falta (Wellington 08/12): desenhada pelas ruas (OSRM grátis; sem internet/servidor, linha reta), pinos numerados
// com distância e tempo acumulados desde onde o motoboy está. Navegação continua pelo Google Maps ("Ir").
let ROTA_DESENHO = 0;
function desenhaFaltam(camada, origem, faltam, popup, cor) {
  const token = ++ROTA_DESENHO, com = faltam.filter(e => e.lat != null);
  const marcas = com.map((e, n) => L.marker([e.lat, e.lng], { icon: iconeEntrega(cor || "#e67e00", n + 1), zIndexOffset: 500 }).addTo(camada).bindPopup(popup(e, null)));
  const pontos = (origem ? [origem] : []).concat(com.map(e => ({ lat: Number(e.lat), lng: Number(e.lng) })));
  if (pontos.length < 2) return marcas;
  const reta = L.polyline(pontos.map(p => [p.lat, p.lng]), { color: "#ffb300", weight: 4, dashArray: "8 8", opacity: .9 }).addTo(camada);
  linhaPelasRuas(pontos).then(r => {
    if (token !== ROTA_DESENHO || !camada.hasLayer(reta)) return;
    if (r.ruas) { camada.removeLayer(reta);
      L.polyline(r.linha.map(p => [p.lat, p.lng]), { color: "#fff", weight: 7, opacity: .8 }).addTo(camada);
      L.polyline(r.linha.map(p => [p.lat, p.lng]), { color: "#ffb300", weight: 4, opacity: .95 }).addTo(camada).bindPopup(`Rota que falta: ${r.km.toFixed(1).replace(".", ",")} km pelas ruas`); }
    let km = 0, min = 0; const off = origem ? 0 : 1;
    marcas.forEach((m, n) => { const t = r.trechos[n - off]; if (!t) return; km += t.km; min += t.min;
      const txt = `${km.toFixed(1).replace(".", ",")} km · ${Math.max(1, Math.round(min))} min`;
      m.bindTooltip(`${n + 1}º · ${txt}`, { direction: "top", offset: [0, -28] }); m.setPopupContent(popup(com[n], txt)); });
  }).catch(() => {});
  return marcas;
}
function localEnt(e) { return e.lat != null ? { lat: Number(e.lat), lng: Number(e.lng) } : e.e_lat != null ? { lat: e.e_lat, lng: e.e_lng } : null; }
async function analisaSaida(nome, g, proxima) {
  const ped = g.map(e => e.pedido);
  const com = g.filter(e => localEnt(e)).map(e => Object.assign({ pedido: e.pedido, nome: e.nome }, localEnt(e)));
  const plano = N.ordenarRota(N.LOJA, com);
  const acabou = g.every(e => e.status !== "rota");
  const ini = new Date(Math.min(...g.map(e => new Date(e.bipado_em)))) - 2 * 60000;
  const ultFim = Math.max(...g.filter(e => e.finalizado_em).map(e => +new Date(e.finalizado_em)), ini);
  let fim = acabou ? ultFim + 45 * 60000 : Date.now(); if (proxima) fim = Math.min(fim, +new Date(proxima) - 60000);
  const trilha = LOJA.trilha.filter(x => x.motoboy === nome && +new Date(x.em) >= ini && +new Date(x.em) <= fim).map(x => ({ lat: Number(x.lat), lng: Number(x.lng), t: +new Date(x.em) }));
  const pontos = [N.LOJA].concat(plano).concat(acabou ? [N.LOJA] : []);
  const ruas = plano.length ? await linhaPelasRuas(pontos) : { linha: [N.LOJA], km: 0, ruas: false };
  const real = g.filter(e => e.finalizado_em).sort((a, b) => new Date(a.finalizado_em) - new Date(b.finalizado_em)).map(e => e.pedido);
  const a = N.seguiuRota(ruas.linha, trilha, plano.map(x => x.pedido), real, ruas.km || null);
  const feitasLoc = g.filter(e => e.finalizado_em && e.status === "entregue" && localEnt(e)).sort((x, y) => new Date(x.finalizado_em) - new Date(y.finalizado_em))
    .map(e => Object.assign({ t: e.finalizado_em }, e.e_lat != null ? { lat: e.e_lat, lng: e.e_lng } : localEnt(e)));
  const trechos = N.trechosDaSaida(ini + 2 * 60000, feitasLoc, trilha);
  const minutos = Math.round((ultFim - ini) / 60000);
  return Object.assign(a, { trechos, minutos, nome, ini, fim, rota: null, plano, linha: ruas.linha, pelasRuas: ruas.ruas, trilha, real, qtd: g.length, semLocal: g.length - com.length, acabou });
}
const NOTA_SEGUIU = { melhor: ["👍 Outro caminho, rendeu igual ou melhor", "#0E7C3A"], seguiu: ["✅ Seguiu a rota", "#0E7C3A"], parcial: ["⚠️ Seguiu em parte", "#e67e00"], outra: ["❌ Fez outro caminho", "#c62828"], sem_gps: ["— sem GPS", "#5f6b76"], gps_falho: ["📡 GPS incompleto", "#5f6b76"] };
async function abrirSeguiu(soMb) {
  janela(`<h2>🧭 Seguiu a rota?</h2><p class="mini">Calculando as saídas do dia…</p>`);
  const lista = [];
  for (const m of MOTOBOYS.filter(m => !ehTeste(m) && (!soMb || m.nome === soMb))) {
    const gs = N.saidas(LOJA.ents.filter(e => e.motoboy === m.nome), 30, (LOJA.trilhaPor || {})[m.nome]);
    for (let i = 0; i < gs.length; i++) lista.push(await analisaSaida(m.nome, gs[i], gs[i + 1] && gs[i + 1][0].bipado_em));
  }
  window._SEGUIU = lista;
  const ap = await sql("select (select count(*) from entregas.trecho_aprendido where n >= 3) as prontos, (select count(*) from entregas.trecho_aprendido) as trechos, (select count(*) from entregas.rota_feita) as saidas").catch(() => [{}]);
  const pct = v => v == null ? "—" : v + "%";
  janela(`<h2>🧭 Seguiu a rota? <small class="mini">${esc(diaLoja().split("-").reverse().join("/"))}</small></h2>
    <p class="mini">Compara o caminho do GPS (azul) com a rota que o sistema planejou pelas ruas (verde). <b>Aderência</b> = parte do caminho feita em cima da rota (até 200 m). <b>Cobriu</b> = parte da rota planejada por onde ele passou. <b>Ordem</b> = entregas feitas na sequência planejada. "GPS incompleto" = o celular mandou pouca posição, não dá para afirmar.</p>
    ${lista.length ? `<div style="overflow:auto"><table class="tab"><tr><th>Motoboy</th><th>Saída</th><th>Entregas</th><th>Aderência</th><th>Cobriu</th><th>Km plano</th><th>Km feito</th><th>Ordem</th><th>Resultado</th><th></th></tr>
    ${lista.map((a, k) => `<tr><td><span class="bolinha" style="background:${esc(corMb(a.nome))}"></span>${esc(a.nome)}</td><td>${hora(new Date(a.ini + 2 * 60000))}${a.rota ? " · Rota " + a.rota : ""}${a.acabou ? "" : " · na rua"}</td>
      <td>${a.qtd}${a.semLocal ? ` <span class="mini">(${a.semLocal} sem local)</span>` : ""}</td><td><b>${pct(a.aderencia)}</b></td><td>${pct(a.cobertura)}</td><td>${a.kmPlan != null ? a.kmPlan.toLocaleString("pt-BR") : "—"}</td>
      <td>${a.kmFeito.toLocaleString("pt-BR")}${a.extra != null && a.aderencia != null ? ` <span class="mini" style="color:${a.extra > 30 ? "#c62828" : "#5f6b76"}">(${a.extra > 0 ? "+" : ""}${a.extra}%)</span>` : ""}</td>
      <td>${a.total ? a.naOrdem + " de " + a.total : "—"}</td><td style="color:${NOTA_SEGUIU[a.nota][1]};font-weight:700">${NOTA_SEGUIU[a.nota][0]}${a.desvios.length ? `<div class="mini">${a.desvios.length} desvio(s)</div>` : ""}</td>
      <td><button class="bt sec" style="padding:3px 8px;font-size:12px" data-vercomp="${k}">Ver no mapa</button></td></tr>`).join("")}</table></div>` : `<p>Nenhuma saída com entregas neste dia.</p>`}
    <p class="mini">🧠 Aprendizado: ${ap[0].saidas || 0} saída(s) gravada(s), ${ap[0].trechos || 0} trecho(s) medido(s) pelo GPS, ${ap[0].prontos || 0} já usado(s) para montar as rotas (3 passagens ou mais). Quando o motoboy faz outro caminho e roda igual ou menos, isso entra no aprendizado.</p>
    ${lista.some(a => !a.pelasRuas) ? `<p class="mini">Sem acesso ao traçado das ruas agora: a rota planejada aparece em linha reta e a aderência fica menos precisa.</p>` : ""}
    <div class="linha-bt"><button class="bt pri" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelectorAll("[data-vercomp]").forEach(b => b.onclick = () => { COMPARA = lista[Number(b.dataset.vercomp)]; fechaJanela(); primeiraVista = true; desenhaLoja(); $("mapaLoja").scrollIntoView({ behavior: "smooth" }); });
  });
}
function desenhaCompara() {
  const a = COMPARA;
  if (focoCtl) focoCtl.getContainer().classList.add("oculto");
  if (!compCtl) { const C = L.Control.extend({ onAdd() { const d = L.DomUtil.create("div", "foco-mapa"); L.DomEvent.disableClickPropagation(d); return d; } }); compCtl = new C({ position: "topleft" }).addTo(mapaLoja); }
  camLoja.clearLayers();
  const ll = p => [p.lat, p.lng], pts = a.linha.map(ll).concat(a.trilha.map(ll));
  L.polyline(a.linha.map(ll), { color: "#00c853", weight: 7, opacity: .85 }).addTo(camLoja);
  if (a.trilha.length > 1) L.polyline(a.trilha.map(ll), { color: "#2979ff", weight: 4, opacity: .95 }).addTo(camLoja);
  a.desvios.forEach(d => L.polyline(d.map(ll), { color: "#ff1744", weight: 6, opacity: .95 }).addTo(camLoja));
  a.plano.forEach((p, i) => { const k = a.real.indexOf(p.pedido);
    L.marker(ll(p), { icon: iconeEntrega("#00a843", String(i + 1)) }).addTo(camLoja).bindPopup(`<b>${i + 1}º no plano</b> · ped. ${p.pedido}<br>${esc(p.nome || "")}<br>${k >= 0 ? "Entregue em " + (k + 1) + "º" : "Ainda não entregue"}`); });
  const [txt, cor] = NOTA_SEGUIU[a.nota], d = compCtl.getContainer(); d.classList.remove("oculto");
  d.innerHTML = `<div class="tit"><span class="bolinha" style="background:${esc(corMb(a.nome))}"></span><b>${esc(a.nome)}</b> · saída ${hora(new Date(a.ini + 2 * 60000))}${a.rota ? " · Rota " + a.rota : ""}</div>
    <div style="color:${cor};font-weight:800;font-size:16px">${txt}</div>
    <div class="mini">Aderência <b>${a.aderencia == null ? "—" : a.aderencia + "%"}</b> · cobriu ${a.cobertura == null ? "—" : a.cobertura + "%"} · ordem ${a.total ? a.naOrdem + " de " + a.total : "—"}<br>Km plano ${a.kmPlan != null ? a.kmPlan.toLocaleString("pt-BR") : "—"} · feito ${a.kmFeito.toLocaleString("pt-BR")}${a.desvios.length ? ` · ${a.desvios.length} desvio(s)` : ""}</div>
    <div class="mini"><span style="color:#00c853">━</span> planejada · <span style="color:#2979ff">━</span> feita · <span style="color:#ff1744">━</span> desvio</div>
    <div class="linha"><button class="bt sec" id="compVolta">Voltar à lista</button><button class="bt sec" id="compFecha">✕ Fechar</button></div>`;
  d.querySelector("#compFecha").onclick = () => { COMPARA = null; primeiraVista = true; desenhaLoja(); };
  d.querySelector("#compVolta").onclick = () => { COMPARA = null; desenhaLoja(); abrirSeguiu(); };
  if (primeiraVista && pts.length) { mapaLoja.fitBounds(pts, { padding: [40, 40], maxZoom: 16 }); primeiraVista = false; }
}
$("btSeguiu").onclick = () => abrirSeguiu();

// Grava cada saída concluída (uma vez) e o km/tempo real de cada trecho para o aprendizado de rotas.
let ultAprendeu = 0, ultCarregou = 0;
const SAIDAS_GRAVADAS = new Set();
async function carregaAprendido(forca) {
  if (!forca && Date.now() - ultCarregou < 10 * 60000) return;
  ultCarregou = Date.now();
  try { N.setAprendido(await sql("select de, para, n, km_med from entregas.trecho_aprendido where n >= 3")); } catch (e) { log("aprendido", e.message); }
}
async function aprendeSaidas() {
  carregaAprendido();
  if (Date.now() - ultAprendeu < 5 * 60000) return;
  ultAprendeu = Date.now();
  for (const m of MOTOBOYS.filter(m => !ehTeste(m))) {
    const gs = N.saidas(LOJA.ents.filter(e => e.motoboy === m.nome), 30, (LOJA.trilhaPor || {})[m.nome]);
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i], prox = gs[i + 1] && gs[i + 1][0].bipado_em;
      if (g.some(e => e.status === "rota")) continue;
      const ini = new Date(Math.min(...g.map(e => new Date(e.bipado_em)))).toISOString(), k = m.nome + "|" + ini;
      if (SAIDAS_GRAVADAS.has(k)) continue;
      const ultFim = Math.max(...g.filter(e => e.finalizado_em).map(e => +new Date(e.finalizado_em)), 0);
      if (!prox && Date.now() - ultFim < 45 * 60000) continue; // espera ele voltar à loja
      try {
        const a = await analisaSaida(m.nome, g, prox);
        const r = await sql(`insert into entregas.rota_feita(dia, motoboy, saida_ini, rota_numero, plano, real, km_plan, km_feito, minutos, aderencia, cobertura, nota, desvios)
          values ($1::date, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11, $12, $13) on conflict (motoboy, saida_ini) do nothing returning id`,
          [diaLoja(), m.nome, ini, a.rota, JSON.stringify(a.plano.map(p => p.pedido)), JSON.stringify(a.real), a.kmPlan, a.kmFeito, a.minutos, a.aderencia, a.cobertura, a.nota, a.desvios.length]);
        SAIDAS_GRAVADAS.add(k);
        if (r.length && a.nota !== "outra") // caminho pior que o plano não ensina
          for (const t of a.trechos) await sql(`insert into entregas.trecho_aprendido(de, para, n, km_med, min_med) values ($1, $2, 1, $3, $4)
            on conflict (de, para) do update set km_med = round((trecho_aprendido.km_med * trecho_aprendido.n + excluded.km_med) / (trecho_aprendido.n + 1), 2),
              min_med = round((trecho_aprendido.min_med * trecho_aprendido.n + excluded.min_med) / (trecho_aprendido.n + 1), 1), n = trecho_aprendido.n + 1, atualizado_em = now()`, [t.de, t.para, t.km, t.min]);
      } catch (e) { log("aprendeSaidas", e.message); }
    }
  }
}

// ---- Gestão em abas + pesquisa de pedido (Wellington 07/12) ----
function abaLoja(a) {
  if (!document.querySelector(`[data-aba-loja="${a}"]`)) a = "mb";
  localStorage.setItem("ent_aba_loja", a);
  document.querySelectorAll("[data-aloja]").forEach(b => b.classList.toggle("ativa", b.dataset.aloja === a));
  document.querySelectorAll("[data-aba-loja]").forEach(d => d.classList.toggle("oculto", d.dataset.abaLoja !== a));
  if (a === "prest") setTimeout(() => $("lojaBip").focus(), 50);
  if (a === "ret") { setTimeout(() => $("retBip").focus(), 50); if (typeof carregaRetiradas === "function" && $("telaLoja") && !$("telaLoja").classList.contains("oculto")) carregaRetiradas(); }
}
document.querySelectorAll("[data-aloja]").forEach(b => b.onclick = () => abaLoja(b.dataset.aloja));
abaLoja(localStorage.getItem("ent_aba_loja") || "mb");
function desenhaAbasLoja() {
  $("bdPend").textContent = LOJA.pend.length || ""; $("bdDia").textContent = LOJA.ents.filter(e => e.status === "entregue").length || "";
  let falta = 0, html = "";
  MOTOBOYS.forEach(m => {
    const r = N.resumoPrestacao(LOJA.ents.filter(e => e.motoboy === m.nome)); falta += r.falta.length;
    if (!LOJA.ents.some(e => e.motoboy === m.nome)) return;
    html += `<div class="mbcard"><div class="tit" data-prestmb="${esc(m.nome)}" style="cursor:pointer" title="Ver todos os pedidos de ${esc(m.nome)}"><span><span class="bolinha" style="background:${esc(m.cor)}"></span>${esc(m.nome)} <span class="mini" style="color:#305186">▸ ver pedidos</span></span>
      <span class="mini">${!r.totalPrestar ? "nada a prestar (só PIX)" : r.totalFalta ? `<b style="color:#c62828">falta ${N.brl(r.totalFalta)}</b>` : '<b style="color:#0E7C3A">✅ tudo acertado</b>'}${r.totalPrestar ? " · recebido " + N.brl(r.totalRecebido) : ""}</span></div>
      ${r.falta.length ? `<table class="tab"><tr><th>Pedido</th><th>Cliente</th><th>Forma</th><th>Valor</th><th></th></tr>${r.falta.map(e => `<tr><td>${e.pedido}</td><td>${esc(e.nome)}</td>
        <td>${esc(N.PAG_ROTULO[N.formaDe(e)] || N.formaDe(e))}</td><td>${N.brl(N.valorPrestar(e) - (e.acerto_em ? Number(e.acerto_valor || 0) : 0))}</td>
        <td><button class="bt pri" style="padding:3px 8px;font-size:12px" data-prestnum="${e.pedido}">Receber</button></td></tr>`).join("")}</table>` : ""}</div>`;
  });
  $("bdPrest").textContent = falta || "";
  $("lojaPrest").innerHTML = html || `<p class="mini">Nada a prestar neste dia.</p>`;
  desenhaPainelDia();
  desenhaAlertas();
  document.querySelectorAll("[data-prestnum]").forEach(b => b.onclick = () => prestarLido(b.dataset.prestnum));
  document.querySelectorAll("[data-prestmb]").forEach(b => b.onclick = () => detalhePrestacao(b.dataset.prestmb));
}
// ---- Alertas da loja (Wellington 07/12: "pode fazer tudo") ----
// 1) motoboy parado perto do endereço de um pedido que NÃO está com ele (levou sem bipar?)
// 2) pedido aguardando rota há mais de 1 h
// 3) depois das 18h: quem ainda tem prestação em aberto
const ALERTA_SOM = {};
function minutosEspera(d) {
  const v = esperaMin(d), t = new Date(String(d.emissao || "").replace(" ", "T")); let m = v || (isNaN(t) ? 0 : Math.round((Date.now() - t) / 60000));
  // pedido com horário marcado: a espera conta de quando ele pode sair (20/12)
  const e = estHor(d); if (e) m = Math.min(m, Math.max(0, Math.round((Date.now() - e.liberaEm) / 60000)));
  return m;
}
function desenhaAlertas() {
  const box = $("alertasLoja"); if (!box) return;
  if (diaLoja() !== hojeLocal()) { box.innerHTML = ""; return; }
  const al = [], fmtMin = m => m >= 60 ? Math.floor(m / 60) + "h" + String(m % 60).padStart(2, "0") : m + " min";
  // 1) saiu sem bipar
  const agora = Date.now();
  (LOJA.pos || []).forEach(p => {
    if (agora - new Date(p.em) > 6 * 60000) return;
    const lojaPerto = N.distM(p, N.LOJA) < 250; if (lojaPerto) return;
    (LOJA.pendTodos || []).filter(d => d.lat != null && N.distM(p, d) < 90).forEach(d =>
      al.push({ k: "sb" + p.motoboy + d.pedido, nivel: "forte", txt: `🚨 <b>${esc(p.motoboy)}</b> está no endereço do pedido <b>${d.pedido}</b> (${esc(d.nome || "")}), que não foi bipado por ninguém. Levou sem bipar?`,
        bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-alpassa="${d.pedido}" data-almb="${esc(p.motoboy)}">Passar para ${esc(p.motoboy)}</button>` }));
  });
  // 2) parado: aviso aos 45 min; com 1 h a rota sai sozinha mesmo com menos de 5 pedidos (Wellington 09/12)
  const esperando = (LOJA.pendTodos || []).map(d => ({ d, m: minutosEspera(d) })).filter(x => x.m >= N.PARADO_ALERTA_MIN).sort((a, b) => b.m - a.m);
  const parados = esperando.filter(x => x.m >= 60), quase = esperando.filter(x => x.m < 60);
  const lista = l => l.slice(0, 6).map(x => `${x.d.pedido} ${esc((x.d.nome || "").split(" ")[0])}${x.d.bairro ? " · " + esc(x.d.bairro) : ""} (${fmtMin(x.m)})`).join(" · ") + (l.length > 6 ? " …" : "");
  if (parados.length) al.push({ k: "parado" + parados.map(x => x.d.pedido).join(","), nivel: "forte",
    txt: `⏰ <b>${parados.length} pedido${parados.length > 1 ? "s" : ""} esperando há mais de 1 hora</b>: ${lista(parados)}. Chame um motoboy para bipar.`,
    bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-alaba="pend">Ver</button>` });
  if (quase.length) al.push({ k: "quase" + quase.map(x => x.d.pedido).join(","), nivel: "medio",
    txt: `⏳ <b>${quase.length} pedido${quase.length > 1 ? "s" : ""} esperando há mais de ${N.PARADO_ALERTA_MIN} min</b>: ${lista(quase)}.`,
    bt: `<button class="bt sec" style="padding:4px 8px;font-size:12px" data-alaba="pend">Ver</button>` });
  // 2a) horário do cliente (20/12): "até X" perto de vencer e ainda na loja; passou do horário com o motoboy; observação confusa
  const rotH = e => esc(e.rotulo.replace(/^⏰\s*/, ""));
  (LOJA.pend || []).forEach(d => { const e = estHor(d, agora); if (!e || (e.fase !== "urgente" && e.fase !== "atrasado")) return;
    al.push({ k: "hor" + d.pedido + e.fase, nivel: "forte", txt: `⏰ Pedido <b>${d.pedido}</b> (${esc((d.nome || "").split(" ")[0])}${d.bairro ? " · " + esc(d.bairro) : ""}) ${e.fase === "atrasado" ? "<b>passou do horário</b>" : "<b>vence logo</b>"}: cliente pediu <b>${rotH(e)}</b> e ainda está na loja.`,
      bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-albusca="${d.pedido}">Ver pedido</button>` }); });
  (LOJA.ents || []).filter(x => x.status === "rota").forEach(x => { const e = estHor(x, agora); if (!e || e.fase !== "atrasado") return;
    al.push({ k: "horr" + x.pedido, nivel: "medio", txt: `⏰ Pedido <b>${x.pedido}</b> com <b>${esc(x.motoboy || "")}</b> passou do horário que o cliente pediu (<b>${rotH(e)}</b>).`,
      bt: `<button class="bt sec" style="padding:4px 8px;font-size:12px" data-albusca="${x.pedido}">Ver pedido</button>` }); });
  (LOJA.pend || []).concat(LOJA.agendados || []).forEach(d => { const e = estHor(d, agora); if (!e || !e.duvida) return;
    al.push({ k: "hordv" + d.pedido, nivel: "medio", txt: `⏰❓ Pedido <b>${d.pedido}</b> (${esc((d.nome || "").split(" ")[0])}): a observação fala de horário, mas não ficou claro. Entendi <b>${rotH(e)}</b>. Confira.`,
      bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-hor="${d.pedido}">⏰ Conferir horário</button>` }); });
  // 2b) pedido do mesmo cliente de um que já saiu/foi entregue hoje (07–08/12: 14993 ficou o dia todo "aguardando" e tinha ido junto com o 14985)
  const donoHoje = {};
  (LOJA.ents || []).filter(e => e.status === "rota" || e.status === "entregue").forEach(e => N.chavesLocal(Object.assign({ fones: [] }, e)).filter(k => !k.startsWith("end:")).forEach(k => donoHoje[k] = donoHoje[k] || e));
  (LOJA.pend || []).forEach(d => {
    const e = N.chavesLocal(Object.assign({ fones: [] }, d)).filter(k => !k.startsWith("end:")).map(k => donoHoje[k]).find(Boolean);
    if (!e) return;
    al.push({ k: "junto" + d.pedido + "_" + e.pedido, nivel: "medio", txt: `👥 O pedido <b>${d.pedido}</b> (${esc(d.nome || "")}) é do mesmo cliente do <b>${e.pedido}</b>, que ${e.status === "rota" ? "saiu" : "foi entregue"} com <b>${esc(e.motoboy)}</b>. Foi junto?`,
      bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-alpassa="${d.pedido}" data-almb="${esc(e.motoboy)}">Foi junto com ${esc(e.motoboy)}</button>` });
  });
  // 3) entrega passada de um motoboy para outro na rua (fica 40 min no alerta; oferta sem bipe há 20+ min vira alerta forte)
  const tr = (LOJA.transf || []).map(t => Object.assign({}, t, { d: typeof t.dados === "string" ? JSON.parse(t.dados) : t.dados || {} }));
  tr.filter(t => t.tipo === "transferencia" && t.d.via === "rua" && agora - new Date(t.em) < 40 * 60000).forEach(t =>
    al.push({ k: "tr" + t.id, nivel: "medio", txt: `⇄ <b>${esc(t.d.de || "?")}</b> passou o pedido <b>${t.pedido}</b> para <b>${esc(t.d.para || t.motoboy)}</b> às ${hora(t.em)}${t.d.combinado ? "" : " (sem aviso de quem passou)"}`,
      bt: `<button class="bt sec" style="padding:4px 8px;font-size:12px" data-albusca="${t.pedido}">Ver pedido</button>` }));
  tr.filter(t => t.tipo === "transf_oferta" && agora - new Date(t.em) > 20 * 60000 && agora - new Date(t.em) < 3 * 3600e3
    && !tr.some(x => x.tipo === "transferencia" && x.pedido === t.pedido && new Date(x.em) > new Date(t.em))
    && LOJA.ents.some(e => e.pedido === Number(t.pedido) && e.motoboy === t.motoboy && e.status === "rota")).forEach(t =>
    al.push({ k: "of" + t.id, nivel: "forte", txt: `⇄ <b>${esc(t.motoboy)}</b> disse que passou o pedido <b>${t.pedido}</b> para <b>${esc(t.d.para)}</b> às ${hora(t.em)}, mas ${esc(t.d.para)} ainda não bipou. O pacote está com quem?`,
      bt: `<button class="bt sec" style="padding:4px 8px;font-size:12px" data-albusca="${t.pedido}">Ver pedido</button>` }));
  // 2e) app desatualizado (17/12: JOSENILDO ainda na 1.0.81 com a 1.0.85 em uso)
  const maisNova = MOTOBOYS.filter(m => !ehTeste(m)).map(m => m.versao_app).filter(Boolean).sort(cmpVersao).pop();
  if (maisNova) MOTOBOYS.filter(m => !ehTeste(m) && m.ativo !== false && (!m.versao_app || cmpVersao(m.versao_app, maisNova) < 0)).forEach(m =>
    al.push({ k: "ver" + m.nome + (m.versao_app || ""), nivel: "medio", txt: `📲 <b>${esc(m.nome)}</b> está com o app ${m.versao_app ? "<b>" + esc(m.versao_app) + "</b>" : "antigo"}; a mais nova em uso é a <b>${esc(maisNova)}</b>. Mande a APK nova para ele (Drive MIX ENTREGAS/APK) e peça para instalar por cima.` }));
  // 2f) cliente respondeu o aviso do WhatsApp (17/12)
  const naoLidas = (LOJA.respostas || []).filter(r => !respLida(r));
  if (naoLidas.length) al.push({ k: "resp" + naoLidas[0].id, nivel: "forte", txt: `💬 <b>${naoLidas.length} resposta${naoLidas.length > 1 ? "s" : ""} de cliente</b> no WhatsApp: ${esc(naoLidas[0].nome || naoLidas[0].fone || "")}${naoLidas[0].pedido ? " (pedido " + naoLidas[0].pedido + ")" : ""}: “${esc(String(naoLidas[0].texto || "").slice(0, 80))}”`,
    bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-alresp="1">Ver respostas</button>` });
  // 2d) última leva (16h30–18h): tudo que está esperando sai agora, para não entregar depois das 18h (12/12: 18 entregas depois das 18h)
  if (N.ultimaLeva()) {
    const esp = (LOJA.pendTodos || []).length;
    if (esp) al.push({ k: "ul" + esp, nivel: "medio", txt: `⏰ <b>Última leva</b>: a loja fecha às 18h e ainda há <b>${esp} pedido${esp > 1 ? "s" : ""}</b> esperando. Mande sair com o que tiver.`,
      bt: `<button class="bt sec" style="padding:4px 8px;font-size:12px" data-alaba="pend">Ver</button>` });
  }
  // 2e) pedidos antigos para conferir
  if ((LOJA.conferir || []).length) al.push({ k: "cf" + LOJA.conferir.length, nivel: "medio", txt: `🔎 <b>${LOJA.conferir.length} pedido${LOJA.conferir.length > 1 ? "s" : ""} antigo${LOJA.conferir.length > 1 ? "s" : ""} para conferir</b> (finalizado${LOJA.conferir.length > 1 ? "s" : ""} há mais de ${N.CONFERIR_HORAS} h e sem motoboy): já foi entregue, virou retirada ou manda na rota?`,
    bt: `<button class="bt sec" style="padding:4px 8px;font-size:12px" data-alaba="pend">Conferir</button>` });
  // 2e-2) pedido de dia anterior sem baixa que já saiu da lista Aguardando (ela só guarda 4 dias)
  atualizaFalta();
  const vistos = new Set((LOJA.conferir || []).concat(LOJA.pendTodos || [], LOJA.agendados || []).map(d => d.pedido)), esq = faltaAntigos().filter(i => !vistos.has(i.pedido));
  if (esq.length) al.push({ k: "esq" + esq.length, nivel: "medio", txt: `📦 <b>${esq.length} pedido${esq.length > 1 ? "s" : ""} sem baixa de dias anteriores</b> (${esq.slice(0, 5).map(i => i.pedido).join(", ")}): entregue ou retirado?`,
    bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-alfech="1">Resolver</button>` });
  // 2f) baixa longe do cliente
  const lg = LOJA.longe || [];
  if (lg.length) {
    const porMbL = [...new Set(lg.map(x => x.motoboy))].map(n => `${esc(n)} ${lg.filter(x => x.motoboy === n).length}`).join(" · ");
    // Pino aproximado (bairro/endereço achado na internet) longe é erro do mapa; pino confirmado (GPS de entrega/manual) longe é suspeito
    const conf = lg.filter(x => N.localConfirmado(x.fonte)), depois = lg.filter(x => x.motivo === "depois");
    al.push({ k: "lg" + lg.length, nivel: conf.length ? "forte" : "medio", txt: `📍 <b>${lg.length} baixa${lg.length > 1 ? "s" : ""} hoje a mais de 1 km do pino</b> (${porMbL}).`
      + ` ${lg.length - conf.length} com pino aproximado (o mapa aprende quando o motoboy diz "entreguei aqui")${conf.length ? `; <b style="color:#c62828">${conf.length} com local já confirmado: ${conf.map(x => x.pedido + " " + esc(x.motoboy)).join(", ")}</b>` : ""}${depois.length ? `; ${depois.length} baixa${depois.length > 1 ? "s" : ""} dada${depois.length > 1 ? "s" : ""} depois` : ""}.`,
      bt: `<button class="bt sec" style="padding:4px 8px;font-size:12px" data-alconf="1">Conferir endereços</button>` });
  }
  // 4) prestação em aberto depois das 18h
  const h = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Fortaleza" }));
  // a loja fecha às 18h: depois das 18h cobra só o que foi entregue até 17h30; o resto fica "amanhã cedo" (não é atraso)
  const somaFalta = l => l.reduce((a, e) => a + N.valorPrestar(e) - (e.acerto_em ? Number(e.acerto_valor || 0) : 0), 0);
  const porMb = (l, f) => [...new Set(l.map(e => e.motoboy))].map(n => { const x = l.filter(e => e.motoboy === n); return `${esc(n)} ${N.brl(somaFalta(x))} (${x.length})${f ? f(x) : ""}`; }).join(" · ");
  if (h >= 18) {
    const falta = LOJA.ents.filter(e => N.resumoPrestacao([e]).totalFalta > 0);
    const hoje = falta.filter(e => N.prazoPrestacao(e.finalizado_em) === "hoje"), amanha = falta.filter(e => N.prazoPrestacao(e.finalizado_em) === "amanha");
    if (hoje.length) al.push({ k: "prest" + h, nivel: "medio", txt: `💰 <b>Prestação de hoje em aberto</b> (entregues até 17h30): ${porMb(hoje)}${amanha.length ? ` <span class="mini">· ${amanha.length} entregue${amanha.length > 1 ? "s" : ""} depois das 17h30 fica${amanha.length > 1 ? "m" : ""} para amanhã cedo</span>` : ""}`,
      bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-alaba="prest">Ver</button>` });
  }
  // de dias anteriores: cobrar na abertura; mais de 1 dia útil em aberto = atrasado (alerta forte)
  const ant = (LOJA.prestAntigas || []).map(e => Object.assign({}, e, { pz: N.prazoPrestacao(e.finalizado_em) }));
  if (ant.length && diaLoja() === hojeLocal()) {
    const atr = ant.filter(e => e.pz === "atrasado");
    al.push({ k: "prant" + ant.length + "_" + atr.length, nivel: atr.length ? "forte" : "medio",
      txt: `💰 <b>Acertar agora</b> (entregues em dias anteriores): ${porMb(ant, x => { const a = x.filter(e => e.pz === "atrasado").length; return a ? ` <b style="color:#c62828">⚠️ ${a} atrasado${a > 1 ? "s" : ""} (+1 dia útil)</b>` : ""; })}`,
      bt: `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-alaba="prest">Ver</button>` });
  }
  // 4) fechamento do dia: abre sozinho uma vez às 18h30
  const hm = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
  if (hm >= "18:30" && localStorage.getItem("ent_fech_auto") !== hojeLocal() && $("janela").classList.contains("oculto")) { localStorage.setItem("ent_fech_auto", hojeLocal()); fechamentoDia(); }
  box.innerHTML = al.map(a => `<div class="alerta ${a.nivel}"><span>${a.txt}</span>${a.bt || ""}</div>`).join("");
  al.forEach(a => { if (!ALERTA_SOM[a.k]) { ALERTA_SOM[a.k] = agora; bip(); } else if (a.nivel === "forte" && agora - ALERTA_SOM[a.k] > 10 * 60000) { ALERTA_SOM[a.k] = agora; bip(); } });
  box.querySelectorAll("[data-alaba]").forEach(b => b.onclick = () => abaLoja(b.dataset.alaba));
  box.querySelectorAll("[data-albusca]").forEach(b => b.onclick = () => buscaPedido(b.dataset.albusca));
  box.querySelectorAll("[data-alfech]").forEach(b => b.onclick = fechamentoDia);
  box.querySelectorAll("[data-alresp]").forEach(b => b.onclick = () => verRespostas());
  box.querySelectorAll("[data-alconf]").forEach(b => b.onclick = () => conferenciaEnderecos());
  box.querySelectorAll("[data-alpassa]").forEach(b => b.onclick = async () => {
    if (!await pergunta("Passar pedido", `Registrar o pedido ${b.dataset.alpassa} com ${b.dataset.almb}?`, "Registrar")) return;
    await lojaAtribui(Number(b.dataset.alpassa), b.dataset.almb);
  });
}
// Fechamento do dia (abre sozinho às 18h30 e pelo botão do resumo): por entregador, entregas, tempo, prestação e km.
function kmDoDia(nome) {
  const t = (LOJA.trilha || []).filter(p => p.motoboy === nome).map(p => ({ lat: Number(p.lat), lng: Number(p.lng), em: +new Date(p.em) }));
  let m = 0; for (let k = 1; k < t.length; k++) { const d = N.distM(t[k - 1], t[k]), s = (t[k].em - t[k - 1].em) / 1000; if (d < 3000 && (!s || d / s < 40)) m += d; }
  return Math.round(m / 100) / 10;
}
// ---- Fechamento do dia: o que falta resolver (24/12, proposta aceita pelo Wellington) ----
// Lê o VR direto, desde o início do app: v_pedidos só guarda 4 dias e o pedido sem bipe sumia do painel (16111, de 17/12).
const FALTA = { em: 0, baixa: [], prestar: [], rota: [] };
const PED_COLS = `p.id as pedido, p.datahoraemissao as emissao, p.situacao, p.id_cliente, p.cliente, p.fantasia, p.telefone, p.endereco, p.numero, p.complemento, p.bairro,
  p.municipio, p.cep, p.observacao, p.vendedor, (select sum(i.valortotal) from vr.ped_atac_item i where i.id_venda = p.id) as total,
  (select sum(i.valortotal) from vr.ped_atac_item i where i.id_venda = p.id and i.descricao ilike 'FRETE%') as frete`;
const ultimoOn = tipo => `(select (ev.dados->>'on')::boolean from entregas.evento ev where ev.tipo = '${tipo}' and ev.pedido = p.id order by ev.em desc limit 1) is true`;
const FRETE_INF = ped => `(select (ev.dados->>'frete')::numeric from entregas.evento ev where ev.tipo = 'frete_informado' and ev.pedido = ${ped} order by ev.em desc limit 1) as frete_extra`;
async function carregaFalta() {
  const [ped, ent] = await Promise.all([
    sql(`select ${PED_COLS}, ep.endereco as endereco_entrega, ep.bairro as bairro_entrega, ${FRETE_INF("p.id")},
        (select ev.dados from entregas.evento ev where ev.tipo = 'horario' and ev.pedido = p.id order by ev.id desc limit 1) as horario_loja
      from vr.ped_atac p left join entregas.endereco_pedido ep on ep.pedido = p.id
      where p.datahoraemissao >= $1::date and p.situacao = 'FINALIZADO'
        and not exists (select 1 from entregas.entrega e where e.pedido = p.id and e.status <> 'cancelada')
        and (p.observacao ~* 'ENTREGA|ENTERGA' or exists (select 1 from vr.ped_atac_item i where i.id_venda = p.id and i.descricao ilike 'FRETE%') or ${ultimoOn("virou_entrega")})
        and not coalesce(${ultimoOn("virou_retirada")}, false)
      order by p.datahoraemissao`, [INICIO_APP]),
    sql(`select e.*, ${PED_COLS.replace("p.id as pedido, ", "")}, ${FRETE_INF("e.pedido")}
      from entregas.entrega e left join vr.ped_atac p on p.id = e.pedido
      where e.status in ('rota','entregue','nao_entregue') and e.acerto_em is null and e.bipado_em >= $1::date
        and (e.status <> 'entregue' or coalesce(e.forma_pag, e.pag_previsto) in ('dinheiro','cartao','boleto'))
      order by coalesce(e.finalizado_em, e.bipado_em)`, [INICIO_APP])
  ]);
  FALTA.baixa = ped.map(r => Object.assign(montaItem(Object.assign({}, r, { status: "entregue" })), { emissao: r.emissao, linha: r }))
    .filter(i => { const h = estHor(i); return !i.retirada && !(h && h.fase === "agendado"); });
  FALTA.prestar = ent.map(r => montaItem(r)).filter(e => N.precisaPrestar(e));
  FALTA.rota = ent.filter(r => r.status === "rota").map(r => montaItem(r));
  FALTA.em = Date.now();
}
// A cada 10 min, para o alerta do painel; quem abre o fechamento lê na hora.
function atualizaFalta() {
  if (Date.now() - FALTA.em < 10 * 60000) return;
  FALTA.em = Date.now();
  carregaFalta().catch(e => log("falta", e.message));
}
const diaEmissao = i => String(i.emissao || "").slice(0, 10);
const faltaAntigos = () => FALTA.baixa.filter(i => diaEmissao(i) < hojeLocal());
const ddmm = d => String(d || "").slice(8, 10) + "/" + String(d || "").slice(5, 7);
// Sugestão que dá para confirmar num toque: endereço confirmado, passou a até 100 m e ficou 1 min ou mais por ali.
function sugereBaixa(i, g) {
  const p = (g || [])[0];
  return p && p.dist <= 100 && p.parado >= 60 && N.localConfirmado(i.fonteLocal) && N.formaDe(i) ? p : null;
}
async function desenhaFalta(box) {
  const reabre = () => fechamentoDia();
  try { await carregaFalta(); } catch (e) { box.innerHTML = `<div class="alerta forte"><span>Não deu para conferir o que falta: ${esc(e.message)}</span></div>`; return; }
  let gps = {};
  try { await carregaLocais(FALTA.baixa); gps = await gpsPertoDe(FALTA.baixa); } catch (e) { log("falta gps", e.message); } // sem GPS a loja escolhe na mão
  if (!box.isConnected) return; // fechou a janela enquanto carregava
  const hoje = hojeLocal(), rota = FALTA.rota;
  const linhas = FALTA.baixa.map(i => ({ i, s: sugereBaixa(i, gps[i.pedido]), g: gps[i.pedido] || [], antigo: diaEmissao(i) < hoje }));
  const resolver = linhas.filter(x => x.antigo || x.s), espera = linhas.filter(x => !x.antigo && !x.s);
  const prazo = e => N.prazoPrestacao(e.finalizado_em || e.bipado_em), agora = FALTA.prestar.filter(e => prazo(e) !== "amanha"), amanha = FALTA.prestar.filter(e => prazo(e) === "amanha");
  const m = d => d >= 1000 ? (d / 1000).toFixed(1).replace(".", ",") + " km" : d + " m";
  const quando = em => (paraCampoHora(em).slice(0, 10) === hoje ? "" : ddmm(paraCampoHora(em)) + " às ") + hora(em);
  const ped = n => `<b data-fcped="${n}" style="cursor:pointer;color:#305186;text-decoration:underline dotted">${n}</b>`;
  const lin = x => `<div class="mbcard" style="margin:6px 0;padding:8px;border-left:4px solid ${x.antigo ? "#c62828" : "#ffb300"}">
      ${ped(x.i.pedido)} · <b>${esc(x.i.nome || "")}</b> · ${ddmm(x.i.emissao)} · ${esc(N.PAG_ROTULO[N.formaDe(x.i)] || "pagamento não informado")} ${N.brl(x.i.total)}
      <div class="mini">${esc(x.i.endereco || x.i.referencia || "sem endereço")}${x.i.bairro ? " · " + esc(x.i.bairro) : ""}</div>
      <div class="mini">${x.g.length && x.g[0].dist <= GPS_PERTO_M ? `📍 <b>${esc(x.g[0].motoboy)}</b> passou a ${m(x.g[0].dist)}, ${quando(x.g[0].em)}${x.g[0].parado >= 60 ? `, e ficou ${Math.round(x.g[0].parado / 60)} min` : ""}${N.localConfirmado(x.i.fonteLocal) ? "" : " (local aproximado)"}` : "📍 Ninguém com GPS passou perto deste endereço"}</div>
      <div style="margin-top:4px">${x.s ? `<button class="bt pri" style="padding:6px 10px;font-size:13px;margin:2px;background:#0E7C3A" data-fcsim="${x.i.pedido}">✔ ${esc(x.s.motoboy)} entregou ${quando(x.s.em)}</button>` : ""}<button class="bt sec" style="padding:6px 10px;font-size:13px;margin:2px;color:#0E7C3A;border-color:#0E7C3A" data-fcja="${x.i.pedido}">✔ ${x.s ? "Foi outro / mudar a hora" : "Já foi entregue"}</button><button class="bt sec" style="padding:6px 10px;font-size:13px;margin:2px" data-fcret="${x.i.pedido}">🏬 Retirada</button></div></div>`;
  const linEnt = e => `<tr data-fcent="${e.pedido}" style="cursor:pointer"><td><b>${e.pedido}</b></td><td>${esc(e.motoboy)}<div class="mini">${esc(e.nome || "")}</div></td>
      <td>${e.status === "rota" ? "Saiu " + quando(e.bipado_em) : e.status === "nao_entregue" ? "Devolver a mercadoria" : esc(N.PAG_ROTULO[N.formaDe(e)] || "") + " " + N.brl(N.valorPrestar(e))}</td></tr>`;
  const bloco = (cor, tit, html, fechado) => `<details class="mbcard" style="border-left:4px solid ${cor};margin:8px 0"${fechado ? "" : " open"}><summary style="cursor:pointer"><b>${tit}</b></summary>${html}</details>`;
  const n = resolver.length + rota.length + agora.length;
  box.innerHTML = (n ? `<p style="font-size:16px;font-weight:700;color:#c62828;margin:6px 0">⚠️ Falta resolver ${n} ${n === 1 ? "item" : "itens"}</p>`
      : `<p style="font-size:16px;font-weight:700;color:#0E7C3A;margin:6px 0">✅ Dia fechado: nada para resolver</p>`) +
    (resolver.length ? bloco("#c62828", `📦 Sem baixa (${resolver.length})`, resolver.map(lin).join("")) : "") +
    (rota.length ? bloco("#ffb300", `🛵 Ainda em rota (${rota.length})`, `<table class="tab">${rota.map(linEnt).join("")}</table>`) : "") +
    (agora.length ? bloco("#c62828", `💰 Falta prestar contas (${agora.length})`, `<table class="tab">${agora.map(linEnt).join("")}</table>`) : "") +
    (amanha.length ? bloco("#305186", `🌙 Acertar amanhã cedo (${amanha.length})`, `<table class="tab">${amanha.map(linEnt).join("")}</table>`, true) : "") +
    (espera.length ? bloco("#305186", `⏳ Pedidos de hoje esperando sair (${espera.length})`, espera.map(lin).join(""), true) : "");
  const acha = k => linhas.find(x => x.i.pedido === Number(k)), liga = (a, f) => box.querySelectorAll(`[data-${a}]`).forEach(b => b.onclick = () => f(b.dataset[a], b));
  liga("fcped", k => { fechaJanela(); buscaPedido(k); });
  liga("fcja", k => jaEntregues([Number(k)], [acha(k).i.linha], reabre));
  liga("fcret", async k => { await virouRetirada(Number(k), acha(k).i.nome || ""); reabre(); });
  liga("fcent", k => { const e = rota.concat(FALTA.prestar).find(x => x.pedido === Number(k)); fechaJanela(); dialogPrestar(e); });
  liga("fcsim", async (k, b) => {
    const { i, s } = acha(k); b.disabled = true; b.textContent = "Gravando…";
    if (N.formaDe(i) === "dinheiro" && Number(i.troco_levado)) i.troco = Number(i.troco_levado); // o cliente recebeu esse troco
    try {
      const ok = await gravaBaixa(i, s.motoboy, new Date(s.em), false, s.dist);
      toast(ok ? `✔ Pedido ${k} finalizado: ${s.motoboy}. Para desfazer, toque no número dele na busca.` : `Pedido ${k} já estava com um motoboy.`, 5000);
      atualizaLoja(); if (box.isConnected) desenhaFalta(box);
    } catch (e) { b.disabled = false; b.textContent = "Tentar de novo"; toast("Erro: " + e.message, 4000); }
  });
}
function fechamentoDia() {
  const nomes = [...new Set(MOTOBOYS.filter(m => !ehTeste(m)).map(m => m.nome).concat(LOJA.ents.map(e => e.motoboy)))].filter(n => LOJA.ents.some(e => e.motoboy === n));
  const lin = nomes.map(n => { const es = LOJA.ents.filter(e => e.motoboy === n), r = N.resumoPrestacao(es);
    const t = es.filter(e => e.status === "entregue" && e.finalizado_em && e.bipado_em).map(e => (new Date(e.finalizado_em) - new Date(e.bipado_em)) / 60000).filter(v => v >= 0 && v < 600);
    const f = k => r.formas[k] || { valor: 0, recValor: 0, faltaValor: 0 };
    return { n, ent: es.filter(e => e.status === "entregue").length, prob: es.filter(e => e.status === "nao_entregue").length, rua: es.filter(e => e.status === "rota").length,
      tm: t.length ? Math.round(t.reduce((a, b) => a + b, 0) / t.length) : null,
      ...(() => { const tl = es.filter(e => e.status === "entregue" && e.finalizado_em).map(temposDe).filter(x => x.loja != null && x.loja <= 600 && x.rua <= 600);
        const md = l => l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null; return { tl: md(tl.map(x => x.loja)), tr: md(tl.map(x => x.rua)) }; })(), din: f("dinheiro"), car: f("cartao"), bol: f("boleto"), pix: f("pix"), falta: r.totalFalta, km: kmDoDia(n) }; });
  const tot = k => lin.reduce((a, x) => a + (typeof x[k] === "number" ? x[k] : 0), 0);
  const txt = `*Fechamento ${new Date().toLocaleDateString("pt-BR")}*\n` + lin.map(x => `${x.n}: ${x.ent} entregue(s)${x.prob ? ", " + x.prob + " problema(s)" : ""}${x.rua ? ", " + x.rua + " na rua" : ""} · tempo médio ${x.tm != null ? x.tm + " min" : "—"}${x.tl != null ? ` (loja ${x.tl} + rua ${x.tr})` : ""} · ${x.km} km\n  Dinheiro ${N.brl(x.din.valor)} · Cartão ${N.brl(x.car.valor)} · Boleto ${N.brl(x.bol.valor)} · PIX ${N.brl(x.pix.valor)}\n  ${x.falta ? "FALTA PRESTAR " + N.brl(x.falta) : "prestação ok"}`).join("\n") + `\nTotal: ${tot("ent")} entregas · falta prestar ${N.brl(tot("falta"))}`;
  janela(`<h2>📋 Fechamento do dia</h2>
    <div id="fcFalta"><p class="mini">Conferindo o que falta resolver…</p></div>
    <div style="overflow:auto"><table class="tab"><tr><th>Entregador</th><th>Entregas</th><th>Prob.</th><th>Na rua</th><th>Tempo médio</th><th>Parado na loja</th><th>Na rua</th><th>Km (GPS)</th><th>Dinheiro</th><th>Cartão</th><th>Boleto</th><th>PIX</th><th>Falta prestar</th></tr>
    ${lin.map(x => `<tr><td><b>${esc(x.n)}</b></td><td>${x.ent}</td><td>${x.prob}</td><td>${x.rua}</td><td>${x.tm != null ? x.tm + " min" : "—"}</td><td>${x.tl != null ? x.tl + " min" : "—"}</td><td>${x.tr != null ? x.tr + " min" : "—"}</td><td>${x.km}</td><td>${N.brl(x.din.valor)}</td><td>${N.brl(x.car.valor)}</td><td>${N.brl(x.bol.valor)}</td><td>${N.brl(x.pix.valor)}</td>
      <td>${x.falta ? `<b style="color:#c62828">${N.brl(x.falta)}</b>` : "✔"}</td></tr>`).join("")}
    <tr><td><b>Total</b></td><td><b>${tot("ent")}</b></td><td>${tot("prob")}</td><td>${tot("rua")}</td><td></td><td></td><td></td><td>${Math.round(tot("km") * 10) / 10}</td><td colspan="4"></td><td>${tot("falta") ? `<b style="color:#c62828">${N.brl(tot("falta"))}</b>` : "✔"}</td></tr></table></div>
    <div class="linha-bt"><button class="bt sec" id="fcCopia">📋 Copiar para o WhatsApp</button><button class="bt pri" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    desenhaFalta(c.querySelector("#fcFalta"));
    c.querySelector("#fcCopia").onclick = async () => { try { await navigator.clipboard.writeText(txt); toast("Copiado. Cole no WhatsApp."); } catch (e) { toast("Não deu para copiar aqui."); } };
  });
}
// Painel do dia (Wellington 07/12): entregas por hora e tempo de cada entrega, com detalhe ao passar o mouse/tocar.
// Tempo = do bipe (saiu com o motoboy) até a entrega confirmada no app.
// Tempo parado na loja (bipe → saiu dos 300 m da loja, pelo GPS) e tempo na rua (saída → entrega)
function temposDe(e) {
  const tr = (LOJA.trilhaPor || {})[e.motoboy] || [];
  return N.temposEntrega(e, tr);
}
function indexaTrilha() {
  const m = {}; (LOJA.trilha || []).forEach(p => (m[p.motoboy] = m[p.motoboy] || []).push(p));
  Object.values(m).forEach(l => l.sort((a, b) => new Date(a.em) - new Date(b.em)));
  LOJA.trilhaPor = m;
}
function desenhaPainelDia() {
  const box = $("painelDia"); if (!box) return;
  const mbs = MOTOBOYS.filter(m => !ehTeste(m)), cor = n => (MOTOBOYS.find(m => m.nome === n) || {}).cor || "#8a93a6";
  const ok = (LOJA.ents || []).filter(e => e.status === "entregue" && e.finalizado_em);
  const hr = t => Number(new Date(t).toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/Fortaleza" })) % 24;
  const hm = t => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
  const min = e => e.bipado_em && +new Date(e.finalizado_em) > +new Date(e.bipado_em) ? Math.max(0, Math.round((new Date(e.finalizado_em) - new Date(e.bipado_em)) / 60000)) : null;
  const tempos = ok.map(min).filter(v => v != null && v <= 600);
  const media = l => l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null;
  const naRua = (LOJA.ents || []).filter(e => e.status === "rota").length;
  if (!ok.length && !naRua) { box.innerHTML = ""; return; }
  const TP = new Map(ok.map(e => [e, temposDe(e)]));
  const mLoja = media(ok.map(e => TP.get(e).loja).filter(v => v != null && v <= 600)), mRua = media(ok.map(e => TP.get(e).rua).filter(v => v != null && v <= 600));
  const W = 560, esc2 = esc;
  // 1) entregas por hora, empilhadas por entregador (ordem fixa = ordem do cadastro)
  const horas = ok.map(e => hr(e.finalizado_em)), h0 = Math.min(...horas, 8), h1 = Math.max(...horas, 17);
  const porHora = {}; ok.forEach(e => { const h = hr(e.finalizado_em); (porHora[h] = porHora[h] || {})[e.motoboy] = ((porHora[h] || {})[e.motoboy] || 0) + 1; });
  const maxH = Math.max(1, ...Object.values(porHora).map(o => Object.values(o).reduce((a, b) => a + b, 0)));
  const H1 = 178, top = 18, base = H1 - 22, esq = 26, n = h1 - h0 + 1, larg = (W - esq - 6) / n, bw = Math.max(6, larg - 8);
  const y1 = v => base - (base - top) * v / maxH;
  const nomes = mbs.map(m => m.nome).concat([...new Set(ok.map(e => e.motoboy))].filter(x => !mbs.some(m => m.nome === x)));
  let g1 = "";
  const passo = maxH > 8 ? Math.ceil(maxH / 4) : maxH > 4 ? 2 : 1;
  for (let v = 0; v <= maxH; v += passo) g1 += `<line class="grade" x1="${esq}" x2="${W}" y1="${y1(v)}" y2="${y1(v)}"/><text class="eixo" x="${esq - 4}" y="${y1(v) + 4}" text-anchor="end">${v}</text>`;
  for (let h = h0; h <= h1; h++) {
    const x = esq + (h - h0) * larg + (larg - bw) / 2, o = porHora[h] || {}; let acc = 0;
    const tot = Object.values(o).reduce((a, b) => a + b, 0);
    const tip = `${h}h às ${h + 1}h: ${tot} entrega${tot === 1 ? "" : "s"}` + nomes.filter(k => o[k]).map(k => `\n${k}: ${o[k]}`).join("");
    nomes.filter(k => o[k]).forEach((k, i, arr) => {
      const yA = y1(acc + o[k]), yB = y1(acc), alto = Math.max(1, yB - yA - (acc ? 2 : 0)); acc += o[k];
      const r = i === arr.length - 1 ? 4 : 0;
      g1 += `<path data-tip="${esc2(tip)}" fill="${esc2(cor(k))}" d="M${x},${yA + alto}V${yA + r}${r ? `q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}` : `h${bw}`}V${yA + alto}Z"/>`;
    });
    if (tot) g1 += `<text class="eixo" x="${x + bw / 2}" y="${y1(tot) - 4}" text-anchor="middle" style="fill:#1A3263;font-weight:600">${tot}</text>`;
    g1 += `<rect data-tip="${esc2(tip)}" x="${esq + (h - h0) * larg}" y="${top}" width="${larg}" height="${base - top}" fill="transparent"/>`;
    g1 += `<text class="eixo" x="${x + bw / 2}" y="${H1 - 6}" text-anchor="middle">${h}h</text>`;
  }
  // 2) tempo de cada entrega (min): um ponto por entrega; tocar abre o pedido
  const H2 = 190, b2 = H2 - 22, maxT = Math.min(240, Math.max(30, ...tempos)) , t0 = new Date(ok.length ? Math.min(...ok.map(e => +new Date(e.finalizado_em))) : Date.now()), t1 = new Date(ok.length ? Math.max(...ok.map(e => +new Date(e.finalizado_em))) : Date.now());
  const xa = +t0 - 15 * 60000, xb = Math.max(+t1, +t0 + 3600000) + 15 * 60000;
  const x2 = t => esq + 4 + (W - esq - 14) * (t - xa) / (xb - xa), y2 = v => b2 - (b2 - top) * Math.min(v, maxT) / maxT;
  let g2 = "";
  const pT = maxT > 120 ? 60 : 30;
  for (let v = 0; v <= maxT; v += pT) g2 += `<line class="grade" x1="${esq}" x2="${W}" y1="${y2(v)}" y2="${y2(v)}"/><text class="eixo" x="${esq - 4}" y="${y2(v) + 4}" text-anchor="end">${v}</text>`;
  for (let h = new Date(xa).getTime() - (xa % 3600000) + 3600000; h < xb; h += 3600000) g2 += `<text class="eixo" x="${x2(h)}" y="${H2 - 6}" text-anchor="middle">${hr(h)}h</text>`;
  const md = media(tempos);
  if (md != null) g2 += `<line x1="${esq}" x2="${W}" y1="${y2(md)}" y2="${y2(md)}" stroke="#ED2788" stroke-width="1.5" stroke-dasharray="5 4"/><text class="eixo" x="${W - 4}" y="${y2(md) - 4}" text-anchor="end" style="fill:#1A3263">média ${md} min</text>`;
  ok.forEach(e => { const m = min(e); if (m == null) return;
    const tp = TP.get(e);
    const tip = `Pedido ${e.pedido} · ${e.nome || ""}\n${e.motoboy} · bipou ${e.bipado_em ? hm(e.bipado_em) : "?"}${tp.saida ? " · saiu da loja " + hm(tp.saida) : ""} · entregue ${hm(e.finalizado_em)}\n${tp.loja != null ? `parado na loja ${tp.loja} min · na rua ${tp.rua} min\n` : ""}${m} min${m > maxT ? " (fora da escala)" : ""}${e.bairro ? " · " + e.bairro : ""}`;
    g2 += `<circle data-tip="${esc2(tip)}" data-pd="${e.pedido}" cx="${x2(+new Date(e.finalizado_em))}" cy="${y2(m)}" r="5" fill="${esc2(cor(e.motoboy))}" stroke="#fff" stroke-width="2"/>`; });
  // tabela/legenda por entregador (identidade nunca só pela cor)
  const linhas = nomes.map(k => { const l = ok.filter(e => e.motoboy === k), t = l.map(min).filter(v => v != null && v <= 600).sort((a, b) => a - b);
    const tl = l.map(e => TP.get(e)).filter(x => x.loja != null && x.loja <= 600 && x.rua <= 600);
    return { k, n: l.length, mLoja: media(tl.map(x => x.loja)), mRua: media(tl.map(x => x.rua)), med: media(t), mediana: t.length ? t[Math.floor(t.length / 2)] : null, rua: (LOJA.ents || []).filter(e => e.motoboy === k && e.status === "rota").length }; }).filter(r => r.n || r.rua);
  box.innerHTML = `<h4>📊 Resumo do dia <button class="bt sec" id="btFech" style="float:right;padding:3px 8px;font-size:12px">📋 Fechamento do dia</button></h4>
    <div class="pd-tiles"><div class="pd-tile"><b>${ok.length}</b><span>entregas feitas</span></div>
      <div class="pd-tile"><b>${md != null ? md + " min" : "—"}</b><span>tempo médio (saiu → entregue)</span></div>
      <div class="pd-tile"><b>${mLoja != null ? mLoja + " min" : "—"}</b><span>parado na loja (bipe → saída)</span></div>
      <div class="pd-tile"><b>${mRua != null ? mRua + " min" : "—"}</b><span>na rua (saída → entregue)</span></div>
      <div class="pd-tile"><b>${naRua}</b><span>na rua agora</span></div></div>
    ${linhas.some(r => r.mLoja != null) ? `<h4>Onde está o tempo <span class="mini">· média por entrega, pelo GPS</span></h4><div class="pd-graf" style="padding:8px 10px">${(() => { const mx = Math.max(1, ...linhas.map(r => (r.mLoja || 0) + (r.mRua || 0)));
      return linhas.filter(r => r.mLoja != null).map(r => `<div data-tip="${esc2(`${r.k}\nparado na loja: ${r.mLoja} min (do bipe até sair)\nna rua: ${r.mRua} min (da saída até entregar)`)}" style="display:grid;grid-template-columns:90px 1fr 120px;gap:8px;align-items:center;margin:4px 0">
        <b style="font-size:13px;color:#1A3263">${esc2(r.k)}</b>
        <div style="display:flex;gap:2px;height:16px"><div style="width:${100 * r.mLoja / mx}%;background:#8a93a6;border-radius:4px 0 0 4px"></div><div style="width:${100 * r.mRua / mx}%;background:${esc2(cor(r.k))};border-radius:0 4px 4px 0"></div></div>
        <span style="font-size:12px">loja <b>${r.mLoja}</b> · rua <b>${r.mRua}</b> min</span></div>`).join(""); })()}
      <div class="mini"><span class="bolinha" style="background:#8a93a6"></span>parado na loja depois do bipe · <span class="bolinha" style="background:#305186"></span>na rua (cor do entregador)</div></div>` : ""}
    <h4>Por entregador</h4><div class="pd-graf" style="padding:8px 10px">${linhas.map(r => { const mx = Math.max(1, ...linhas.map(x => x.n));
      return `<div data-tip="${esc2(`${r.k}\n${r.n} entrega${r.n === 1 ? "" : "s"} feita${r.n === 1 ? "" : "s"} · ${r.rua} na rua\ntempo médio ${r.med != null ? r.med + " min" : "—"} · mediana ${r.mediana != null ? r.mediana + " min" : "—"}`)}" data-pmb="${esc2(r.k)}" style="display:grid;grid-template-columns:110px 1fr 120px;align-items:center;gap:8px;margin:5px 0">
        <b style="font-size:13px;color:#1A3263">${esc2(r.k)}</b>
        <div style="background:#eef1f6;border-radius:4px;height:16px"><div style="width:${Math.round(100 * r.n / mx)}%;min-width:${r.n ? 4 : 0}px;height:16px;border-radius:4px;background:${esc2(cor(r.k))}"></div></div>
        <span style="font-size:13px"><b>${r.n}</b> · ${r.med != null ? r.med + " min" : "—"}</span></div>`; }).join("")}</div>
    <div class="mini" style="margin-top:6px">${linhas.map(r => `<span style="margin-right:10px;white-space:nowrap"><span class="bolinha" style="background:${esc2(cor(r.k))}"></span>${esc2(r.k)}</span>`).join("")}</div>
    <h4>Entregas por hora</h4><div class="pd-graf"><svg viewBox="0 0 ${W} ${H1}" role="img" aria-label="Entregas por hora">${g1}</svg></div>
    <h4>Tempo de cada entrega (minutos) <span class="mini">· toque no ponto para abrir o pedido</span></h4><div class="pd-graf"><svg viewBox="0 0 ${W} ${H2}" role="img" aria-label="Tempo de cada entrega">${g2}</svg></div>
    <table class="pd-leg"><tr><th>Entregador</th><th>Entregas</th><th>Na rua agora</th><th>Parado na loja</th><th>Na rua (média)</th><th>Tempo médio total</th><th>Mediana</th></tr>
    ${linhas.map(r => `<tr><td><span class="bolinha" style="background:${esc2(cor(r.k))}"></span>${esc2(r.k)}</td><td>${r.n}</td><td>${r.rua}</td><td>${r.mLoja != null ? r.mLoja + " min" : "—"}</td><td>${r.mRua != null ? r.mRua + " min" : "—"}</td><td>${r.med != null ? r.med + " min" : "—"}</td><td>${r.mediana != null ? r.mediana + " min" : "—"}</td></tr>`).join("")}</table>`;
  const bf = box.querySelector("#btFech"); if (bf) bf.onclick = fechamentoDia;
  let tipEl = document.querySelector(".pd-tip"); if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "pd-tip oculto"; document.body.appendChild(tipEl); }
  tipEl.classList.add("oculto");
  box.querySelectorAll("[data-tip]").forEach(el => {
    el.onmousemove = ev => { tipEl.textContent = el.dataset.tip; tipEl.classList.remove("oculto"); tipEl.style.left = Math.min(ev.clientX + 12, innerWidth - 270) + "px"; tipEl.style.top = (ev.clientY + 12) + "px"; };
    el.onmouseleave = () => tipEl.classList.add("oculto");
    el.onclick = ev => { if (el.dataset.pmb) { tipEl.classList.add("oculto"); return detalhePrestacao(el.dataset.pmb); } if (el.dataset.pd) { tipEl.classList.add("oculto"); return buscaPedido(el.dataset.pd); } el.onmousemove(ev); };
  });
}
// Wellington 07/12: tocar no entregador na Prestação abre todos os pedidos do dia (cliente, forma, valor e situação).
function detalhePrestacao(nome) {
  const es = LOJA.ents.filter(e => e.motoboy === nome).sort((a, b) => new Date(a.bipado_em) - new Date(b.bipado_em));
  const r = N.resumoPrestacao(es), hora = t => t ? new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" }) : "";
  const sit = e => {
    if (e.status === "rota") return '<span class="mini">🛵 na rua</span>';
    if (e.status === "nao_entregue") return `<b style="color:#c62828">✖ não entregue</b>${e.acerto_em ? ' <span class="mini">· devolvido ' + hora(e.acerto_em) + "</span>" : ' <span class="mini">· devolver</span>'}`;
    if (!N.precisaPrestar(e)) return '<span style="color:#0E7C3A">PIX · já pago</span>';
    const v = N.valorPrestar(e), pago = e.acerto_em ? (e.acerto_valor != null && e.acerto_valor !== "" ? Number(e.acerto_valor) : v) : 0;
    if (e.acerto_em && v - pago <= 0.009) return `<b style="color:#0E7C3A">✅ recebido ${N.brl(pago)}</b> <span class="mini">${hora(e.acerto_em)}</span>`;
    return `<b style="color:#c62828">falta ${N.brl(v - pago)}</b>`;
  };
  const valor = e => N.precisaPrestar(e) ? N.valorPrestar(e) : Number(e.valor_recebido || e.total || e.valor_pedido || 0);
  const formas = Object.entries(r.formas).filter(([, x]) => x.qtd);
  janela(`<h2>💰 Prestação · ${esc(nome)}</h2>
    <p class="mini">${es.length} pedido(s) hoje · ${r.totalFalta ? `<b style="color:#c62828">falta ${N.brl(r.totalFalta)}</b>` : r.totalPrestar ? '<b style="color:#0E7C3A">✅ tudo acertado</b>' : "nada a prestar"}${r.totalPrestar ? " · recebido " + N.brl(r.totalRecebido) + " de " + N.brl(r.totalPrestar) : ""}</p>
    ${formas.length ? `<table class="tab"><tr><th>Forma</th><th>Qtd</th><th>Valor</th><th>Recebido</th><th>Falta</th></tr>${formas.map(([f, x]) => `<tr><td>${esc(f === "devolver" ? "Não entregue (devolver)" : N.PAG_ROTULO[f] || f)}</td><td>${x.qtd}</td><td>${N.brl(x.valor)}</td><td>${f === "pix" ? "já pago" : N.brl(x.recValor)}</td><td>${x.faltaValor ? `<b style="color:#c62828">${N.brl(x.faltaValor)}</b>` : "✔"}</td></tr>`).join("")}</table>` : ""}
    <div style="max-height:52vh;overflow:auto;margin-top:8px"><table class="tab"><tr><th>Pedido</th><th>Cliente</th><th>Forma</th><th>Valor</th><th>Situação</th><th></th></tr>
    ${es.map(e => { const deve = e.status !== "rota" && N.precisaPrestar(e) && !(e.acerto_em && N.valorPrestar(e) - (e.acerto_valor != null && e.acerto_valor !== "" ? Number(e.acerto_valor) : N.valorPrestar(e)) <= 0.009);
      return `<tr><td>${e.pedido}</td><td>${esc(e.nome || e.cliente || "")}${e.bairro ? `<br><span class="mini">${esc(e.bairro)}</span>` : ""}</td><td>${esc(N.PAG_ROTULO[N.formaDe(e)] || N.formaDe(e) || "")}${e.trocoLevar || e.troco_levado ? `<br><span class="mini">levou troco p/ ${N.brl(Number(e.troco_levado || e.trocoLevar))}</span>` : ""}</td>
        <td>${N.brl(valor(e))}</td><td>${sit(e)}</td><td>${deve ? `<button class="bt pri" style="padding:3px 8px;font-size:12px" data-dprest="${e.pedido}">Receber</button>` : ""}</td></tr>`; }).join("")}</table></div>
    <div class="linha-bt"><button class="bt pri" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelectorAll("[data-dprest]").forEach(b => b.onclick = () => { fechaJanela(); prestarLido(b.dataset.dprest); });
  });
}
$("lojaBusca").onsubmit = ev => { ev.preventDefault(); const q = $("lojaBuscaTxt").value.trim(); if (q) buscaPedido(q); };
function statusPedido(x) {
  if (x.e && x.e.status === "entregue") {
    if (N.precisaPrestar(x.e) && !x.e.acerto_em) return ["Entregue · falta prestar", "#e67e00"];
    return ["Entregue" + (x.e.acerto_em && N.precisaPrestar(x.e) ? " · prestado" : ""), "#0E7C3A"];
  }
  if (x.e && x.e.status === "rota") return ["Na rua com " + x.e.motoboy, "#305186"];
  if (x.e && x.e.status === "nao_entregue") return ["Não entregue", "#c62828"];
  if (x.rota) return ["Na Rota " + x.rota.numero + " (pronta)", "#6a1b9a"];
  if (x.d && x.d.retirada) return ["Retirada", "#5f6b76"];
  if (x.p && sem(x.p.situacao) === "FINALIZADO") return ["Aguardando rota", "#e67e00"];
  return [x.p ? "No VR: " + (x.p.situacao || "?") : "Não encontrado", "#5f6b76"];
}
const sem = t => N.sem ? N.sem(t) : String(t || "").toUpperCase();
// Pesquisa (Wellington 13/12): nº do pedido, cliente, bairro, rua, valor (R$ 150 / 150,50) ou telefone; várias palavras = todas precisam bater.
// Acento não importa (translate) e vale o endereço mudado pela loja ou informado no bipe.
const SQL_SEM_ACENTO = t => `upper(translate(${t}, 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'))`;
async function buscaPedido(q) {
  const b = N.entendeBusca(q);
  janela(`<h2>🔍 Pesquisando…</h2><p class="mini">${esc(q)}</p>`);
  let ps, es, rs;
  try {
    const textoTudo = SQL_SEM_ACENTO(`concat_ws(' ', p.cliente, p.fantasia, p.endereco, p.bairro, p.observacao, ep.endereco, ep.bairro,
      (select string_agg(concat_ws(' ', x.endereco_entrega, x.bairro_entrega), ' ') from entregas.entrega x where x.pedido = p.pedido))`);
    ps = await sql(`select p.*, (select ev.dados from entregas.evento ev where ev.tipo = 'horario' and ev.pedido = p.pedido order by ev.id desc limit 1) as horario_loja from entregas.v_pedidos_todos p left join entregas.endereco_pedido ep on ep.pedido = p.pedido
      where p.pedido = $1
        or ($2::numeric is not null and p.total between $2 and $3)
        or ($4 <> '' and regexp_replace(coalesce(p.telefone, '') || ' ' || coalesce(p.observacao, ''), '[^0-9]', '', 'g') like '%' || $4 || '%')
        or (jsonb_array_length($5::jsonb) > 0 and not exists (select 1 from jsonb_array_elements_text($5::jsonb) w where position(w in ${textoTudo}) = 0))
      order by (p.pedido = $1) desc, p.pedido desc limit 60`, [b.num, b.valorDe, b.valorAte, b.fone, JSON.stringify(b.palavras)]);
    const lista = [...new Set(ps.map(p => Number(p.pedido)).concat(b.num ? [b.num] : []))];
    es = lista.length ? await sql(`select distinct on (e.pedido) e.*, e.lat as e_lat, e.lng as e_lng from entregas.entrega e where e.pedido in (select (jsonb_array_elements_text($1::jsonb))::int) order by e.pedido, (e.status = 'cancelada'), e.bipado_em desc`, [JSON.stringify(lista)]) : [];
    rs = await sql("select id, numero, pedidos, status, motoboy from entregas.rota where status = 'aberta'");
  } catch (e) { return janela(`<h2>Erro na pesquisa</h2><p>${esc(e.message)}</p><div class="linha-bt"><button class="bt pri" id="jNao">Fechar</button></div>`, c => c.querySelector("#jNao").onclick = fechaJanela); }
  const res = [...new Set(ps.map(p => Number(p.pedido)).concat(es.map(e => Number(e.pedido))))].map(n => {
    const p = ps.find(x => Number(x.pedido) === n), er = es.find(x => Number(x.pedido) === n);
    const e = er ? Object.assign(montaItem(Object.assign({}, p || {}, er)), { motoboy: er.motoboy, bipado_em: er.bipado_em }) : null;
    const d = p ? N.lerPedido(p) : null;
    const rota = rs.find(r => (typeof r.pedidos === "string" ? JSON.parse(r.pedidos) : r.pedidos).some(x => x.pedido === n));
    return { n, p, e: e && e.status !== "cancelada" ? e : null, d, rota };
  });
  if (!res.length) return janela(`<h2>🔍 Nada encontrado</h2><p>Não achei pedido para "<b>${esc(q)}</b>" nos últimos 10 dias.</p>
    <p class="mini">Dá para pesquisar pelo nº do pedido, nome do cliente, bairro, rua, valor (ex.: R$ 150 ou 150,50) ou telefone.</p><div class="linha-bt"><button class="bt pri" id="jNao">Fechar</button></div>`, c => c.querySelector("#jNao").onclick = fechaJanela);
  if (res.length === 1) return detalhePedido(res[0]);
  await carregaRitmo();
  const comoBuscou = [b.num ? "nº " + b.num : "", b.valorDe != null ? "valor " + N.brl(Math.ceil(b.valorDe * 100) / 100) + (b.valorAte - b.valorDe > 0.5 ? " a " + N.brl(Math.floor(b.valorAte * 100) / 100) : "") : "", b.fone ? "telefone" : "", b.palavras.length ? "cliente/bairro/rua" : ""].filter(Boolean).join(" ou ");
  janela(`<h2>🔍 ${res.length}${res.length >= 60 ? "+" : ""} pedidos para "${esc(q)}"</h2><p class="mini">Procurei por ${esc(comoBuscou)} · últimos 10 dias, mais novos primeiro</p>${res.map((x, k) => { const [st, cor] = statusPedido(x), nm = (x.e && x.e.nome) || (x.d && x.d.nome) || (x.p && x.p.cliente) || "";
    const i = x.e || x.d || {}, pv = previsaoDe(x);
    return `<div class="res-busca" data-res="${k}"><b>Pedido ${x.n}</b> · ${esc(nm)} <span class="st-pill" style="background:${cor};float:right;font-size:12px">${esc(st)}</span>
      <div class="mini">${esc(i.endereco || "")}${i.bairro ? " · <b>" + esc(i.bairro) + "</b>" : ""}${x.p ? " · " + N.brl(Number(x.p.total || 0)) + " · " + new Date(x.p.emissao).toLocaleDateString("pt-BR") : ""}</div>
      ${pv && pv.tipo !== "parado" ? `<div class="mini">🕒 ${esc(pv.tipo === "feito" ? pv.texto : "Previsão: " + pv.texto)}</div>` : ""}</div>`; }).join("")}
    <div class="linha-bt"><button class="bt pri" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelectorAll("[data-res]").forEach(b => b.onclick = () => detalhePedido(res[Number(b.dataset.res)]));
  });
}
// Ritmo de cada motoboy (últimos 7 dias): minutos até a 1ª entrega depois de sair e entre uma entrega e outra (mediana).
let RITMO_MB = null, RITMO_EM = 0;
async function carregaRitmo() {
  if (RITMO_MB && Date.now() - RITMO_EM < 10 * 60000) return RITMO_MB;
  try {
    const r = await sql(`with e as (select motoboy, bipado_em, finalizado_em, lag(finalizado_em) over (partition by motoboy order by finalizado_em) ant
        from entregas.entrega where status = 'entregue' and finalizado_em > now() - interval '7 days' and bipado_em is not null),
      g as (select motoboy, ant > bipado_em as seguida, extract(epoch from finalizado_em - greatest(bipado_em, coalesce(ant, bipado_em))) / 60 as m from e)
      select motoboy, count(*)::int as n, percentile_cont(.5) within group (order by m) filter (where seguida) as entre,
        percentile_cont(.5) within group (order by m) filter (where not coalesce(seguida, false)) as primeira from g where m between 1 and 90 group by 1`);
    RITMO_MB = {}; r.forEach(x => { if (x.n >= 10) RITMO_MB[x.motoboy] = { entre: x.entre != null ? Number(x.entre) : undefined, primeira: x.primeira != null ? Number(x.primeira) : undefined }; });
    RITMO_EM = Date.now();
  } catch (e) { RITMO_MB = RITMO_MB || {}; }
  return RITMO_MB;
}
// Quando um motoboy fica livre: quem está na loja sem entrega = 0; senão, o que falta da rota dele + a volta. null = ninguém trabalhando agora.
function motoboyLivreEm() {
  const ativos = MOTOBOYS.filter(m => !ehTeste(m)), agora = Date.now();
  const online = ativos.filter(m => { const p = (LOJA.pos || []).find(x => x.motoboy === m.nome); return p && agora - new Date(p.em) < 30 * 60000; });
  if (!online.length) return null;
  return Math.min(...online.map(m => {
    const rt = Object.assign({}, N.RITMO, (RITMO_MB || {})[m.nome] || {});
    const falta = (LOJA.ents || []).filter(e => e.motoboy === m.nome && e.status === "rota").length;
    return (falta ? falta * rt.entre + rt.volta : 0) + (PAUSAS[m.nome] ? 30 : 0);
  }));
}
function previsaoDe(x) {
  const [st] = statusPedido(x);
  const rt = Object.assign({}, N.RITMO, x.e && x.e.motoboy ? (RITMO_MB || {})[x.e.motoboy] || {} : {});
  if (x.e && x.e.status === "entregue") return N.previsaoEntrega({ situacao: "entregue", finalizado_em: x.e.finalizado_em });
  if (x.e && x.e.status === "nao_entregue") return N.previsaoEntrega({ situacao: "nao_entregue" });
  if (x.e && x.e.status === "rota") {
    const dele = (LOJA.ents || []).filter(z => z.motoboy === x.e.motoboy && z.status === "rota");
    const eu = dele.find(z => z.pedido === x.n) || x.e;
    const faltam = eu.ordem != null ? dele.filter(z => z.pedido !== x.n && z.ordem != null && z.ordem < eu.ordem).length : Math.floor(Math.max(0, dele.length - 1) / 2);
    const tp = temposDe(Object.assign({}, x.e, eu));
    return N.previsaoEntrega({ situacao: "rota", faltam, saiu: !!tp.saida }, Date.now(), rt);
  }
  if (x.rota) {
    const ps = (typeof x.rota.pedidos === "string" ? JSON.parse(x.rota.pedidos) : x.rota.pedidos) || [];
    return N.previsaoEntrega({ situacao: "rota_pronta", posicao: Math.max(0, ps.findIndex(z => Number(z.pedido) === x.n)), livreEm: motoboyLivreEm() }, Date.now(), rt);
  }
  if (st === "Retirada") return N.previsaoEntrega({ situacao: "retirada" });
  if (st === "Aguardando rota") {
    const fila = (LOJA.pend || []).slice().sort((a, b) => (b.prioridade - a.prioridade) || (new Date(a.emissao) - new Date(b.emissao)));
    const k = fila.findIndex(d => d.pedido === x.n);
    return N.previsaoEntrega({ situacao: "aguardando", fila: k >= 0 ? k : fila.length, livreEm: motoboyLivreEm() }, Date.now(), rt);
  }
  return N.previsaoEntrega({ situacao: "outro" });
}
async function detalhePedido(x) {
  const [ev, rotasDele, avisos, links] = await Promise.all([
    sql("select tipo, motoboy, em, dados from entregas.evento where pedido = $1 order by em", [x.n]).catch(() => []),
    sql("select numero, status, motoboy, criada_em, pega_em from entregas.rota where pedidos @> jsonb_build_array(jsonb_build_object('pedido', $1::int)) order by id", [x.n]).catch(() => []),
    sql(`select 'saiu' as t, enviado_em, erro, fone, criado_em from entregas.aviso_cliente where pedido = $1 union all
      select 'entregue', enviado_em, erro, fone, criado_em from entregas.aviso_entregue where pedido = $1`, [x.n]).catch(() => []),
    sql("select criado_em, aberto_em, aberturas from entregas.rastreio_link where pedido = $1 order by criado_em", [x.n]).catch(() => []),
    carregaRitmo()]);
  const i = x.e || x.d || {}, [st, cor] = statusPedido(x), p = x.p || {};
  const tl = [];
  if (p.emissao) tl.push([p.emissao, "Pedido no VR" + (p.vendedor ? " · vendedor(a) " + p.vendedor : "")]);
  ev.forEach(v => { const d = typeof v.dados === "string" ? JSON.parse(v.dados || "{}") : v.dados || {};
    const t = { prioridade: d.on ? "⭐ Marcado como prioridade" : "Prioridade retirada", transferencia: `⇄ Passado de ${d.de || "?"} para ${d.para || v.motoboy || "?"}${d.via === "rua" ? " na rua (confirmado no bipe)" : ""}`, transf_oferta: `⇄ ${v.motoboy} avisou que vai passar para ${d.para || "?"}`, transferido: `⇄ Pego de ${d.de || "?"} por ${v.motoboy}`, frete_informado: "Frete informado " + N.brl(d.frete || 0),
      horario: d.limpar ? "⏰ Loja tirou o horário (pode sair já)" : d.obs ? "⏰ Voltou ao horário da observação" : "⏰ Loja marcou o horário: " + ((N.estadoHorario(N.horarioPedido("", null, d), Date.parse(v.em)) || {}).rotulo || "").replace(/^⏰\s*/, ""),
      vai_junto: "🔗 Era retirada: vai junto do pedido " + (d.com || "") + " (mesmo cliente, sem frete)",
      virou_retirada: d.on === false ? "🚚 Voltou a ser entrega" : "🏬 Virou retirada (cliente busca na loja)" + (d.de_rota ? " · tirado da rota de " + d.de_rota : ""),
      virou_entrega: d.on === false ? "🏬 Voltou a ser retirada" : "🚚 Retirada virou entrega: " + (d.endereco || "") + (d.bairro ? " - " + d.bairro : "") + " · frete " + N.brl(Number(d.frete || 0)),
      nova_tentativa: "↻ Entregar de novo" + (d.para ? " · com " + d.para : "") + (Number(d.taxa) ? " · taxa " + N.brl(Number(d.taxa)) : ""),
      endereco_mudado: "📍 Endereço mudado para " + (d.para || "") + (d.bairro ? " - " + d.bairro : ""), baixa_manual: "✅ Baixa manual: entregue por " + (v.motoboy || "fora do app"), baixa_desfeita: "↩ Baixa manual desfeita pela loja", entrega_finalizada: "✅ Entrega confirmada no app" + (d.dist_m != null ? ` (GPS a ${Math.round(d.dist_m)} m do endereço)` : ""), nao_entregue: (d.motivo === "Voltar depois" ? "⏰ " : "✖ Não entregue: ") + (d.motivo || ""), voltar_depois: "⏰ Voltar depois" + (v.motoboy ? " · " + v.motoboy : "") + (d.obs ? " · " + d.obs : ""), recado: null, pausa_inicio: null, pausa_fim: null }[v.tipo];
    const tom = { entrega_finalizada: "ok", baixa_manual: "ok", nao_entregue: d.motivo === "Voltar depois" ? "espera" : "ruim", voltar_depois: "espera", nova_tentativa: "espera" }[v.tipo];
    if (t !== null) tl.push([v.em, t || v.tipo + (v.motoboy ? " · " + v.motoboy : ""), tom]); });
  rotasDele.forEach(r => { tl.push([r.criada_em, `🗺️ Entrou na Rota ${r.numero} (pronta)` + (r.status === "cancelada" ? " · rota desfeita/reagrupada" : "")]);
    if (r.pega_em) tl.push([r.pega_em, `🗺️ Rota ${r.numero} pega por ${r.motoboy || "?"}`]); });
  // 17/12 (Wellington): ✅ verde quando o aviso/link saiu, ✖ vermelho com o motivo quando não saiu
  const avTxt = a => a.t === "saiu" ? "saiu para entrega" : "entregue";
  avisos.forEach(a => {
    if (a.enviado_em) tl.push([a.enviado_em, `✅ 📲 Cliente avisado no WhatsApp: ${avTxt(a)}`, "ok"]);
    else if (a.erro && !N.avisoErroNormal(a.erro)) tl.push([a.criado_em, `✖ 📲 Aviso "${avTxt(a)}" NÃO foi enviado: ${N.motivoAviso(a.erro)}${a.fone ? " (" + a.fone + ")" : ""}`, "ruim"]);
    else if (!a.erro && Date.now() - new Date(a.criado_em) > 10 * 60000) tl.push([a.criado_em, `⏳ 📲 Aviso "${avTxt(a)}" ainda na fila (não saiu)`, "espera"]);
  });
  const saiu = avisos.find(a => a.t === "saiu");
  links.forEach(l => { tl.push([l.criado_em, "🔗 Link de rastreio criado" + (!saiu ? "" : saiu.enviado_em ? " · ✅ enviado ao cliente (botão no aviso de saída)" : saiu.erro && !N.avisoErroNormal(saiu.erro) ? " · ✖ não enviado" : ""),
    saiu && saiu.enviado_em ? "ok" : saiu && saiu.erro && !N.avisoErroNormal(saiu.erro) ? "ruim" : undefined]); if (l.aberto_em) tl.push([l.aberto_em, `👀 Cliente abriu o link de rastreio${l.aberturas > 1 ? " (" + l.aberturas + "x, última vez)" : ""}`]); });
  if (x.e) {
    tl.push([x.e.bipado_em, "🛵 Bipado por " + x.e.motoboy]);
    const tp = temposDe(x.e); if (tp.saida) tl.push([new Date(tp.saida).toISOString(), `🏁 Saiu da loja (GPS) · ficou ${tp.loja} min na loja depois do bipe`]);
    if (x.e.finalizado_em) tl.push([x.e.finalizado_em, x.e.status === "entregue" ? `✅ Entregue · ${N.PAG_ROTULO[x.e.forma_pag] || x.e.forma_pag || ""} ${x.e.valor_recebido ? N.brl(x.e.valor_recebido) : ""}` : "✖ Não entregue: " + (x.e.motivo || ""), x.e.status === "entregue" ? "ok" : "ruim"]);
    if (x.e.acerto_em) tl.push([x.e.acerto_em, "✅ 💰 Prestação recebida na loja " + N.brl(x.e.acerto_valor), "ok"]);
  }
  tl.sort((a, b) => new Date(a[0]) - new Date(b[0]));
  const quando = t => new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
  const fone = (i.fones || [])[0];
  janela(`<h2>Pedido ${x.n} <span class="st-pill" style="background:${cor}">${esc(st)}</span></h2>
    <p><b>${esc(i.nome || p.cliente || "")}</b>${fone ? ` · <a href="${esc(N.linkWhats(fone))}" target="_blank">WhatsApp ${esc(fone.ddd + " " + fone.numero)}</a>` : ""}<br>
    ${esc(i.endereco || "Endereço não informado")}${i.bairro ? " · " + esc(i.bairro) : ""}${i.referencia ? `<br><span class="mini">${esc(i.referencia)}</span>` : ""}</p>
    <p class="mini">Valor ${N.brl(Number(p.total || i.total || 0))} · ${esc(N.PAG_ROTULO[(x.e && x.e.forma_pag) || i.pag || N.formaDe(i)] || "")}${i.troco ? " · " + esc(i.troco) : ""}${x.rota ? " · Rota " + x.rota.numero : ""}</p>
    ${chipHorario(i) ? `<p>${chipHorario(i)}${!x.e || x.e.status === "rota" ? ` <button class="bt sec" style="padding:2px 8px;font-size:12px" data-hor="${x.n}">✏️ Ajustar horário</button>` : ""}</p>` : !x.e ? `<p><button class="bt sec" style="padding:2px 8px;font-size:12px" data-hor="${x.n}">⏰ Marcar dia/horário do cliente</button></p>` : ""}
    ${(() => { const pv = previsaoDe(x); if (!pv) return "";
      const naoEnt = x.e && x.e.status === "nao_entregue", depois = x.e && x.e.motivo === "Voltar depois";
      const cor = depois ? "#b58100" : naoEnt ? "#c62828" : { feito: "#0E7C3A", rua: "#305186", loja: "#e67e00", amanha: "#6a1b9a", parado: "#5f6b76" }[pv.tipo] || "#5f6b76";
      const fundo = depois ? "#fff6d6" : naoEnt ? "#fdecec" : pv.tipo === "feito" ? "#e5f4ea" : "#f4f6fb";
      const icone = depois ? "⏰" : naoEnt ? "✖" : pv.tipo === "feito" ? "✅" : "🕒";
      const forte = depois || naoEnt || pv.tipo === "feito";
      return `<div class="previsao" style="border-left:4px solid ${cor};background:${fundo};padding:8px 10px;border-radius:6px;margin:6px 0">
        <b${forte ? ` style="color:${cor}"` : ""}>${icone} ${pv.tipo === "feito" || pv.tipo === "parado" ? esc(pv.texto) : "Previsão de entrega: " + esc(pv.texto)}</b>${pv.motivo ? `<div class="mini">${esc(pv.motivo)}</div>` : ""}
        ${pv.de ? `<div class="mini">Estimativa pelo ritmo dos últimos 7 dias${x.e && x.e.motoboy && RITMO_MB && RITMO_MB[x.e.motoboy] ? " de " + esc(x.e.motoboy) : " dos motoboys"} (≈${Math.round((Object.assign({}, N.RITMO, (RITMO_MB || {})[(x.e || {}).motoboy] || {})).entre)} min por entrega).</div>` : ""}</div>`; })()}
    <div class="mini" style="margin-top:6px"><b>Histórico</b></div>
    <div class="linha-tempo">${tl.map(t => `<div${t[2] ? ` class="tl-${t[2]}"` : ""}><span class="mini">${quando(t[0])}</span> · ${t[2] ? `<b>${esc(t[1])}</b>` : esc(t[1])}</div>`).join("") || '<div class="mini">Sem histórico</div>'}</div>
    ${p.observacao ? `<details><summary class="mini">Observação do pedido</summary><pre style="white-space:pre-wrap;font-size:13px">${esc(p.observacao)}</pre></details>` : ""}
    <div class="linha-bt" style="flex-wrap:wrap">
      ${!x.e && (LOJA.pendTodos.some(d => d.pedido === x.n) || (LOJA.conferir || []).some(d => d.pedido === x.n) || !i.retirada) ? `<button class="bt pri" id="dQuem" style="width:100%">🛵 Quem vai levar?</button>` : ""}
      ${x.e && x.e.status === "rota" ? `<button class="bt sec" id="dPassa">⇄ Passar p/ outro</button><button class="bt sec" id="dMapa">Ver no mapa</button>` : ""}
      ${x.e && x.e.status === "nao_entregue" ? `<button class="bt sec" id="dDeNovo">↻ Entregar de novo</button>` : ""}
      ${x.e && N.precisaPrestar(x.e) && x.e.status !== "rota" ? `<button class="bt sec" id="dPrest">💰 Prestação</button>` : ""}
      ${!x.e && !x.rota && LOJA.pend.some(d => d.pedido === x.n) ? `<button class="bt sec" id="dPrio">⭐ Prioridade</button>` : ""}
      ${!x.e || x.e.status === "rota" ? `<button class="bt sec" id="dLink">🔗 Link de rastreio</button>` : ""}
      ${!x.e || x.e.status === "rota" ? `<button class="bt sec" id="dEnd">📍 Mudar endereço</button>` : ""}
      ${!x.e || x.e.status === "rota" ? `<button class="bt sec" id="dVan" style="color:#0E7C3A;border-color:#0E7C3A">✔ Já foi entregue (sem bipar)</button>` : ""}
      ${x.e && x.e.status === "entregue" && x.e.foraDoApp ? `<button class="bt sec" id="dDesfaz">↩ Desfazer a baixa</button>` : ""}
      ${!x.e || x.e.status === "rota" ? `<button class="bt sec" id="dRet">🏬 Virou retirada</button>` : ""}
      ${!x.e && (i.retirada || !LOJA.pendTodos.some(d => d.pedido === x.n)) ? `<button class="bt sec" id="dViraEnt">🚚 Virou entrega</button>` : ""}
      <button class="bt pri" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    const on = (id, f) => { const b = c.querySelector(id); if (b) b.onclick = () => { fechaJanela(); f(); }; };
    on("#dQuem", () => escolherMotorista([x.n])); // 18/12 (Wellington): escolher quem leva direto da pesquisa
    on("#dPassa", () => passarEntregas(x.e.motoboy, [x.n]));
    on("#dMapa", () => { FOCO_MB = null; focaMotoboy(x.e.motoboy); $("mapaLoja").scrollIntoView({ behavior: "smooth" }); });
    on("#dPrest", () => prestarLido(String(x.n)));
    on("#dDeNovo", () => entregarDeNovo(LOJA.ents.find(z => z.pedido === x.n) || Object.assign({}, i, x.e, { pedido: x.n, nome: i.nome || p.cliente || "" })));
    on("#dPrio", () => marcaPrioridade(x.n));
    on("#dLink", () => linkRastreio(x.n, fone, i.nome || p.cliente || ""));
    on("#dEnd", () => mudarEndereco(x.n, Object.assign({}, i, { nome: i.nome || p.cliente || "" }), x.e));
    on("#dRet", () => virouRetirada(x.n, i.nome || p.cliente || "", x.e && x.e.status === "rota" ? x.e : null));
    on("#dViraEnt", () => retViraEntrega(x.n));
    on("#dDesfaz", () => desfazBaixa(x.n));
    on("#dVan", () => x.e ? dialogPrestar(x.e) : entreguePorFora(x.n, (x.e && x.e.forma_pag) || i.pag || N.formaDe(i), Number(p.total || i.total || 0)));
  });
}
// Cliente desistiu da entrega e vem buscar na loja (Wellington 08/12): sai de Aguardando rota, das rotas prontas e dos alertas.
async function virouRetirada(n, nome, emRota) {
  const ja = await sql("select (dados->>'on')::boolean as on from entregas.evento where tipo = 'virou_retirada' and pedido = $1 order by em desc limit 1", [n]).catch(() => []);
  const on = emRota ? true : !(ja[0] && (ja[0].on === true || ja[0].on === "t" || ja[0].on === "true"));
  const txt = on ? `O pedido ${n} (${nome}) vai ser RETIRADO na loja: sai da fila de entrega e das rotas e aparece na aba Retiradas para guardar na vaga.` +
    (emRota ? ` Ele está com ${emRota.motoboy}: sai da rota dele e ele recebe um aviso para devolver o pacote na loja.` : "") + " Se o pedido tinha frete no VR, acerte o valor no caixa." : `O pedido ${n} (${nome}) volta para Aguardando rota.`;
  if (!await pergunta(on ? "Virou retirada" : "Voltar a ser entrega", txt, on ? "É retirada" : "Voltar a ser entrega")) return;
  try {
    if (emRota) {
      const r = await sql("update entregas.entrega set status = 'cancelada', motivo = 'Virou retirada (cliente busca na loja)', atualizado_em = now() where pedido = $1 and status = 'rota' returning motoboy", [n]);
      if (r[0]) await sql("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb)", [r[0].motoboy, JSON.stringify({ de: "loja", texto: `🏬 O pedido ${n} (${nome}) VIROU RETIRADA: o cliente vai buscar na loja. Não entregue; devolva o pacote na loja.` })]);
    }
    await sql("insert into entregas.evento(tipo, pedido, dados) values ('virou_retirada', $1, $2::jsonb)", [n, JSON.stringify({ on, por: "loja", de_rota: emRota ? emRota.motoboy : undefined })]);
    // Se já tinha passado pela aba Retiradas (virou entrega antes), volta a ficar aberto para guardar
    if (on) await sql("update entregas.retirada set entregue_em = null, entregue_tipo = null, entregue_a = null, vaga = null, guardado_em = null where pedido = $1 and entregue_tipo = 'virou_entrega'", [n]).catch(() => {});
    toast(on ? "🏬 Pedido " + n + " agora é retirada: guarde na aba Retiradas" : "Pedido " + n + " voltou para Aguardando rota", 4500); atualizaLoja();
  } catch (e) { toast("Erro: " + e.message); }
}
// Não entregue (cliente fechado etc.) e o cliente pediu para entregar agora (Wellington 08/12, pedido 15012).
// A loja escolhe quem leva (o mesmo motoboy, outro, ou volta para Aguardando rota) e, se quiser, cobra uma taxa a mais,
// que entra no valor a cobrar do cliente e na prestação, como o frete informado no bipe.
function entregarDeNovo(e) {
  if (!e) return;
  const mbs = MOTOBOYS.filter(m => !ehTeste(m)).map(m => m.nome);
  let quem = e.motoboy && mbs.includes(e.motoboy) ? e.motoboy : "";
  janela(`<h2>↻ Entregar de novo · pedido ${e.pedido}</h2>
    <div class="mini">${esc(e.nome || "")} · ${esc(e.endereco || "")}${e.motivo ? " · antes: " + esc(e.motivo) : ""}</div>
    <label>Quem leva</label><div class="opcoes" id="dnQuem">${mbs.map(n => `<button class="bt sec" data-q="${esc(n)}">${esc(n)}${n === e.motoboy ? " (o mesmo)" : ""}</button>`).join("")}<button class="bt sec" data-q="">⏳ Volta p/ Aguardando rota</button></div>
    <label>Taxa de entrega a mais (R$) — deixe 0 se não for cobrar</label><input id="dnTaxa" type="number" step="0.01" inputmode="decimal" value="0">
    <p class="mini">A taxa entra no valor que o motoboy cobra do cliente e na prestação de contas. O motoboy recebe um aviso no app.</p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="dnOk">↻ Mandar de novo</button></div>`, c => {
    const marca = () => c.querySelectorAll("[data-q]").forEach(b => b.classList.toggle("marcado", b.dataset.q === quem));
    c.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { quem = b.dataset.q; marca(); }); marca();
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#dnOk").onclick = async () => {
      const taxa = Math.max(0, Math.round(Number(c.querySelector("#dnTaxa").value || 0) * 100) / 100);
      try {
        if (taxa > 0) await sql("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'frete_informado',$2,$3::jsonb)",
          [quem || e.motoboy || null, e.pedido, JSON.stringify({ frete: Math.round((Number(e.freteExtra || 0) + taxa) * 100) / 100, taxa_nova_tentativa: taxa, por: "loja" })]);
        if (quem) {
          const r = await sql(SQL_DE_NOVO + " returning pedido", [e.pedido, quem]);
          if (!r.length) return toast("Esse pedido não está mais como 'não entregue'.");
        } else await sql("update entregas.entrega set status = 'cancelada', motivo = 'reenviar (cliente pediu de novo)', atualizado_em = now() where pedido = $1 and status = 'nao_entregue'", [e.pedido]);
        await sql("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'nova_tentativa',$2,$3::jsonb)", [quem || null, e.pedido, JSON.stringify({ de: e.motoboy, para: quem || "aguardando", taxa, antes: e.motivo || null, via: "loja" })]);
        if (quem) await sql("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb)", [quem, JSON.stringify({ de: "loja",
          texto: `↻ O pedido ${e.pedido} (${e.nome || ""}) vai de novo: o cliente pediu para entregar agora. Ele já está na sua rota${quem !== e.motoboy ? " (estava com " + e.motoboy + ": pegue o pacote na loja)" : ""}.${taxa ? " Cobrar " + N.brl(taxa) + " de taxa a mais." : ""}` })]);
        fechaJanela(); toast("↻ Pedido " + e.pedido + (quem ? " de volta na rota de " + quem : " voltou para Aguardando rota") + (taxa ? " · taxa " + N.brl(taxa) : ""), 5000);
        atualizaLoja();
      } catch (er) { toast("Erro: " + er.message); }
    };
  });
}
// Gestor (Wellington 08/12): tocar no pino e já mudar o endereço ou arrastar o pino para o lugar certo.
function botoesPino(e) {
  if (!e || e.status === "entregue" || e.status === "nao_entregue") return "";
  return `<div style="display:flex;gap:6px;margin-top:8px"><button class="bt sec" style="padding:5px 8px;font-size:13px" data-pend="${e.pedido}">📍 Mudar endereço</button><button class="bt sec" style="padding:5px 8px;font-size:13px" data-ppino="${e.pedido}">✋ Mover pino</button></div>`;
}
function achaPedidoMapa(n) { n = Number(n); return (LOJA.ents || []).find(x => x.pedido === n && x.status === "rota") || (LOJA.pendTodos || LOJA.pend || []).find(x => x.pedido === n); }
function ligaBotoesPino(m) {
  m.on("popupopen", ev => {
    const el = ev.popup.getElement(); if (!el) return;
    el.querySelectorAll("[data-pend]").forEach(b => b.onclick = () => { const e = achaPedidoMapa(b.dataset.pend); if (!e) return; m.closePopup();
      mudarEndereco(e.pedido, e, e.status === "rota" ? e : null); });
    el.querySelectorAll("[data-ppino]").forEach(b => b.onclick = () => { const e = achaPedidoMapa(b.dataset.ppino); if (!e) return; m.closePopup(); moverPinoGestor(e); });
  });
}
function moverPinoGestor(e) {
  const ini = e.lat != null ? { lat: Number(e.lat), lng: Number(e.lng) } : N.LOJA;
  janela(`<h2>✋ Mover pino · pedido ${e.pedido}</h2><div class="mini">${esc(e.nome || "")} · ${esc(e.endereco || "")}${e.bairro ? " — " + esc(e.bairro) : ""}</div>
    <p class="mini">Arraste o pino vermelho (ou clique no mapa) até a porta do cliente. Fica guardado como local confirmado deste cliente.</p>
    <div id="mapaPino" style="height:55vh;border-radius:10px"></div>
    ${e.status === "rota" && e.motoboy ? `<p class="aviso" style="text-align:left">O pedido está com ${esc(e.motoboy)}: o mapa dele atualiza e ele recebe um aviso.</p>` : ""}
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">Salvar aqui</button></div>`, c => {
    const m = novoMapa("mapaPino", true); m.setView([ini.lat, ini.lng], 17);
    const pino = L.marker([ini.lat, ini.lng], { draggable: true, icon: iconeEntrega("#d32f2f", "📍") }).addTo(m);
    m.on("click", ev => pino.setLatLng(ev.latlng));
    setTimeout(() => m.invalidateSize(), 60);
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jSim").onclick = async () => {
      const ll = pino.getLatLng(), lat = +ll.lat.toFixed(6), lng = +ll.lng.toFixed(6);
      const ks = e.endInformado ? N.chavesLocal(e).filter(k => k.startsWith("end:")) : N.chavesLocal(e);
      if (!ks.length) return toast("Pedido sem telefone nem endereço: não tem como guardar o local.");
      const end = [e.endereco, e.bairro].filter(Boolean).join(" - ");
      try {
        for (const k of ks) await sql(`insert into entregas.local_cliente(chave, lat, lng, fonte, endereco) values ($1,$2,$3,'manual',$4)
          on conflict (chave) do update set lat = excluded.lat, lng = excluded.lng, fonte = 'manual', endereco = excluded.endereco, atualizado_em = now()`, [k, lat, lng, end]);
        await sql("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'local_corrigido',$2,$3::jsonb)", [e.motoboy || null, e.pedido, JSON.stringify({ lat, lng, por: "loja", antes: e.lat != null ? { lat: e.lat, lng: e.lng } : null })]);
        if (e.status === "rota" && e.motoboy) await sql("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb)", [e.motoboy,
          JSON.stringify({ texto: `📍 A loja corrigiu no mapa o local de ${e.nome || "cliente"} (pedido ${e.pedido}). Use "Organizar rota" se quiser refazer a ordem.`, de: "loja" })]);
        ks.forEach(k => LOCAIS[k] = { lat, lng, fonte: "manual", endereco: end });
        fechaJanela(); toast("📍 Local do pedido " + e.pedido + " salvo" + (e.status === "rota" && e.motoboy ? ". " + e.motoboy + " foi avisado." : ""), 5000);
        atualizaLoja();
      } catch (er) { toast("Erro: " + er.message); }
    };
  });
}
// Mudar endereço (Wellington 07/12): cliente muda no meio do trajeto, ou o pedido sai com endereço a corrigir.
// Vale para pedido aguardando, em rota pronta ou já com o motoboy: grava em entregas.endereco_pedido (o gatilho passa para a
// entrega quando for bipado) e, se já está com o motoboy, atualiza a entrega e manda recado para ele na hora.
function mudarEndereco(n, i, e) {
  janela(`<h2>📍 Mudar endereço · pedido ${n}</h2><div class="mini">${esc(i.nome || "")}</div>
    <p class="mini">Atual: ${esc(i.endereco || "sem endereço")}${i.bairro ? " · " + esc(i.bairro) : ""}</p>
    <label>Novo endereço (rua, número, complemento)</label><input id="meEnd" style="width:100%;font-size:16px;padding:8px" value="${esc(i.endereco || "")}">
    <label>Bairro</label><input id="meBai" style="width:100%;font-size:16px;padding:8px" value="${esc(i.bairro || "")}">
    <label>Referência / recado (opcional)</label><input id="meRef" style="width:100%;font-size:16px;padding:8px" placeholder="ex.: casa azul, falar com Maria">
    ${e && e.status === "rota" ? `<p class="aviso" style="text-align:left">O pedido está com ${esc(e.motoboy)}: ele recebe um aviso no app na hora.</p>` : ""}
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="meOk">Salvar endereço</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#meOk").onclick = async () => {
      const end = c.querySelector("#meEnd").value.trim(), bai = c.querySelector("#meBai").value.trim(), ref = c.querySelector("#meRef").value.trim();
      if (!end) return toast("Digite o endereço");
      try {
        await sql(`insert into entregas.endereco_pedido(pedido, endereco, bairro, referencia, por) values ($1,$2,$3,$4,'loja')
          on conflict (pedido) do update set endereco = excluded.endereco, bairro = excluded.bairro, referencia = excluded.referencia, por = 'loja', em = now()`, [n, end, bai || null, ref || null]);
        const ent = await sql("update entregas.entrega set endereco_entrega = $2, bairro_entrega = $3, lat = null, lng = null, atualizado_em = now() where pedido = $1 and status = 'rota' returning motoboy", [n, end, bai || null]);
        await sql("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1,'endereco_mudado',$2,$3::jsonb)", [ent[0] ? ent[0].motoboy : null, n, JSON.stringify({ de: i.endereco || "", para: end, bairro: bai, ref })]);
        if (ent[0]) await sql("insert into entregas.evento(motoboy, tipo, dados) values ($1,'recado',$2::jsonb)", [ent[0].motoboy,
          JSON.stringify({ texto: `📍 O pedido ${n} (${i.nome || ""}) MUDOU DE ENDEREÇO: ${end}${bai ? " - " + bai : ""}${ref ? ". " + ref : ""}`, de: "loja" })]);
        fechaJanela(); toast("📍 Endereço do pedido " + n + " atualizado" + (ent[0] ? ". " + ent[0].motoboy + " foi avisado." : ""), 5000);
        // GEO_TENTADO é objeto (não Set): o .delete dava "Erro" depois de já ter salvo (Wellington 12/12)
        Object.keys(GEO_TENTADO).filter(k => k.includes(end)).forEach(k => delete GEO_TENTADO[k]); localStorage.setItem("ent_geo_tentado2", JSON.stringify(GEO_TENTADO));
        atualizaLoja();
      } catch (er) { toast("Erro: " + er.message); }
    };
  });
}
// Entrega feita fora do app (van, outro entregador). Wellington 07/12: 14860 foi na van, pelo Josenildo.
// 17/12: Uber, mototáxi e motoboy terceirizado (sem o app): a loja bipa na saída e já dá baixa; na volta bipa de novo para a prestação.
const FORA_DO_APP = ["UBER", "MOTOTÁXI", "TERCEIRIZADO"];
const semApp = mb => FORA_DO_APP.includes(mb) || !MOTOBOYS.some(m => m.nome === mb);
// Saiu com Uber/mototáxi/terceirizado (status rota, o cliente recebe "saiu"): na volta a loja bipa e dá a baixa.
// UPDATE rota -> entregue/nao_entregue dispara o gatilho do aviso "entregue" ao cliente (como no app). Depois segue para a prestação.
// Data/hora da loja (Fortaleza, -03) <-> campo datetime-local. Wellington 20/12: baixa do terceirizado feita depois da meia-noite caiu no dia errado.
const paraCampoHora = ts => new Date(new Date(ts).getTime() - 3 * 3600000).toISOString().slice(0, 16);
const doCampoHora = v => v ? new Date(v + ":00-03:00") : null;
// Hora sugerida para a baixa: agora; se saiu em outro dia, 1 h depois do bipe (no máx. 18h daquele dia).
function horaSugeridaBaixa(e) {
  if (!e.bipado_em || paraCampoHora(e.bipado_em).slice(0, 10) === hojeLocal()) return paraCampoHora(Date.now());
  const b = paraCampoHora(new Date(e.bipado_em).getTime() + 3600000), limite = paraCampoHora(e.bipado_em).slice(0, 10) + "T18:00";
  return b < limite ? b : (paraCampoHora(e.bipado_em) > limite ? paraCampoHora(e.bipado_em) : limite);
}
function confereHoraBaixa(e, quando) {
  if (!quando || isNaN(quando)) return "Informe a data e a hora.";
  if (quando.getTime() > Date.now() + 5 * 60000) return "A hora não pode ser no futuro.";
  if (e.bipado_em && !e.pelaLoja && quando.getTime() < new Date(e.bipado_em).getTime() - 60000) return "A hora não pode ser antes da saída (" + paraCampoHora(e.bipado_em).replace("T", " ") + ").";
  return "";
}
async function baixaPelaLoja(e, entregue, quando) {
  const forma = e.forma_pag || e.pag || e.pag_previsto || null;
  quando = quando || new Date();
  const erroHora = confereHoraBaixa(e, quando); if (erroHora) return toast(erroHora, 4000);
  try {
    // Baixa atrasada (mais de 2 h): o cliente não recebe "entregue" fora de hora. Gravar antes, já como tratado, faz o gatilho pular.
    const tarde = entregue && Date.now() - quando.getTime() > BAIXA_SEM_AVISO_MS;
    if (tarde) await sql(`insert into entregas.aviso_entregue(pedido, motoboy, status, criado_em, enviado_em, erro) values ($1, $2, 'entregue', now(), now(), 'loja não quis avisar')
      on conflict (pedido) do update set status = 'entregue', enviado_em = now(), erro = 'loja não quis avisar' where entregas.aviso_entregue.enviado_em is null`, [e.pedido, e.motoboy]);
    const r = await sql(`update entregas.entrega set status = $2, finalizado_em = $5, bipado_em = least(bipado_em, $5), forma_pag = coalesce(forma_pag, $3), motivo = $4, atualizado_em = now(),
        troco = case when $2 = 'entregue' and coalesce(forma_pag, $3) = 'dinheiro' then coalesce(troco, troco_levado) else troco end
      where pedido = $1 and status = 'rota' returning *`, [e.pedido, entregue ? "entregue" : "nao_entregue", forma, entregue ? null : "Voltou com o pedido", quando.toISOString()]);
    if (tarde) await sql("update entregas.aviso_entregue set enviado_em = null where pedido = $1 and erro = 'loja não quis avisar'", [e.pedido]);
    if (!r.length) { fechaJanela(); return toast("Esse pedido não está mais na rota."); }
    await sql("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1, 'entrega_finalizada', $2, $3::jsonb)",
      [e.motoboy, e.pedido, JSON.stringify({ manual: true, por: "gestao", status: r[0].status, sem_app: semApp(e.motoboy), quando: Math.abs(Date.now() - quando.getTime()) > 600000 ? quando.toISOString() : undefined })]);
    Object.assign(e, { status: r[0].status, finalizado_em: r[0].finalizado_em, forma_pag: r[0].forma_pag, motivo: r[0].motivo, troco: r[0].troco });
    fechaJanela(); toast(entregue ? "✔ Pedido " + e.pedido + " entregue por " + e.motoboy : "↩ Pedido " + e.pedido + " voltou para a loja", 4000);
    atualizaLoja();
    if (N.precisaPrestar(e)) dialogPrestar(e); else setTimeout(() => { const b = $("lojaBip"); if (b) b.focus(); }, 100);
  } catch (err) { toast("Erro: " + err.message); }
}
// Corrigir a data/hora de uma entrega já finalizada (ex.: baixa feita no dia seguinte). Só muda a hora; não reenvia aviso ao cliente.
function corrigeHoraEntrega(e) {
  janela(`<h2>🕒 Pedido ${e.pedido}: quando foi entregue?</h2>
    <p class="mini">${esc(e.motoboy)} · ${esc(e.nome || "")}${e.bipado_em ? " · saiu " + esc(paraCampoHora(e.bipado_em).replace("T", " ")) : ""}</p>
    <label>Data e hora da entrega</label><input id="chQuando" type="datetime-local" value="${e.finalizado_em ? paraCampoHora(e.finalizado_em) : horaSugeridaBaixa(e)}" style="width:100%;padding:8px;font-size:15px">
    <p class="aviso" id="chErr"></p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Voltar</button><button class="bt pri" id="jSim">Salvar</button></div>`, c => {
    c.querySelector("#jNao").onclick = () => dialogPrestar(e);
    c.querySelector("#jSim").onclick = async () => {
      const quando = doCampoHora(c.querySelector("#chQuando").value), erro = confereHoraBaixa(e, quando);
      if (erro) return c.querySelector("#chErr").textContent = erro;
      try {
        const r = await sql(`update entregas.entrega set finalizado_em = $2, atualizado_em = now() where pedido = $1 and status in ('entregue','nao_entregue') returning finalizado_em`, [e.pedido, quando.toISOString()]);
        if (!r.length) return c.querySelector("#chErr").textContent = "Esse pedido não está finalizado.";
        await sql("insert into entregas.evento(motoboy, tipo, pedido, dados) values ($1, 'data_corrigida', $2, $3::jsonb)", [e.motoboy, e.pedido, JSON.stringify({ por: "gestao", antes: e.finalizado_em, depois: r[0].finalizado_em })]);
        e.finalizado_em = r[0].finalizado_em; fechaJanela();
        toast("🕒 Pedido " + e.pedido + ": entregue em " + paraCampoHora(e.finalizado_em).split("T").map((x, i) => i ? x : x.split("-").reverse().join("/")).join(" "), 4000);
        atualizaLoja();
      } catch (err) { c.querySelector("#chErr").textContent = "Erro: " + err.message; }
    };
  });
}
const OBS_FORA = "Entregue fora do app";
const BAIXA_SEM_AVISO_MS = 2 * 3600000; // mesma regra do programa do WhatsApp: aviso de entregue vale por 2 h
function entreguePorFora(n) { return jaEntregues([n]); }
// Quem passou mais perto do endereço, pelo GPS: da emissão do pedido até o fim do dia que está na tela, no máximo 3 dias depois
// (pedido antigo não pode casar com uma passagem de outra semana). parado = segundos a até 120 m do endereço em volta dessa hora.
async function gpsPertoDe(itens) {
  const l = itens.filter(i => i.lat != null && i.emissao).map(i => ({ n: i.pedido, lat: i.lat, lng: i.lng, de: String(i.emissao).replace("T", " ").slice(0, 19) }));
  if (!l.length) return {};
  const rows = await sql(`select t.n, t.motoboy, t.em, t.dist, (select extract(epoch from max(z.em) - min(z.em))::int from entregas.posicao z
      where z.motoboy = t.motoboy and z.em between t.em - interval '20 minutes' and t.em + interval '20 minutes'
        and 111195 * sqrt(power(z.lat - t.lat, 2) + power((z.lng - t.lng) * cos(radians(t.lat)), 2)) <= 120) as parado
    from (select distinct on (n, motoboy) n, motoboy, em, dist, lat, lng from (
      select x.n, x.lat, x.lng, p.motoboy, p.em, 111195 * sqrt(power(p.lat - x.lat, 2) + power((p.lng - x.lng) * cos(radians(x.lat)), 2)) as dist
      from jsonb_to_recordset($1::jsonb) as x(n int, lat float8, lng float8, de timestamp)
      join entregas.posicao p on p.em >= x.de at time zone 'America/Fortaleza' and p.em < least($2::date + 1, x.de::date + 4)::timestamp at time zone 'America/Fortaleza'
        and p.lat between x.lat - 0.02 and x.lat + 0.02 and p.lng between x.lng - 0.02 and x.lng + 0.02) q
    order by n, motoboy, dist) t`, [JSON.stringify(l), diaLoja()]);
  const r = {};
  rows.filter(x => MOTOBOYS.some(m => m.nome === x.motoboy && !ehTeste(m))).forEach(x => (r[x.n] = r[x.n] || []).push({ motoboy: x.motoboy, em: x.em, dist: Math.round(Number(x.dist)), parado: Number(x.parado || 0) }));
  Object.values(r).forEach(v => v.sort((a, b) => a.dist - b.dist));
  return r;
}
// Hora sugerida quando o GPS não ajuda: hoje = agora; pedido de mais de 36 h = 17h30 do dia dele; outro dia na tela = 17h30 daquele dia, nunca antes do pedido.
function horaSemGps(i) {
  const em = String(i.emissao || "").replace(" ", "T").slice(0, 16);
  let dia = diaLoja();
  if (em && Date.now() - doCampoHora(em) > 36 * 3600000) { // pedido antigo: sugere o dia dele (ou o seguinte, se saiu no fim da tarde), para não contar como entrega de hoje
    dia = em.slice(11) < "17:30" ? em.slice(0, 10) : paraCampoHora(+doCampoHora(em) + 86400000).slice(0, 10);
  } else if (dia === hojeLocal()) return paraCampoHora(Date.now());
  const h = dia + "T17:30";
  return em > h ? em : h;
}
// Pedidos já entregues que ninguém bipou (Wellington 24/12): a loja finaliza um ou vários de uma vez, dizendo quem levou, quando e se já acertou.
const GPS_PERTO_M = 300;
// linhas = pedidos já lidos do VR (o fechamento do dia passa os de mais de 10 dias, que v_pedidos_todos não tem); volta = o que abrir ao terminar.
async function jaEntregues(ns, linhas, volta) {
  janela(`<h2>✔ Já foi entregue</h2><p class="mini">Vendo quem passou perto…</p>`);
  let itens, gps = {};
  try {
    const rows = linhas || await sql(`select p.*, ep.endereco as endereco_entrega, ep.bairro as bairro_entrega,
        (select (ev.dados->>'frete')::numeric from entregas.evento ev where ev.tipo = 'frete_informado' and ev.pedido = p.pedido order by ev.em desc limit 1) as frete_extra
      from entregas.v_pedidos_todos p left join entregas.endereco_pedido ep on ep.pedido = p.pedido
      where p.pedido in (select (jsonb_array_elements_text($1::jsonb))::int)`, [JSON.stringify(ns)]);
    itens = ns.map(n => rows.find(r => Number(r.pedido) === n)).filter(Boolean).map(r => Object.assign(montaItem(Object.assign({}, r, { status: "entregue" })), { emissao: r.emissao }));
  } catch (e) { fechaJanela(); return toast("Erro: " + e.message, 4000); }
  if (!itens.length) { fechaJanela(); return toast("Pedido não encontrado (últimos 10 dias).", 4000); }
  try { await carregaLocais(itens); gps = await gpsPertoDe(itens); } catch (e) { log("gps perto", e.message); } // sem GPS a loja escolhe na mão
  // Saiu com troco: o cliente recebeu esse troco, então presta pedido + troco (ex.: 50 com troco p/ 100 = 100)
  itens.forEach(i => { if (N.formaDe(i) === "dinheiro" && Number(i.troco_levado)) i.troco = Number(i.troco_levado); });
  const varios = itens.length > 1, nomes = MOTOBOYS.filter(m => !ehTeste(m)).map(m => m.nome).concat(FORA_DO_APP);
  const esc1 = itens.map(i => {
    const g = gps[i.pedido] || [], p = g[0] && g[0].dist <= GPS_PERTO_M && i.fonteLocal !== "bairro" ? g[0] : null;
    return { i, g, sug: p, mb: p ? p.motoboy : "", quando: p ? paraCampoHora(p.em) : horaSemGps(i), inclui: !varios, mexeuHora: false };
  });
  const dist = m => m >= 1000 ? (m / 1000).toFixed(1).replace(".", ",") + " km" : m + " m";
  janela(`<h2>✔ ${varios ? "Quais já foram entregues?" : "Pedido " + itens[0].pedido + ": já foi entregue"}</h2>
    <p class="mini">${varios ? "Marque os pedidos e confira quem levou. " : "Confira quem levou e a hora. "}O cliente não recebe aviso.</p>
    ${varios ? `<button class="bt sec" id="jeTodos" style="padding:5px 10px;font-size:13px">Marcar todos</button>` : ""}
    ${esc1.map((o, k) => { const v = N.valorPrestar(o.i), pre = N.precisaPrestar(o.i);
      return `<div class="mbcard" data-je="${k}" style="margin:8px 0;padding:8px">
      <label style="display:flex;gap:8px;align-items:flex-start">${varios ? `<input type="checkbox" data-jeinc="${k}" style="width:22px;height:22px;flex:none">` : ""}<span><b>${o.i.pedido} · ${esc(o.i.nome || "")}</b><br><span class="mini">${esc(o.i.endereco || o.i.referencia || "sem endereço")}${o.i.bairro ? " · " + esc(o.i.bairro) : ""} · ${esc(N.PAG_ROTULO[N.formaDe(o.i)] || "pagamento não informado")} ${N.brl(o.i.total)}</span></span></label>
      <div class="mini" style="margin:4px 0">${o.g.length ? "📍 Passou perto: " + o.g.slice(0, 3).map(x => `<b>${esc(x.motoboy)}</b> a ${dist(x.dist)} (${paraCampoHora(x.em).slice(8, 10)}/${paraCampoHora(x.em).slice(5, 7)} ${hora(x.em)})`).join(", ") + (o.sug ? "" : ". Longe ou local aproximado: escolha quem levou.") : "📍 Sem GPS perto deste endereço: escolha quem levou."}</div>
      <div>${nomes.map(m => `<button class="bt sec" style="padding:5px 8px;font-size:12px;margin:2px" data-jemb="${k}" data-nome="${esc(m)}">${esc(m)}</button>`).join("")}</div>
      <label class="mini" style="display:block;margin-top:4px">Entregue em <input type="datetime-local" data-jeq="${k}" value="${o.quando}" style="padding:6px;font-size:15px"></label>
      ${N.formaDe(o.i) ? "" : `<label class="mini" style="display:block;margin-top:4px">Pagamento <select data-jepg="${k}" style="padding:6px;font-size:15px"><option value="">Escolha…</option>${["pix", "dinheiro", "cartao", "boleto"].map(f => `<option value="${f}">${esc(N.PAG_ROTULO[f] || f)}</option>`).join("")}</select></label>`}
      ${pre ? `<label style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-jeac="${k}" style="width:20px;height:20px;flex:none"> <span>💰 Já acertou na loja (${N.brl(v)})</span></label>` : ""}</div>`; }).join("")}
    <p class="aviso" id="jeErr"></p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jeOk">Finalizar entrega</button></div>`, c => {
    const q = (s, k) => c.querySelector(`[${s}="${k}"]`);
    const pinta = () => {
      esc1.forEach((o, k) => { q("data-je", k).style.opacity = o.inclui ? 1 : .6;
        if (varios) q("data-jeinc", k).checked = o.inclui;
        c.querySelectorAll(`[data-jemb="${k}"]`).forEach(b => { const on = b.dataset.nome === o.mb; b.classList.toggle("pri", on); b.classList.toggle("sec", !on); }); });
      const n = esc1.filter(o => o.inclui).length;
      c.querySelector("#jeOk").textContent = varios ? `Finalizar ${n} entrega${n === 1 ? "" : "s"}` : "Finalizar entrega"; c.querySelector("#jeOk").disabled = !n;
      if (varios) c.querySelector("#jeTodos").textContent = n === esc1.length ? "Desmarcar todos" : "Marcar todos";
    };
    esc1.forEach((o, k) => {
      if (varios) q("data-jeinc", k).onchange = ev => { o.inclui = ev.target.checked; pinta(); };
      const pg = q("data-jepg", k); if (pg) pg.onchange = () => o.i.forma_pag = pg.value; // se não for PIX, fica em "falta prestar"
      q("data-jeq", k).onchange = ev => { o.quando = ev.target.value; o.mexeuHora = true; };
      c.querySelectorAll(`[data-jemb="${k}"]`).forEach(b => b.onclick = () => { o.mb = b.dataset.nome; o.inclui = true;
        const g = o.g.find(x => x.motoboy === o.mb && x.dist <= GPS_PERTO_M); // a hora acompanha a passagem de quem foi escolhido
        if (!o.mexeuHora) { o.quando = g ? paraCampoHora(g.em) : horaSemGps(o.i); q("data-jeq", k).value = o.quando; }
        pinta(); });
    });
    if (varios) c.querySelector("#jeTodos").onclick = () => { const on = !esc1.every(o => o.inclui); esc1.forEach(o => o.inclui = on); pinta(); };
    c.querySelector("#jNao").onclick = () => { fechaJanela(); if (volta) volta(); };
    c.querySelector("#jeOk").onclick = async () => {
      const err = t => c.querySelector("#jeErr").textContent = t, l = esc1.map((o, k) => ({ o, k })).filter(x => x.o.inclui);
      for (const { o, k } of l) {
        const quando = doCampoHora(o.quando), emis = o.i.emissao ? doCampoHora(String(o.i.emissao).replace(" ", "T").slice(0, 16)) : null;
        const e = !o.mb ? "escolha quem levou." : !N.formaDe(o.i) ? "escolha a forma de pagamento." : confereHoraBaixa({}, quando) || (emis && quando < emis ? "a hora não pode ser antes do pedido (" + paraCampoHora(emis).replace("T", " ") + ")." : "");
        if (e) { q("data-je", k).scrollIntoView({ block: "center" }); return err("Pedido " + o.i.pedido + ": " + e); }
      }
      const bt = c.querySelector("#jeOk"); bt.disabled = true; bt.textContent = "Gravando…"; err("");
      const ok = [], ja = [];
      try {
        for (const { o, k } of l) {
          const ac = q("data-jeac", k), r = await gravaBaixa(o.i, o.mb, doCampoHora(o.quando), !!(ac && ac.checked), o.sug && o.sug.motoboy === o.mb ? o.sug.dist : null);
          (r ? ok : ja).push(o.i.pedido); o.inclui = false;
        }
      } catch (e) { pinta(); atualizaLoja(); return err((ok.length ? ok.length + " finalizada(s). " : "") + "Erro no que falta: " + e.message); }
      fechaJanela(); atualizaLoja();
      toast((ok.length ? "✔ " + (ok.length === 1 ? "Pedido " + ok[0] + " finalizado" : ok.length + " entregas finalizadas") : "") + (ja.length ? " ⚠️ Já estava com motoboy: " + ja.join(", ") : ""), 5000);
      if (volta) volta();
    };
    pinta();
  });
}
// Um comando só (entrega + histórico + acerto): ou grava tudo, ou nada. INSERT já como 'entregue' não dispara aviso ao cliente.
async function gravaBaixa(i, mb, quando, acertado, distGps) {
  const forma = N.formaDe(i) || null, valor = acertado ? N.valorPrestar(i) : null, total = Math.round((Number(i.total || 0) - Number(i.freteExtra || 0)) * 100) / 100;
  const r = await sql(`with n as (
      insert into entregas.entrega(pedido, motoboy, status, bipado_em, finalizado_em, pag_previsto, forma_pag, valor_pedido, troco_levado, troco, obs, dispositivo, acerto_em, acerto_valor, acerto_por)
      values ($1::int, $2::text, 'entregue', $3::timestamptz, $3::timestamptz, $4::text, $4::text, $5::numeric, $6::numeric, $10::numeric, $7::text, 'gestao',
        case when $8::numeric is not null then now() end, $8::numeric, case when $8::numeric is not null then 'loja' end)
      on conflict (pedido) where status <> 'cancelada' do nothing returning pedido, motoboy),
    b as (insert into entregas.evento(motoboy, tipo, pedido, dados) select motoboy, 'baixa_manual', pedido, $9::jsonb from n),
    p as (insert into entregas.evento(motoboy, tipo, pedido, dados) select motoboy, 'prestacao', pedido, jsonb_build_object('valor', $8::numeric, 'recebido_agora', $8::numeric, 'ja_tinha', 0, 'esperado', $8::numeric) from n where $8::numeric is not null)
    select pedido from n`,
    [i.pedido, mb, quando.toISOString(), forma, total || null, i.trocoLevar || null, OBS_FORA, valor, JSON.stringify({ por: "gestao", quando: quando.toISOString(), gps_m: distGps == null ? undefined : distGps }), i.troco || null]);
  return r.length > 0;
}
async function desfazBaixa(n) {
  if (!await pergunta("Desfazer a baixa", "O pedido " + n + " deixa de estar entregue e volta para a lista de espera. O acerto dele, se tiver, também é desfeito.", "Desfazer", "Voltar")) return;
  try {
    const r = await sql(`with n as (update entregas.entrega set status = 'cancelada', motivo = 'baixa desfeita pela loja', atualizado_em = now()
        where pedido = $1::int and status = 'entregue' and obs = $2::text returning pedido, motoboy),
      v as (insert into entregas.evento(motoboy, tipo, pedido, dados) select motoboy, 'baixa_desfeita', pedido, '{"por":"gestao"}'::jsonb from n) select pedido from n`, [n, OBS_FORA]);
    toast(r.length ? "↩ Baixa do pedido " + n + " desfeita" : "Essa baixa não pode ser desfeita aqui."); atualizaLoja();
  } catch (e) { toast("Erro: " + e.message); }
}
// Faixa vermelha no topo quando o WhatsApp da loja parou (sem sinal 5+ min, desconectado ou avisos presos 10+ min)
let WHATS_FALHA_ANTES = false;
function desenhaWhats() {
  const box = $("whatsAlerta"), w = LOJA.whats; if (!box || !w) return;
  let falha = "";
  if (w.idade_s == null) falha = "sem sinal do programa do WhatsApp no PC do caixa";
  else if (Number(w.idade_s) > 300) falha = `o programa do WhatsApp no PC do caixa não dá sinal há ${Math.round(Number(w.idade_s) / 60)} min (PC desligado ou programa fechado)`;
  else if (w.estado !== "conectado") falha = `WhatsApp da loja ${esc(w.estado || "desconectado")}: abra http://localhost:8787 no PC do caixa e leia o QR`;
  else if (Number(w.presos) > 0) falha = `${w.presos} aviso(s) parados há mais de 10 min na fila`;
  box.innerHTML = falha ? `<div class="mbcard" style="border:2px solid #c62828;background:#fdecea;color:#c62828;font-weight:700">⚠️ Avisos aos clientes NÃO estão saindo: ${falha}.</div>` : "";
  if (falha && !WHATS_FALHA_ANTES) {
    toast("⚠️ WhatsApp da loja parou: avisos aos clientes não estão saindo", 8000); bip();
    // PC do caixa desligado/programa fechado: o próprio programa não consegue avisar, então o painel avisa o celular do Wellington (app ntfy)
    if (w.idade_s == null || Number(w.idade_s) > 300) fetch("https://ntfy.sh/mix-whats-88795e1bcc", { method: "POST", body: "Avisos aos clientes não estão saindo: " + falha.replace(/<[^>]+>/g, "") + ".", headers: { Title: "WhatsApp da loja PAROU (visto pelo painel)", Priority: "high", Tags: "warning" } }).catch(() => {});
  }
  WHATS_FALHA_ANTES = !!falha;
}
// 17/12: os avisos "saiu" vão sozinhos pelo WhatsApp oficial (programa do caixa). O antigo "Avisar em sequência" (wa.me) foi tirado.
function desenhaAvisos() {
  const nr = (LOJA.ents || []).filter(e => e.status !== "entregue").length;
  $("bdRua").textContent = nr || "";
  desenhaAvisoErros();
}
// Item 12 da análise (09/12): 3 de 51 avisos não chegaram (14998 sem FONE:, 15014 e 15061 número sem WhatsApp).
function desenhaAvisoErros() {
  const d = $("lojaAvisoErros"); if (!d) return;
  const l = LOJA.avisoErros || [];
  if (!l.length) { d.innerHTML = ""; return; }
  if (d.contains(document.activeElement)) return; // não apaga o que a pessoa está digitando
  const fmt = f => String(f || "").replace(/^55(\d\d)(\d{5})(\d{4})$/, "($1) $2-$3");
  d.innerHTML = `<div class="mbcard" style="border:2px solid #e67e00"><div class="tit"><b>⚠️ Aviso não chegou ao cliente (${l.length})</b>
    <span class="mini">corrija o celular e o WhatsApp da loja manda de novo sozinho</span></div>
    <table class="tab">${l.map(a => { const e = (LOJA.ents || []).find(x => x.pedido === Number(a.pedido)) || {};
      return `<tr><td>${a.pedido}</td><td>${esc(e.nome || "")}<div class="mini">${a.erro === "sem celular no pedido" ? "pedido sem celular" : "sem WhatsApp: " + esc(fmt(a.fone))} · ${a.saiu ? "saiu" : ""}${a.saiu && a.entregue ? " + " : ""}${a.entregue ? "entregue" : ""}</div></td>
      <td style="white-space:nowrap"><input data-avfone="${a.pedido}" inputmode="tel" placeholder="(83) 9…" style="width:130px;padding:4px;font-size:14px">
      <button class="bt pri" style="padding:4px 10px;font-size:13px" data-avcorr="${a.pedido}">Reenviar</button>
      <button class="bt sec" style="padding:4px 8px;font-size:12px" data-averrok="${a.pedido}" title="Deixar sem aviso">✕</button></td></tr>`; }).join("")}</table></div>`;
  d.querySelectorAll("[data-avcorr]").forEach(b => b.onclick = async () => {
    const n = Number(b.dataset.avcorr), txt = d.querySelector(`[data-avfone="${n}"]`).value;
    try {
      const f = (await sql("select entregas.fone_whats(null, $1) as f", [txt]))[0].f;
      if (!f) return toast("Esse número não parece celular. Digite DDD + 9 dígitos.");
      await sql("insert into entregas.fone_pedido(pedido, fone, por) values ($1, $2, 'gestao') on conflict (pedido) do update set fone = excluded.fone, por = excluded.por, em = now()", [n, f]);
      // "saiu" só faz sentido com o pedido ainda na rua; "entregue" só se foi entregue
      await sql(`update entregas.aviso_cliente set fone = $2, erro = null, tentativas = 0, enviado_em = null, criado_em = now() where pedido = $1 and erro is not null
        and exists (select 1 from entregas.entrega e where e.pedido = $1 and e.status = 'rota')`, [n, f]);
      await sql(`update entregas.aviso_entregue set fone = $2, erro = null, tentativas = 0, enviado_em = null, criado_em = now() where pedido = $1 and erro is not null and status = 'entregue'`, [n, f]);
      await sql("insert into entregas.evento(motoboy, tipo, pedido, dados) values (null,'fone_corrigido',$1,$2::jsonb)", [n, JSON.stringify({ fone: f, por: "gestao" })]).catch(() => {});
      LOJA.avisoErros = l.filter(x => Number(x.pedido) !== n); desenhaAvisoErros();
      toast("📲 Celular corrigido: o WhatsApp da loja reenvia em até 5 min", 4000);
    } catch (e) { toast("Erro: " + e.message); }
  });
  d.querySelectorAll("[data-averrok]").forEach(b => b.onclick = async () => {
    const n = Number(b.dataset.averrok);
    await sql("update entregas.aviso_cliente set erro = 'loja não quis avisar' where pedido = $1 and erro in ('numero sem whatsapp','sem celular no pedido')", [n]).catch(() => {});
    await sql("update entregas.aviso_entregue set erro = 'loja não quis avisar' where pedido = $1 and erro in ('numero sem whatsapp','sem celular no pedido')", [n]).catch(() => {});
    LOJA.avisoErros = l.filter(x => Number(x.pedido) !== n); desenhaAvisoErros();
  });
}
// Link de rastreio (Wellington 07/12): a vendedora passa ao cliente e ele acompanha a entrega em tempo real.
// A página pública só vê ESTE pedido (função entregas.rastreio, usuário rastreio_web sem acesso às tabelas);
// a posição do motoboy só aparece enquanto o pedido está com ele, e o link expira depois da entrega.
const RASTREIO_URL = "https://mxgestao-lang.github.io/mix-live-web/rastreio/?t=";
async function linkRastreio(n, fone, nome) {
  let t;
  try { t = (await sql(`insert into entregas.rastreio_link(pedido, criado_por) values ($1, $2) on conflict (pedido) do update set pedido = excluded.pedido returning token`, [n, "gestao"]))[0].token; }
  catch (e) { return toast("Erro ao gerar o link: " + e.message); }
  const url = RASTREIO_URL + t, primeiro = String(nome || "").trim().split(/\s+/)[0] || "";
  const texto = `Olá${primeiro ? " " + primeiro.charAt(0) + primeiro.slice(1).toLowerCase() : ""}! Aqui é da MIX. Acompanhe a entrega do seu pedido ${n} em tempo real: ${url}`;
  janela(`<h2>🔗 Link de rastreio · pedido ${n}</h2>
    <p class="mini">Mande para o cliente. Ele vê só este pedido: se está separando, a caminho (com o motoboy no mapa e quantas entregas faltam antes da dele) ou entregue. O link para de funcionar 12 h depois da entrega.</p>
    <input id="lkUrl" readonly value="${esc(url)}" style="width:100%;font-size:13px;padding:8px">
    <div class="linha-bt" style="flex-wrap:wrap">
      <button class="bt sec" id="lkCopia">📋 Copiar mensagem</button>
      ${fone ? `<a class="bt sec" style="text-decoration:none;text-align:center" href="${esc(N.linkWhats(fone, texto))}" target="_blank">WhatsApp do cliente</a>` : ""}
      <a class="bt sec" style="text-decoration:none;text-align:center" href="${esc(url)}" target="_blank">Abrir</a>
      <button class="bt pri" id="jNao">Fechar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#lkCopia").onclick = async () => {
      try { await navigator.clipboard.writeText(texto); toast("Mensagem copiada. Cole no WhatsApp."); }
      catch (e) { const i = c.querySelector("#lkUrl"); i.select(); document.execCommand("copy"); toast("Link copiado."); }
    };
  });
}
function esperaMin(d) { const v = JSON.parse(localStorage.getItem("ent_visto") || "{}")[d.pedido]; return v ? Math.round((Date.now() - v) / 60000) : 0; }


/* ================= RETIRADAS NO BALCÃO (Wellington 16/12) =================
   Pedido de retirada: bipa para GUARDAR -> o sistema dá a VAGA (mesmo cliente = mesma vaga).
   Quem vem buscar diz o nº do pedido (ou nome); a confirmação são os 4 últimos números do telefone do cliente.
   A tela mostra a vaga e TODOS os pedidos do cliente; dinheiro/cartão sem pagar trava. Só avisa o cliente se foi Uber/outra pessoa. */
const RET_INICIO = "2026-12-16";
const RET = { lista: [], erro: "" };
const retPor = () => localStorage.getItem("ent_balcao_nome") || "loja";
const retDados = r => Object.assign(N.lerPedido(r), { emissao: r.emissao, vendedor: r.vendedor, ret: r });
const retChave = d => (d.ret && d.ret.cliente_chave) || N.chaveClienteRetirada(d) || ("ped:" + d.pedido);
const retAberta = d => !d.ret.entregue_em;
// emissao do VR vem sem fuso ("2026-12-16 09:11:50", hora de Campina Grande)
const retEmissao = v => { const t = String(v || "").replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"); if (!t) return null; const d = new Date(/[zZ]|[+-]\d\d(:?\d\d)?$/.test(t) ? t : t + "-03:00"); return isNaN(d) ? null : d; };
async function carregaRetiradas() {
  try {
    const rows = await sql(`select p.pedido, p.emissao, p.situacao, p.id_cliente, p.cliente, p.fantasia, p.telefone, p.endereco, p.numero, p.complemento, p.bairro, p.municipio, p.cep, p.observacao, p.vendedor, p.total, p.frete, p.volume,
        r.cliente_chave, r.vaga, r.codigo, r.guardado_em, r.guardado_por, r.codigo_enviado_em, r.codigo_enviado_por, r.vai_passar_em, r.vai_passar_quem, r.vai_passar_por,
        r.pago_em, r.pago_por, r.entregue_em, r.entregue_a, r.entregue_tipo, r.com_codigo, r.entregue_por, r.fica_em
      from entregas.v_pedidos_todos p left join entregas.retirada r on r.pedido = p.pedido
      where p.situacao = 'FINALIZADO'
        and not exists (select 1 from entregas.entrega e where e.pedido = p.pedido and e.status <> 'cancelada')
        and (p.pedido not in (select pedido from entregas.v_pedidos)
          or (select (ev.dados->>'on')::boolean from entregas.evento ev where ev.tipo = 'virou_retirada' and ev.pedido = p.pedido order by ev.em desc limit 1) is true)
        and (r.vaga is not null and r.entregue_em is null
          or r.entregue_em >= (now() at time zone 'America/Fortaleza')::date::timestamp at time zone 'America/Fortaleza'
          or r.entregue_em is null and p.emissao >= greatest(now() at time zone 'America/Fortaleza' - interval '3 days', $1::timestamp))
      order by p.emissao`, [RET_INICIO]);
    RET.lista = rows.map(retDados);
    RET.erro = "";
  } catch (e) { RET.erro = e.message; }
  desenhaRetiradas();
}
function retGrupos() {
  const g = {};
  RET.lista.filter(retAberta).forEach(d => { const k = retChave(d); (g[k] = g[k] || []).push(d); });
  return g;
}
function retLinhaPedido(d, comBotao) {
  const pag = N.PAG_ROTULO[d.pag] || d.pag || "?", trava = N.retiradaTravaPagamento(d.pag, d.ret.pago_em);
  return `<span class="mini">nº <b>${d.pedido}</b> · ${N.brl(d.total)} · ${esc(pag)}${trava ? ' <b style="color:#c62828">💰 pagar no caixa</b>' : d.ret.pago_em ? " ✔ pago" : ""}${d.vendedor ? " · " + esc(d.vendedor) : ""}</span>${comBotao ? ` <button class="bt sec" style="padding:1px 6px;font-size:11px" data-retvira="${d.pedido}">🚚 Virou entrega</button>` : ""}`;
}
function desenhaRetiradas() {
  const el = $("retLista"); if (!el) return;
  $("retQuem").textContent = "👤 No balcão: " + (localStorage.getItem("ent_balcao_nome") || "(toque para dizer quem)");
  if (RET.erro) { el.innerHTML = `<p class="mini" style="color:#c62828">⚠️ ${esc(RET.erro)}</p>`; return; }
  const G = retGrupos(), grupos = Object.entries(G).map(([k, ps]) => ({ k, ps, vaga: (ps.find(p => p.ret.vaga) || { ret: {} }).ret.vaga, d: ps[0] }));
  const caminho = grupos.filter(g => g.ps.some(p => p.ret.vai_passar_em)).sort((a, b) => Math.min(...a.ps.map(p => +new Date(p.ret.vai_passar_em || 8e15))) - Math.min(...b.ps.map(p => +new Date(p.ret.vai_passar_em || 8e15))));
  const guardar = RET.lista.filter(d => retAberta(d) && !d.ret.vaga);
  const naVaga = grupos.filter(g => g.vaga).sort((a, b) => a.vaga - b.vaga);
  const entregues = RET.lista.filter(d => d.ret.entregue_em).sort((a, b) => new Date(b.ret.entregue_em) - new Date(a.ret.entregue_em));
  $("bdRet").textContent = (caminho.length + guardar.length) || "";
  const botoes = g => `<div class="linha-bt" style="margin-top:6px;justify-content:flex-start;gap:6px;flex-wrap:wrap">
      <button class="bt sec" style="padding:4px 8px;font-size:12px" data-retvem="${esc(g.k)}">🚶 Vai passar</button>
      ${g.vaga ? `<button class="bt pri" style="padding:4px 8px;font-size:12px" data-retent="${esc(g.k)}">🤝 Entregar</button>` : ""}</div>`;
  const cartao = (g, extra) => {
    const est = g.vaga ? N.estadoRetirada(g.ps.find(p => p.ret.vaga).ret) : {};
    const cor = est.diaInteiro ? "#c62828" : est.esquecido ? "#e67e00" : "#305186";
    const semVaga = g.ps.filter(p => !p.ret.vaga);
    return `<div class="mbcard" style="border-left:6px solid ${cor}">
      <div class="tit"><span>${g.vaga ? `<b style="font-size:22px;color:${cor}">VAGA ${g.vaga}</b> · ` : ""}<b>${esc(g.d.nome)}</b>${g.ps.length > 1 ? ` <b style="color:#ED2788">· ${g.ps.length} pedidos</b>` : ""}</span>
        <span class="mini">${g.vaga && est.min != null ? (est.diaInteiro ? "⚠️ " : "") + "guardado " + haQuanto(g.ps.find(p => p.ret.vaga).ret.guardado_em) : ""}</span></div>
      ${extra || ""}
      ${g.ps.map(p => `<div>${retLinhaPedido(p, true)}${!p.ret.vaga && g.vaga ? ' <b style="color:#e67e00">⚠️ ainda não guardado</b>' : ""}</div>`).join("")}
      ${semVaga.length && !g.vaga ? `<div class="mini" style="color:#e67e00">⚠️ ainda não guardado na vaga</div>` : ""}
      ${botoes(g)}</div>`;
  };
  let h = "";
  if (caminho.length) h += `<h3>🚶 A caminho <small>(${caminho.length})</small></h3>` + caminho.map(g => {
    const p = g.ps.find(x => x.ret.vai_passar_em);
    return cartao(g, `<div style="background:#fff4e0;border-radius:8px;padding:4px 8px;margin:4px 0">🚶 <b>${esc(p.ret.vai_passar_quem || "vai passar")}</b> <span class="mini">· avisado ${hora(p.ret.vai_passar_em)}${p.ret.vai_passar_por ? " por " + esc(p.ret.vai_passar_por) : ""}</span></div>`);
  }).join("");
  h += `<h3>📦 Para guardar <small>(${guardar.length})</small></h3>` + (guardar.length ? `<div class="mini" style="margin-bottom:6px">Pedido de retirada finalizado e ainda sem vaga. Bipe o papel (ou toque em Guardar) e coloque na vaga que aparecer.</div>` +
    guardar.map(d => `<div class="mbcard"><div class="tit"><span><b>${esc(d.nome)}</b></span><span class="mini">${retEmissao(d.emissao) ? "finalizado " + haQuanto(retEmissao(d.emissao)) : ""}</span></div>${retLinhaPedido(d, true)}
      <div class="linha-bt" style="margin-top:6px;justify-content:flex-start;gap:6px;flex-wrap:wrap"><button class="bt pri" style="padding:4px 10px;font-size:13px" data-retguarda="${d.pedido}">📦 Guardar</button>
      <button class="bt sec" style="padding:4px 8px;font-size:12px" data-retbalcao="${d.pedido}">✔ Já levou (balcão)</button></div></div>`).join("") : `<p class="mini">Nada para guardar.</p>`);
  h += `<h3>✅ Nas vagas <small>(${(n => n + (n === 1 ? " cliente" : " clientes"))(naVaga.length)} · ${(n => n + (n === 1 ? " pedido" : " pedidos"))(naVaga.reduce((t, g) => t + g.ps.length, 0))})</small></h3>` + (naVaga.length ? naVaga.map(g => cartao(g)).join("") : `<p class="mini">Nenhuma vaga ocupada.</p>`);
  h += `<h3>🤝 Entregues hoje <small>(${entregues.length})</small></h3>` + (entregues.length ? `<table class="tab"><tr><th>Hora</th><th>Pedido</th><th>Cliente</th><th>Quem levou</th><th></th></tr>${entregues.map(d => `<tr><td>${hora(d.ret.entregue_em)}</td><td>${d.pedido}</td><td>${esc(d.nome)}</td>
      <td>${esc(d.ret.entregue_a || d.ret.entregue_tipo || "")}</td><td class="mini">${d.ret.entregue_tipo === "virou_entrega" ? "🚚 vai com o motoboy" : d.ret.entregue_tipo === "balcao" ? "no balcão" : d.ret.com_codigo ? "✔ telefone conferido" : '<b style="color:#e67e00">sem conferir</b>'}${d.ret.guardado_em ? " · esperou " + Math.round((new Date(d.ret.entregue_em) - new Date(d.ret.guardado_em)) / 60000) + " min" : ""}</td></tr>`).join("")}</table>` : `<p class="mini">Nenhuma ainda.</p>`);
  el.innerHTML = h;
  el.querySelectorAll("[data-retguarda]").forEach(b => b.onclick = () => retGuardar(Number(b.dataset.retguarda)));
  el.querySelectorAll("[data-retvem]").forEach(b => b.onclick = () => retVaiPassar(b.dataset.retvem));
  el.querySelectorAll("[data-retent]").forEach(b => b.onclick = () => retEntregar(b.dataset.retent, false));
  el.querySelectorAll("[data-retvira]").forEach(b => b.onclick = () => retViraEntrega(Number(b.dataset.retvira)));
  el.querySelectorAll("[data-retbalcao]").forEach(b => b.onclick = () => retJaLevou(Number(b.dataset.retbalcao)));
}
// Vaga que o cliente já ocupa (mesmo cliente = mesma vaga) e os pedidos abertos dele
function retDoCliente(k) {
  const abertos = RET.lista.filter(d => retAberta(d) && retChave(d) === k);
  const comVaga = abertos.find(d => d.ret.vaga);
  return { vaga: comVaga ? comVaga.ret.vaga : null, abertos };
}
async function retPedido(n) {
  let d = RET.lista.find(x => x.pedido === n);
  if (d) return d;
  const rows = await sql(`select p.*, r.cliente_chave, r.vaga, r.codigo, r.guardado_em, r.codigo_enviado_em, r.vai_passar_em, r.vai_passar_quem, r.pago_em, r.entregue_em, r.entregue_a, r.entregue_tipo, r.com_codigo
    from entregas.v_pedidos_todos p left join entregas.retirada r on r.pedido = p.pedido where p.pedido = $1`, [n]);
  return rows[0] ? retDados(rows[0]) : null;
}
async function retGuardar(n) {
  try {
    const d = await retPedido(n); if (!d) return toast("Pedido " + n + " não encontrado");
    if (d.ret.entregue_em) return toast(`Pedido ${n} já foi entregue às ${hora(d.ret.entregue_em)} (${d.ret.entregue_a || ""})`, 5000);
    const k = retChave(d), cli = retDoCliente(k);
    let vaga = d.ret.vaga || cli.vaga;
    if (!vaga) { const oc = (await sql("select distinct vaga from entregas.retirada where entregue_em is null and vaga is not null")).map(r => r.vaga); vaga = N.proximaVaga(oc); }
    await sql(`insert into entregas.retirada(pedido, cliente_chave, vaga, guardado_em, guardado_por) values ($1,$2,$3, now(), $4)
      on conflict (pedido) do update set cliente_chave = excluded.cliente_chave, vaga = coalesce(retirada.vaga, excluded.vaga),
        guardado_em = coalesce(retirada.guardado_em, now()), guardado_por = coalesce(retirada.guardado_por, excluded.guardado_por)`, [n, k, vaga, retPor()]);
    sql("insert into entregas.evento(tipo, pedido, dados) values ('retirada_guardada', $1, $2::jsonb)", [n, JSON.stringify({ vaga, por: retPor() })]).catch(() => {});
    const outros = cli.abertos.filter(x => x.pedido !== n);
    bip();
    janela(`<div style="text-align:center"><div class="mini">Pedido ${n} · ${esc(d.nome)}</div>
      <div style="font-size:64px;font-weight:800;color:#305186;line-height:1.1">VAGA ${vaga}</div>
      ${outros.length ? `<p style="color:#ED2788;font-weight:700">Junto com ${outros.length === 1 ? "o pedido" : "os pedidos"} ${outros.map(x => x.pedido).join(", ")} do mesmo cliente</p>` : ""}
      <p>Escreva <b>VAGA ${vaga}</b> no papel e guarde lá.</p></div>
      <div class="linha-bt"><button class="bt pri" id="jOk">OK</button></div>`, c => { c.querySelector("#jOk").onclick = fechaJanela; });
    await carregaRetiradas(); setTimeout(() => $("retBip") && $("retBip").focus(), 50);
  } catch (e) { toast("Erro: " + e.message, 5000); }
}
function retVaiPassar(k) {
  const ps = RET.lista.filter(d => retAberta(d) && retChave(d) === k); if (!ps.length) return;
  const atual = (ps.find(p => p.ret.vai_passar_em) || { ret: {} }).ret;
  janela(`<h2>🚶 Vai passar para buscar</h2><p class="mini">${esc(ps[0].nome)} · ${ps.map(p => p.pedido).join(", ")}</p>
    <div class="opcoes" style="grid-template-columns:1fr 1fr 1fr"><button class="bt sec" data-q="O próprio cliente">🙋 Ele mesmo</button><button class="bt sec" data-q="Uber / moto">🛵 Uber/moto</button><button class="bt sec" data-q="Outra pessoa">👤 Outra pessoa</button></div>
    <label>Quem vem / detalhe (nome, placa, horário)</label><input id="jQuem" value="${esc(atual.vai_passar_quem || "")}" placeholder="ex.: Uber moto em 15 min">
    <div class="linha-bt">${atual.vai_passar_em ? `<button class="bt sec" id="jLimpa">Não vem mais</button>` : ""}<button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">Salvar</button></div>`, c => {
    const inp = c.querySelector("#jQuem");
    c.querySelectorAll("[data-q]").forEach(b => b.onclick = () => { inp.value = b.dataset.q + (inp.value && !/^(O próprio|Uber|Outra)/.test(inp.value) ? " · " + inp.value : ""); inp.focus(); });
    c.querySelector("#jNao").onclick = fechaJanela;
    const salva = async quem => {
      try {
        for (const p of ps) await sql(`insert into entregas.retirada(pedido, cliente_chave, vai_passar_em, vai_passar_quem, vai_passar_por) values ($1,$2,$3,$4,$5)
          on conflict (pedido) do update set vai_passar_em = excluded.vai_passar_em, vai_passar_quem = excluded.vai_passar_quem, vai_passar_por = excluded.vai_passar_por`, [p.pedido, k, quem == null ? null : new Date().toISOString(), quem, quem == null ? null : retPor()]);
        fechaJanela(); toast(quem == null ? "Tirado de A caminho" : "🚶 Avisado no balcão"); carregaRetiradas();
      } catch (e) { toast("Erro: " + e.message); }
    };
    c.querySelector("#jSim").onclick = () => salva(inp.value.trim() || "Vai passar");
    if (atual.vai_passar_em) c.querySelector("#jLimpa").onclick = () => salva(null);
  });
}
async function retJaLevou(n) {
  if (!await pergunta("Já levou no balcão", `O pedido ${n} saiu na hora (cliente estava na loja)? Ele sai da lista de retiradas.`, "Sim, já levou")) return;
  try {
    await sql(`insert into entregas.retirada(pedido, entregue_em, entregue_tipo, entregue_a, entregue_por) values ($1, now(), 'balcao', 'cliente no balcão', $2)
      on conflict (pedido) do update set entregue_em = now(), entregue_tipo = 'balcao', entregue_a = 'cliente no balcão', entregue_por = excluded.entregue_por`, [n, retPor()]);
    carregaRetiradas();
  } catch (e) { toast("Erro: " + e.message); }
}
// Entrega a quem veio buscar: mostra a vaga e TODOS os pedidos abertos do cliente; cada um sai ou "fica para depois"
function retEntregar(k, foneOk) {
  const ps = RET.lista.filter(d => retAberta(d) && retChave(d) === k); if (!ps.length) return toast("Nada aberto para esse cliente");
  const vaga = (ps.find(p => p.ret.vaga) || { ret: {} }).ret.vaga, d = ps[0];
  const temFone = (d.fones || []).length > 0;
  const linha = p => { const trava = N.retiradaTravaPagamento(p.pag, p.ret.pago_em);
    return `<div style="border:1px solid #ddd;border-radius:8px;padding:6px 8px;margin:4px 0;${trava ? "background:#ffebee" : ""}">
      <label style="display:flex;gap:10px;align-items:center;font-weight:600;text-align:left;margin:0"><input type="checkbox" style="width:24px;height:24px;flex:none;margin:0" data-rp="${p.pedido}" ${trava ? "disabled" : "checked"}> Pedido ${p.pedido} · ${N.brl(p.total)} · ${esc(N.PAG_ROTULO[p.pag] || p.pag || "?")}${p.ret.vaga ? "" : ' <span style="color:#e67e00">(ainda não guardado: procure no balcão)</span>'}</label>
      ${trava ? `<div style="color:#c62828;font-weight:800">⛔ NÃO ENTREGAR: falta pagamento (${esc(N.PAG_ROTULO[p.pag] || "forma não informada")})</div><button class="bt sec" style="padding:3px 8px;font-size:12px" data-rpago="${p.pedido}">💵 Já pagou no caixa</button>` : ""}</div>`; };
  janela(`<div style="text-align:center">${vaga ? `<div style="font-size:56px;font-weight:800;color:#305186;line-height:1.1">VAGA ${vaga}</div>` : ""}<div><b>${esc(d.nome)}</b></div>
    ${ps.length > 1 ? `<p style="color:#fff;background:#ED2788;border-radius:8px;padding:6px;font-weight:800;font-size:18px">⚠️ Este cliente tem ${ps.length} pedidos! Confira todos.</p>` : ""}</div>
    ${ps.map(linha).join("")}
    ${foneOk ? `<p style="color:#0E7C3A;font-weight:700">✔ Telefone conferido</p>` : `<label>Confirmação: 4 últimos números do telefone do cliente</label><input id="jFone" inputmode="numeric" maxlength="4" placeholder="${temFone ? "pergunte a quem veio buscar" : "pedido sem telefone"}">`}
    <label>Quem veio buscar?</label>
    <div class="opcoes" style="grid-template-columns:1fr 1fr"><button class="bt sec" data-t="cliente">🙋 O próprio cliente</button><button class="bt sec" data-t="uber">🛵 Uber / outra pessoa</button></div>
    <input id="jQuem" class="oculto" placeholder="nome ou placa de quem levou (opcional)" value="${esc((ps.find(p => p.ret.vai_passar_quem) || { ret: {} }).ret.vai_passar_quem || "")}">
    <p class="mini" id="jAvisoCli"></p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="jSim">🤝 Entregar marcados</button></div>`, c => {
    let tipo = "";
    c.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { tipo = b.dataset.t; c.querySelectorAll("[data-t]").forEach(x => x.classList.toggle("pri", x === b));
      c.querySelector("#jQuem").classList.toggle("oculto", tipo !== "uber"); if (tipo === "uber") c.querySelector("#jQuem").focus();
      c.querySelector("#jAvisoCli").textContent = tipo === "uber" ? (temFone ? "📲 O cliente vai receber a mensagem de que o pedido foi retirado." : "Pedido sem telefone: não dá para avisar o cliente.") : "Sem mensagem ao cliente (foi ele mesmo)."; });
    c.querySelectorAll("[data-rpago]").forEach(b => b.onclick = async () => {
      const n = Number(b.dataset.rpago);
      try { await sql(`insert into entregas.retirada(pedido, pago_em, pago_por) values ($1, now(), $2) on conflict (pedido) do update set pago_em = now(), pago_por = excluded.pago_por`, [n, retPor()]);
        const p = ps.find(x => x.pedido === n); p.ret.pago_em = new Date().toISOString(); fechaJanela(); retEntregar(k, foneOk); } catch (e) { toast("Erro: " + e.message); }
    });
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#jSim").onclick = async () => {
      const marcados = [...c.querySelectorAll("[data-rp]")].filter(x => x.checked && !x.disabled).map(x => Number(x.dataset.rp));
      const ficam = ps.filter(p => !marcados.includes(p.pedido));
      if (!marcados.length) return toast("Marque pelo menos um pedido");
      if (!tipo) return toast("Diga quem veio buscar: o próprio cliente ou Uber/outra pessoa", 4000);
      let conferiu = !!foneOk;
      if (!conferiu) {
        const q = (c.querySelector("#jFone").value || "").trim();
        conferiu = N.confereFoneFinal(d.fones, q);
        if (!conferiu && !await pergunta("Telefone não confere", q ? `Os números ${q} não batem com o telefone do pedido. Entregar mesmo assim? Fica registrado.` : "Não conferiu o telefone. Entregar mesmo assim? Fica registrado.", "Entregar mesmo assim")) return;
      }
      const quem = c.querySelector("#jQuem").value.trim();
      const entregueA = tipo === "cliente" ? "O próprio cliente" : ["Uber / outra pessoa", quem].filter(Boolean).join(" · ");
      if (ficam.length && !await pergunta("Fica pedido na vaga", `${ficam.length === 1 ? "O pedido " + ficam[0].pedido + " fica" : "Os pedidos " + ficam.map(p => p.pedido).join(", ") + " ficam"} ${vaga ? "na vaga " + vaga : "na loja"} para depois. Confirma?`, "Confirmo, fica")) return;
      try {
        for (const n of marcados) {
          await sql(`insert into entregas.retirada(pedido, cliente_chave, entregue_em, entregue_a, entregue_tipo, com_codigo, entregue_por) values ($1,$2, now(), $3, $4, $5, $6)
            on conflict (pedido) do update set entregue_em = now(), entregue_a = excluded.entregue_a, entregue_tipo = excluded.entregue_tipo, com_codigo = excluded.com_codigo, entregue_por = excluded.entregue_por`,
            [n, k, entregueA, tipo, conferiu, retPor()]);
          sql("insert into entregas.evento(tipo, pedido, dados) values ('retirada_entregue', $1, $2::jsonb)", [n, JSON.stringify({ a: entregueA, tipo, conferiu_fone: conferiu, fica: ficam.map(p => p.pedido), por: retPor() })]).catch(() => {});
        }
        for (const p of ficam) await sql("update entregas.retirada set fica_em = now() where pedido = $1", [p.pedido]).catch(() => {});
        fechaJanela(); toast(`🤝 Entregue${marcados.length > 1 ? "s " + marcados.length + " pedidos" : ""}${ficam.length ? " · " + ficam.length + " fica" + (vaga ? " na vaga " + vaga : "") : ""}`, 5000);
        carregaRetiradas();
        if (tipo === "uber" && temFone) retAvisaCliente(d, marcados, quem); else setTimeout(() => $("retBip") && $("retBip").focus(), 50);
      } catch (e) { toast("Erro: " + e.message, 5000); }
    };
  });
}
// Wellington 16/12: só avisa o cliente quando quem levou foi Uber/outra pessoa (se foi ele mesmo, não precisa, para economizar).
// Vai para a fila entregas.aviso_retirada (o programa do WhatsApp oficial manda quando o modelo estiver aprovado) e, já agora, a loja pode mandar pelo WhatsApp com um toque.
async function retAvisaCliente(d, pedidos, quem) {
  const f = d.fones[0], txt = N.textoRetirado(d.nome, pedidos, quem, new Date());
  await sql(`insert into entregas.aviso_retirada(pedido, fone, quem, texto) select x::int, $2, $3, $4 from jsonb_array_elements_text($1::jsonb) x on conflict (pedido) do nothing`,
    [JSON.stringify(pedidos), "55" + f.ddd + f.numero, quem || null, txt]).catch(e => log("aviso_retirada", e.message));
  janela(`<h2>📲 Avisar o cliente</h2><p class="mini">${esc(d.nome)} · (${f.ddd}) ${esc(f.numero)}</p><textarea id="jTxt" rows="4" style="width:100%">${esc(txt)}</textarea>
    <div class="linha-bt"><button class="bt sec" id="jCopia">📋 Copiar</button><button class="bt pri" id="jZap">WhatsApp</button><button class="bt sec" id="jFecha">Fechar</button></div>`, c => {
    const marca = () => sql("update entregas.aviso_retirada set enviado_em = now(), msg_id = 'manual' where pedido in (select (jsonb_array_elements_text($1::jsonb))::int) and enviado_em is null", [JSON.stringify(pedidos)]).catch(() => {});
    c.querySelector("#jFecha").onclick = fechaJanela;
    c.querySelector("#jCopia").onclick = async () => { try { await navigator.clipboard.writeText(c.querySelector("#jTxt").value); toast("Copiado"); marca(); } catch (e) { toast("Não deu para copiar aqui."); } };
    c.querySelector("#jZap").onclick = () => { window.open(N.linkWhats(f, c.querySelector("#jTxt").value), "_blank"); marca(); fechaJanela(); };
  });
}
// Campo do balcão: leitor USB (bipe do papel), código de 4 números, nº do pedido, nome ou telefone
async function retLido(v) {
  const e = N.entendeBalcao(v);
  if (e.tipo === "codigo") { // 4 números = final do telefone do cliente (já confere); se ninguém tiver, tenta como valor
    const ks = [...new Set(RET.lista.filter(d => retAberta(d) && N.confereFoneFinal(d.fones, e.codigo)).map(retChave))];
    if (!ks.length) { const pv = RET.lista.filter(d => retAberta(d) && retCasa(d, e.codigo)); if (pv.length) { const kv = [...new Set(pv.map(retChave))]; return kv.length === 1 ? retEntregar(kv[0], false) : retEscolhe(kv, pv, false); } }
    if (!ks.length) return toast("Nenhuma retirada aberta com telefone terminado em " + e.codigo, 5000);
    if (ks.length === 1) return retEntregar(ks[0], true);
    return retEscolhe(ks, RET.lista.filter(d => retAberta(d) && ks.includes(retChave(d))), true);
  }
  if (e.tipo === "pedido") {
    for (const n of e.pedidos) {
      const d = RET.lista.find(x => x.pedido === n) || await retPedido(n).catch(() => null);
      if (!d) continue;
      if (d.ret.entregue_em) return toast(`Pedido ${n} já foi entregue às ${hora(d.ret.entregue_em)} (${d.ret.entregue_a || ""})`, 5000);
      if (!d.ret.vaga) return retGuardar(n);
      return retEntregar(retChave(d), false);
    }
    return toast("Pedido não encontrado");
  }
  const achou = RET.lista.filter(d => retAberta(d) && retCasa(d, e.texto));
  const ks = [...new Set(achou.map(retChave))];
  if (!ks.length) return toast("Ninguém com \"" + e.texto + "\" nas retiradas abertas");
  if (ks.length === 1) return retEntregar(ks[0], false);
  retEscolhe(ks, achou, false);
}
function retEscolhe(ks, achou, foneOk) {
  janela(`<h2>Qual cliente?</h2><div class="opcoes" style="grid-template-columns:1fr">${ks.map(k => { const ps = achou.filter(d => retChave(d) === k); const vg = (ps.find(p => p.ret.vaga) || { ret: {} }).ret.vaga;
    return `<button class="bt sec" data-k="${esc(k)}">${vg ? "VAGA " + vg + " · " : ""}${esc(ps[0].nome)} · ${ps.map(p => p.pedido).join(", ")}</button>`; }).join("")}</div><div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button></div>`, c => {
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { fechaJanela(); retEntregar(b.dataset.k, foneOk); });
  });
}
if ($("retBip")) {
  $("retBip").addEventListener("keydown", e => { if (e.key !== "Enter") return; const v = e.target.value.trim(); e.target.value = ""; if (v) retLido(v); });
  $("retCam").onclick = async () => { const lido = await lerCodigo(true); if (lido) retLido(lido); };
  $("retQuem").onclick = () => document.body.classList.contains("so-ret") ? retLogin(true) : janela(`<h2>Quem está no balcão?</h2><input id="jN" value="${esc(localStorage.getItem("ent_balcao_nome") || "")}" placeholder="ex.: Lucas"><div class="linha-bt"><button class="bt pri" id="jS">Salvar</button></div>`, c => {
    const i = c.querySelector("#jN"); setTimeout(() => i.focus(), 50);
    c.querySelector("#jS").onclick = () => { localStorage.setItem("ent_balcao_nome", i.value.trim()); fechaJanela(); desenhaRetiradas(); };
  });
}

// Retirada que virou ENTREGA (Wellington 16/12: hoje o endereço ia num papel de caneta para o motoboy).
// A loja preenche endereço e frete; o pedido entra em Aguardando rota e, quando o motoboy bipar, já cai com o endereço e o frete certos.
async function retViraEntrega(n) {
  let d;
  try { d = await retPedido(n); } catch (e) { return toast("Erro: " + e.message); }
  if (!d) return toast("Pedido " + n + " não encontrado");
  const ja = (await sql("select endereco, bairro, referencia from entregas.endereco_pedido where pedido = $1", [n]).catch(() => []))[0] || {};
  const end0 = ja.endereco || d.endereco || "", bai0 = ja.bairro || d.bairro || "";
  janela(`<h2>🚚 Retirada virou entrega</h2><div class="mini">Pedido ${n} · ${esc(d.nome)} · ${N.brl(d.total)} · ${esc(N.PAG_ROTULO[d.pag] || d.pag || "")}</div>
    ${d.ret && d.ret.vaga ? `<p class="aviso" style="text-align:left">Tire o pedido da <b>VAGA ${d.ret.vaga}</b> e deixe junto das entregas.</p>` : ""}
    <label>Endereço da entrega (rua, número, complemento)</label><input id="veEnd" style="width:100%;font-size:16px;padding:8px" value="${esc(end0)}">
    <label>Bairro</label><input id="veBai" style="width:100%;font-size:16px;padding:8px" value="${esc(bai0)}">
    <label>Referência / recado (opcional)</label><input id="veRef" style="width:100%;font-size:16px;padding:8px" value="${esc(ja.referencia || "")}" placeholder="ex.: casa azul, falar com Maria">
    <label>Valor do frete (R$) <span class="mini">combinado com o cliente; 0 se for grátis</span></label><input id="veFrete" inputmode="decimal" style="width:100%;font-size:16px;padding:8px" placeholder="ex.: 8,00">
    <p class="mini">O frete entra no valor que o motoboy cobra e presta conta.</p>
    <div class="linha-bt"><button class="bt sec" id="jNao">Cancelar</button><button class="bt pri" id="veOk">Mandar para entrega</button></div>`, c => {
    setTimeout(() => c.querySelector("#veEnd").focus(), 50);
    c.querySelector("#jNao").onclick = fechaJanela;
    c.querySelector("#veOk").onclick = async () => {
      const end = c.querySelector("#veEnd").value.trim(), bai = c.querySelector("#veBai").value.trim(), ref = c.querySelector("#veRef").value.trim();
      const fTxt = c.querySelector("#veFrete").value.trim(), frete = fTxt ? Number(fTxt.replace(/[^\d,.]/g, "").replace(",", ".")) : NaN;
      if (!end) return toast("Digite o endereço");
      if (!(frete >= 0 && frete <= 500)) return toast("Informe o valor do frete (0 se for grátis)");
      try {
        await sql(`insert into entregas.endereco_pedido(pedido, endereco, bairro, referencia, por) values ($1,$2,$3,$4,'loja')
          on conflict (pedido) do update set endereco = excluded.endereco, bairro = excluded.bairro, referencia = excluded.referencia, por = 'loja', em = now()`, [n, end, bai || null, ref || null]);
        await sql("insert into entregas.evento(tipo, pedido, dados) values ('frete_informado', $1, $2::jsonb)", [n, JSON.stringify({ frete, por: "loja" })]);
        await sql("insert into entregas.evento(tipo, pedido, dados) values ('virou_entrega', $1, $2::jsonb)", [n, JSON.stringify({ on: true, endereco: end, bairro: bai, frete, por: retPor() })]);
        await sql("insert into entregas.evento(tipo, pedido, dados) values ('virou_retirada', $1, $2::jsonb)", [n, JSON.stringify({ on: false, por: "loja" })]);
        await sql(`insert into entregas.retirada(pedido, entregue_em, entregue_tipo, entregue_a, entregue_por) values ($1, now(), 'virou_entrega', 'Virou entrega', $2)
          on conflict (pedido) do update set entregue_em = now(), entregue_tipo = 'virou_entrega', entregue_a = 'Virou entrega', entregue_por = excluded.entregue_por`, [n, retPor()]);
        fechaJanela(); toast(`🚚 Pedido ${n} foi para Aguardando rota com o endereço e frete ${N.brl(frete)}`, 5000);
        retRecarrega();
      } catch (e) { toast("Erro: " + e.message, 5000); }
    };
  });
}

// Busca da expedição: nome, telefone (parte), valor (R$ 150 = 150,00 a 150,99; 150,50 exato), vendedor(a), nº
function retCasa(d, txt) {
  const t = String(txt || "").trim(), q = N.sem(t), dig = t.replace(/\D/g, "");
  const mv = t.match(/^(?:R\$\s*)?(\d{1,6})(?:[.,](\d{1,2}))?$/i);
  if (mv) {
    const tot = Number(d.total || 0);
    const valorOk = mv[2] != null ? Math.abs(tot - Number(mv[1] + "." + mv[2].padEnd(2, "0"))) < 0.005 : Math.floor(tot) === Number(mv[1]);
    if (valorOk) return true;
    if (mv[2] == null && dig.length >= 4 && (d.fones || []).some(f => (f.ddd + f.numero).includes(dig))) return true;
    return String(d.pedido).includes(dig) && dig.length >= 3;
  }
  if (dig.length >= 4 && /^[\d\s().+-]+$/.test(t)) return (d.fones || []).some(f => (f.ddd + f.numero).includes(dig));
  return q.split(/\s+/).filter(Boolean).every(w => N.sem([d.nome, d.contato, d.vendedor, d.ret && d.ret.vai_passar_quem].join(" ")).includes(w));
}
function retRecarrega() { if (document.body.classList.contains("so-ret")) carregaRetiradas(); else atualizaLoja(); }
let retTimer = null;
function abreRetiradas() {
  carregaScript("lib/html5-qrcode.min.js").catch(() => {}); // já deixa o leitor carregado: a câmera abre na hora
  document.body.classList.add("so-ret");
  // iPhone: "Adicionar à Tela de Início" fica com o nome e o ícone certos
  document.title = "Mix Retiradas";
  const meta = (n, v) => { let m = document.querySelector(`meta[name="${n}"]`); if (!m) { m = document.createElement("meta"); m.name = n; document.head.appendChild(m); } m.content = v; };
  meta("apple-mobile-web-app-title", "Mix Retiradas"); meta("apple-mobile-web-app-capable", "yes"); meta("mobile-web-app-capable", "yes");
  if (!document.querySelector('link[rel="apple-touch-icon"]')) { const l = document.createElement("link"); l.rel = "apple-touch-icon"; l.href = "mix-logo-3d.png"; document.head.appendChild(l); }
  mostra("telaLoja");
  const eu = document.querySelector("#telaLoja .eu"); if (eu) eu.textContent = "🏬 Retiradas · Expedição";
  abaLoja("ret");
  $("lojaAtual").textContent = "carregando…";
  if (!localStorage.getItem("ent_balcao_ok")) retLogin();
  const vai = async () => { await carregaRetiradas(); $("lojaAtual").textContent = "atualizado " + hora(new Date()) + " · a cada 15 s"; };
  vai(); clearInterval(retTimer); retTimer = setInterval(vai, 15000);
}

// Leitor pela câmera no navegador (Safari do iPhone, Chrome). A biblioteca só é baixada na 1ª vez que alguém toca em "Bipar com a câmera".
const _scripts = {};
function carregaScript(src) {
  return _scripts[src] || (_scripts[src] = new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => { delete _scripts[src]; rej(new Error("não carregou " + src)); }; document.head.appendChild(s); }));
}
async function leitorWeb() {
  await carregaScript("lib/html5-qrcode.min.js");
  return new Promise((res, rej) => {
    const ui = document.createElement("div"); ui.id = "leitorWeb";
    ui.innerHTML = `<div class="lw-caixa"><div id="lwCam"></div><p>Aponte para o código do pedido</p><button class="bt sec" id="lwSair">Cancelar</button></div>`;
    document.body.appendChild(ui);
    const F = window.Html5QrcodeSupportedFormats || {};
    const formatos = formatosLeitor().map(f => F[f]).filter(f => f != null);
    // Android/Chrome: usa o leitor do próprio sistema (BarcodeDetector), bem mais rápido; iPhone cai no leitor da biblioteca
    const leitor = new Html5Qrcode("lwCam", { formatsToSupport: formatos, verbose: false, experimentalFeatures: { useBarCodeDetectorIfSupported: true } });
    let fim = false;
    const sair = async v => { if (fim) return; fim = true; try { await leitor.stop(); } catch (e) {} ui.remove(); res(v); };
    ui.querySelector("#lwSair").onclick = () => sair(null);
    const cfg = { fps: 20, disableFlip: true, qrbox: (w, h) => { const l = Math.floor(Math.min(w, h) * 0.85); return { width: l, height: l }; },
      videoConstraints: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 }, advanced: [{ focusMode: "continuous" }] } };
    leitor.start({ facingMode: "environment" }, cfg,
      txt => { if (navigator.vibrate) navigator.vibrate(80); sair(txt); }, () => {})
      .catch(e => { fim = true; ui.remove(); rej(e); });
  });
}

// Expedição: cada um toca no seu nome (tabela entregas.balcao), para o histórico mostrar quem guardou e quem entregou
async function retLogin(trocar) {
  // Wellington 18/12: sem PIN, só tocar no nome (quem guardou/entregou continua gravado)
  let nomes = [];
  try { nomes = (await sql("select nome from entregas.balcao where ativo order by nome")).map(r => r.nome); } catch (e) { return toast("Erro: " + e.message); }
  const bonito = n => n.charAt(0) + n.slice(1).toLowerCase();
  janela(`<h2>🏬 Mix Retiradas</h2><p>Quem está usando? Toque no seu nome.</p>
    <div class="opcoes" style="grid-template-columns:1fr 1fr">${nomes.map(n => `<button class="bt pri" style="padding:18px" data-bn="${esc(n)}">${esc(bonito(n))}</button>`).join("")}</div>
    ${trocar ? `<div class="linha-bt" style="grid-template-columns:1fr"><button class="bt sec" id="jNao">Cancelar</button></div>` : ""}`, c => {
    c.querySelectorAll("[data-bn]").forEach(b => b.onclick = () => {
      localStorage.setItem("ent_balcao_nome", bonito(b.dataset.bn)); localStorage.setItem("ent_balcao_ok", "1");
      aoFecharJanela = null; fechaJanela(); desenhaRetiradas(); toast("Olá, " + bonito(b.dataset.bn) + "!");
    });
    if (trocar) c.querySelector("#jNao").onclick = fechaJanela;
  }, trocar ? null : () => setTimeout(() => { if (!localStorage.getItem("ent_balcao_ok")) retLogin(); }, 300));
}

// ======== Respostas dos clientes ao aviso do WhatsApp oficial (Wellington 17/12) ========
// O cliente responde a mensagem "saiu/entregue"; a Gupshup manda para o programa do caixa, que grava em entregas.whats_resposta.
const respLida = r => r.avisado === true || r.avisado === "t" || r.avisado === "true";
function verRespostas() {
  const l = LOJA.respostas || [];
  const fmt = f => String(f || "").replace(/^55(\d\d)(\d{4,5})(\d{4})$/, "($1) $2-$3");
  const quando = t => new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
  janela(`<h2>💬 Respostas dos clientes</h2><p class="mini">O que os clientes responderam ao aviso do WhatsApp nos últimos 3 dias. Para responder, use o botão WhatsApp (abre a conversa com o cliente).</p>
    ${l.length ? `<table class="tab"><tr><th>Quando</th><th>Cliente</th><th>Mensagem</th><th></th></tr>${l.map(r => `<tr${respLida(r) ? "" : ' style="background:#fff4e5"'}>
      <td>${quando(r.recebido_em)}</td>
      <td><b>${esc(r.nome || "")}</b><div class="mini">${esc(fmt(r.fone))}${r.pedido ? ` · <a href="#" data-rped="${r.pedido}"><b>Ped. ${r.pedido}</b></a>` : ""}</div></td>
      <td>${esc(r.texto || "")}</td>
      <td style="white-space:nowrap"><button class="bt sec" style="padding:3px 8px;font-size:12px" data-rzap="${esc(r.fone || "")}">WhatsApp</button>${respLida(r) ? "" : `<button class="bt pri" style="padding:3px 8px;font-size:12px" data-rlida="${r.id}">✔ Lida</button>`}</td></tr>`).join("")}</table>`
      : `<p class="mini">Nenhuma resposta nos últimos 3 dias.</p>`}
    <div class="linha-bt">${l.some(r => !respLida(r)) ? `<button class="bt sec" id="rTodas">✔ Marcar todas como lidas</button>` : ""}<button class="bt sec" id="jNao">Fechar</button></div>`, c => {
    $("janelaCaixa").classList.add("larga");
    c.querySelector("#jNao").onclick = fechaJanela;
    const lida = async ids => { try { await sql("update entregas.whats_resposta set avisado = true where id = any(string_to_array($1, ',')::bigint[])", [ids.join(",")]); l.forEach(r => { if (ids.includes(Number(r.id))) r.avisado = true; }); verRespostas(); desenhaAlertas(); } catch (e) { toast("Erro: " + e.message); } };
    c.querySelectorAll("[data-rlida]").forEach(b => b.onclick = () => lida([Number(b.dataset.rlida)]));
    const t = c.querySelector("#rTodas"); if (t) t.onclick = () => lida(l.filter(r => !respLida(r)).map(r => Number(r.id)));
    c.querySelectorAll("[data-rzap]").forEach(b => b.onclick = () => abreExterno("https://wa.me/" + b.dataset.rzap));
    c.querySelectorAll("[data-rped]").forEach(a => a.onclick = ev => { ev.preventDefault(); buscaPedido(a.dataset.rped); });
  }, () => $("janelaCaixa").classList.remove("larga"));
}

// ======== Contador de uso das telas do gestor (Wellington 17/12) ========
// Conta quantas vezes cada tela/botão foi aberto por dia em entregas.uso_tela (dia, tela, vezes), para a próxima revisão
// mostrar com números o que é usado e o que não é. Junta na memória e grava a cada 1 min (só no painel da loja).
const USO = {};
function usoTela(t) { if (localStorage.getItem("ent_modo") !== "loja" && !RETIRADAS_MODO()) return; USO[t] = (USO[t] || 0) + 1; }
function RETIRADAS_MODO() { return /[?&]retiradas\b/.test(location.search) || CFG.modo === "retiradas"; }
async function gravaUso() {
  const l = Object.entries(USO); if (!l.length) return;
  l.forEach(([t]) => delete USO[t]);
  try {
    await sql(`insert into entregas.uso_tela (dia, tela, vezes) select (now() at time zone 'America/Fortaleza')::date, x.t, x.n
      from jsonb_to_recordset($1::jsonb) as x(t text, n int)
      on conflict (dia, tela) do update set vezes = entregas.uso_tela.vezes + excluded.vezes, ultimo_em = now()`, [JSON.stringify(l.map(([t, n]) => ({ t, n })))]);
  } catch (e) { l.forEach(([t, n]) => USO[t] = (USO[t] || 0) + n); }
}
setInterval(gravaUso, 60000);
window.addEventListener("pagehide", gravaUso);
// Conta sem mexer em cada função: embrulha as telas principais.
[["abaLoja", a => "aba_" + a], ["buscaPedido", () => "pesquisa_pedido"], ["custosJanela", () => "custos"], ["relatorio", s => s === true ? "abastecimentos" : "relatorio"],
 ["frotaJanela", () => "manutencao_oleo"], ["lancaDespesa", () => "lancar_despesa"], ["conferenciaEnderecos", () => "conferencia_enderecos"], ["telaCheia", on => on ? "tela_cheia" : null],
 ["abrirSeguiu", () => "seguiu_a_rota"], ["detalhePrestacao", () => "prestacao_motoboy"], ["mudarEndereco", () => "mudar_endereco"], ["moverPinoGestor", () => "mover_pino"],
 ["virouRetirada", () => "virou_retirada"], ["jaEntregues", ns => ns.length > 1 ? "baixa_varios" : "entregue_por_fora"], ["verFoto", () => "ver_foto"], ["focaMotoboy", () => "foco_motoboy"],
 ["mudaModoMapa", d => d ? "mapa_entregas_dia" : "mapa_rota_atual"], ["mandaRecado", () => "recado"], ["passarEntregas", () => "passar_entregas"], ["marcaPrioridade", () => "prioridade"],
 ["zapMotoboy", () => "whatsapp_motoboy"], ["prestarLido", () => "prestacao_bipe"], ["verRespostas", () => "respostas_clientes"]
].forEach(([nome, rot]) => {
  const f = globalThis[nome]; if (typeof f !== "function") return;
  const emb = function (...a) { try { const t = rot(...a); if (t) usoTela(t); } catch (e) {} return f.apply(this, a); };
  globalThis[nome] = emb; // funções do script clássico ficam no objeto global: quem chama pelo nome passa a contar
});
