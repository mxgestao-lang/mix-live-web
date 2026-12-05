# Lê o ponto no Secullum (integração externa) e grava no Neon (schema rh).
# SÓ LEITURA no Secullum: usa apenas GET e as rotas de cálculo (Calcular), que não alteram nada.
# Não imprime dados no log (o repositório é público). Não guarda CPF, PIS nem dados pessoais.
import json, os, re, sys, urllib.request, urllib.parse, urllib.error, datetime as dt
import psycopg

cfg = json.loads(os.environ["PONTO_CFG"])
AUT = "https://autenticador.secullum.com.br"
API = "https://pontowebintegracaoexterna.secullum.com.br/IntegracaoExterna/"
TZ = dt.timezone(dt.timedelta(hours=-3))
agora = dt.datetime.now(TZ); hoje = agora.date()
SENS = re.compile(r"(cpf|pis|rg$|ctps|endere|telefone|celular|email|nascimento|mae|pai|foto|bairro|cep|cidade|uf$|salario|senha|identidade|titulo|carteira|banco|agencia|conta)", re.I)

def req(url, metodo="GET", corpo=None, cab=None, form=False):
    h = {"Accept": "application/json", "Accept-Language": "pt-BR"}; h.update(cab or {})
    dados = None
    if corpo is not None:
        if form: dados = urllib.parse.urlencode(corpo).encode(); h["Content-Type"] = "application/x-www-form-urlencoded"
        else: dados = json.dumps(corpo).encode(); h["Content-Type"] = "application/json"
    assert metodo in ("GET", "POST")
    if metodo == "POST": assert url.startswith(AUT + "/Token") or url.startswith(API + "Calcular"), "POST só para login e cálculo"
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, data=dados, headers=h, method=metodo), timeout=60)
    except urllib.error.HTTPError as e:
        corpo_err = e.read().decode("utf-8", "replace")[:300]
        raise RuntimeError("HTTP %s em %s: %s" % (e.code, url.split("?")[0].rsplit("/", 1)[-1], corpo_err)) from None
    t = r.read().decode("utf-8")
    return json.loads(t) if t.strip() else None

def limpa(o):
    if isinstance(o, dict): return {k: limpa(v) for k, v in o.items() if not SENS.search(k)}
    if isinstance(o, list): return [limpa(x) for x in o]
    return o

def achar(o, *nomes):
    if not isinstance(o, dict): return None
    for k, v in o.items():
        if k.lower() in [n.lower() for n in nomes]: return v
    return None

db = psycopg.connect(cfg["db"], autocommit=True)
def log(etapa, ok, msg=""):
    db.execute("insert into rh.ponto_carga (etapa, ok, msg) values (%s,%s,%s)", (etapa, ok, str(msg)[:500]))
    print(etapa, "ok" if ok else "ERRO")

def _gancho(tipo, valor, tb):
    try: log("erro", False, "%s: %s" % (tipo.__name__, valor))
    except Exception: pass
    sys.__excepthook__(tipo, valor, tb)
sys.excepthook = _gancho

EMAIL = str(cfg.get("email", "")).strip().lower(); SENHA = str(cfg.get("senha", "")).strip()
# diagnóstico sem expor a senha: só tipo e tamanho
DIAG = "email=%s*** tipo_senha=%s tam_senha=%d" % (EMAIL[:3], type(cfg.get("senha")).__name__, len(SENHA))
try:
    tok = req(AUT + "/Token", "POST", {"grant_type": "password", "username": EMAIL, "password": SENHA, "client_id": "3"}, form=True)["access_token"]
    bancos = req(AUT + "/ContasSecullumExterno/ListarBancos/", cab={"Authorization": "Bearer " + tok})
    ponto = [b for b in bancos if str(achar(b, "clienteId")) == "3"] or bancos
    banco = next((b for b in ponto if str(achar(b, "id")) == str(cfg.get("banco", ""))), ponto[0])
    H = {"Authorization": "Bearer " + tok, "secullumidbancoselecionado": str(achar(banco, "id"))}
    log("login", True, "%d banco(s); clienteIds=%s; chaves=%s" % (len(bancos), [achar(b, "clienteId") for b in bancos], sorted(banco.keys()) if isinstance(banco, dict) else type(banco).__name__))
except urllib.error.HTTPError as e:
    corpo = e.read().decode("utf-8", "replace")[:200]
    log("login", False, "HTTP %s %s | %s" % (e.code, corpo, DIAG)); sys.exit(1)
except Exception as e:
    log("login", False, type(e).__name__ + ": " + str(e)[:200]); sys.exit(1)

