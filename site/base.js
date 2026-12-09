/* Página própria dos pedidos do site: o mínimo do painel (banco, janelas, avisos). Usa a mesma conexão
   cifrada do painel da loja (config.js do gestor) e a mesma senha de acesso; no mesmo computador fica lembrada. */
const CFG = window.ENTREGAS_CONFIG || {};
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function conexao() { return CFG.db || localStorage.getItem("ent_db") || ""; }
async function sql(query, params = []) {
  const conn = conexao();
  if (!conn) throw new Error("Banco não configurado neste computador.");
  const host = new URL(conn.replace(/^postgres(ql)?:/, "https:")).hostname;
  let r;
  try {
    r = await fetch("https://" + host + "/sql", { method: "POST",
      headers: { "Neon-Connection-String": conn, "Neon-Raw-Text-Output": "true", "Neon-Array-Mode": "false" },
      body: JSON.stringify({ query, params: params.map(p => p == null ? null : String(p)) }) });
  } catch (e) { throw new Error("sem internet"); }
  const j = await r.json().catch(() => ({ message: "resposta inválida" }));
  if (!r.ok) throw new Error(j.message || ("erro " + r.status));
  return j.rows || [];
}
function toast(t, ms = 3000) { const el = $("toast"); el.textContent = t; el.classList.remove("oculto"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add("oculto"), ms); }
let aoFecharJanela = null;
function janela(html, aoMontar, aoFechar) {
  if (aoFecharJanela) { const f = aoFecharJanela; aoFecharJanela = null; f(); }
  $("janelaCaixa").innerHTML = html; $("janela").classList.remove("oculto");
  aoFecharJanela = aoFechar || null;
  if (aoMontar) aoMontar($("janelaCaixa"));
}
function fechaJanela() {
  $("janela").classList.add("oculto"); $("janelaCaixa").innerHTML = "";
  if (aoFecharJanela) { const f = aoFecharJanela; aoFecharJanela = null; f(); }
}
$("janela").addEventListener("click", e => { if (e.target.id === "janela") fechaJanela(); });
function pergunta(titulo, texto, sim = "Sim", nao = "Cancelar") {
  return new Promise(res => janela(`<h2>${esc(titulo)}</h2><p>${esc(texto)}</p><div class="linha-bt"><button class="bt sec" id="jNao">${esc(nao)}</button><button class="bt pri" id="jSim">${esc(sim)}</button></div>`, c => {
    c.querySelector("#jNao").onclick = () => { fechaJanela(); res(false); };
    c.querySelector("#jSim").onclick = () => { aoFecharJanela = null; fechaJanela(); res(true); };
  }, () => res(false)));
}
async function abreConexaoCifrada() {
  const c = CFG.dbCifrado;
  if (!c || conexao()) return;
  const b = t => Uint8Array.from(atob(t), ch => ch.charCodeAt(0));
  for (;;) {
    const senha = await new Promise(res => janela(`<h2>🔒 Pedidos do site</h2><p>Digite a senha de acesso da loja (a mesma do painel de entregas).</p>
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
    } catch (e) { toast("Senha errada"); }
  }
}
async function iniciaSite() { await abreConexaoCifrada(); window.SiteMix.carrega(); }
