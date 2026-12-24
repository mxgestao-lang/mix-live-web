// Mix Entregas: funções puras (lêem o pedido do VR, calculam rota, dinheiro). Sem tela.
// Usado pelo app (motoboy e loja) e pelos testes (node test/run.js).
(function (raiz) {
  const GENERICOS = new Set([1, 300, 800]);
  const LOJA = { lat: -7.23378, lng: -35.91520 }; // MIX: Av. Mal. Floriano Peixoto 2900, Dinamérica (endereço do CNPJ, achado no mapa)
  const CENTRO = { lat: -7.2307, lng: -35.8811 }; // Campina Grande // códigos de CONSUMIDOR FINAL usados pelas vendedoras

  const sem = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

  // Forma de pagamento que a vendedora escreveu na observação (1ª linha costuma ser "PIX - ENTREGA").
  function pagamentoPrevisto(obs) {
    const t = sem(obs);
    if (/BOLETO/.test(t)) return "boleto";
    if (/CART(A|O)O?|CREDITO|DEBITO|MAQUININHA/.test(t)) return "cartao";
    if (/\bPIX\b/.test(t)) return "pix";
    if (/DINHEIRO|A VISTA|AVISTA|ESPECIE/.test(t)) return "dinheiro";
    if (/\bPAGO\b/.test(t)) return "pago";
    if (/PRAZO|FATURADO|A RECEBER/.test(t)) return "prazo";
    return "";
  }
  const PAG_ROTULO = { pix: "PIX", cartao: "Cartão", boleto: "Boleto", dinheiro: "Dinheiro", pago: "Já pago", prazo: "A prazo", "": "Não informado", outro: "Outro" };
  // O que o motoboy precisa fazer com o pagamento
  function pagamentoAcao(pag) {
    return ({ pix: "Conferir se o PIX já foi pago", cartao: "Cobrar no cartão (maquininha)", boleto: "Entregar boleto e nota",
      dinheiro: "Receber em dinheiro", pago: "Já pago", prazo: "A prazo: só entregar", "": "Perguntar a forma de pagamento" })[pag] || "";
  }

  // Tira CPF/CNPJ e números longos que não são telefone (ex.: "FINAL - 58241432003")
  function limpaNumeros(t) {
    return String(t || "").replace(/\d{10,}/g, d => /^8\d(9\d{8}|[2-5]\d{7})$/.test(d) ? d : " ");
  }
  const RE_FONE = /(?:\(?\b(?:0?(8[0-9]))\)?[\s.-]*)?(9?\s?\d{4})[\s.-]?(\d{4})\b/g;
  function telefones(txt) {
    const out = [];
    limpaNumeros(txt).replace(RE_FONE, (m, ddd, a, b) => {
      const n = (a + b).replace(/\D/g, "");
      if (n.length >= 8 && n.length <= 9) out.push({ ddd: ddd || "83", numero: n, texto: m.trim() });
      return m;
    });
    return out;
  }
  function soDigitos(s) { return String(s || "").replace(/\D/g, ""); }
  // Telefone do cadastro do VR ("(83) 33225612", "83996912653", "83")
  function foneCadastro(t) {
    let d = soDigitos(t);
    if (d.length >= 12 && d.startsWith("55")) d = d.slice(2); // +55 do Brasil
    if (d.length < 8) return null;
    if (d.length >= 10) return { ddd: d.slice(0, 2), numero: d.slice(2) };
    return { ddd: "83", numero: d };
  }

  const RUA = /(\bS\/N\b|\b(RUA|R\.|AV\.?|AVENIDA|TRAV\.?|TRAVESSA|ALAMEDA|AL\.|ESTRADA|ROD\.?|RODOVIA|CONJ\.?|CONJUNTO|LOTEAMENTO|SITIO|VILA|PRACA|BR\s?\d|PB\s?\d|PROF\.?|PROFESSOR|DR\.?|DOUTOR|CONDOMINIO|COND\.?|EDIFICIO|ED\.|RESIDENCIAL|BLOCO|APT\.?|APTO)\b)/;
  const RUIDO = /^(PIX|CARTAO|CARTÃO|BOLETO|DINHEIRO|A VISTA|NOTA FISCAL|NF|ENTREGA|PAGO|TROCO)\b/;

  // Lê nome, telefone e endereço da observação (CONSUMIDOR FINAL) ou do cadastro do VR.
  const NOVO_FORMATO = /^\s*(END|FONE|PGTO)\s*:/im;
  function lerRotulos(obs) {
    const r = { end: "", comp: "", ref: "", pgto: "", fone: "", cliente: "", outros: [], modo: "" };
    const chave = { END: "end", COMP: "comp", REF: "ref", PGTO: "pgto", FONE: "fone", CLIENTE: "cliente" };
    String(obs || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach((l, i) => {
      const m = l.match(/^(END|COMP|REF|PGTO|FONE|CLIENTE)\s*:\s*(.*)$/i);
      if (m) { r[chave[m[1].toUpperCase()]] = m[2].trim(); return; }
      if (i === 0 && /^(ENTREGA|RETIRADA)\b/i.test(l)) { r.modo = sem(l); return; }
      r.outros.push(l);
    });
    const pe = partirEnd(r.end);
    r.rua = pe.rua; r.bairro = pe.bairro;
    if (pe.comp) r.comp = [pe.comp, r.comp].filter(Boolean).join(" · ");
    if (pe.ref) r.ref = [pe.ref, r.ref].filter(Boolean).join(" · ");
    return r;
  }
  // END: "RUA X, 220 - BAIRRO" e as variações reais (análise 12/12, mapa mandava longe porque o bairro saía errado):
  // "AV X - 1365" (número, sem bairro), "RUA X - 501 - APT 201" (complemento), "RUA X 410- BAIRRO- UNIMED - LATERAL" (referências),
  // "RUA X S/N- SAO JOSE DA MATA" (hífen colado), "RUA X 48 - VELAME PROXIMO AO COLEGIO" (referência no bairro).
  const SEG_NUM = /^(\d+\s*[A-Z]?|S\/?N|SN|SEM NUMERO)$/;
  const SEG_COMP = /^(APT|APTO|AP|APARTAMENTO|BLOCO|BL|BLO|CASA|SALA|LOJA|ANDAR|QUADRA|QD|LOTE|LT|TERREO|FUNDOS|COND|CONDOMINIO|EDIFICIO|ED|RESIDENCIAL)\b/;
  const REF_BAIRRO = /\s+\b(PROX|PROXIMO|PERTO|EM FRENTE|FRENTE|AO LADO|ATRAS|POR TRAS|ESQUINA|VIZINHO|DEPOIS|ANTES|APOS|REF|REFERENCIA)\b.*$/;
  function partirEnd(end) {
    const t = String(end || "").trim(); if (!t) return { rua: "", bairro: "", comp: "", ref: "" };
    const segs = t.split(/\s+-\s*|\s*-\s+/).map(x => x.trim()).filter(Boolean);
    let rua = segs.shift() || "", bairro = ""; const comp = [], ref = [];
    for (const g of segs) {
      const u = sem(g);
      if (SEG_NUM.test(u) && !bairro && !/\d/.test(rua.replace(/^\D*\d{1,2}\s+DE\b/, ""))) { rua += ", " + g; continue; }
      if (SEG_COMP.test(u)) { comp.push(g); continue; }
      if (!bairro && /[A-Z]/.test(u) && !/^\d/.test(u)) {
        const m = g.match(REF_BAIRRO); // "VELAME PROXIMO AO COLEGIO" -> bairro VELAME, resto é referência
        bairro = (m ? g.slice(0, m.index) : g).trim(); if (m) ref.push(m[0].trim()); continue;
      }
      ref.push(g);
    }
    return { rua: rua.trim(), bairro, comp: comp.join(" · "), ref: ref.join(" · ") };
  }
  function lerPedido(p) {
    const obs = String(p.observacao || "");
    // Cada linha pode ter pedaços "NOME 9999-9999 / PIX - ENTREGA(8,00)": tira os pedaços de pagamento/frete
    const linhas = obs.split(/\r?\n/).map((l, i) => i === 0 ? l.trim() : l.split(/\s\/\s?|\s?\/\s/).map(x => x.trim())
      .filter(x => x && !(pagamentoPrevisto(x) && /ENTREGA|ENTERGA|RETIRADA|\(\d/.test(sem(x))) && !/^(PIX|ENTREGA|NOTA FISCAL)\b[^A-Z]*$/.test(sem(x))).join(" / ").trim()).filter(Boolean);
    const generico = sem(p.cliente) === "CONSUMIDOR FINAL" || GENERICOS.has(Number(p.id_cliente));
    const fonesObs = telefones(obs);
    let nome = "", endereco = "", referencia = [], nomeSemFone = false;
    // Formato novo do Mix FV (07/12): uma informação por linha, com rótulo (END:, COMP:, REF:, PGTO:, FONE:, CLIENTE:)
    const R = NOVO_FORMATO.test(obs) ? lerRotulos(obs) : null;
    if (R) { nome = R.cliente; endereco = R.rua; referencia = [R.comp, R.ref].concat(R.outros).filter(Boolean); if (!R.bairro && R.rua) R.bairro = bairroDoTexto(R.rua) || ""; }
    for (let i = 0; !R && i < linhas.length; i++) {
      const l = linhas[i], L = sem(l);
      if (i === 0 && pagamentoPrevisto(l)) continue;
      if (RUIDO.test(L) && !RUA.test(L)) continue;
      const temFone = telefones(l).length > 0;
      const semFone = limpaNumeros(l).replace(RE_FONE, " ").replace(/[-–,;:]+\s*$/, "").replace(/\s+/g, " ").trim();
      if (!endereco && (RUA.test(L) || (/\d/.test(semFone) && /[A-Z]{3,}/.test(sem(semFone)) && !temFone && semFone.length > 8))) { endereco = semFone; continue; }
      if (/^(CONSUMIDOR\s*)?FINAL\b/.test(L) && !RUA.test(L)) { if (temFone && !nome) nome = ""; continue; }
      if (temFone && !nome) { nome = semFone.replace(/^[-–\s]+|[-–\s]+$/g, "").replace(/\s+-\s*$/, ""); continue; }
      if (temFone && nomeSemFone) { referencia.push(nome); nome = semFone.replace(/^[-–\s]+|[-–\s]+$/g, ""); nomeSemFone = false; continue; }
      if (temFone && nome && !endereco && semFone.length > 8) { endereco = semFone; continue; }
      if (!nome && !temFone && semFone.split(" ").length <= 3 && !/\d/.test(semFone) && i <= 2 && !/^(CONSUMIDOR\s*)?FINAL\W*$/.test(L)) { nome = semFone; nomeSemFone = true; continue; }
      referencia.push(l);
    }
    const cadEnd = sem(p.endereco);
    const cadastroBom = !generico && cadEnd && cadEnd !== "RUA" && cadEnd.length > 4;
    const fones = [];
    const fc = foneCadastro(p.telefone);
    fonesObs.forEach(f => fones.push(f));
    if (fc && !generico && !fones.some(f => f.numero.slice(-8) === fc.numero.slice(-8))) fones.push(fc);
    let end = endereco, bairro = R ? R.bairro : "";
    // Regra do Wellington (07/12): se a observação tem endereço, vale o da observação, para qualquer cliente; o cadastro só quando a observação não tem.
    // (se a observação repete a rua do cadastro, usa o cadastro, que já vem com número e bairro separados)
    const ruaCad0 = normEndereco(p.endereco), mesmaRua = endereco && ruaCad0.length > 4 && normEndereco(endereco).includes(ruaCad0);
    if (cadastroBom && (!endereco || mesmaRua)) {
      const compl = /^SEM COMPL/.test(sem(p.complemento)) ? "" : p.complemento;
      end = [p.endereco, p.numero && p.numero !== "0" ? p.numero : "", compl].filter(Boolean).join(", ");
      bairro = p.bairro && sem(p.bairro) !== "DIVERSOS" ? p.bairro : "";
      const ruaCad = normEndereco(p.endereco);
      if (endereco && !(ruaCad.length > 4 && normEndereco(endereco).includes(ruaCad))) referencia.unshift(endereco);
    }
    const T = sem(obs);
    // Se a observação fala em ENTREGA, é entrega (ex.: "ENTREGA GRATIS / DANIEL RETIRADA" — Wellington, 06/12)
    // "X - ENTREGA" na 1ª linha é o modelo da vendedora; "ENTREGA GRATIS"/"ENTREGAR" é entrega de verdade.
    const retirada = R && R.modo ? /^RETIRADA/.test(R.modo) : /RETIRAR|VAI LEVAR|VEM BUSCAR|VAI BUSCAR|BUSCA NA LOJA|PEGA NA LOJA/.test(T) ||
      (/RETIRADA/.test(T) && !/ENTREGA GRATIS|FRETE GRATIS|ENTREGAR\b|ENTREGA NO\b|ENTREGA NA\b/.test(T));
    let troco = "";
    // "TROCO P/ 100", "RECEBER 10,00" (cliente paga com 10) = troco para; "MANDAR 11 DE TROCO", "LEVAR TROCO DE 11" = levar
    const V = "(?:R\\$\\s*)?(\\d+(?:[.,]\\d{2})?)";
    const mt = (R && R.pgto && sem(R.pgto).match(new RegExp("TROCO\\s*(?:P\\/?|PARA|PRA)?\\s*" + V))) || T.match(new RegExp("TROCO\\s*(?:P\\/?|PARA|PRA)\\s*" + V)) || T.match(new RegExp("\\bRECEBER\\s*(?:EM DINHEIRO\\s*)?" + V)) ||
      T.match(new RegExp("(?:MANDAR|LEVAR)\\s*" + V + "\\s*(?:REAIS\\s*)?DE TROCO")) || T.match(new RegExp("(?:LEVAR|LEVA|MANDAR)\\s*TROCO\\s*DE\\s*" + V));
    let trocoLevar = 0, trocoPara = 0;
    if (mt) {
      const levar = /DE TROCO|TROCO\s*DE/.test(mt[0]);
      troco = (levar ? "levar " : "troco para ") + "R$ " + mt[1].replace(".", ",") + (levar ? " de troco" : "");
      const v = Number(mt[1].replace(",", "."));
      if (levar) trocoLevar = v; else trocoPara = v;
    }
    const totalN = Number(p.total || 0);
    // Troco que o motoboy leva da loja: "troco para 100" num pedido de 50 = leva 50
    if (trocoPara && totalN) trocoLevar = Math.max(0, Math.round((trocoPara - totalN) * 100) / 100);
    if (!trocoPara && trocoLevar) trocoPara = Math.round((totalN + trocoLevar) * 100) / 100;
    const nomeFinal = generico ? (nome || "Consumidor final") : (p.fantasia || p.cliente || nome);
    return {
      pedido: Number(p.pedido), generico, nome: nomeFinal, contato: generico ? "" : nome,
      fones, endereco: semHorarioNoEndereco(end), bairro, horario: horarioPedido(obs, p.emissao, p.horario_loja), municipio: p.municipio || "CAMPINA GRANDE",
      referencia: referencia.join(" · "), pag: pagamentoPrevisto(obs), obs, retirada, troco, trocoLevar, trocoPara,
      total: Number(p.total || 0), frete: Number(p.frete || 0), situacao: p.situacao || "", vendedor: p.vendedor || "",
      id_cliente: Number(p.id_cliente || 0), cep: soDigitos(p.cep)
    };
  }

  // Chaves para lembrar onde fica o cliente (o GPS da entrega ensina o mapa).
  function chavesLocal(d) {
    const k = [];
    if (!d.generico && d.id_cliente) k.push("cli:" + d.id_cliente);
    d.fones.forEach(f => { if (f.numero.length >= 8 && !FONES_LOJA.has(f.numero.slice(-8))) k.push("tel:" + f.numero.slice(-8)); }); // fixo da loja não é do cliente
    // chave nova (rua|número|bairro, sem complemento) primeiro; a antiga (texto inteiro) continua valendo para leitura
    const kn = chaveEndereco(d.endereco, d.bairro);
    if (kn) k.push(kn);
    const e = normEndereco(d.endereco);
    if (e.length >= 8 && !k.includes("end:" + e)) k.push("end:" + e);
    return k;
  }
  function normEndereco(s) {
    return sem(s).replace(/\b(RUA|R|AV|AVENIDA|TRAVESSA|TRAV|APT|APTO|APARTAMENTO|CASA|BLOCO|N|NO|NUMERO)\b\.?/g, " ")
      .replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  }

  // Número do pedido a partir do que a câmera leu (código de barras, QR, texto).
  function numerosCandidatos(lido) {
    const s = String(lido || "");
    const out = [];
    const add = n => { n = Number(n); if (n > 0 && n < 100000000 && !out.includes(n)) out.push(n); };
    const m = s.match(/(?:pedido|ped|venda|id)[^\d]{0,3}(\d{3,8})/i);
    if (m) add(m[1]);
    const d = soDigitos(s), d0 = d.replace(/^0+/, "");
    if (d0.length && d0.length <= 8) add(d0);
    (s.match(/\d{3,8}/g) || []).forEach(add);
    if (d.length > 8) { add(d.replace(/^0+/, "").slice(0, 8)); for (let L = 5; L <= 6; L++) add(d.slice(-L)); }
    return out;
  }

  function distM(a, b) {
    const R = 6371000, r = x => x * Math.PI / 180;
    const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // ---- Aprendizado de percurso (Wellington 07/12) ----
  // O mapa é dividido em quadradinhos de ~650 m. Cada saída concluída grava quanto o motoboy rodou de verdade (GPS)
  // entre um ponto e o próximo. Com 3 ou mais passagens num trecho, a montagem da rota usa o km real aprendido
  // no lugar da linha reta × 1,35. Assim, caminho que rende melhor na prática passa a ser o sugerido.
  const CEL = 0.006, FATOR_RUA = 1.35, MIN_APRENDE = 3;
  let APRENDIDO = {};
  function celula(p) { return Math.round(p.lat / CEL) + "_" + Math.round(p.lng / CEL); }
  function setAprendido(rows) { APRENDIDO = {}; (rows || []).forEach(r => { if (Number(r.n) >= MIN_APRENDE) APRENDIDO[r.de + ">" + r.para] = Number(r.km_med) * 1000; }); return Object.keys(APRENDIDO).length; }
  function custoTrecho(a, b) {
    const d = distM(a, b);
    if (d < 150) return d * FATOR_RUA;
    const k = APRENDIDO[celula(a) + ">" + celula(b)];
    return k != null ? k : d * FATOR_RUA;
  }
  // trechos de uma saída: [{de, para, km, min}] a partir das entregas na ordem feita e da trilha com horário
  function trechosDaSaida(ini, paradas, trilha) {
    const out = []; let a = { lat: LOJA.lat, lng: LOJA.lng, t: ini };
    paradas.forEach(b => {
      const tb = +new Date(b.t), pts = trilha.filter(x => x.t >= a.t && x.t <= tb);
      const km = kmTrilha(pts), reta = distM(a, b) / 1000, min = (tb - a.t) / 60000;
      if (pts.length >= 3 && km > 0.1 && km < Math.max(1, reta * 4) && min > 0 && min < 120 && celula(a) !== celula(b))
        out.push({ de: celula(a), para: celula(b), km: Math.round(km * 100) / 100, min: Math.round(min * 10) / 10 });
      a = { lat: b.lat, lng: b.lng, t: tb };
    });
    return out;
  }
  // Rota simples: vizinho mais próximo + melhoria 2-opt. Paradas sem local vão para o fim.
  // O custo de cada trecho é o km real aprendido (quando já tem) ou a linha reta × 1,35.
  function ordenarRota(origem, paradas) {
    const com = paradas.filter(p => p.lat != null), sem_ = paradas.filter(p => p.lat == null);
    if (!origem || com.length < 2) return com.concat(sem_);
    const rest = com.slice(), rota = [];
    let atual = origem;
    while (rest.length) {
      let mi = 0, md = Infinity;
      rest.forEach((p, i) => { const d = custoTrecho(atual, p); if (d < md) { md = d; mi = i; } });
      atual = rest.splice(mi, 1)[0]; rota.push(atual);
    }
    const custo = r => r.reduce((s, p, i) => s + custoTrecho(i ? r[i - 1] : origem, p), 0);
    let melhorou = true, voltas = 0;
    while (melhorou && voltas++ < 50) {
      melhorou = false;
      for (let i = 0; i < rota.length - 1; i++) for (let j = i + 1; j < rota.length; j++) {
        const nova = rota.slice(0, i).concat(rota.slice(i, j + 1).reverse(), rota.slice(j + 1));
        if (custo(nova) + 1 < custo(rota)) { rota.splice(0, rota.length, ...nova); melhorou = true; }
      }
    }
    return rota.concat(sem_);
  }

  // Prestação de contas (regra do Wellington, 06/12): PIX já sai pago. Cartão, boleto e dinheiro o motoboy
  // presta contas na volta e a loja bipa o pedido. Dinheiro com troco: presta o total que levou
  // (pedido + troco que saiu da loja), não só o valor do pedido.
  const FORMAS_PRESTAR = ["dinheiro", "cartao", "boleto"];
  function formaDe(e) { return e.forma_pag || e.pag || e.pag_previsto || ""; }
  function precisaPrestar(e) {
    if (e.status === "entregue") return FORMAS_PRESTAR.includes(formaDe(e));
    if (e.status === "nao_entregue") return true; // mercadoria (e troco, se levou) volta para a loja
    return false;
  }
  function valorPrestar(e) {
    const total = Number(e.total || e.valor_pedido || 0), levou = Number(e.troco_levado != null ? e.troco_levado : e.trocoLevar || 0);
    if (e.status === "nao_entregue") return levou;
    const f = formaDe(e);
    if (f === "dinheiro") {
      const rec = e.valor_recebido != null && e.valor_recebido !== "" ? Number(e.valor_recebido) : total + levou;
      return Math.round((rec - Number(e.troco || 0) + levou) * 100) / 100;
    }
    if (f === "cartao") return Number(e.valor_recebido != null && e.valor_recebido !== "" ? e.valor_recebido : total);
    return total;
  }
  // Resumo do dia de um motoboy: por forma de pagamento, quanto saiu, quanto já foi prestado e quanto falta.
  function resumoPrestacao(entregas) {
    const r = {}, falta = [];
    ["dinheiro", "cartao", "boleto", "pix", "outro", "devolver"].forEach(f => r[f] = { qtd: 0, valor: 0, recQtd: 0, recValor: 0, faltaQtd: 0, faltaValor: 0 });
    entregas.forEach(e => {
      if (e.status !== "entregue" && e.status !== "nao_entregue") return;
      let f = formaDe(e); if (!r[f] || f === "devolver") f = "outro";
      if (e.status === "nao_entregue") f = "devolver"; // não entregue: volta a mercadoria (e o troco que levou)
      const x = r[f], v = f === "pix" || f === "outro" ? Number(e.valor_recebido || e.total || e.valor_pedido || 0) : valorPrestar(e);
      x.qtd++; x.valor += v;
      if (!precisaPrestar(e)) return;
      if (e.acerto_em) {
        const pago = e.acerto_valor != null && e.acerto_valor !== "" ? Number(e.acerto_valor) : v;
        x.recQtd++; x.recValor += pago;
        if (v - pago > 0.009) { x.faltaQtd++; x.faltaValor += v - pago; falta.push(e); } // prestou a menos
      }
      else { x.faltaQtd++; x.faltaValor += v; falta.push(e); }
    });
    Object.values(r).forEach(x => ["valor", "recValor", "faltaValor"].forEach(k => x[k] = Math.round(x[k] * 100) / 100));
    const tot = k => Math.round(FORMAS_PRESTAR.concat(["devolver"]).reduce((s, f) => s + r[f][k], 0) * 100) / 100;
    return { formas: r, falta, totalPrestar: tot("valor"), totalRecebido: tot("recValor"), totalFalta: tot("faltaValor") };
  }
  // Chegou no cliente? (para perguntar "entrega finalizada")
  function chegou(pos, alvo, raio = 80) {
    if (!pos || !alvo || alvo.lat == null) return false;
    const folga = Math.min(70, Number(pos.precisao || 0) / 2);
    return distM(pos, alvo) <= raio + folga;
  }

  // Dinheiro que o motoboy tem que entregar no caixa
  function acerto(entregas) {
    const r = { dinheiro: 0, troco: 0, trocoLevado: 0, cartao: 0, pix: 0, boletos: 0, entregues: 0, rota: 0, problema: 0 };
    entregas.forEach(e => {
      if (e.status === "rota") r.rota++;
      if (e.status === "nao_entregue") r.problema++;
      if (e.status !== "entregue") return;
      r.entregues++;
      const v = Number(e.valor_recebido || 0);
      if (e.forma_pag === "dinheiro") { r.dinheiro += v; r.troco += Number(e.troco || 0); r.trocoLevado += Number(e.troco_levado || 0); }
      if (e.forma_pag === "cartao") r.cartao += v;
      if (e.forma_pag === "pix") r.pix += v;
      if (e.forma_pag === "boleto") r.boletos++;
    });
    r.caixa = Math.round((r.dinheiro - r.troco + r.trocoLevado) * 100) / 100;
    return r;
  }

  // Texto para achar o endereço no mapa (tira apto, bloco, casa)
  function textoBusca(i) {
    let e = String(i.endereco || i.referencia || "").toUpperCase().replace(/^\s*END\s*:\s*/, "").replace(/\([^)]*\)/g, " ")
      .replace(/\b(APT|APTO|AP|BLOCO|BL|CASA|SALA|LOJA)\b[\s.:]*\w*/g, " ").replace(/\bSEM COMPLEMENTO\b/g, " ")
      .replace(/\s[-–]\s|\s-|-\s/g, ", ").replace(/\s*,\s*(,\s*)+/g, ", ").replace(/\s+/g, " ").replace(/^[,\s]+|[,\s]+$/g, "").trim();
    if (!e) return "";
    const semRef = sem(e).replace(CORTE_REF, "").replace(/[,\s-]+$/, "");
    if (/[A-Z]{3,}.*\d/.test(semRef)) e = semRef;
    // "RESIDENCIAL X 1, RUA Y, 220, BAIRRO": começa na rua/avenida quando ela vem depois de outro texto
    const r = e.match(/(^|,\s*|\s)((RUA|R\.|AV\.?|AVENIDA|TRAVESSA|TV\.?|ALAMEDA)\s+[A-Z].*)$/);
    if (r && r.index > 0) e = r[2];
    return [e, i.bairro, "Campina Grande", "PB"].filter(Boolean).join(", ");
  }
  // Regra do Alessandro (05/12): pedido com muita marmita vai com poucos pedidos por rota.
  // volume = pacotes de itens volumosos (vem de entregas.v_pedidos). Rota cabe 7 vagas.
  const VAGAS_ROTA = 7;
  function vagasPedido(volume) { const v = Number(volume || 0); return v >= 100 ? 7 : v >= 40 ? 3 : v >= 15 ? 2 : 1; }
  function dividirViagens(lista, cap = VAGAS_ROTA) {
    const vs = []; let atual = [], usadas = 0;
    lista.forEach(i => { const v = Math.min(cap, vagasPedido(i.volume)); if (atual.length && usadas + v > cap) { vs.push(atual); atual = []; usadas = 0; } atual.push(i); usadas += v; });
    if (atual.length) vs.push(atual);
    return vs;
  }

  // Zonas: corta o círculo em volta da loja em 2 arcos com a mesma carga (vagas), começando no maior vazio.
  const rumo = (p, o = LOJA) => (Math.atan2(p.lng - o.lng, p.lat - o.lat) * 180 / Math.PI + 360) % 360;
  function cortesZona(lista, o = LOJA) {
    const r = lista.filter(p => p.lat != null).map(p => ({ b: rumo(p, o), v: vagasPedido(p.volume) })).sort((a, c) => a.b - c.b);
    if (r.length < 2) return [0, 180];
    let gi = 0, g = -1;
    for (let k = 0; k < r.length; k++) { const d = ((r[(k + 1) % r.length].b - r[k].b) + 360) % 360 || 360; if (d > g) { g = d; gi = k; } }
    const ini = (r[(gi + 1) % r.length].b - 0.01 + 360) % 360;
    const ord = r.map(x => ({ b: (x.b - ini + 360) % 360, v: x.v })).sort((a, c) => a.b - c.b);
    const tot = ord.reduce((s, x) => s + x.v, 0); let acc = 0, fim = ord[ord.length - 1].b;
    for (const x of ord) { acc += x.v; if (acc >= tot / 2) { fim = x.b; break; } }
    return [ini, (ini + fim + 0.005) % 360];
  }
  const noArco = (b, [a, c]) => a <= c ? b >= a && b < c : b >= a || b < c;
  // Divide os pedidos em 2 zonas (os sem local vão para a zona com menos carga) e cada zona em viagens de até 7 vagas.
  function dividirZonas(lista, o = LOJA, cortes) {
    const c = cortes || cortesZona(lista, o), z = [[], []];
    lista.filter(p => p.lat != null).forEach(p => z[noArco(rumo(p, o), c) ? 0 : 1].push(p));
    const carga = l => l.reduce((s, p) => s + vagasPedido(p.volume), 0);
    lista.filter(p => p.lat == null).forEach(p => z[carga(z[0]) <= carga(z[1]) ? 0 : 1].push(p));
    return { cortes: c, zonas: z.map(l => dividirViagens(ordenarRota(o, l))) };
  }

  // Fila inteligente (melhor resultado na simulação): o pedido mais antigo puxa os vizinhos mais perto até 7 vagas.
  // lista em ordem de chegada; os sem local vão por último, juntos.
  function agruparViagens(lista, cap = VAGAS_ROTA) {
    const fila = lista.filter(p => p.lat != null), sem = lista.filter(p => p.lat == null), vs = [];
    while (fila.length) {
      const seed = fila.shift(), v = [seed]; let vg = Math.min(cap, vagasPedido(seed.volume));
      const perto = fila.map(p => ({ p, d: distM(seed, p) })).sort((a, b) => a.d - b.d);
      for (const { p } of perto) { const x = vagasPedido(p.volume); if (vg + x <= cap) { v.push(p); vg += x; fila.splice(fila.indexOf(p), 1); } }
      vs.push(ordenarRota(LOJA, v));
    }
    return vs.concat(dividirViagens(sem, cap));
  }

  // Achar endereço no mapa (Photon/OpenStreetMap, grátis) e conferir se a rua achada é a pedida.
  const PALAVRA_FRACA = new Set(["RUA", "AV", "AVENIDA", "TRAVESSA", "DOS", "DAS", "DE", "DA", "DO", "PROF", "PROFESSOR", "DR", "DOUTOR", "ALAMEDA", "CAMPINA", "GRANDE", "PB", "BAIRRO", "RUIA", "PROFA", "PROFESSORA", "CONJUNTO"]);
  function palavras(t) { return sem(t).replace(/[^A-Z ]/g, " ").split(/\s+/).filter(w => w.length >= 4 && !PALAVRA_FRACA.has(w)); }
  function confereGeo(q, bairro, r) {
    const rua = q.split(",")[0].split(/\s\d/)[0];
    const igual = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));
    const pq = palavras(rua), pr = palavras(r.rua || (r.tipo === "street" ? r.nome : "") || "");
    const ida = pq.filter(w => pr.some(x => igual(w, x))).length, volta = pr.filter(x => pq.some(w => igual(w, x))).length;
    if (pq.length && pr.length && ida / pq.length >= 0.6 && volta / pr.length >= 0.6) return "rua";
    const pb = palavras(bairro || ""), rb = palavras((r.bairro || "") + " " + (r.nome || ""));
    if (pb.length && pb.some(w => rb.includes(w))) return "bairro";
    return null;
  }
  async function geocodificar(buscar, q, bairro) {
    const u = s => "https://photon.komoot.io/api/?limit=3&lat=" + CENTRO.lat + "&lon=" + CENTRO.lng + "&bbox=-36.05,-7.40,-35.75,-7.05&q=" + encodeURIComponent(s);
    const tentar = async s => {
      const j = await buscar(u(s));
      for (const f of (j.features || [])) {
        const [lng, lat] = f.geometry.coordinates; if (distM(CENTRO, { lat, lng }) > 30000) continue;
        const p = f.properties || {};
        const r = { lat, lng, tipo: p.type, rua: p.street || (p.type === "street" ? p.name : "") || "", nome: p.name || "", bairro: p.district || p.locality || "" };
        r.conf = confereGeo(s, bairro, r);
        if (r.conf) return r;
      }
      return null;
    };
    let r = await tentar(q);
    if (!r && bairro) { // só o bairro: ponto aproximado, melhor que nada para ordenar a rota
      const b = await tentar(bairro + ", Campina Grande, PB");
      if (b) r = Object.assign(b, { conf: "bairro" });
    }
    return r;
  }
  // Bairro escrito no fim do endereço da observação ("RUA X 89 - LIBERDADE")
  function bairroDoTexto(e) {
    const limpo = sem(e).replace(/\b(APT|APTO|AP|BLOCO|BL|CASA|SALA|LOJA)\b[\s.:]*\w*/g, " ");
    const m = limpo.match(/\d+\s*[A-Z]?\b([^0-9]*)$/); if (!m) return ""; // o que vem depois do último número
    const t = m[1].replace(/\b(APT|APTO|AP|BLOCO|BL|CASA|SALA)\b[\s.:]*\w*/g, " ").replace(/\b(BAIRRO|EM UMA|POR TRAS|PERTO)\b.*$/, x => x.startsWith("BAIRRO") ? x.slice(6) : "")
      .replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
    return t.split(" ").length <= 4 ? t : "";
  }

  const brl = v => "R$ " + Number(v || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  function linkMaps(origem, paradas, modo) {
    const pts = paradas.filter(p => p.lat != null).slice(0, 10);
    if (!pts.length) return null;
    // Local só achado pelo nome da rua (geocode) pode ficar a mais de 1 km em avenida longa ou rua de nome parecido:
    // nesses o Maps recebe o endereço escrito (ele acha pelo número da casa). Local confirmado na entrega/pelo motoboy vai em coordenada.
    const confirmado = p => localConfirmado(p.fonteLocal);
    const ll = p => { if (!confirmado(p)) { const t = textoBusca(p); if (t) return t; } return p.lat.toFixed(6) + "," + p.lng.toFixed(6); };
    const dest = pts[pts.length - 1], meio = pts.slice(0, -1);
    let u = "https://www.google.com/maps/dir/?api=1&travelmode=" + (modo || "two-wheeler") + "&destination=" + (/^-?\d/.test(ll(dest)) ? ll(dest) : encodeURIComponent(ll(dest)));
    if (origem) u += "&origin=" + origem.lat.toFixed(6) + "," + origem.lng.toFixed(6);
    if (meio.length) u += "&waypoints=" + encodeURIComponent(meio.map(ll).join("|"));
    return u;
  }
  function linkWhats(f, texto) { return "https://wa.me/55" + f.ddd + f.numero + (texto ? "?text=" + encodeURIComponent(texto) : ""); }

  // Rotas inteligentes: o pedido mais antigo começa a rota e puxa os vizinhos.
  // Até 7 vagas normalmente; passa de 7 (até 12) só com pedidos bem pertinho de quem já está na rota (mesma região).
  // Pedido longe demais de todos (mais de 3,5 km do mais perto) fica para outra rota. Sem local: agrupados pelo bairro.
  function kmRota(v) {
    const pts = v.filter(p => p.lat != null); if (!pts.length) return 0;
    let s = 0, a = LOJA; for (const p of pts.concat([LOJA])) { s += distM(a, p); a = p; }
    return Math.round(s * 1.35 / 100) / 10; // ruas não são linha reta: +35%
  }
  // Pedido com prioridade (cliente pediu urgência) vai na frente; o resto mantém a ordem que já tinha.
  // Regra do Wellington (07/12): chegou num bairro, faz TODAS as entregas dele antes de ir para outro, mesmo com
  // prioridade. Bairro = o do endereço; sem bairro, conta como o mesmo lugar quem está a até 500 m.
  function agrupaBairro(l) {
    const chave = p => { const b = sem(p.bairro || ""); return b && !/^(DIVERSOS|SEM BAIRRO|CAMPINA GRANDE)$/.test(b) ? b : null; };
    const usados = new Set(), out = [];
    l.forEach(p => {
      if (usados.has(p)) return;
      usados.add(p); out.push(p);
      const k = chave(p);
      l.forEach(q => { if (!usados.has(q) && ((k && chave(q) === k) || (p.lat != null && q.lat != null && distM(p, q) <= 500))) { usados.add(q); out.push(q); } });
    });
    return out;
  }
  function prioridadeNaFrente(l) { return agrupaBairro(l.filter(p => p.prioridade).concat(l.filter(p => !p.prioridade))); }
  function montarRotasInteligentes(lista, o = {}) {
    const base = o.base || VAGAS_ROTA, max = o.max || 12, raio = o.raio || 3500, colado = o.colado || 1200, maxPed = o.maxPedidos || Infinity;
    const fila = lista.filter(p => p.lat != null), semLocal = lista.filter(p => p.lat == null), rotas = [];
    while (fila.length) {
      const v = [fila.shift()]; let vg = Math.min(max, vagasPedido(v[0].volume));
      for (;;) {
        let melhor = null, dm = Infinity;
        for (const p of fila) { const d = Math.min(...v.map(x => distM(x, p))); if (d < dm) { dm = d; melhor = p; } }
        if (!melhor || v.length >= maxPed) break;
        const x = vagasPedido(melhor.volume);
        const cabe = vg + x <= base ? dm <= raio : vg + x <= max && dm <= colado;
        if (!cabe) break;
        v.push(melhor); vg += x; fila.splice(fila.indexOf(melhor), 1);
      }
      rotas.push(prioridadeNaFrente(ordenarRota(LOJA, v)));
    }
    // Junta rotas pequenas (Wellington 07/12: não quer rota picada de 1 ou 2 pedidos): duas rotas que somadas
    // cabem em 7 vagas e ficam a até 5 km uma da outra viram uma só.
    const vagas = v => v.reduce((t, p) => t + vagasPedido(p.volume), 0), juntar = o.juntar || 5000;
    for (let mudou = true; mudou;) {
      mudou = false; let par = null, dm = Infinity;
      for (let i = 0; i < rotas.length; i++) for (let j = i + 1; j < rotas.length; j++) {
        if (vagas(rotas[i]) + vagas(rotas[j]) > base || rotas[i].length + rotas[j].length > maxPed) continue;
        const d = Math.min(...rotas[i].map(a => Math.min(...rotas[j].map(b => distM(a, b)))));
        if (d <= juntar && d < dm) { dm = d; par = [i, j]; }
      }
      if (par) { const [i, j] = par; rotas[i] = prioridadeNaFrente(ordenarRota(LOJA, rotas[i].concat(rotas[j]))); rotas.splice(j, 1); mudou = true; }
    }
    // Pedido sem local no mapa: entra numa rota do mesmo bairro que tenha vaga; senão, junta por bairro
    const porBairro = {};
    semLocal.forEach(p => {
      const b = sem(p.bairro || ""), r = b && rotas.find(v => vagas(v) + vagasPedido(p.volume) <= base && v.length < maxPed && v.some(x => sem(x.bairro || "") === b));
      if (r) r.push(p); else (porBairro[b || "SEM BAIRRO"] = porBairro[b || "SEM BAIRRO"] || []).push(p);
    });
    Object.values(porBairro).forEach(l => dividirViagens(l, base).forEach(v => {
      const r = rotas.filter(x => vagas(x) + vagas(v) <= base && x.length + v.length <= maxPed).sort((a, c) => vagas(a) - vagas(c))[0]; // completa a rota mais vazia
      if (r) r.push(...v); else rotas.push(v);
    }));
    return rotas.map((v, k) => ({ numero: k + 1, pedidos: v, vagas: v.reduce((t, p) => t + vagasPedido(p.volume), 0), km: kmRota(v),
      bairros: [...new Set(v.map(p => p.bairro).filter(Boolean))].slice(0, 4) }));
  }

  // ---- Seguiu a rota? Compara o caminho feito (GPS) com a rota planejada ----
  function distPontoSeg(p, a, b) {
    const k = 111320 * Math.cos(p.lat * Math.PI / 180), X = q => (q.lng - p.lng) * k, Y = q => (q.lat - p.lat) * 110540;
    const ax = X(a), ay = Y(a), bx = X(b), by = Y(b), dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
    return Math.hypot(ax + t * dx, ay + t * dy);
  }
  function distPontoLinha(p, linha) {
    let m = Infinity; for (let i = 1; i < linha.length; i++) m = Math.min(m, distPontoSeg(p, linha[i - 1], linha[i]));
    return linha.length === 1 ? distM(p, linha[0]) : m;
  }
  function kmTrilha(t) { // ignora saltos de GPS (> 2 km entre pontos)
    let s = 0; for (let i = 1; i < t.length; i++) { const d = distM(t[i - 1], t[i]); if (d < 2000) s += d; } return s / 1000;
  }
  // plano: linha planejada [{lat,lng}], trilha: GPS [{lat,lng}], ordemPlan / ordemReal: listas de pedidos
  function seguiuRota(plano, trilha, ordemPlan, ordemReal, kmPlan, o = {}) {
    const tol = o.tol || 200, perto = o.perto || 250;
    const pts = trilha.filter(p => distM(p, LOJA) > perto); // perto da loja não conta
    const fora = pts.map(p => distPontoLinha(p, plano) > tol);
    const ader = pts.length ? Math.round(100 * fora.filter(f => !f).length / pts.length) : null;
    const desvios = []; let cur = null;
    pts.forEach((p, i) => { if (fora[i]) { (cur = cur || []).push(p); } else if (cur) { desvios.push(cur); cur = null; } });
    if (cur) desvios.push(cur);
    const grandes = desvios.filter(d => d.length > 1 && kmTrilha(d) >= 0.3);
    const pos = {}; ordemPlan.forEach((x, i) => pos[x] = i);
    const reais = ordemReal.filter(x => x in pos);
    const lis = []; reais.map(x => pos[x]).forEach(v => { let i = lis.findIndex(w => w >= v); if (i < 0) lis.push(v); else lis[i] = v; }); const naOrdem = lis.length; // maior sequência na ordem planejada
    const kmFeito = kmTrilha(trilha), extra = kmPlan ? Math.round(100 * (kmFeito - kmPlan) / kmPlan) : null;
    // cobertura: quanto da rota planejada o GPS passou por perto (GPS desligado ou falhando derruba)
    const amostra = []; for (let i = 1; i < plano.length; i++) { const d = distM(plano[i - 1], plano[i]), n = Math.max(1, Math.round(d / 100));
      for (let j = 0; j < n; j++) amostra.push({ lat: plano[i - 1].lat + (plano[i].lat - plano[i - 1].lat) * j / n, lng: plano[i - 1].lng + (plano[i].lng - plano[i - 1].lng) * j / n }); }
    const am = amostra.filter(p => distM(p, LOJA) > perto);
    const cob = am.length && trilha.length > 1 ? Math.round(100 * am.filter(p => distPontoLinha(p, trilha) <= tol + 50).length / am.length) : null;
    const nota = ader == null || cob == null ? "sem_gps" : ader < 80 && extra != null && extra <= 5 && cob != null && cob >= 40 && kmFeito > 0.5 ? "melhor" : ader < 55 ? "outra" : cob < 40 ? "gps_falho" : ader >= 80 && cob >= 70 && (extra == null || extra <= 30) ? "seguiu" : "parcial";
    return { aderencia: ader, cobertura: cob, desvios: grandes, kmFeito: Math.round(kmFeito * 10) / 10, kmPlan: kmPlan != null ? Math.round(kmPlan * 10) / 10 : null, extra, naOrdem, total: reais.length, nota };
  }
  // separa o dia de um motoboy em saídas (nova saída quando o bipe tem mais de 30 min de intervalo)
  // Onde o motoboy estava numa hora: ponto de GPS mais perto no tempo (até 'janela' ms de diferença)
  function posicaoEm(trilha, t, janela = 5 * 60000) {
    let melhor = null, dm = janela + 1;
    for (const p of trilha || []) { const d = Math.abs(+new Date(p.em) - t); if (d < dm) { dm = d; melhor = p; } }
    return melhor ? { lat: Number(melhor.lat), lng: Number(melhor.lng) } : null;
  }
  // Saídas da loja = grupos de bipes. Com a trilha: bipe feito longe da loja (baixa manual, pedido recebido de colega na rua)
  // não abre saída nova nem corta a trilha da saída em andamento (09/12: 14918 baixado às 15:34 deu "GPS falhou").
  function saidas(ents, gapMin = 30, trilha = null, raio = 500) {
    const l = ents.filter(e => e.bipado_em).slice().sort((a, b) => new Date(a.bipado_em) - new Date(b.bipado_em)), g = [];
    const naRua = e => { if (!trilha || !trilha.length) return false; const p = posicaoEm(trilha, +new Date(e.bipado_em)); return !!p && distM(p, LOJA) > raio; };
    l.forEach(e => {
      const u = g[g.length - 1];
      if (u && (new Date(e.bipado_em) - new Date(u[u.length - 1].bipado_em) <= gapMin * 60000 || naRua(e))) u.push(e); else g.push([e]);
    });
    return g;
  }
  // Quando o motoboy saiu da loja com o pedido: primeiro ponto de GPS dele depois do bipe a mais de 300 m da loja
  // (e antes da entrega). Divide o tempo em "parado na loja" (bipe → saída) e "na rua" (saída → entrega).
  function temposEntrega(e, trilhaDele, raio = 300) {
    const bip = e.bipado_em ? +new Date(e.bipado_em) : null, fim = e.finalizado_em ? +new Date(e.finalizado_em) : null;
    if (!bip) return { loja: null, rua: null, total: null, saida: null };
    let saida = null;
    for (const p of trilhaDele || []) {
      const t = +new Date(p.em); if (t < bip) continue; if (fim && t > fim) break;
      if (distM({ lat: Number(p.lat), lng: Number(p.lng) }, LOJA) > raio) { saida = t; break; }
    }
    const m = ms => Math.max(0, Math.round(ms / 60000));
    return { saida, total: fim ? m(fim - bip) : null, loja: saida ? m(saida - bip) : null, rua: saida && fim ? m(fim - saida) : null };
  }
  // Prazo da prestação (Wellington 08/12): a loja fecha às 18h e a última leva sai por volta das 18h.
  // Entregue até 17h30 → prestar no mesmo dia ("hoje"). Depois disso → "amanha" (acertar cedo no próximo dia, não é atraso).
  // De dia anterior: "cobrar" (acertar já na abertura); aberto há mais de 1 dia útil (domingo não conta) → "atrasado".
  function prazoPrestacao(finalizado, agora = Date.now()) {
    const loc = t => new Date(+new Date(t) - 3 * 3600e3), f = loc(finalizado), n = loc(agora);
    const dia = d => d.toISOString().slice(0, 10), minF = f.getUTCHours() * 60 + f.getUTCMinutes();
    if (dia(f) === dia(n)) return minF < 17 * 60 + 30 ? "hoje" : "amanha";
    let uteis = 0; const d = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()));
    while (true) { d.setUTCDate(d.getUTCDate() + 1); if (dia(d) > dia(n)) break; if (d.getUTCDay() !== 0) uteis++; }
    // uteis = dias úteis desde a entrega até hoje (contando hoje)
    if (uteis <= 1) return "cobrar";
    return "atrasado";
  }
  // Pedidos do mesmo cliente na mesma rota (Wellington 08/12: cliente fez um pedido e depois outro, paga tudo de uma vez).
  // Junta quem tem o mesmo cliente (não genérico), o mesmo telefone ou o mesmo endereço. Devolve grupos na ordem da rota;
  // o 1º de cada grupo é o "líder" (o cartão que aparece). separados = pedidos que o motoboy pediu para não juntar.
  function juntarMesmoCliente(itens, separados) {
    const sep = separados || new Set(), dono = {}, grupos = [];
    for (const i of itens) {
      if (sep.has(Number(i.pedido))) { grupos.push([i]); continue; }
      // Pedido que "vai junto" (retirada do mesmo cliente, ligado na hora do bipe) fica no grupo do outro mesmo sem chave igual
      const ks = chavesLocal(Object.assign({ fones: [] }, i)).concat(["ped:" + i.pedido], i.juntoDe ? ["ped:" + i.juntoDe] : []);
      const g = ks.map(k => dono[k]).find(Boolean);
      if (g) g.push(i); else grupos.push([i]);
      const alvo = g || grupos[grupos.length - 1];
      ks.forEach(k => { if (!dono[k]) dono[k] = alvo; });
    }
    // O pedido sem endereço (ex.: o 2º pedido só com FONE/PGTO) usa o endereço do outro pedido do mesmo cliente
    grupos.forEach(g => {
      const com = g.find(i => i.endereco);
      if (com) g.forEach(i => { if (!i.endereco) { i.endereco = com.endereco; i.bairro = com.bairro || ""; if (!i.referencia) i.referencia = com.referencia; i.endDoPedido = com.pedido; } });
      const loc = g.find(i => i.lat != null);
      if (loc) g.forEach(i => { if (i.lat == null) { i.lat = loc.lat; i.lng = loc.lng; i.fonteLocal = loc.fonteLocal; } });
    });
    return grupos;
  }
  // Pedido de RETIRADA do mesmo cliente que o motoboy bipou: acha o pedido com endereço com que ele vai junto
  // (Wellington 15/12: o 2º pedido sai como retirada para não cobrar o frete duas vezes). Mesmo código de cliente,
  // ou, no consumidor final (1/300/800, vários clientes no mesmo código), só pelo mesmo celular.
  // Fixo da loja (33225612) vem no cadastro do consumidor final e às vezes na observação: nunca é o fone do cliente
  // (17/12: junções erradas 15947+15929 e 16106+16094 em clientes diferentes)
  const FONES_LOJA = new Set(["33225612"]);
  const foneCliente8 = f => { const n = String((f && f.numero) || "").slice(-8); return n.length >= 8 && !FONES_LOJA.has(n) ? n : null; };
  function parceiroJunto(alvo, lista) {
    const fs = new Set((alvo.fones || []).map(foneCliente8).filter(Boolean));
    const ok = x => Number(x.pedido) !== Number(alvo.pedido) && x.endereco && !x.retirada && (
      (!alvo.generico && !x.generico && alvo.id_cliente && Number(x.id_cliente) === Number(alvo.id_cliente)) ||
      (x.fones || []).some(f => { const n = foneCliente8(f); return n && fs.has(n); }));
    return (lista || []).find(ok) || null;
  }
  // Primeiro nome do cliente (sem "CONSUMIDOR FINAL"/"FINAL"), para conferir a escolha manual do "vai junto"
  const PALAVRAS_GEN = new Set(["CONSUMIDOR", "FINAL", "CLIENTE", "SR", "SRA", "DONA", "SEU", "DE", "DA", "DO", "DOS", "DAS"]);
  function primeiroNome(n) { return sem(n || "").replace(/[^A-Z ]/g, " ").split(/\s+/).find(w => w.length >= 3 && !PALAVRAS_GEN.has(w)) || ""; }
  function mesmoNome(a, b) { const x = primeiroNome(a && a.nome), y = primeiroNome(b && b.nome); return !!x && x === y; }
  // Lista para o motoboy escolher de qual pedido a retirada vai junto (quando não achou sozinho). Antes (até 1.0.85) mostrava
  // TODOS os pedidos da rota e um toque juntava clientes diferentes (16/12 ANA→DAYANE, 17/12 MARIA ELISANGELA→KALINE).
  // Agora: só os do mesmo nome ou mesmo celular; se a observação diz JUNTO, mostra todos, mas o app confirma quando o nome não bate.
  function opcoesJunto(alvo, lista) {
    const fs = new Set((alvo.fones || []).map(foneCliente8).filter(Boolean));
    const liga = x => mesmoNome(alvo, x) || (x.fones || []).some(f => { const n = foneCliente8(f); return n && fs.has(n); }) ||
      (!alvo.generico && !x.generico && alvo.id_cliente && Number(x.id_cliente) === Number(alvo.id_cliente));
    const ok = (lista || []).filter(x => Number(x.pedido) !== Number(alvo.pedido) && x.endereco && !x.juntoDe);
    const certos = ok.filter(liga);
    if (vaiJuntoNaObs(alvo.obs)) return ok.slice().sort((a, b) => liga(b) - liga(a));
    return certos;
  }
  // A vendedora escreveu na observação que vai junto com o outro ("IR JUNTO COM O OUTRO", "VITORIA JUNTO COM O OUTRO")
  const vaiJuntoNaObs = obs => /\bJUNTO\b/.test(sem(obs || ""));
  // Pedidos juntos do mesmo cliente: o que já foi pago no PIX (ex.: 2º pedido "PIX RETIRADA" que vai junto) não entra na cobrança
  // (Wellington 16/12). Se for cartão/dinheiro, soma com o primeiro e o motoboy recebe tudo. Todos pagos: o grupo inteiro.
  const jaPago = x => x.pag === "pix" || x.pag === "pago";
  // Dinheiro e cartão somam e o motoboy recebe tudo junto; boleto também vai junto, mas é outra nota com o próprio boleto (entrega o boleto).
  function aCobrar(ms) {
    const naHora = ms.filter(x => !jaPago(x) && x.pag !== "boleto");
    if (naHora.length && naHora.length < ms.length) return naHora;
    const c = ms.filter(x => !jaPago(x));
    return c.length && c.length < ms.length ? c : ms;
  }
  // Um pagamento só para vários pedidos: cada pedido fica com o seu valor; o 1º leva a sobra (ou a falta) e o troco.
  function dividirPagamento(itens, valor, troco) {
    if (valor == null) return itens.map(() => ({ valor: null, troco: troco == null ? null : 0 }));
    const r = x => Math.round(x * 100) / 100;
    let resto = Number(valor);
    const out = itens.map(() => null);
    for (let k = itens.length - 1; k >= 1; k--) { const v = r(Math.min(Number(itens[k].total || 0), Math.max(0, resto))); out[k] = { valor: v, troco: troco == null ? null : 0 }; resto = r(resto - v); }
    out[0] = { valor: r(resto), troco: troco == null ? null : Number(troco) };
    return out;
  }
  // ---- Precisão do mapa (análise de 07–08/12) ----
  // Local aproximado: achado pelo endereço (geocode), estimado pelas entregas da mesma rua (rua) ou só o bairro (bairro)
  // gps_baixa = GPS de uma entrega que não deu para conferir (13/12: todo cliente entregue fica guardado); vale mais que endereço
  // achado no mapa, mas o "Ir" ainda manda o endereço escrito e a próxima entrega conferida substitui.
  const APROX = ["geocode", "rua", "bairro", "sem_local", "gps_baixa"];
  function localConfirmado(f) { return !!f && !APROX.includes(f); }
  // Endereço em partes: rua, número e bairro, sem complemento/referência. Base da chave única e da busca pela rua.
  const CORTE_COMPL = /\b(APT|APTO|AP|APARTAMENTO|BLOCO|BL|CASA|SALA|LOJA|ANDAR|QUADRA|QD|LOTE|LT|TERREO|FUNDOS|SEM COMPLEMENTO)\b\.?[\s.:º°-]*[A-Z0-9]{0,4}\b/g;
  const CORTE_REF = /\b(REF|REFERENCIA|PROX|PROXIMO|PERTO|EM FRENTE|FRENTE|POR TRAS|ATRAS|AO LADO|VIZINHO|ESQUINA|PRIMEIRA|SEGUNDA|TERCEIRA|ULTIMA|ENTREGAR|DEPOIS|ANTES|APOS|NA PORTARIA)\b.*$/;
  const TIPO_RUA = /\b(RUA|R|AV|AVENIDA|TRAVESSA|TRAV|TV|ALAMEDA|AL|ESTRADA|ROD|RODOVIA|PRACA|VILA)\b\.?/g;
  function partesEndereco(endereco, bairro) {
    let s = sem(endereco).replace(/^\s*END\s*:\s*/, "").replace(/\([^)]*\)/g, " ").replace(/\bS\s*\/\s*N\b|\bSN\b|\bS\.N\.?/g, " SN ");
    // residencial/condomínio antes da rua: começa na rua
    const r = s.match(/(^|[,\s-])((RUA|R\.|AV\.?|AVENIDA|TRAVESSA|TV\.?|ALAMEDA)\s+[A-Z].*)$/);
    if (r && r.index > 0) s = r[2];
    s = s.replace(CORTE_REF, " ").replace(CORTE_COMPL, " ");
    const m = s.match(/^(.*?[A-Z]{2,}.*?)[\s,.-]+(?:N[º°O.]?\s*)?(\d{1,5}[A-Z]?|SN)\b(.*)$/);
    let rua = m ? m[1] : s, numero = m ? m[2] : "", resto = m ? m[3] : "";
    // Sem número ("DONA LINDU II - APT 401 D - BODOCONGO"): a rua é só o 1º pedaço; o resto (bairro) não entra na rua (13/12: a
    // rua guardada virava "DONA LINDU II D BODOCONGO", não casava com a do pedido e o mapa ia para o centro do bairro)
    if (!m) { const pd = s.split(/\s+-\s+|\s*,\s*/).filter(x => x.trim()); if (pd.length > 1) { rua = pd[0]; resto = pd.slice(1).join(" "); } }
    rua = rua.replace(TIPO_RUA, " ").replace(/[^A-Z0-9 ]/g, " ").replace(/\b(DE|DA|DO|DAS|DOS|E)\b/g, " ").replace(/\s+/g, " ").trim();
    let b = sem(bairro || "");
    if (!b || /DIVERSOS/.test(b)) b = resto.replace(CORTE_COMPL, " ").replace(/\b(BAIRRO|CAMPINA GRANDE|PB)\b/g, " ");
    b = b.replace(/[^A-Z0-9 ]/g, " ").replace(/\b(DE|DA|DO|DAS|DOS)\b/g, " ").split(" ").filter(w => w && !/^\d+[A-Z]?$|^[A-Z]{1,2}\d+$/.test(w)).join(" ").trim();
    if (b.split(" ").length > 4) b = "";
    const n = /^\d+/.test(numero) ? parseInt(numero, 10) : null;
    return { rua, numero: numero === "SN" ? "SN" : numero, n, bairro: b };
  }
  // Chave única do endereço: "end:RUA|NUMERO|BAIRRO" (mesmo endereço escrito de jeitos diferentes = mesma chave)
  function chaveEndereco(endereco, bairro) {
    const p = partesEndereco(endereco, bairro);
    if (p.rua.length < 4) return "";
    return "end:" + p.rua + "|" + (p.numero || "") + "|" + p.bairro;
  }
  const BAIRRO_COMUM = new Set(["SAO", "SANTO", "SANTA", "MONTE", "JARDIM", "VILA", "ALTO", "NOVO", "NOVA", "PARQUE", "BAIRRO", "CONJUNTO", "DISTRITO", "JOSE", "MARIA", "NOSSA", "SENHORA"]);
  const palavrasRua = t => String(t || "").split(" ").filter(w => w.length >= 3);
  function mesmaRua(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    const pa = palavrasRua(a), pb = palavrasRua(b); if (!pa.length || !pb.length) return false;
    const ig = (x, y) => x === y || (x.length >= 5 && y.length >= 5 && x.slice(0, 5) === y.slice(0, 5));
    const ida = pa.filter(w => pb.some(x => ig(w, x))).length, volta = pb.filter(x => pa.some(w => ig(w, x))).length;
    return ida / pa.length >= 0.75 && volta / pb.length >= 0.75;
  }
  function mesmoBairro(a, b) {
    if (!a || !b) return null; // não dá para saber
    // Só palavras que distinguem o bairro (análise 12/12: SANTO ANTONIO casava com MONTE SANTO e MONTE CASTELO pela palavra
    // comum e o "centro do bairro" caía 3–4 km longe). Bairro só de palavras comuns precisa ser igual.
    const dist = t => palavrasRua(t).filter(w => !BAIRRO_COMUM.has(w));
    const pa = dist(a), pb = dist(b);
    if (!pa.length || !pb.length) return palavrasRua(a).join(" ") === palavrasRua(b).join(" ");
    const igual = (w, x) => x === w || (x.length >= 5 && w.length >= 5 && x.slice(0, 5) === w.slice(0, 5));
    return pa.some(w => pb.some(x => igual(w, x)));
  }
  // Entregas já feitas como mapa: procura pontos de GPS de entrega na mesma rua (e bairro, quando os dois têm)
  // e estima a casa pelo número (entre dois vizinhos interpola; senão usa o vizinho de número mais perto).
  // pontos = [{ endereco, bairro?, lat, lng }]. Devolve { lat, lng, fonte: "rua", dn } ou null.
  function localPelaRua(alvo, pontos) {
    const a = alvo && alvo.rua != null ? alvo : partesEndereco(alvo && alvo.endereco, alvo && alvo.bairro);
    if (!a.rua || a.rua.length < 4) return null;
    const cand = [];
    for (const p of pontos || []) {
      if (p.lat == null) continue;
      const q = p._p || (p._p = partesEndereco(p.endereco, p.bairro));
      if (!mesmaRua(a.rua, q.rua)) continue;
      if (mesmoBairro(a.bairro, q.bairro) === false) continue; // rua com o mesmo nome em outro bairro
      cand.push({ lat: Number(p.lat), lng: Number(p.lng), n: q.n });
    }
    if (!cand.length) return null;
    const com = cand.filter(c => c.n != null);
    if (a.n != null && com.length) {
      const ab = com.filter(c => c.n <= a.n).sort((x, y) => y.n - x.n)[0], ac = com.filter(c => c.n >= a.n).sort((x, y) => x.n - y.n)[0];
      if (ab && ac && ab.n !== ac.n && distM(ab, ac) < 1500) {
        const f = (a.n - ab.n) / (ac.n - ab.n);
        return { lat: ab.lat + (ac.lat - ab.lat) * f, lng: ab.lng + (ac.lng - ab.lng) * f, fonte: "rua", dn: Math.min(a.n - ab.n, ac.n - a.n) };
      }
      const perto = com.slice().sort((x, y) => Math.abs(x.n - a.n) - Math.abs(y.n - a.n))[0];
      return { lat: perto.lat, lng: perto.lng, fonte: "rua", dn: Math.abs(perto.n - a.n) };
    }
    // sem número: só se os pontos da rua estiverem juntos (rua curta)
    const c = { lat: cand.reduce((s, x) => s + x.lat, 0) / cand.length, lng: cand.reduce((s, x) => s + x.lng, 0) / cand.length };
    if (cand.every(x => distM(x, c) < 400)) return { lat: c.lat, lng: c.lng, fonte: "rua", dn: 999 };
    return null;
  }
  // Centro do bairro pelas entregas feitas nele (mediana; precisa de 3 pontos)
  const CENTRO_ESPALHADO_M = 900;
  function centroBairro(bairro, pontos) {
    const b = partesEndereco("", bairro).bairro; if (!b) return null;
    const l = (pontos || []).filter(p => p.lat != null && mesmoBairro(b, (p._p || (p._p = partesEndereco(p.endereco, p.bairro))).bairro));
    if (l.length < 3) return null;
    const med = v => { const s = v.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const c = { lat: med(l.map(p => Number(p.lat))), lng: med(l.map(p => Number(p.lng))), n: l.length };
    // Pontos espalhados demais (bairro grande ou nomes parecidos de bairros diferentes): o "centro" engana.
    // Análise 16/12: 21 baixas com pino no centro do bairro, mediana 2,7 km do cliente; sem pino, o Ir manda o endereço escrito ao Maps.
    if (med(l.map(p => distM(p, c))) > CENTRO_ESPALHADO_M) return null;
    return c;
  }
  // Pode guardar o GPS da finalização como o ponto da casa do cliente?
  // ctx: { chegada (o app viu ele chegar), paradoSeg (tempo parado ali), distAntes (m do ponto que o app tinha),
  //        fonteAntes, outroAqui (outro pedido, de outro cliente, finalizado no mesmo lugar há pouco) }
  function deveAprender(pos, ctx) {
    const c = ctx || {};
    if (!pos || Number(pos.precisao || 999) > 80) return false;
    if (c.outroAqui) return false;                       // finalizou dois clientes no mesmo ponto: um deles não é ali
    if (c.chegada) return true;                          // o app viu chegar no endereço
    const conf = localConfirmado(c.fonteAntes);
    if (conf && c.distAntes != null) return c.distAntes <= 300;  // já tinha local confirmado: só corrige se for perto
    if (Number(c.paradoSeg || 0) >= 30) return true;     // ficou parado ali (entregando)
    if (c.distAntes != null) return c.distAntes <= 400;  // perto do que o mapa achava
    return false;                                        // sem como conferir: não arrisca
  }
  // Quanto tempo (s) o motoboy está parado no ponto atual (raio 40 m), pelo histórico de posições [{lat,lng,em}]
  function tempoParado(hist, agora, raio = 40) {
    if (!hist || !hist.length) return 0;
    const ult = hist[hist.length - 1]; let ini = +ult.em;
    for (let k = hist.length - 2; k >= 0; k--) { if (distM(hist[k], ult) > raio) break; ini = +hist[k].em; }
    return Math.max(0, Math.round(((agora || Date.now()) - ini) / 1000));
  }
  // Busca grátis com conferência de bairro (Photon e, se falhar, Nominatim; os dois são OpenStreetMap).
  // o.centro = centro do bairro aprendido (descarta ponto a mais de 2,5 km dele); o.nominatim = função de busca opcional.
  async function geocodificar2(buscar, i, o = {}) {
    const q = textoBusca(i); if (!q) return null;
    const pb = partesEndereco(i.endereco, i.bairro && !/DIVERSOS/i.test(i.bairro) ? i.bairro : bairroDoTexto(i.endereco));
    const bairro = pb.bairro, centro = o.centro || null;
    const okBairro = r => {
      if (centro && distM(centro, r) > 2500) return false;
      if (bairro && r.bairro && mesmoBairro(bairro, partesEndereco("", r.bairro).bairro) === false && !centro) return "talvez";
      return true;
    };
    const u = s => "https://photon.komoot.io/api/?limit=6&lang=default&lat=" + CENTRO.lat + "&lon=" + CENTRO.lng + "&bbox=-36.05,-7.40,-35.75,-7.05&q=" + encodeURIComponent(s);
    const um = (f, s) => { const [lng, lat] = f.geometry.coordinates; const p = f.properties || {};
      const r = { lat, lng, tipo: p.type, rua: p.street || (p.type === "street" ? p.name : "") || "", nome: p.name || "", bairro: p.district || p.locality || p.suburb || "" };
      r.conf = distM(CENTRO, r) > 30000 ? null : confereGeo(s, bairro, r); return r; };
    const escolhe = lista => { const ok = lista.filter(r => r.conf === "rua"); return ok.find(r => okBairro(r) === true) || ok.find(r => okBairro(r) === "talvez") || null; };
    let erro = null, r = null;
    try { r = escolhe(((await buscar(u(q))).features || []).map(f => um(f, q))); } catch (e) { erro = e; }
    if (!r && o.nominatim) {
      try {
        const nq = [pb.rua && (pb.n != null ? pb.rua + " " + pb.n : pb.rua), bairro, "Campina Grande", "PB"].filter(Boolean).join(", ");
        const l = await o.nominatim(nq);
        r = escolhe((l || []).map(x => { const a = x.address || {}; const rr = { lat: Number(x.lat), lng: Number(x.lon), tipo: x.type, rua: a.road || "", nome: x.name || "", bairro: a.suburb || a.neighbourhood || a.city_district || a.quarter || "" };
          rr.conf = distM(CENTRO, rr) > 30000 ? null : confereGeo(q, bairro, rr); return rr; }));
      } catch (e) { erro = erro || e; }
    }
    if (r) return Object.assign(r, { conf: "rua" });
    // só o bairro: centro aprendido vale mais que o do mapa
    if (centro) return { lat: centro.lat, lng: centro.lng, conf: "bairro", tipo: "centro_aprendido" };
    if (bairro) {
      try { const s = bairro + ", Campina Grande, PB"; const b = ((await buscar(u(s))).features || []).map(f => um(f, s)).find(x => x.conf);
        if (b) return Object.assign(b, { conf: "bairro" }); } catch (e) { erro = erro || e; }
    }
    if (erro) throw erro;
    return null;
  }
  // Rotas: pedido parado há muito tempo sai mesmo sem completar o mínimo (Wellington 09/12)
  const PARADO_SAI_MIN = 60, PARADO_ALERTA_MIN = 45;
  function rotaPodeSair(r, idadeMin, min, vagasMax) {
    return r.pedidos.length >= min || r.vagas >= vagasMax || r.pedidos.some(p => p.prioridade) || r.pedidos.some(p => idadeMin(p) >= PARADO_SAI_MIN);
  }
  // ----- Análise de 12/12 (Wellington aprovou as 5 melhorias) -----
  // Horário da loja: a view traz a emissão sem fuso (hora de Campina Grande); "agora" é UTC. Trabalha tudo na hora local (UTC-3).
  const localMs = t => typeof t === "number" ? t - 3 * 3600e3 : /[zZ]|[+-]\d\d:?\d\d$/.test(String(t)) ? Date.parse(t) - 3 * 3600e3 : Date.parse(String(t).replace(" ", "T") + "Z");
  // Horas desde a emissão sem contar domingo (loja fechada).
  function horasUteis(desde, agora = Date.now()) {
    const a = localMs(desde), b = localMs(agora); if (isNaN(a) || isNaN(b) || b <= a) return 0;
    let ms = 0, t = a;
    while (t < b) { const fimDia = Math.floor(t / 864e5) * 864e5 + 864e5, f = Math.min(b, fimDia); if (new Date(t).getUTCDay() !== 0) ms += f - t; t = f; }
    return ms / 3600e3;
  }
  // 1) Pedido FINALIZADO que espera mais de 24 h úteis sem motoboy quase sempre já saiu por fora, virou retirada ou foi cancelado
  // (12/12: 11 pedidos de 09–11/12 entravam e saíam das rotas automáticas). Vai para "Conferir" e sai da rota automática.
  // ⭐ Prioridade marcada pela loja traz de volta para a rota.
  const CONFERIR_HORAS = 24;
  // Pedido com dia/horário marcado conta a espera a partir de quando pode sair (20/12)
  function precisaConferir(d, agora = Date.now()) {
    if (!d || d.prioridade || !d.emissao) return false;
    const e = d.horario ? estadoHorario(d.horario, agora) : null;
    if (e && e.fase === "agendado") return false;
    const desde = e && e.liberaEm > localMs(d.emissao) + 3 * 3600e3 ? e.liberaEm : d.emissao;
    return horasUteis(desde, agora) > CONFERIR_HORAS;
  }
  // 4) Última leva (12/12: 18 entregas depois das 18h): das 16h30 às 18h a rota pronta sai com qualquer quantidade de pedidos,
  // para tudo que foi finalizado sair antes de a loja fechar.
  const ULTIMA_LEVA = { de: 16 * 60 + 30, ate: 18 * 60 };
  function minutoLocal(agora = Date.now()) { const d = new Date(localMs(agora)); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
  function ultimaLeva(agora = Date.now()) { const m = minutoLocal(agora); return new Date(localMs(agora)).getUTCDay() !== 0 && m >= ULTIMA_LEVA.de && m < ULTIMA_LEVA.ate; }
  // 3) Rota pronta parada: alerta quando o pedido mais antigo dela espera 45 min ou mais
  const ROTA_PARADA_MIN = 45;
  // 5) Baixa longe do cliente (12/12: 13 entregas finalizadas a mais de 1 km do pino)
  const LONGE_M = 1000;
  function baixaLonge(distM) { return distM != null && Number(distM) > LONGE_M; }
  // ----- Manutenção e troca de óleo (Wellington 09/12) -----
  // Óleo: ideal a cada 1.500 km, no máximo 2.000 km (Wellington 09/12). Aviso quando faltam 50 km.
  const OLEO = { intervalo: 1500, tolerancia: 500, aviso: 50 };
  const TIPOS_MANUT = [
    { id: "oleo", rotulo: "Troca de óleo", ic: "🛢️" }, { id: "pneu", rotulo: "Pneu / câmara", ic: "🛞" },
    { id: "freio", rotulo: "Freio (pastilha/lona)", ic: "🛑" }, { id: "relacao", rotulo: "Relação / corrente", ic: "⛓️" },
    { id: "revisao", rotulo: "Revisão", ic: "🔧" }, { id: "eletrica", rotulo: "Elétrica / bateria", ic: "💡" },
    { id: "outro", rotulo: "Outro serviço", ic: "📝" }, { id: "km", rotulo: "Atualizar KM", ic: "📏", soKm: true }];
  // Outras despesas (Wellington 16/12): lançadas só pelo gestor, na mesma tabela entregas.manutencao (KM opcional)
  const TIPOS_DESPESA = [
    { id: "lavagem", rotulo: "Lavagem", ic: "🧽" }, { id: "peca", rotulo: "Peça / acessório", ic: "🔩" },
    { id: "multa", rotulo: "Multa", ic: "🚨" }, { id: "documento", rotulo: "IPVA / licenciamento / seguro", ic: "📄" },
    { id: "ajuda", rotulo: "Ajuda de custo / diária", ic: "💵" }, { id: "despesa", rotulo: "Outra despesa", ic: "🧾" }];
  const ehDespesa = tipo => TIPOS_DESPESA.some(t => t.id === tipo);
  const tipoManut = id => TIPOS_MANUT.find(t => t.id === id) || TIPOS_DESPESA.find(t => t.id === id) || { id, rotulo: id || "Outro", ic: "📝" };
  // Moto = placa; sem placa (ex.: van sem cadastro) fica pelo nome do motoboy
  const chaveVeiculo = (placa, motoboy) => { const p = String(placa || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return p || "MB:" + String(motoboy || ""); };
  // troca = última troca de óleo { km, proxima_km }; kmAtual = maior KM informado (abastecimento ou manutenção)
  function statusOleo(kmAtual, troca) {
    if (!troca || !(Number(troca.km) > 0)) return { nivel: "sem", texto: "Nenhuma troca de óleo registrada ainda", cor: "#757575" };
    const km = Number(troca.km), prox = Number(troca.proxima_km) > km ? Number(troca.proxima_km) : km + OLEO.intervalo;
    const atual = Math.max(Number(kmAtual) || 0, km), rodou = atual - km, faltam = prox - atual;
    const f = n => Math.round(n).toLocaleString("pt-BR");
    let nivel, texto, cor;
    if (faltam > OLEO.aviso) { nivel = "ok"; cor = "#2e7d32"; texto = `Óleo em dia: faltam ${f(faltam)} km`; }
    else if (faltam > 0) { nivel = "perto"; cor = "#f9a825"; texto = `Trocar óleo em breve: faltam ${f(faltam)} km`; }
    else if (-faltam <= OLEO.tolerancia) { nivel = "trocar"; cor = "#e65100"; texto = `TROCAR O ÓLEO: passou ${f(-faltam)} km da troca ideal (máximo no KM ${f(prox + OLEO.tolerancia)})`; }
    else { nivel = "atrasado"; cor = "#c62828"; texto = `ÓLEO ATRASADO: passou do máximo (${f(rodou)} km desde a última troca)`; }
    return { nivel, texto, cor, kmAtual: atual, rodou, faltam, proxima: prox, limite: prox + OLEO.tolerancia, ultimaKm: km };
  }
  // abast/manut: linhas { motoboy, placa, em, km, tipo?, proxima_km?, valor? } → 1 linha por moto com KM atual, última troca e status
  function frotaOleo(abast, manut) {
    const v = {};
    const pega = (r, k) => v[k] = v[k] || { chave: k, placa: k.startsWith("MB:") ? "" : k, motoboy: r.motoboy, kmAtual: 0, kmEm: null, troca: null, ultEm: null };
    const todos = (abast || []).map(r => Object.assign({ orig: "a" }, r)).concat((manut || []).map(r => Object.assign({ orig: "m" }, r)))
      .sort((a, b) => new Date(a.em) - new Date(b.em));
    for (const r of todos) {
      const x = pega(r, chaveVeiculo(r.placa, r.motoboy)), km = Number(r.km) || 0;
      x.motoboy = r.motoboy || x.motoboy; x.ultEm = r.em;
      if (km > x.kmAtual) { x.kmAtual = km; x.kmEm = r.em; }
      if (r.orig === "m" && r.tipo === "oleo" && km > 0) x.troca = { km, proxima_km: r.proxima_km, em: r.em };
    }
    return Object.values(v).map(x => Object.assign(x, { status: statusOleo(x.kmAtual, x.troca) }));
  }
  // ----- Alertas de despesa (Wellington 16/12) -----
  // abast: { id, motoboy, placa, em, km, litros, valor, tem_foto } (todos do veículo, em ordem qualquer)
  // gpsDesde: { [motoboy]: km rodados pelo GPS desde o último abastecimento lançado }
  const ALERTA_DESP = { kmVolta: 50, pertoKm: 60, consumoDesvio: 0.35, semAbastKm: 300 };
  function alertasDespesa(abast, gpsDesde) {
    const out = [], porVeic = {};
    (abast || []).forEach(a => (porVeic[chaveVeiculo(a.placa, a.motoboy)] = porVeic[chaveVeiculo(a.placa, a.motoboy)] || []).push(a));
    const f0 = n => Math.round(n).toLocaleString("pt-BR"), dt = d => new Date(d).toLocaleDateString("pt-BR");
    Object.values(porVeic).forEach(l => {
      l.sort((a, b) => new Date(a.em) - new Date(b.em));
      const consumo = []; // km/l de cada trecho: km rodados até este abastecimento ÷ litros deste
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1], b = l[i], ka = Number(a.km) || 0, kb = Number(b.km) || 0;
        if (ka > 0 && kb > 0 && kb < ka - ALERTA_DESP.kmVolta) out.push({ nivel: "forte", motoboy: b.motoboy, id: b.id, texto: `KM menor que o anterior: ${f0(kb)} em ${dt(b.em)} (antes ${f0(ka)} em ${dt(a.em)})` });
        else if (ka > 0 && kb >= ka && kb - ka < ALERTA_DESP.pertoKm && Number(b.valor) > 20) out.push({ nivel: "medio", motoboy: b.motoboy, id: b.id, texto: `Abasteceu de novo com só ${f0(kb - ka)} km rodados (${dt(a.em)} → ${dt(b.em)})` });
        if (ka > 0 && kb > ka && Number(b.litros) > 0) consumo.push({ b, kml: (kb - ka) / Number(b.litros) });
      }
      if (consumo.length >= 2) {
        const ord = consumo.map(c => c.kml).sort((x, y) => x - y), med = ord[Math.floor(ord.length / 2)];
        consumo.forEach(c => { if (Math.abs(c.kml - med) / med > ALERTA_DESP.consumoDesvio) out.push({ nivel: "medio", motoboy: c.b.motoboy, id: c.b.id,
          texto: `Consumo fora do normal: ${c.kml.toFixed(1).replace(".", ",")} km/l em ${dt(c.b.em)} (o normal desta moto é ${med.toFixed(1).replace(".", ",")} km/l)` }); });
      }
      l.forEach(a => { if (a.tem_foto === false || a.tem_foto === "false" || a.tem_foto === "f") out.push({ nivel: "leve", motoboy: a.motoboy, id: a.id, texto: `Abastecimento de ${dt(a.em)} sem foto do cupom` }); });
    });
    Object.entries(gpsDesde || {}).forEach(([mb, o]) => { if (o && o.km > ALERTA_DESP.semAbastKm) out.push({ nivel: "medio", motoboy: mb,
      texto: `${f0(o.km)} km rodados no GPS desde o último abastecimento lançado${o.desde ? " (" + dt(o.desde) + ")" : ""}: falta lançar abastecimento?` }); });
    const peso = { forte: 0, medio: 1, leve: 2 };
    return out.sort((a, b) => peso[a.nivel] - peso[b.nivel]);
  }
  // Barra do óleo: quanto da troca já rodou (0–1 até a ideal; passa de 1 depois)
  function barraOleo(st) {
    if (!st || st.nivel === "sem") return null;
    const intervalo = st.proxima - st.ultimaKm || OLEO.intervalo;
    return { pct: Math.max(0, st.rodou / intervalo), rodou: st.rodou, intervalo, maximo: intervalo + OLEO.tolerancia };
  }
  // Custo por entrega = (combustível + manutenção) ÷ entregas feitas
  function custoEntrega(combustivel, manutencao, entregas, km) {
    const total = (Number(combustivel) || 0) + (Number(manutencao) || 0);
    return { total, porEntrega: entregas > 0 && total ? total / entregas : null, porKm: km > 0 && total ? total / km : null };
  }
  // ----- Conta "Transferência loja 2" (Wellington 24/12) -----
  // A van traz a mercadoria da loja 2 para a loja; as entregas dela são o mínimo. Os gastos da van ficam numa conta própria e
  // cada entrega da van entra no custo das entregas pela média das motos (valor que sai da conta da van, para não contar 2 vezes).
  // veics: linhas de entregas.motoboy { nome, placa, veiculo, teste }
  function regraVan(veics) {
    const limpa = p => String(p || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const porNome = {}, porPlaca = {};
    (veics || []).forEach(v => { porNome[v.nome] = v; if (limpa(v.placa)) porPlaca[limpa(v.placa)] = v; });
    const teste = v => v.teste === true || v.teste === "t" || v.teste === "true";
    const motorista = nome => (porNome[nome] || {}).veiculo === "van";
    // gasto: vale a placa do lançamento; sem placa (ou placa desconhecida), vale o veículo do motoboy
    const gasto = r => { const v = porPlaca[limpa(r.placa)]; return v ? v.veiculo === "van" : motorista(r.motoboy); };
    const moto = nome => !!porNome[nome] && !motorista(nome) && !teste(porNome[nome]);
    return { motorista, gasto, moto };
  }
  // Média das motos = gastos das motos ÷ entregas das motos (sem van, loja, Uber, mototáxi e terceirizado). null = sem dados
  function mediaMotos(regra, entregas, gastos) {
    const n = (entregas || []).reduce((t, e) => t + (regra.moto(e.motoboy) ? Number(e.entregues) || 0 : 0), 0);
    const g = (gastos || []).reduce((t, x) => t + (regra.moto(x.motoboy) && !regra.gasto(x) ? Number(x.valor) || 0 : 0), 0);
    return n > 0 && g > 0 ? Math.round(g / n * 100) / 100 : null;
  }
  // ----- Custo real (Wellington 24/12): gastos + salário. Os salários chegam aqui já abertos pela senha dele; nunca ficam no código nem no banco. -----
  // hist: [{ desde: "AAAA-MM", encargos: %, salarios: { NOME: valor por mês } }] · salário do período = soma, dia a dia, de salário ÷ dias do mês
  function salarioPeriodo(hist, nome, de, ate) {
    const h = (hist || []).slice().sort((a, b) => a.desde < b.desde ? -1 : 1);
    if (!h.length || !de || !ate || de > ate) return 0;
    let t = 0;
    for (const d = new Date(de + "T12:00:00Z"), fim = new Date(ate + "T12:00:00Z"); d <= fim; d.setUTCDate(d.getUTCDate() + 1)) {
      const mes = d.toISOString().slice(0, 7), v = h.filter(x => x.desde <= mes).pop() || h[0];
      t += (Number((v.salarios || {})[nome]) || 0) * (1 + (Number(v.encargos) || 0) / 100) / new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    }
    return Math.round(t * 100) / 100;
  }
  // o: { regra (regraVan), mediaGastos (média das motos sem salário), entregas [{motoboy, entregues, frete}], gastos [{motoboy, placa, valor}], salarios {nome: valor no período} }
  // Cada entrega da van entra no custo das entregas pela média real das motos (gastos + salário); o resto da van e do motorista dela é da loja 2.
  function custoReal(o) {
    const R = o.regra, cent = v => Math.round(v * 100) / 100, p = {};
    const P = n => p[n] = p[n] || { nome: n, van: R.motorista(n), entregues: 0, frete: 0, gastos: 0, salario: 0 };
    let gVan = 0;
    (o.entregas || []).forEach(e => { const x = P(e.motoboy); x.entregues += Number(e.entregues) || 0; x.frete += Number(e.frete) || 0; });
    (o.gastos || []).forEach(g => { if (R.gasto(g)) gVan += Number(g.valor) || 0; else P(g.motoboy || "—").gastos += Number(g.valor) || 0; });
    Object.entries(o.salarios || {}).forEach(([n, v]) => { if (v > 0) P(n).salario += v; });
    const l = Object.values(p), soma = (f, k) => l.filter(f).reduce((t, x) => t + x[k], 0);
    const entMotos = soma(x => R.moto(x.nome), "entregues"), salEntregas = soma(x => !x.van, "salario"), salVan = soma(x => x.van, "salario");
    const mediaReal = cent((Number(o.mediaGastos) || 0) + (entMotos ? soma(x => R.moto(x.nome), "salario") / entMotos : 0));
    l.forEach(x => { x.total = x.van ? x.entregues * mediaReal + x.gastos : x.gastos + x.salario; x.porEntrega = x.entregues ? x.total / x.entregues : null; });
    const entregues = soma(() => true, "entregues"), frete = soma(() => true, "frete"), gastos = soma(() => true, "gastos"), entVan = soma(x => x.van, "entregues"), fixo = entVan * mediaReal;
    const total = gastos + salEntregas + fixo;
    return { pessoas: l.sort((a, b) => b.entregues - a.entregues), entregues, frete, gastos, salarios: salEntregas, fixo, entVan, mediaReal, total, porEntrega: entregues ? total / entregues : null, saldo: frete - total,
      loja2: { gastos: gVan, salario: salVan, fixo, total: gVan + salVan - fixo } };
  }
  // ----- Pesquisa de pedido e previsão de entrega (Wellington 13/12) -----
  // O que a pessoa digitou na busca: nº do pedido, valor (R$ 150 / 150,50), telefone ou texto (cliente, bairro, rua).
  function entendeBusca(q) {
    const t = String(q || "").trim(), dig = t.replace(/\D/g, "");
    const r = { num: 0, valorDe: null, valorAte: null, fone: "", palavras: [] };
    if (!t) return r;
    const mv = t.match(/^(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:[,.](\d{1,2}))?$/i);
    const temRS = /^R\$/i.test(t), temCent = /[,]\d{1,2}$|\.\d{1,2}$/.test(t) && !/^\d{1,3}(\.\d{3})+$/.test(t);
    if (mv) {
      const inteiro = Number(mv[1].replace(/\./g, "")), cent = mv[2] ? Number(mv[2].padEnd(2, "0")) / 100 : null;
      if (!temRS && !temCent && /^\d{1,7}$/.test(t)) r.num = inteiro; // número solto: pode ser o pedido…
      if (temRS || temCent || inteiro <= 20000) {                     // …ou o valor do pedido
        if (cent != null) { r.valorDe = inteiro + cent - 0.009; r.valorAte = inteiro + cent + 0.009; }
        else { r.valorDe = inteiro; r.valorAte = inteiro + 0.999; }
      }
      return r;
    }
    if (dig.length >= 8 && !/[a-z]/i.test(t)) { r.fone = dig.slice(-8); return r; }
    r.palavras = sem(t).replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(w => w.length >= 2);
    return r;
  }
  // Ritmo dos motoboys (13/12, últimos 7 dias): 1ª entrega ~13 min depois de sair, ~12 min entre uma entrega e outra.
  // Primeira saída do dia ~9h20; loja fecha 18h (última leva sai até ~18h).
  const RITMO = { primeira: 13, entre: 12, volta: 15, formar: 15, abre: 9 * 60 + 15, fecha: 18 * 60 };
  // x.situacao: 'entregue' | 'nao_entregue' | 'rota' | 'rota_pronta' | 'aguardando' | 'retirada' | outro
  // x.faltam: entregas antes dele (na rua) · x.posicao: lugar dele na rota pronta (0 = 1º) · x.fila: pedidos aguardando antes dele
  // x.saiu: motoboy já saiu da loja · x.livreEm: minutos até um motoboy ficar livre (0 = tem motoboy na loja; null = ninguém trabalhando)
  function previsaoEntrega(x, agora = Date.now(), ritmo = RITMO) {
    const rt = Object.assign({}, RITMO, ritmo || {});
    const hm = ms => { const d = new Date(localMs(ms)); return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0"); };
    const arred = m => Math.max(5, Math.ceil(m / 5) * 5);
    if (x.situacao === "entregue") return { tipo: "feito", texto: "Entregue" + (x.finalizado_em ? " às " + hm(new Date(x.finalizado_em).getTime()) : "") };
    if (x.situacao === "nao_entregue") return { tipo: "parado", texto: "Não entregue: precisa combinar nova entrega com o cliente" };
    if (x.situacao === "retirada") return { tipo: "parado", texto: "Retirada na loja (sem entrega)" };
    if (!["rota", "rota_pronta", "aguardando"].includes(x.situacao)) return { tipo: "parado", texto: "Sem previsão: o pedido ainda não foi finalizado no VR" };
    const mLocal = minutoLocal(agora), dom = new Date(localMs(agora)).getUTCDay() === 0;
    let min, base = "";
    if (x.situacao === "rota") {
      min = (x.saiu ? 0 : 5) + rt.primeira + Math.max(0, x.faltam || 0) * rt.entre;
      base = (x.faltam ? x.faltam + " entrega" + (x.faltam > 1 ? "s" : "") + " antes" : "é a próxima entrega") + (x.saiu ? "" : " · motoboy ainda na loja");
    } else {
      // ainda não saiu: precisa de um motoboy livre (e, se aguardando, de a rota se formar)
      if (dom || mLocal >= rt.fecha) return { tipo: "amanha", texto: "Amanhã cedo: sai na 1ª leva (a partir das 9h)" + (dom ? " de segunda" : "") };
      const espera = Math.max(x.livreEm == null ? 20 : x.livreEm, mLocal < rt.abre ? rt.abre - mLocal : 0);
      const pos = x.situacao === "rota_pronta" ? Math.max(0, x.posicao || 0) : Math.min(6, Math.floor((x.fila || 0) % 7));
      min = espera + (x.situacao === "aguardando" ? rt.formar : 0) + rt.primeira + pos * rt.entre;
      base = (x.situacao === "rota_pronta" ? "na rota pronta, " + (pos + 1) + "º a entregar" : (x.fila ? x.fila + " pedido" + (x.fila > 1 ? "s" : "") + " na frente" : "1º da fila")) +
        (x.livreEm == null ? " · nenhum motoboy rodando agora" : x.livreEm > 0 ? " · motoboy livre em ~" + Math.round(x.livreEm) + " min" : " · tem motoboy na loja");
    }
    const de = agora + min * 60000, ate = agora + arred(min * 1.4 + 5) * 60000;
    const tarde = x.situacao !== "rota" && minutoLocal(ate) >= rt.fecha + 30;
    return { tipo: x.situacao === "rota" ? "rua" : "loja", de, ate, min: Math.round(min), tarde,
      texto: "Entre " + hm(de) + " e " + hm(ate) + (tarde ? " (pode ficar para amanhã cedo)" : ""), motivo: base };
  }
  // ---- Retiradas no balcão (Wellington 16/12) ----
  // Pedido de retirada vai para uma VAGA numerada do balcão (mesmo cliente = mesma vaga).
  // Quem vem buscar diz o nº do pedido (ou nome) e confirma com os 4 últimos números do telefone do cliente.
  const RETIRADA = { VAGAS: 40, ESQUECIDO_MIN: 120 };
  function proximaVaga(ocupadas, max) {
    max = max || RETIRADA.VAGAS; const usadas = new Set((ocupadas || []).map(Number));
    for (let v = 1; v <= max; v++) if (!usadas.has(v)) return v;
    return Math.max(max, ...usadas) + 1; // todas cheias: abre uma vaga extra
  }
  // Dinheiro e cartão se pagam no caixa: o balcão não entrega a quem veio buscar enquanto não estiver pago
  function retiradaTravaPagamento(pag, pagoEm) { return !pagoEm && (pag === "dinheiro" || pag === "cartao" || pag === ""); }
  // 4 últimos números de algum telefone do pedido
  function confereFoneFinal(fones, quatro) {
    const q = soDigitos(quatro); if (q.length !== 4) return false;
    return (fones || []).some(f => soDigitos((f.ddd || "") + (f.numero || "")).slice(-4) === q);
  }
  // Aviso ao cliente quando quem levou foi Uber/outra pessoa (Wellington 16/12; se foi ele mesmo não manda, para economizar)
  function textoRetirado(nome, pedidos, quem, quando) {
    const n = String(nome || "").trim(); const primeiro = n && !/CONSUMIDOR/i.test(n) ? n.split(/\s+/)[0] : "";
    const P = primeiro ? primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase() : "";
    const ps = [].concat(pedidos); const h = new Date(quando || Date.now()).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
    return `Olá${P ? " " + P : ""}! ${ps.length > 1 ? "Seus pedidos nº " + ps.join(", ") + " da MIX Embalagens foram retirados" : "Seu pedido nº " + ps[0] + " da MIX Embalagens foi retirado"} na loja às ${h}` +
      `${quem ? " por " + quem : " pela pessoa que você enviou"}. Obrigado pela preferência!`;
  }
  // Separa o que vem no campo do balcão: 4 números (final do telefone), nº do pedido (5+ dígitos ou código de barras) ou texto (nome/telefone)
  function entendeBalcao(txt) {
    const t = String(txt || "").trim(); const d = soDigitos(t);
    if (/^\d{4}$/.test(t)) return { tipo: "codigo", codigo: t };
    if (d && d.length >= 5 && /^[\d\s.-]+$/.test(t) && d.length <= 7) return { tipo: "pedido", pedidos: [Number(d)] };
    if (d.length > 7 && /^\d+$/.test(t)) return { tipo: "pedido", pedidos: numerosCandidatos(t), barras: true };
    return { tipo: "texto", texto: t };
  }
  // Mesmo cliente = mesma vaga (Wellington 16/12: várias compras em dias diferentes ficavam em cantos diferentes e uma era esquecida).
  // Cliente cadastrado: pelo código; consumidor final (1/300/800, muita gente no mesmo código): pelo celular.
  function chaveClienteRetirada(d) {
    if (!d) return null;
    if (!d.generico && d.id_cliente) return "cli:" + d.id_cliente;
    const f = (d.fones || [])[0]; return f ? "tel:" + soDigitos(f.numero).slice(-8) : null;
  }
  // Em que pé está a retirada
  function estadoRetirada(r, agora) {
    agora = agora || Date.now();
    if (r.entregue_em) return { fase: "entregue" };
    if (!r.vaga) return { fase: "guardar" };
    const min = r.guardado_em ? Math.round((agora - new Date(r.guardado_em)) / 60000) : 0;
    return { fase: r.vai_passar_em ? "caminho" : "pronto", min, esquecido: min >= RETIRADA.ESQUECIDO_MIN, diaInteiro: min >= 24 * 60 };
  }

  // 17/12 (Wellington): histórico do pedido mostra ✖ vermelho com o motivo quando o aviso do WhatsApp não saiu.
  // "Normal" = não é falha (pedido já entregue antes do aviso "saiu", não entregue não avisa).
  function avisoErroNormal(erro) { return /^(ja finalizado|nao avisa nao entregue|loja não quis avisar)$/i.test(String(erro || "").trim()); }
  function motivoAviso(erro) {
    const e = String(erro || "");
    if (/sem celular/i.test(e)) return "pedido sem celular";
    if (/sem whatsapp/i.test(e)) return "número sem WhatsApp";
    if (/expirou|nao reenviado|parado/i.test(e)) return "o WhatsApp da loja estava parado e o aviso perdeu a hora";
    if (/403|Unauthori/i.test(e)) return "WhatsApp oficial bloqueado (Gupshup)";
    if (/fetch failed|timeout|aborted/i.test(e)) return "sem internet no PC do caixa";
    return e.slice(0, 80);
  }

  // 20/12 (Wellington): resposta do cliente no WhatsApp vai para o motoboy SÓ se a entrega ainda está com ele (status rota).
  // Não vai: reação, figurinha, "obrigado/ok/bom dia" e resposta automática de WhatsApp Business (boas-vindas etc.).
  // Devolve o texto para mostrar no app, ou null.
  const RESP_SEM_VALOR = new Set(("obrigado obrigada obrigadao obrigadinho obrigadinha obrigados obrigadas obg obgd brigado brigada grato grata gratidao valeu vlw " +
    "ok okay okk blz beleza certo certinho ta to bom boa otimo otima show top perfeito massa joia tranquilo tudo bem sim ss amem deus abencoe abencoado " +
    "de nada dia tarde noite ola oi opa e a o vc voce voces tb tambem muito muita demais viu pela pelo entrega recebido recebi recebida chegou ja aqui " +
    "kkk kkkk rs ate mais tchau mt mto").split(" "));
  const RESP_AUTOMATICA = /agradece (o )?(seu )?contato|como (posso|podemos) (te |lhe )?ajudar|bem[- ]?vind|mensagem automatica|horario de (atendimento|funcionamento)|aqui quem fala|(em breve|logo) (retornaremos|responderemos|retornamos|te respond)|perfil (profissional|comercial)|selecione uma opcao|digite (o numero|uma opcao)|nosso cardapio|fora do (horario|expediente)|no momento (nao|estamos)/;
  function respostaParaMotoboy(tipo, texto) {
    tipo = String(tipo || "text").toLowerCase();
    if (/reaction|sticker/.test(tipo)) return null;
    if (tipo === "location") return "📍 O cliente mandou a LOCALIZAÇÃO dele";
    if (tipo === "image") return "📷 O cliente mandou uma foto pelo WhatsApp (a loja vê no painel)";
    if (tipo === "audio" || tipo === "voice") return "🎤 O cliente mandou um áudio pelo WhatsApp (a loja ouve e te avisa)";
    if (tipo === "video" || tipo === "file" || tipo === "document") return "📎 O cliente mandou um arquivo pelo WhatsApp (a loja vê no painel)";
    const t = String(texto || "").trim();
    if (!t || /^\[[a-z_]+\]$/i.test(t)) return null;
    const n = sem(t).toLowerCase();
    if (RESP_AUTOMATICA.test(n)) return null;
    const palavras = n.replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
    if (!palavras.length || palavras.every(w => RESP_SEM_VALOR.has(w) || /^(k+|h[aeu]+h[aeu]*|rs+)$/.test(w))) return null;
    return t.length > 400 ? t.slice(0, 400) + "…" : t;
  }
  // ----- Horário pedido pelo cliente na observação (Wellington 20/12) -----
  // "ATE AS 11:00H", "APOS AS 17:00", "DEPOIS DE 14H30", "A PARTIR DE 16:30", "ENTRE 13:30 E 15H", "AS 16:30H",
  // "AMANHA PELA MANHA", "AMANHA PRIMEIRA ROTA", "SO NA SEXTA", "AMANHA - 16/12", "SITE #427421 08/12/2026 16:00-18:00".
  // Resultado: { tipo: ate|apos|as|entre|periodo|dia, dia: "AAAA-MM-DD", ini, fim (minutos do dia ou null), texto, duvida, fonte }.
  // Pedido com horário mais tarde fica fora de "Aguardando rota" até HORARIO.ANTES min antes; "até X" vai para a frente.
  const HORARIO = { ANTES: 40, URGENTE: 60, ABRE: 7 * 60 + 30, MANHA_ATE: 12 * 60, TARDE_DE: 13 * 60, PRIMEIRA_ATE: 10 * 60 };
  const DIAS_SEM = ["DOMINGO", "SEGUNDA", "TERCA", "QUARTA", "QUINTA", "SEXTA", "SABADO"];
  const H_RE = "(\\d{1,2})(?:\\s*[:H.,]\\s*(\\d{2})|\\s*(?:HORAS|HRS|HS|H)\\b)?(?:\\s*(?:HORAS|HRS|HS|H)\\b)?";
  const diaStr = ms => new Date(ms).toISOString().slice(0, 10);
  const diaMs = s => Date.parse(s + "T00:00:00Z");
  const fmtMin = m => Math.floor(m / 60) + "h" + (m % 60 ? String(m % 60).padStart(2, "0") : "");
  function horaDe(h, m, depois) {
    const H = Number(h), M = Number(m || 0);
    if (!(H >= 6 && H <= 21) || M > 59) return null;
    if (/^\s*(DIA|UN|R\$|REAIS|KM|CX|PC|PAC|FARD|KG|%|METRO|ANOS|MIN)/.test(depois || "")) return null;
    return H * 60 + M;
  }
  // Próximo dia de loja (domingo fechado)
  const semDomingo = ms => new Date(ms).getUTCDay() === 0 ? ms + 864e5 : ms;
  function horarioObs(obs, emissao) {
    const T = sem(obs).replace(/\s*\r?\n\s*/g, " | ").replace(/[ \t]+/g, " ");
    if (!T.trim()) return null;
    const em = localMs(emissao instanceof Date ? emissao.getTime() : emissao || Date.now()); if (isNaN(em)) return null;
    const hojeMs = Math.floor(em / 864e5) * 864e5, minEm = Math.round((em - hojeMs) / 60000);
    let r = null, duvida = false, achados = [];
    const pega = (re, fn) => { let m; const g = new RegExp(re, "g"); while ((m = g.exec(T))) { const x = fn(m, T.slice(m.index + m[0].length, m.index + m[0].length + 10)); if (x) achados.push(Object.assign(x, { texto: m[0].trim(), pos: m.index })); } };
    // Janela do site (dia + faixa): vale sozinha
    const site = T.match(/SITE #\d+ (\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})-(\d{2}):(\d{2})/);
    if (site) return { tipo: "entre", dia: `${site[3]}-${site[2]}-${site[1]}`, ini: +site[4] * 60 + +site[5], fim: +site[6] * 60 + +site[7], texto: site[0].replace(/SITE #\d+ /, "site "), duvida: false, fonte: "obs" };
    pega(`\\b(?:ENTRE|A PARTIR D[AEO]S?|DE)\\s*(?:AS\\s*)?${H_RE}\\s*(?:E|ATE|A|-)\\s*(?:AS\\s*)?${H_RE}`, (m, dp) => {
      const a = horaDe(m[1], m[2]), b = horaDe(m[3], m[4], dp); return a != null && b != null && b > a ? { tipo: "entre", ini: a, fim: b } : null; });
    pega(`\\b(?:ATE|ATA|ANTES D[AEO]S?)\\s*(?:NO MAXIMO\\s*)?(?:AS?\\s+)?${H_RE}`, (m, dp) => { const a = horaDe(m[1], m[2], dp); return a != null ? { tipo: "ate", ini: null, fim: a } : null; });
    pega(`\\b(?:APOS|DEPOIS D[AEO]S?|A PARTIR D[AEO]S?)\\s*(?:AS?\\s+)?${H_RE}`, (m, dp) => { const a = horaDe(m[1], m[2], dp); return a != null ? { tipo: "apos", ini: a, fim: null } : null; });
    pega(`\\b(?:AS|PARA AS|PRA AS)\\s+(\\d{1,2})(?:\\s*[:H]\\s*(\\d{2})|\\s*(?:HORAS|HRS|HS|H)\\b)`, (m, dp) => { const a = horaDe(m[1], m[2], dp); return a != null ? { tipo: "as", ini: a, fim: a + 15 } : null; });
    // Pedaço dentro de outro maior ("a partir de X até Y" dentro do "entre", "AS 17:00" dentro do "APOS AS 17:00") não conta
    const fica = [];
    achados.slice().sort((a, b) => b.texto.length - a.texto.length).forEach(a => { if (!fica.some(k => a.pos < k.pos + k.texto.length + 1 && k.pos < a.pos + a.texto.length + 1)) fica.push(a); });
    achados = fica.sort((a, b) => a.pos - b.pos);
    // "SE ... DEPOIS DAS 17:30 FALAR COMIGO", "SE NAO CONSEGUIR ... AS 18:10": condição, não horário certo
    achados.forEach(a => { if (/\bSE\b/.test(T.slice(Math.max(0, a.pos - 50), a.pos).split("|").pop())) duvida = true; });
    const tipos = new Set(achados.map(a => a.tipo + (a.ini || "") + "-" + (a.fim || "")));
    if (tipos.size > 1) duvida = true;
    r = achados[0] ? Object.assign({}, achados[0]) : null;
    // Período do dia
    const temDia = /\bAMANHA\b|\bPRIMEIRA ROTA\b/.test(T);
    if (!r && /\bPRIMEIRA ROTA\b/.test(T)) r = { tipo: "periodo", ini: null, fim: HORARIO.PRIMEIRA_ATE, texto: "1ª rota" };
    if (!r && /(PELA|DE|NA PARTE DA) MANHA\b/.test(T) && (temDia || /ENTREGAR|\bIR\b|SAIR|ROTA/.test(T))) r = { tipo: "periodo", ini: null, fim: HORARIO.MANHA_ATE, texto: "manhã" };
    if (!r && /(\bA|DE|NA PARTE DA|ROTA DA) TARDE\b/.test(T) && (temDia || /ENTREGAR|\bIR\b|SAIR|ROTA/.test(T))) r = { tipo: "periodo", ini: HORARIO.TARDE_DE, fim: null, texto: "tarde" };
    // Dia
    let dia = null;
    const dt = T.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (dt && /AMANHA|\bDIA\b|PARA|PRA|SAIR|ENTREG|ENVIAR|SEGUNDA|TERCA|QUARTA|QUINTA|SEXTA|SABADO|ROTA/.test(T)) {
      const d = +dt[1], mo = +dt[2], ano = new Date(em).getUTCFullYear();
      if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
        let ms = Date.UTC(ano, mo - 1, d); if (ms < hojeMs - 30 * 864e5) ms = Date.UTC(ano + 1, mo - 1, d);
        if (ms >= hojeMs - 864e5 && ms <= hojeMs + 14 * 864e5) dia = ms;
      }
    }
    if (dia == null && /\bAMANHA\b/.test(T) && !/SE NAO CONSEGUIR|SENAO|SE NAO DER/.test(T)) dia = semDomingo(hojeMs + 864e5);
    else if (dia == null && /\bAMANHA\b/.test(T)) duvida = true;
    if (dia == null) {
      let ds = T.match(/\b(?:NA|NO|SO|SOMENTE|PARA|PRA|ATE|DIA|ENVIAR|ENTREGAR|SAIR)\s+(?:NA\s+|NO\s+)?(SEGUNDA|TERCA|QUARTA|QUINTA|SEXTA|SABADO)(?!\s*(?:RUA|CASA|ANDAR|PORTA|DOS?|DAS?)\b)|\b(SEGUNDA|TERCA|QUARTA|QUINTA|SEXTA|SABADO)(?:\s*-?\s*FEIRA|\s+(?=APOS|DEPOIS|ATE|A TARDE|PELA MANHA|NA PRIMEIRA))/);
      if (ds && /PEDIDO|\bFEZ|COMPROU|DESDE|\bDE\s*$/.test(T.slice(Math.max(0, ds.index - 20), ds.index + (ds[0].indexOf(ds[1] || ds[2]))))) ds = null;
      if (ds) { const alvo = DIAS_SEM.indexOf(ds[1] || ds[2]); let ms = hojeMs + 864e5; while (new Date(ms).getUTCDay() !== alvo) ms += 864e5; dia = ms; }
    }
    if (!r && dia == null) return duvida ? { tipo: "dia", dia: null, ini: null, fim: null, texto: "", duvida: true, fonte: "obs" } : null;
    if (!r) r = { tipo: "dia", ini: null, fim: null, texto: "" };
    // Sem dia escrito e o pedido saiu do caixa depois do horário: é para o dia seguinte
    if (dia == null) { dia = hojeMs; const lim = r.fim != null ? r.fim : r.ini; if (lim != null && minEm > lim) dia = semDomingo(hojeMs + 864e5); }
    return { tipo: r.tipo, dia: diaStr(dia), ini: r.ini == null ? null : r.ini, fim: r.fim == null ? null : r.fim, texto: r.texto || "", duvida, fonte: "obs" };
  }
  // O que a loja ajustou à mão (evento 'horario') vale mais que a observação; { limpar: true } = sem horário
  function horarioPedido(obs, emissao, loja) {
    const l = typeof loja === "string" ? (() => { try { return JSON.parse(loja); } catch (e) { return null; } })() : loja;
    if (l && l.obs) return horarioObs(obs, emissao);
    if (l) return l.limpar ? null : { tipo: l.tipo || "dia", dia: l.dia, ini: l.ini == null ? null : Number(l.ini), fim: l.fim == null ? null : Number(l.fim), texto: "", duvida: false, fonte: "loja" };
    return horarioObs(obs, emissao);
  }
  // Em que pé está: agendado (ainda cedo), liberado, urgente (vence em até 1 h) ou atrasado
  function estadoHorario(h, agora = Date.now()) {
    if (!h || !h.dia) return null;
    const a = localMs(agora), d0 = diaMs(h.dia), hoje = Math.floor(a / 864e5) * 864e5;
    const liberaEm = d0 + (h.ini != null ? Math.max(HORARIO.ABRE, h.ini - HORARIO.ANTES) : HORARIO.ABRE) * 60000;
    const venceEm = h.fim != null ? d0 + h.fim * 60000 : null;
    const fase = a < liberaEm ? "agendado" : venceEm != null && a > venceEm ? "atrasado" : venceEm != null && venceEm - a <= HORARIO.URGENTE * 60000 ? "urgente" : "liberado";
    const nd = Math.round((d0 - hoje) / 864e5);
    const quando = nd === 0 ? "" : nd === 1 ? "amanhã " : nd === -1 ? "ontem " : ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(d0).getUTCDay()] + " " + h.dia.slice(8, 10) + "/" + h.dia.slice(5, 7) + " ";
    const hora = h.tipo === "ate" ? "até " + fmtMin(h.fim) : h.tipo === "apos" ? "após " + fmtMin(h.ini) : h.tipo === "as" ? "às " + fmtMin(h.ini)
      : h.tipo === "entre" ? fmtMin(h.ini) + "–" + fmtMin(h.fim) : h.tipo === "periodo" ? (h.texto || (h.ini != null ? "tarde" : "manhã")) + (h.fim != null ? " (até " + fmtMin(h.fim) + ")" : " (após " + fmtMin(h.ini) + ")") : "";
    const rotulo = "⏰ " + (quando + hora).trim() || "⏰";
    // utc: horários reais (para comparar com Date.now())
    return { fase, liberaEm: liberaEm + 3 * 3600e3, venceEm: venceEm == null ? null : venceEm + 3 * 3600e3, rotulo: rotulo.replace(/\s+$/, ""), duvida: !!h.duvida };
  }
  // Ordem da rota do motoboy: "até X" vai para a frente (o que vence primeiro antes); "após X" que ainda não chegou a hora vai para o fim.
  function ordemHorario(lista, agora = Date.now()) {
    const est = x => x.horario ? estadoHorario(x.horario, agora) : null;
    const ate = [], meio = [], fim = [];
    lista.forEach(x => { const e = est(x); if (e && e.venceEm != null && e.fase !== "agendado") ate.push([x, e.venceEm]); else if (e && e.fase === "agendado") fim.push([x, e.liberaEm]); else meio.push(x); });
    ate.sort((a, b) => a[1] - b[1]); fim.sort((a, b) => a[1] - b[1]);
    return ate.map(a => a[0]).concat(meio, fim.map(a => a[0]));
  }
  // Tira o horário do fim do endereço ("RUA SANTA LUZIA - 203 - PEDREGAL - ATE AS 11:00H")
  function semHorarioNoEndereco(end) {
    return String(end || "").replace(/[\s\-–(]*\b(ATE|ATÉ|APOS|APÓS|DEPOIS D[AEO]S?|A PARTIR D[AEO]S?|ANTES D[AEO]S?)\s*(AS|ÀS)?\s*\d{1,2}(\s*[:Hh]\s*\d{2})?\s*(HORAS|HRS|HS|H)?\)?\s*$/i, "").trim();
  }
  const api = { salarioPeriodo, custoReal, regraVan, mediaMotos, respostaParaMotoboy, HORARIO, horarioObs, horarioPedido, estadoHorario, ordemHorario, semHorarioNoEndereco, avisoErroNormal, motivoAviso, RETIRADA, proximaVaga, retiradaTravaPagamento, confereFoneFinal, textoRetirado, entendeBalcao, estadoRetirada, chaveClienteRetirada, entendeBusca, previsaoEntrega, RITMO, partirEnd, horasUteis, precisaConferir, CONFERIR_HORAS, ultimaLeva, ULTIMA_LEVA, minutoLocal, ROTA_PARADA_MIN, LONGE_M, baixaLonge, OLEO, TIPOS_MANUT, TIPOS_DESPESA, ehDespesa, alertasDespesa, ALERTA_DESP, barraOleo, tipoManut, chaveVeiculo, statusOleo, frotaOleo, custoEntrega, posicaoEm, localConfirmado, APROX, partesEndereco, chaveEndereco, mesmaRua, mesmoBairro, localPelaRua, centroBairro, deveAprender, tempoParado, geocodificar2, rotaPodeSair, PARADO_SAI_MIN, PARADO_ALERTA_MIN, juntarMesmoCliente, parceiroJunto, opcoesJunto, mesmoNome, primeiroNome, jaPago, aCobrar, vaiJuntoNaObs, dividirPagamento, prazoPrestacao, temposEntrega, agrupaBairro, celula, setAprendido, custoTrecho, trechosDaSaida, distPontoLinha, kmTrilha, seguiuRota, saidas, kmRota, montarRotasInteligentes, prioridadeNaFrente, pagamentoPrevisto, PAG_ROTULO, pagamentoAcao, telefones, lerPedido, chavesLocal, normEndereco, numerosCandidatos,
    distM, ordenarRota, acerto, brl, FORMAS_PRESTAR, formaDe, precisaPrestar, valorPrestar, resumoPrestacao, chegou, textoBusca, LOJA, CENTRO, VAGAS_ROTA, vagasPedido, dividirViagens, rumo, cortesZona, dividirZonas, agruparViagens, confereGeo, geocodificar, bairroDoTexto, linkMaps, linkWhats, sem };
  if (typeof module !== "undefined") module.exports = api; else raiz.Nucleo = api;
})(typeof window !== "undefined" ? window : globalThis);
