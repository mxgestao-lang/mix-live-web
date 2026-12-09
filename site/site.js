/* ================================================================
   🛒 Pedidos do site (loja online Mobile Sim) -> pedido de atacarejo no VR
   - Lê os pedidos pela API do Sim Services com o login da loja (digitado aqui,
     a senha não fica guardada; só o acesso da sessão, até fechar o navegador).
   - "Importar para o atacarejo": escolhe a vendedora e manda pela MESMA fila do
     Mix FV (vr.fv_envio). O servidor da loja cria o pedido no VR em DIGITANDO em
     até 1 minuto; depois é só imprimir e finalizar no VR como os outros.
   - O código do produto no site (sku) é o código do VR. O site não manda o preço
     de cada item: usa o preço do VR e, se o site cobrou menos, dá o desconto para
     o total bater com o do site (frete entra como item FRETE).
   - Cliente: acha pelo CPF (histórico de pedidos na nuvem); o servidor também
     procura o CPF no cadastro do VR. Sem cadastro: Consumidor Final com nome,
     CPF e telefone na observação.
   ================================================================ */
(function () {
  const API = "https://api.mobilesim.com.br";
  const LOJA_SITE = "1413";           // loja MIX na Mobile Sim (header "stores")
  const ID_FRETE = 11575;              // produto FRETE do VR
  const CLIENTE_FINAL = 300;           // CONSUMIDOR FINAL
  const SIM = {                        // caminhos do Sim Services (assets/callbacks_v111.json do painel)
    login: "/simservices/v1.01/login",
    pedidos: "/simservices/v1.04/orders",
    itens: "/simservices/v1.00/order",
    detalhe: "/simservices/v1.00/order/detail",
    iniciar: "/simservices/v1.00/order/start",
    validar: "/simservices/v1.00/order/item/validate",
    concluir: "/simservices/v1.01/order/done",
  };
  // status da Mobile Sim (conferido 09/12 com o painel): 0 À separar, 1 Em andamento, 2 Separado; 5/6/7 = encerrados
  const ABAS_SITE = [{ st: 0, nome: "À separar" }, { st: 1, nome: "Em andamento" }, { st: 2, nome: "Separado" }];
  const SK = "site_sessao";            // sessionStorage: some quando fecha o navegador

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = v => "R$ " + Number(v || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const so = s => String(s || "").replace(/\D/g, "");
  const r2 = v => Math.round(Number(v) * 100) / 100;
  const sessao = () => { try { return JSON.parse(sessionStorage.getItem(SK) || "null"); } catch (e) { return null; } };

  /* ---------------- API Mobile Sim ---------------- */
  class SemLogin extends Error {}
  async function simReq(caminho, { metodo = "GET", cab = {}, corpo = null, semSessao = false, manter = false } = {}) {
    const s = sessao();
    if (!semSessao && !s) throw new SemLogin("Entre com o login do Sim Services");
    const h = Object.assign({ "Content-Type": "application/json" }, semSessao ? {} : s.cab, cab);
    let r;
    try { r = await fetch(API + caminho, { method: metodo, headers: h, body: corpo == null ? undefined : JSON.stringify(corpo) }); }
    catch (e) { throw new Error("sem internet ou Mobile Sim fora do ar"); }
    const j = await r.json().catch(() => null);
    if (!j) throw new Error("resposta inválida da Mobile Sim (" + r.status + ")");
    if (j.cod && ![100, 200].includes(Number(j.cod))) { // a Mobile Sim responde cod 100 quando dá certo
      if (/token|login|autoriz|expir/i.test(j.msg || "") || j.cod === 401) { if (!semSessao && !manter) sessionStorage.removeItem(SK); throw new SemLogin(j.msg || "login expirou"); }
      throw new Error(j.msg || ("erro " + j.cod));
    }
    return j.return;
  }
  // Login igual ao painel (conferido no código do Sim Services 09/12): POST {user, password} devolve token (JWT) e utoken.
  // O painel manda o cabeçalho "token" = utoken e "Authorization" = "Bearer " + token. Se não passar, tenta as outras formas.
  async function simLogin(usuario, senha) {
    const ret = await simReq(SIM.login, { metodo: "POST", corpo: { user: usuario, password: senha }, semSessao: true });
    if (!ret || !(ret.token || ret.utoken)) throw new Error("usuário ou senha não conferem");
    const formas = [];
    if (ret.utoken && ret.token) formas.push({ token: ret.utoken, Authorization: "Bearer " + ret.token });
    if (ret.token) formas.push({ token: ret.token, Authorization: "Bearer " + ret.token });
    if (ret.utoken) formas.push({ token: ret.utoken });
    let erro = null;
    for (const cab of formas) {
      sessionStorage.setItem(SK, JSON.stringify({ cab, em: Date.now(), usuario, nome: ret.name || usuario }));
      try { await simReq("/simservices/v1.01/orders/totalizers", { cab: { stores: LOJA_SITE, type: "0", filter: "" }, manter: true }); return; }
      catch (e) { erro = e; }
    }
    sessionStorage.removeItem(SK);
    throw erro || new Error("login não aceito");
  }
  async function pedidosSite(st) {
    // a lista vem de 5 em 5, do mais antigo para o mais novo; a próxima página pede last-order-id + last-order-schedule (data agendada) do último
    const todos = []; let ultimo = "0", agenda = "";
    for (let i = 0; i < 60; i++) {
      let ret;
      try { ret = await simReq(SIM.pedidos, { cab: { stores: LOJA_SITE, mode: "-1", status: String(st), filter: "", "last-order-schedule": agenda, "last-order-id": ultimo } }); }
      catch (e) { if (e instanceof SemLogin) throw e; if (/nenhum pedido/i.test(e.message || "") || todos.length) break; throw e; } // "Nenhum pedido encontrado" = fim da lista
      const novos = (ret || []).filter(p => !todos.some(t => t.id === p.id));
      if (!novos.length) break;
      todos.push(...novos);
      const u = novos[novos.length - 1]; ultimo = String(u.id); agenda = String(u.scheduled_date || "");
    }
    return todos.sort((a, b) => b.id - a.id); // mais novo primeiro
  }
  const itensSite = id => simReq(SIM.itens, { cab: { id: String(id) } });
  SIM.conferir = "/simservices/v1.00/toValidate";
  SIM.pagamento = "/simservices/v1.01/communicatesEsitef";
  // preço que o site cobrou de cada item (vem na conferência por código de barras); sem ele, usa o do VR
  async function precoSite(id, item) {
    if (!item.code) return null;
    try { const r = await simReq(SIM.conferir, { cab: { store: LOJA_SITE, id: String(id), barcode: String(item.code) } }); return r && Number(r.sku) === Number(item.sku) && r.price > 0 ? Number(r.price) : null; }
    catch (e) { if (e instanceof SemLogin) throw e; return null; }
  }
  // Separar e concluir na Mobile Sim, os mesmos passos do painel de separação:
  // iniciar -> conferir e validar cada item -> pagamento (eSitef) -> concluir.  aviso(t) mostra o andamento.
  async function separaEConclui(id, aviso = () => {}) {
    const corpo = { order_id: Number(id) }, loja = { store: LOJA_SITE };
    const itens = (await itensSite(id)) || [];
    if (itens.some(i => Number(i.status) === 0)) { aviso("iniciando a separação…"); await simReq(SIM.iniciar, { metodo: "POST", cab: loja, corpo }).catch(e => { if (!/separa|inici|andamento/i.test(e.message)) throw e; }); }
    for (const [k, i] of itens.entries()) {
      if (Number(i.status) === 1 || !(Number(i.count) > 0)) continue; // já conferido
      aviso("conferindo item " + (k + 1) + " de " + itens.length + "…");
      if (i.code) await simReq(SIM.conferir, { cab: { store: LOJA_SITE, id: String(id), barcode: String(i.code) } });
      await simReq(SIM.validar, { metodo: "POST", corpo: { order_id: Number(id), sku: Number(i.sku) } });
    }
    aviso("confirmando o pagamento…"); await simReq(SIM.pagamento, { metodo: "POST", cab: loja, corpo });
    aviso("concluindo a separação…"); await simReq(SIM.concluir, { metodo: "POST", cab: loja, corpo });
  }
  // Finalizar no site (testado 09/12): entrega -> /driver/delivered ("Entrega finalizada", status 5); retirada -> /order/pickedup ("Retirada finalizada", status 6).
  // O PDV deixa o pedido em status 3 (integração do caixa, com cupom); pelo botão não sai cupom.
  async function finalizaSite(p, aviso = () => {}) {
    if (Number(p.status) !== 2) await separaEConclui(p.id, aviso);
    aviso("finalizando no site…");
    const entrega = Number(p.destiny_type) === 1;
    await simReq(entrega ? "/simservices/v1.00/driver/delivered" : "/simservices/v1.00/order/pickedup", { metodo: "POST", cab: { store: LOJA_SITE }, corpo: { order_id: Number(p.id) } });
  }

  /* ---------------- nuvem (Neon) ---------------- */
  const uuidSite = id => "5173e000-0000-4000-8000-" + String(id).padStart(12, "0");
  let VENDEDORAS = null;
  async function vendedoras() {
    if (!VENDEDORAS) VENDEDORAS = await sql("select distinct on (id_vendedor) id_vendedor, nome from vr.fv_vendedor where not coalesce(so_meta,false) order by id_vendedor, id");
    return VENDEDORAS;
  }
  async function precosVR(skus) {
    if (!skus.length) return {};
    const rows = await sql("select sku, nome, preco_un, estoque_loja, ativo from vr.fv_catalogo where sku = any($1::text[])", ["{" + skus.join(",") + "}"]);
    const m = {}; rows.forEach(r => m[r.sku] = r); return m;
  }
  async function clientePorCpf(cpf) {
    const d = so(cpf).replace(/^0+/, "");
    if (d.length < 9) return null;
    const r = await sql(`select id, nome from (
        select id_cliente id, cliente nome, 1 o, datahoraemissao dt from vr.ped_atac where cnpj::text = $1 and id_cliente not in (1,300,800)
        union all select id_vr, coalesce(razao, fantasia), 2, null from vr.fv_cliente_credito where ltrim(regexp_replace(documento::text,'\\D','','g'),'0') = $1
      ) x order by o, dt desc nulls last limit 1`, [d]);
    return r[0] || null;
  }
  async function situacaoVR(ids) {
    if (!ids.length) return {};
    const rows = await sql(`select e.numero_app, e.status, e.id_venda_vr, e.erro, e.payload->>'vendedora' vendedora, e.criado_em, p.situacao
        from vr.fv_envio e left join vr.ped_atac p on p.id = e.id_venda_vr
       where e.pedido_app = any($1::uuid[])`, ["{" + ids.map(uuidSite).join(",") + "}"]);
    const m = {}; rows.forEach(r => m[r.numero_app] = r); return m;
  }

  /* ---------------- monta o pedido ---------------- */
  // Endereço do site "R. Luís Mota, 424, Bodocongó, 58430-710, Campina Grande - PB" -> "R. LUIS MOTA, 424 - BODOCONGO"
  // (formato END: RUA, NÚMERO - BAIRRO que o Mix Entregas lê; CEP e cidade saem)
  function enderecoSite(a) {
    const semAcento = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
    let partes = String(a || "").split(",").map(x => x.trim()).filter(Boolean);
    partes = partes.filter(x => !/^\d{5}-?\d{3}$/.test(x) && !/^[^,]+?\s*-\s*[A-Z]{2}$/i.test(x) && !/^CAMPINA\s*GRANDE$/i.test(semAcento(x)));
    if (partes.length >= 3) return semAcento(partes.slice(0, -1).join(", ") + " - " + partes[partes.length - 1]);
    return semAcento(partes.join(", "));
  }
  // Forma de pagamento do site -> o que vai no pedido (PGTO:) e o que a tela mostra.
  // Online (já pago no site) -> "PAGO NO SITE - NAO COBRAR" (motoboy não cobra). Na entrega -> PIX / CARTAO / DINHEIRO com troco.
  const semAc = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  function pagamento(p) {
    const m = semAc(p.payment_method), troco = Number(p.cash_change || 0);
    const total = r2(Number(p.total_value || 0) + Number(p.freight_value || 0));
    if (Number(p.is_payment_online) === 1) {
      const meio = /PIX/.test(m) ? "Pix" : /CART|CRED|DEB/.test(m) ? "cartão" : "online";
      return { tipo: "pago", tela: "✅ Já pago no site (" + meio + ")", pgto: "PAGO NO SITE - NAO COBRAR" };
    }
    if (/PIX/.test(m)) return { tipo: "pix", tela: "💠 PIX na entrega: " + brl(total), pgto: "PIX NA ENTREGA - COBRAR " + brl(total).toUpperCase() };
    if (/CART|CRED|DEB|MAQUIN/.test(m)) { const q = /DEB/.test(m) ? "DEBITO" : /CRED/.test(m) ? "CREDITO" : ""; return { tipo: "cartao", tela: "💳 Cartão na entrega" + (q ? " (" + q.toLowerCase() + ")" : "") + ": " + brl(total), pgto: "CARTAO " + q + " NA ENTREGA - COBRAR " + brl(total).toUpperCase() }; }
    if (/DINHEIRO|ESPECIE/.test(m)) {
      const mt = m.match(/TROCO\s*(?:PARA|P\/?)?\s*R?\$?\s*([\d.,]+)/); const para = troco > 0 ? troco : mt ? Number(mt[1].replace(/\./g, "").replace(",", ".")) : 0;
      const trocoTxt = para > total ? " - TROCO PARA " + brl(para).toUpperCase() : "";
      return { tipo: "dinheiro", tela: "💵 Dinheiro na entrega: " + brl(total) + (para > total ? " (troco para " + brl(para) + " = levar " + brl(para - total) + ")" : ""), pgto: "DINHEIRO NA ENTREGA - COBRAR " + brl(total).toUpperCase() + trocoTxt };
    }
    return { tipo: "", tela: "❓ " + (p.payment_method || "forma de pagamento não informada"), pgto: semAc(p.payment_method) };
  }
  const FALTA = { 1: "SUBSTITUIR POR PRODUTO SIMILAR E DE PRECO SEMELHANTE", 2: "EXCLUIR O ITEM DA COMPRA", 3: "DESEJA RECEBER O CONTATO" };
  function observacao(p, cli, itens = []) {
    const entrega = Number(p.destiny_type) === 1;
    const pg = pagamento(p).pgto;
    const l = [entrega ? "ENTREGA" : "RETIRADA"];
    if (entrega && p.address) l.push("END: " + enderecoSite(p.address));
    if (pg) l.push("PGTO: " + pg);
    if (p.contact_user) l.push("FONE: " + p.contact_user);
    if (!cli) l.push("CLIENTE: " + String(p.name_user || "").toUpperCase() + (p.cpf_user ? " CPF " + p.cpf_user : ""));
    l.push("SITE #" + p.id + (p.scheduled_date ? " " + p.scheduled_date.split("-").reverse().join("/") + " " + (p.scheduled_start_time || "").slice(0, 5) + "-" + (p.scheduled_end_time || "").slice(0, 5) : ""));
    if (p.note_order && String(p.note_order).trim()) l.push("OBS DO CLIENTE: " + String(p.note_order).trim().toUpperCase());
    itens.filter(i => i.obs && String(i.obs).trim()).forEach(i => l.push("OBS " + String(i.name || i.sku).toUpperCase() + ": " + String(i.obs).trim().toUpperCase()));
    const f = FALTA[Number(p.rupture_items)];
    if (f) l.push("SE FALTAR PRODUTO: " + f + (p.rupture_items_comp ? " - " + String(p.rupture_items_comp).toUpperCase() : ""));
    if (Number(p.fiscal_cpf) === 1 && p.cpf_user) l.push("CPF NA NOTA: " + p.cpf_user);
    return l.join("\n");
  }
  // itens do site + preço do VR; desconto para o total bater com o site (nunca aumenta preço)
  function montaPayload(p, itens, precos, idVend, nomeVend, cli, usarTotalSite) {
    const lin = itens.filter(i => Number(i.count) > 0).map(i => {
      const c = precos[String(i.sku)];
      const ps = i.preco_site > 0 ? Number(i.preco_site) : null;
      return { id_produto: Number(i.sku), emb: 1, qtd: Number(i.count), preco: ps != null ? ps : (c ? Number(c.preco_un) : null), preco_vr: c ? Number(c.preco_un) : null, do_site: ps != null, descricao: c ? c.nome : i.name, falta: !c, kg: Number(i.is_kg) === 1 };
    });
    const frete = Number(p.freight_value || 0);
    if (frete > 0) lin.push({ id_produto: ID_FRETE, emb: 1, qtd: 1, preco: frete, descricao: "FRETE", do_site: true });
    const somaVR = r2(lin.reduce((s, i) => s + (i.preco || 0) * i.qtd, 0));
    const totalSite = r2(Number(p.total_value || 0) + frete);
    let desc = 0;
    // total_value 0 com item = site sem preço do item (pedido de teste antigo): não dá desconto, senão o frete sai descontado
    if (usarTotalSite && Number(p.total_value || 0) > 0 && totalSite > 0 && somaVR > totalSite + 0.009) desc = Math.round((1 - totalSite / somaVR) * 1e6) / 1e4; // %, 4 casas
    const payload = {
      id_loja: 1, id_vendedor: idVend, vendedora: nomeVend, id_cliente: cli ? Number(cli.id) : CLIENTE_FINAL,
      cpf: so(p.cpf_user) || null, observacao: observacao(p, cli, itens), desconto_pct: desc, prazo_dias: 0,
      total_app: totalSite, origem: "site", site_pedido: p.id,
      itens: lin.map(i => ({ id_produto: i.id_produto, emb: i.emb, qtd: i.qtd, preco: i.preco, descricao: i.descricao })),
    };
    return { payload, lin, somaVR, totalSite, desc };
  }

  /* ---------------- tela ---------------- */
  let ABA = 0, LISTA = [], SIT = {};
  // Pedido novo: confere a cada 60 s (só na etapa À separar) e toca um sinal quando aparece um número que ainda não tinha visto
  const VISTOS_K = "site_vistos";
  let audio = null;
  function bip() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume();
      [0, 0.35, 0.7].forEach((t, k) => { const o = audio.createOscillator(), g = audio.createGain(); o.type = "sine"; o.frequency.value = k === 2 ? 1320 : 880;
        g.gain.setValueAtTime(0.0001, audio.currentTime + t); g.gain.exponentialRampToValueAtTime(0.5, audio.currentTime + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + t + 0.3);
        o.connect(g); g.connect(audio.destination); o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.32); });
    } catch (e) {}
  }
  if (typeof document !== "undefined") {
  document.addEventListener("click", () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch (e) {} }, { once: true });
  function confereNovos(lista) {
    const vistos = JSON.parse(localStorage.getItem(VISTOS_K) || "null");
    const ids = lista.map(p => p.id);
    if (vistos) {
      const novos = lista.filter(p => !vistos.includes(p.id));
      if (novos.length) {
        bip(); setTimeout(bip, 2500);
        toast("🛒 Pedido novo do site: " + novos.map(p => p.id + " " + (p.name_user || "")).join(", "), 10000);
        try { if (window.Notification && Notification.permission === "granted") new Notification("Pedido novo do site", { body: novos.map(p => p.id + " · " + p.name_user + " · " + brl(Number(p.total_value || 0) + Number(p.freight_value || 0))).join("\n") }); } catch (e) {}
        document.title = "🔔 (" + novos.length + ") Pedidos do site";
      }
    }
    localStorage.setItem(VISTOS_K, JSON.stringify([...new Set((vistos || []).concat(ids))].slice(-500)));
  }
  setInterval(async () => {
    if (!sessao() || document.querySelector("#janela:not(.oculto)")) return;
    try { const l = await pedidosSite(0); confereNovos(l); if (ABA === 0) { LISTA = l; SIT = await situacaoVR(l.map(p => p.id)).catch(() => SIT); desenha(); } }
    catch (e) {}
  }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) document.title = "Pedidos do site"; });
  }
  function caixa() { return document.getElementById("lojaSite"); }
  async function carrega() {
    const el = caixa(); if (!el) return;
    if (!sessao()) return telaLogin(el);
    el.innerHTML = `<div class="mini">carregando pedidos do site…</div>`;
    try {
      LISTA = await pedidosSite(ABA);
      if (ABA === 0) confereNovos(LISTA);
      if (window.Notification && Notification.permission === "default") Notification.requestPermission().catch(() => {});
      SIT = await situacaoVR(LISTA.map(p => p.id)).catch(() => ({}));
      desenha();
    } catch (e) {
      if (e instanceof SemLogin) return telaLogin(el, e.message);
      el.innerHTML = `<div class="vazio">⚠️ ${esc(e.message)}<br><button class="bt sec" id="stDeNovo">Tentar de novo</button></div>`;
      el.querySelector("#stDeNovo").onclick = carrega;
    }
  }
  function telaLogin(el, msg) {
    el.innerHTML = `<div class="card"><div class="cli">Entrar no Sim Services</div>
      <div class="mini" style="margin:4px 0 8px">Use o mesmo usuário e senha do painel de separação do site. A senha não fica guardada.</div>
      ${msg ? `<div class="aviso" style="text-align:left">${esc(msg)}</div>` : ""}
      <form id="stLogin" autocomplete="on"><input id="stUsu" placeholder="Usuário" autocomplete="username" style="width:100%;margin-bottom:6px">
      <input id="stSenha" type="password" placeholder="Senha" autocomplete="current-password" style="width:100%;margin-bottom:8px">
      <button class="bt pri" type="submit" style="width:100%">Entrar</button></form></div>`;
    el.querySelector("#stLogin").onsubmit = async ev => {
      ev.preventDefault();
      const b = ev.target.querySelector("button"); b.disabled = true; b.textContent = "Entrando…";
      try { await simLogin(el.querySelector("#stUsu").value.trim(), el.querySelector("#stSenha").value); carrega(); }
      catch (e) { telaLogin(el, e.message); }
    };
  }
  function selo(p) {
    const s = SIT[p.id];
    if (!s) return "";
    if (s.status === "enviado" && s.id_venda_vr) return `<span class="pag dinheiro">✅ No VR: pedido ${esc(s.id_venda_vr)}${s.situacao ? " (" + esc(s.situacao) + ")" : ""}${s.vendedora ? " · " + esc(s.vendedora) : ""}</span>`;
    if (s.status === "erro") return `<span class="pag ver">⚠️ Erro ao criar no VR: ${esc(s.erro || "")}</span>`;
    return `<span class="pag pix">⏳ Indo para o VR (até 1 min)…</span>`;
  }
  // Filtro por data agendada (De/Até, guardado no navegador) e pedidos ocultados à mão (ex.: já vendidos no PDV)
  const hojeISO = (d = 0) => { const t = new Date(Date.now() + d * 864e5 - new Date().getTimezoneOffset() * 6e4); return t.toISOString().slice(0, 10); };
  const filtro = () => Object.assign({ de: hojeISO(-3), ate: "", ocultos: false }, JSON.parse(localStorage.getItem("site_filtro") || "{}"));
  const ocultos = () => JSON.parse(localStorage.getItem("site_ocultos") || "{}");
  function visiveis() {
    const f = filtro(), oc = ocultos();
    return LISTA.filter(p => { const d = String(p.scheduled_date || ""); return (!f.de || d >= f.de) && (!f.ate || d <= f.ate) && (f.ocultos || !oc[p.id]); });
  }
  function desenha() {
    const el = caixa(); if (!el) return;
    const f = filtro(), oc = ocultos(), VIS = visiveis();
    const abas = ABAS_SITE.map(a => `<button class="bt ${a.st === ABA ? "pri" : "sec"}" data-st="${a.st}" style="padding:6px 10px;font-size:13px">${a.nome}</button>`).join(" ");
    const cards = VIS.map(p => {
      const s = SIT[p.id], noVR = s && s.status !== "erro";
      return `<div class="card" data-id="${p.id}">
        <div class="l1"><span class="num">Site ${esc(p.id)}</span><b>${brl(Number(p.total_value || 0) + Number(p.freight_value || 0))}</b></div>
        <div class="cli">${esc(p.name_user)}</div>
        <div class="ref">${Number(p.destiny_type) === 1 ? "🛵 Entrega" : "🏪 Retirada"} · ${esc((p.scheduled_date || "").split("-").reverse().join("/"))} ${esc((p.scheduled_start_time || "").slice(0, 5))} · ${esc(p.total_items)} itens</div>
        <div style="margin:4px 0"><span class="pag ${pagamento(p).tipo || "ver"}">${esc(pagamento(p).tela)}</span></div>
        ${Number(p.destiny_type) === 1 && p.address ? `<div class="end">${esc(p.address)}</div>` : ""}
        <div class="ref">📞 ${esc(p.contact_user || "")} · CPF ${esc(p.cpf_user || "")}</div>
        ${p.note_order ? `<div class="obs">${esc(p.note_order)}</div>` : ""}
        <div style="margin:6px 0">${selo(p)}</div>
        <div class="botoes" style="grid-template-columns:1fr 1fr">
          <button class="bt ${noVR ? "sec" : "pri"}" data-imp="${p.id}">${noVR ? "🔁 Ver importação" : "📥 Importar para o atacarejo"}</button>
          ${noVR && s.status === "enviado" ? `<button class="bt az" data-sep="${p.id}">🏁 Finalizar no site</button>` : `<button class="bt sec" disabled title="Importe para o atacarejo primeiro">🏁 Finalizar no site</button>`}
        </div>
        <button class="bt ic" data-ocu="${p.id}" style="font-size:12px;margin-top:4px">${oc[p.id] ? "👁️ Mostrar de novo" : "🙈 Ocultar (vendido no PDV / teste)"}</button></div>`;
    }).join("");
    el.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px">${abas}
        <button class="bt sec" id="stAtual" style="padding:6px 10px;font-size:13px">🔄</button>
        <button class="bt ic" id="stSair" style="margin-left:auto;font-size:12px">Sair do site</button></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px;font-size:13px">
        📅 De <input type="date" id="stDe" value="${esc(f.de)}"> até <input type="date" id="stAte" value="${esc(f.ate)}">
        <button class="bt sec" data-per="0" style="padding:4px 8px;font-size:12px">Hoje</button>
        <button class="bt sec" data-per="-7" style="padding:4px 8px;font-size:12px">7 dias</button>
        <button class="bt sec" data-per="todos" style="padding:4px 8px;font-size:12px">Todos</button>
        <label style="margin-left:6px"><input type="checkbox" id="stOcu" ${f.ocultos ? "checked" : ""}> mostrar ocultos</label>
        <span class="mini" style="margin-left:auto">${VIS.length} de ${LISTA.length} pedidos</span></div>
      ${cards || `<div class="vazio">Nenhum pedido do site nesta etapa${LISTA.length ? " nesse período" : ""}.</div>`}`;
    const salva = m => { localStorage.setItem("site_filtro", JSON.stringify(Object.assign(filtro(), m))); desenha(); };
    el.querySelector("#stDe").onchange = e => salva({ de: e.target.value });
    el.querySelector("#stAte").onchange = e => salva({ ate: e.target.value });
    el.querySelector("#stOcu").onchange = e => salva({ ocultos: e.target.checked });
    el.querySelectorAll("[data-per]").forEach(b => b.onclick = () => salva(b.dataset.per === "todos" ? { de: "", ate: "" } : { de: hojeISO(Number(b.dataset.per)), ate: b.dataset.per === "0" ? hojeISO(0) : "" }));
    el.querySelectorAll("[data-ocu]").forEach(b => b.onclick = () => { const o = ocultos(); if (o[b.dataset.ocu]) delete o[b.dataset.ocu]; else o[b.dataset.ocu] = 1; localStorage.setItem("site_ocultos", JSON.stringify(o)); desenha(); });
    el.querySelectorAll("[data-st]").forEach(b => b.onclick = () => { ABA = Number(b.dataset.st); carrega(); });
    el.querySelector("#stAtual").onclick = carrega;
    el.querySelector("#stSair").onclick = () => { sessionStorage.removeItem(SK); carrega(); };
    el.querySelectorAll("[data-imp]").forEach(b => b.onclick = () => abreImportar(LISTA.find(p => String(p.id) === b.dataset.imp)));
    el.querySelectorAll("[data-sep]").forEach(b => b.onclick = async () => {
      const p = LISTA.find(x => String(x.id) === b.dataset.sep), v = SIT[p.id] || {};
      const como = Number(p.destiny_type) === 1 ? "ENTREGA FINALIZADA" : "RETIRADA FINALIZADA";
      if (!(await pergunta("Finalizar no site?", "O pedido " + p.id + " (" + p.name_user + ") já está no atacarejo (pedido " + (v.id_venda_vr || "?") + "). No site ele fica como " + como + (Number(p.status) !== 2 ? ", com a separação concluída e todos os itens conferidos" : "") + ". Não sai cupom fiscal. Faça isso depois de entregar ou o cliente retirar.", "Finalizar no site"))) return;
      b.disabled = true;
      try { await finalizaSite(p, t => b.textContent = "⏳ " + t); toast("Pedido " + p.id + " finalizado no site.", 5000); carrega(); }
      catch (e) { b.disabled = false; b.textContent = "🏁 Finalizar no site"; if (e instanceof SemLogin) return carrega(); toast("Erro na Mobile Sim: " + e.message, 7000); }
    });
    const bd = document.getElementById("bdSite"); if (bd && ABA === 0) bd.textContent = VIS.filter(p => !SIT[p.id]).length || "";
  }

  async function abreImportar(p) {
    janela(`<h2>Pedido do site ${esc(p.id)}</h2><div class="mini">carregando itens e preços do VR…</div>`);
    try {
      const [itens, vends, cli] = await Promise.all([itensSite(p.id), vendedoras(), clientePorCpf(p.cpf_user).catch(() => null)]);
      const precos = await precosVR([...new Set((itens || []).map(i => String(i.sku)))]);
      for (const i of itens || []) i.preco_site = await precoSite(p.id, i);
      const ja = SIT[p.id];
      const vendSalva = localStorage.getItem("site_vend") || "";
      const desenhaJanela = () => {
        const usar = !document.getElementById("stUsarSite") || document.getElementById("stUsarSite").checked;
        const sel = document.getElementById("stVend"), idV = sel ? Number(sel.value) : 0;
        const nomeV = sel && sel.selectedOptions[0] ? sel.selectedOptions[0].textContent : "";
        return montaPayload(p, itens || [], precos, idV, nomeV, cli, usar);
      };
      const m0 = montaPayload(p, itens || [], precos, 0, "", cli, true);
      const faltam = m0.lin.filter(i => i.falta);
      janela(`<h2>Importar pedido do site ${esc(p.id)}</h2>
        <div class="mini">${esc(p.name_user)} · ${Number(p.destiny_type) === 1 ? "Entrega" : "Retirada"}</div>
        <div style="margin:6px 0"><span class="pag ${pagamento(p).tipo || "ver"}">${esc(pagamento(p).tela)}</span> <span class="mini">(site: ${esc(p.payment_method || "-")})</span></div>
        <div style="margin:6px 0">Cliente no VR: ${cli ? `<b>${esc(cli.id)} – ${esc(cli.nome)}</b>` : `<b>procurar pelo CPF ${esc(p.cpf_user || "-")}</b> no cadastro do VR (sem cadastro: Consumidor Final)`}</div>
        ${ja && ja.status !== "erro" ? `<div class="aviso" style="text-align:left">Este pedido já foi mandado para o VR${ja.id_venda_vr ? " (pedido " + esc(ja.id_venda_vr) + ")" : ""}. Não dá para importar de novo.</div>` : ""}
        <div style="max-height:38vh;overflow:auto;border:1px solid #ddd;border-radius:10px;margin:8px 0">
          <table style="width:100%;font-size:13px;border-collapse:collapse">
          <tr style="background:#f3f5f7"><th style="text-align:left;padding:4px">Cód</th><th style="text-align:left">Produto</th><th>Qtd</th><th>Preço</th></tr>
          ${m0.lin.map(i => `<tr style="border-top:1px solid #eee${i.falta ? ";background:#ffebee" : ""}"><td style="padding:4px">${esc(i.id_produto)}</td><td>${esc(i.descricao)}${i.falta ? " ⚠️ não achei no VR" : ""}${i.kg ? " (kg)" : ""}</td><td style="text-align:center">${esc(i.qtd)}</td><td style="text-align:right;padding-right:4px" title="${i.do_site ? "preço do site" : "preço do VR"}">${i.preco == null ? "-" : brl(i.preco)}${i.do_site ? "" : " (VR)"}</td></tr>`).join("")}
          </table></div>
        <div>Total montado: <b>${brl(m0.somaVR)}</b> · Total do site: <b>${brl(m0.totalSite)}</b></div>
        ${m0.somaVR > m0.totalSite + 0.009 ? `<label style="display:flex;gap:6px;align-items:center;margin:6px 0"><input type="checkbox" id="stUsarSite" checked style="width:auto"> Dar ${esc(String(m0.desc).replace(".", ","))}% de desconto para fechar no total do site</label>` : ""}
        <label>Vendedora do pedido</label>
        <select id="stVend"><option value="">— escolha —</option>${vends.map(v => `<option value="${v.id_vendedor}" ${String(v.id_vendedor) === vendSalva ? "selected" : ""}>${esc(v.nome)}</option>`).join("")}</select>
        <details style="margin-top:6px"><summary class="mini">Observação que vai no pedido</summary><pre style="white-space:pre-wrap;font-size:12px">${esc(m0.payload.observacao)}</pre></details>
        ${faltam.length ? `<div class="aviso" style="text-align:left">⚠️ ${faltam.length} produto(s) sem cadastro no VR: não dá para importar. Lance esses à mão.</div>` : ""}
        <div class="linha-bt"><button class="bt sec" id="stCancela">Fechar</button>
        <button class="bt pri" id="stManda" ${faltam.length || (ja && ja.status !== "erro") ? "disabled" : ""}>📥 Mandar para o atacarejo</button></div>`, c => {
        c.querySelector("#stCancela").onclick = fechaJanela;
        c.querySelector("#stManda").onclick = async ev => {
          const m = desenhaJanela();
          if (!m.payload.id_vendedor) return toast("Escolha a vendedora");
          localStorage.setItem("site_vend", String(m.payload.id_vendedor));
          ev.target.disabled = true; ev.target.textContent = "Mandando…";
          try {
            const r = await sql(`insert into vr.fv_envio (pedido_app, numero_app, payload) values ($1::uuid, $2::int, $3::jsonb)
                on conflict (pedido_app) do update set status = 'pendente', erro = null, tentativas = 0, payload = excluded.payload
                where vr.fv_envio.status = 'erro' returning id`, [uuidSite(p.id), p.id, JSON.stringify(m.payload)]);
            fechaJanela();
            toast(r.length ? "Mandado! Em até 1 minuto o pedido aparece no VR para imprimir." : "Esse pedido já estava na fila do VR.", 5000);
            SIT[p.id] = { status: "pendente" }; desenha(); acompanha();
          } catch (e) { ev.target.disabled = false; ev.target.textContent = "📥 Mandar para o atacarejo"; toast("Erro: " + e.message, 6000); }
        };
      });
    } catch (e) {
      if (e instanceof SemLogin) { fechaJanela(); return carrega(); }
      janela(`<h2>Pedido do site ${esc(p.id)}</h2><div class="aviso">${esc(e.message)}</div><div class="linha-bt"><button class="bt sec" onclick="fechaJanela()">Fechar</button></div>`);
    }
  }
  // depois de mandar, confere a cada 10 s até o VR devolver o número
  function acompanha() {
    clearTimeout(acompanha.t);
    const pend = LISTA.filter(p => SIT[p.id] && SIT[p.id].status !== "erro" && !SIT[p.id].id_venda_vr).map(p => p.id);
    if (!pend.length) return;
    acompanha.t = setTimeout(async () => { try { Object.assign(SIT, await situacaoVR(pend)); desenha(); } catch (e) {} acompanha(); }, 10000);
  }

  window.SiteMix = { carrega, pagamento, confereNovos, bip, montaPayload, observacao, enderecoSite, uuidSite, clientePorCpf, separaEConclui, finalizaSite };
})();