# 1) funcionários (nome, folha, função, horário, admissão); CPF/PIS ficam só na memória
func = req(API + "Funcionarios", cab=H) or []
porId, porPis, porCpf, chaves = {}, {}, {}, []
for f in func:
    folha = achar(f, "NumeroFolha", "Folha"); nome = achar(f, "Nome")
    try: folha = int(str(folha).strip())
    except Exception: continue
    fid, pis, cpf = achar(f, "Id"), achar(f, "NumeroPis", "Pis"), achar(f, "Cpf")
    if fid is not None: porId[str(fid)] = folha
    if pis: porPis[re.sub(r"\D", "", str(pis))] = folha
    if cpf: porCpf[re.sub(r"\D", "", str(cpf))] = folha
    dem = achar(f, "Demissao")
    if not dem: chaves.append((folha, cpf, pis))
    fun = achar(f, "FuncaoDescricao") or (achar(achar(f, "Funcao") or {}, "Descricao") if isinstance(achar(f, "Funcao"), dict) else achar(f, "Funcao"))
    hor = achar(f, "HorarioNumero") or (achar(achar(f, "Horario") or {}, "Numero") if isinstance(achar(f, "Horario"), dict) else achar(f, "Horario"))
    adm = (str(achar(f, "Admissao") or "")[:10]) or None
    db.execute("""insert into rh.ponto_func (folha, nome, funcao, horario_numero, admissao, demissao, raw, atualizado_em)
                  values (%s,%s,%s,%s,%s,%s,%s,now())
                  on conflict (folha) do update set nome=excluded.nome, funcao=coalesce(excluded.funcao, rh.ponto_func.funcao),
                  horario_numero=coalesce(excluded.horario_numero, rh.ponto_func.horario_numero), admissao=coalesce(excluded.admissao, rh.ponto_func.admissao),
                  demissao=excluded.demissao, raw=excluded.raw, atualizado_em=now()""",
               (folha, nome, str(fun) if fun else None, int(hor) if str(hor or "").isdigit() else None, adm, (str(dem)[:10] if dem else None), json.dumps(limpa(f))))
log("funcionarios", True, "%d" % len(func))

def folha_de(o):
    for k, mp in (("FuncionarioId", porId), ("FuncionarioPis", porPis), ("NumeroPis", porPis), ("Pis", porPis), ("FuncionarioCpf", porCpf), ("Cpf", porCpf)):
        v = achar(o, k)
        if v is not None:
            v2 = str(v) if mp is porId else re.sub(r"\D", "", str(v))
            if v2 in mp: return mp[v2]
    fu = achar(o, "Funcionario")
    return folha_de(fu) if isinstance(fu, dict) else None

# 2) batidas dos últimos 35 dias (a cada rodada)
ini = hoje - dt.timedelta(days=35)
try:
    bat = req(API + "Batidas?dataInicio=%s&dataFim=%s" % (ini, hoje), cab=H) or []
    with db.transaction():
        db.execute("delete from rh.ponto_batida where data >= %s", (ini,))
        n = 0
        for b in bat:
            data = str(achar(b, "Data") or "")[:10]
            if not data: continue
            db.execute("insert into rh.ponto_batida (folha, data, raw) values (%s,%s,%s)", (folha_de(b), data, json.dumps(limpa(b)))); n += 1
    log("batidas", True, "%d" % n)
except Exception as e:
    log("batidas", False, type(e).__name__ + ": " + str(e)[:200])

# 3) cálculos do mês (limite da Secullum: 100 por hora; aqui roda 1 vez por hora)
if agora.minute < 15 or os.environ.get("FORCAR_CALCULO") == "true":
    ok = erro = 0
    meses = [hoje.replace(day=1)]
    if hoje.day <= 5: meses.insert(0, (hoje.replace(day=1) - dt.timedelta(days=1)).replace(day=1))
    for m0 in meses:
        m1 = min(hoje, (m0.replace(day=28) + dt.timedelta(days=4)).replace(day=1) - dt.timedelta(days=1))
        for folha, cpf, pis in chaves:
            try:
                r = req(API + "Calcular", "POST", {"FuncionarioCpf": cpf or "", "FuncionarioPis": pis or "", "DataInicial": str(m0), "DataFinal": str(m1)}, cab=H)
                cols = r.get("Colunas") or []
                for ln in r.get("Linhas") or []:
                    d = str(ln.get("Key"))[:10]; vals = dict(zip(cols, ln.get("Value") or []))
                    db.execute("""insert into rh.ponto_calc (folha, data, valores, atualizado_em) values (%s,%s,%s,now())
                                  on conflict (folha, data) do update set valores=excluded.valores, atualizado_em=now()""", (folha, d, json.dumps(vals)))
                ok += 1
            except Exception as e:
                erro += 1; ultimo = type(e).__name__ + ": " + str(e)[:150]
    log("calculos", erro == 0, "%d ok, %d erro%s" % (ok, erro, (" | " + ultimo) if erro else ""))
db.execute("delete from rh.ponto_carga where em < now() - interval '15 days'")
