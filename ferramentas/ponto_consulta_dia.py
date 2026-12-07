# Consulta avulsa (SÓ LEITURA): como o Secullum vai calcular um dia futuro (ex.: feriado).
# Usa só login, GET e Calcular (não altera nada). Grava um resumo por número de folha em rh.ponto_carga.
import json, os, re, sys, urllib.request, urllib.parse, urllib.error, datetime as dt
import psycopg
cfg = json.loads(os.environ["PONTO_CFG"]); DIAS = os.environ.get("DIA", "2026-12-08").split(","); FOLHAS = [x for x in os.environ.get("FOLHAS", "").split(",") if x]
AUT = "https://autenticador.secullum.com.br"
API = "https://pontowebintegracaoexterna.secullum.com.br/IntegracaoExterna/"
def req(url, metodo="GET", corpo=None, cab=None, form=False):
    h = {"Accept": "application/json", "Accept-Language": "pt-BR"}; h.update(cab or {})
    dados = None
    if corpo is not None:
        if form: dados = urllib.parse.urlencode(corpo).encode(); h["Content-Type"] = "application/x-www-form-urlencoded"
        else: dados = json.dumps(corpo).encode(); h["Content-Type"] = "application/json"
    if metodo == "POST": assert url.startswith(AUT + "/Token") or url.startswith(API + "Calcular")
    try: r = urllib.request.urlopen(urllib.request.Request(url, data=dados, headers=h, method=metodo), timeout=60)
    except urllib.error.HTTPError as e: raise RuntimeError("HTTP %s: %s" % (e.code, e.read().decode("utf-8", "replace")[:150])) from None
    t = r.read().decode("utf-8"); return json.loads(t) if t.strip() else None
def achar(o, *n):
    if isinstance(o, dict):
        for k, v in o.items():
            if k.lower() in [x.lower() for x in n]: return v
db = psycopg.connect(cfg["db"], autocommit=True)
def log(etapa, ok, msg): db.execute("insert into rh.ponto_carga (etapa, ok, msg) values (%s,%s,%s)", (etapa, ok, str(msg)[:500])); print(etapa)
tok = req(AUT + "/Token", "POST", {"grant_type": "password", "username": cfg["email"].strip().lower(), "password": str(cfg["senha"]).strip(), "client_id": "3"}, form=True)["access_token"]
bancos = req(AUT + "/ContasSecullumExterno/ListarBancos/", cab={"Authorization": "Bearer " + tok})
banco = ([b for b in bancos if str(achar(b, "clienteId")) == "3"] or bancos)[0]
H = {"Authorization": "Bearer " + tok, "secullumidbancoselecionado": str(achar(banco, "id"))}
# rotas GET de feriado (se existirem)
for rota in ():
    try:
        r = req(API + rota, cab=H)
        if rota.startswith("Feriado"):
            r = [x for x in (r or []) if "12-08" in json.dumps(x) or "2026-12" in json.dumps(x)] if isinstance(r, list) else r
        log("consulta " + rota, True, json.dumps(r, ensure_ascii=False)[:500])
    except Exception as e: log("consulta " + rota, False, str(e)[:200])
func = req(API + "Funcionarios", cab=H) or []
cols_log = False
for f in func:
    if achar(f, "Demissao"): continue
    if FOLHAS and str(achar(f, "NumeroFolha")) not in FOLHAS: continue
    folha = achar(f, "NumeroFolha"); cpf = achar(f, "Cpf"); pis = achar(f, "NumeroPis")
    try:
        r = req(API + "Calcular", "POST", {"FuncionarioCpf": cpf or "", "FuncionarioPis": pis or "", "DataInicial": min(DIAS), "DataFinal": max(DIAS)}, cab=H)
        cols = r.get("Colunas") or []
        if not cols_log: log("consulta colunas", True, json.dumps(cols, ensure_ascii=False)); cols_log = True
        for ln in r.get("Linhas") or []:
            vals = {k: v for k, v in zip(cols, ln.get("Value") or []) if v not in (None, "", "00:00")}
            log("consulta", True, "folha %s %s" % (folha, json.dumps(vals, ensure_ascii=False)))
    except Exception as e: log("consulta", False, "folha %s %s" % (folha, str(e)[:200]))
