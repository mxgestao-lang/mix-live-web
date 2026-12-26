"""Gera a malha e as bases de deformação do rosto a partir dos 478 pontos do MediaPipe.
Uso: python -I malha.py marcos.json saida.json
"""
import json, sys
import numpy as np
import triangle as tr
from scipy.sparse import lil_matrix
from scipy.sparse.linalg import spsolve

d = json.load(open(sys.argv[1]))
W, H = d["w"], d["h"]
P = np.array([[p[0] * W, p[1] * H, p[2] * W] for p in d["pts"]])
L = P[:, :2].copy()

UI = [78,191,80,81,82,13,312,311,310,415,308]       # lábio de cima, parte de dentro
LI = [78,95,88,178,87,14,317,402,318,324,308]       # lábio de baixo, parte de dentro
UO = [61,185,40,39,37,0,267,269,270,409,291]
LO = [61,146,91,181,84,17,314,405,321,375,291]
OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]

# olhos pela posição na imagem: E = esquerda da imagem, D = direita
EYE_E = dict(up=[246,161,160,159,158,157,173], lo=[7,163,144,145,153,154,155], cant=[33,133], iris=list(range(468,473)))
EYE_D = dict(up=[466,388,387,386,385,384,398], lo=[249,390,373,374,380,381,382], cant=[263,362], iris=list(range(473,478)))
if L[33,0] > L[263,0]:
    EYE_E, EYE_D = EYE_D, EYE_E
BROW_E = [70,63,105,66,107, 46,53,52,65,55]
BROW_D = [300,293,334,296,336, 276,283,282,295,285]
if L[70,0] > L[300,0]:
    BROW_E, BROW_D = BROW_D, BROW_E

# separa um pouco os lábios de dentro (estão fechados na foto) só para a triangulação
V = [tuple(p) for p in L]
off = np.zeros_like(L)
for i in UI[1:-1]: off[i, 1] -= 0.6
for i in LI[1:-1]: off[i, 1] += 0.6

face_c = L[OVAL].mean(0)
pts = list(L + off)
extra = []
# anéis em volta do rosto (cabelo, pescoço)
for s in (1.18, 1.4, 1.7):
    for i in OVAL:
        q = face_c + (L[i] - face_c) * s
        extra.append(q)
# grade da imagem
g = 48
for y in range(0, H + 1, g):
    for x in range(0, W + 1, g):
        extra.append(np.array([min(x, W), min(y, H)], float))
Lall = np.array(pts)
keep = []
for q in extra:
    q = np.clip(q, 0, [W, H])
    dmin = np.min(np.hypot(*(Lall - q).T)) if len(Lall) else 1e9
    if dmin > 22:
        Lall = np.vstack([Lall, q]); keep.append(q)
N = len(Lall)
NL = 478

segs = [[UI[k], UI[k+1]] for k in range(len(UI)-1)] + [[LI[k], LI[k+1]] for k in range(len(LI)-1)]
T = tr.triangulate({"vertices": Lall, "segments": np.array(segs)}, "pc")
if len(T["vertices"]) != N:
    raise SystemExit("triangle criou pontos novos: %d vs %d" % (len(T["vertices"]), N))
tris = T["triangles"]
# tira os triângulos dentro da boca (entre os lábios de dentro)
poly = np.array([Lall[i] for i in UI] + [Lall[i] for i in LI[::-1][1:-1]])
from matplotlib.path import Path as MP
mp = MP(poly)
cent = Lall[tris].mean(1)
inside = mp.contains_points(cent)
inner = set(UI + LI)
drop = np.array([inside[k] and all(v in inner for v in t) for k, t in enumerate(tris)])
tris = tris[~drop]
print("vertices", N, "triangulos", len(tris), "tirados da boca", int(drop.sum()))

# vizinhança e Laplaciano (pesos 1/distância)
nb = [set() for _ in range(N)]
for a, b, c in tris:
    nb[a] |= {b, c}; nb[b] |= {a, c}; nb[c] |= {a, b}
# a boca fica "colada" na deformação também pelo outro lado do lábio? não: só pela malha

BASE = L.copy()
Bpos = Lall.copy()
Bpos[:NL] = L  # posição verdadeira (sem o deslocamento da triangulação)
border = [i for i in range(N) if Bpos[i,0] <= 0.5 or Bpos[i,0] >= W-0.5 or Bpos[i,1] <= 0.5 or Bpos[i,1] >= H-0.5]

def harm(fixos):
    """fixos: dict idx -> (dx,dy). Borda = 0. Resolve Laplace nos demais."""
    fx = dict(fixos)
    for b in border: fx.setdefault(b, (0.0, 0.0))
    livres = [i for i in range(N) if i not in fx]
    pos = {v: k for k, v in enumerate(livres)}
    A = lil_matrix((len(livres), len(livres)))
    bx = np.zeros(len(livres)); by = np.zeros(len(livres))
    for k, i in enumerate(livres):
        tot = 0
        for j in nb[i]:
            w = 1.0 / max(1.0, np.hypot(*(Bpos[i] - Bpos[j])))
            tot += w
            if j in pos: A[k, pos[j]] -= w
            else:
                bx[k] += w * fx[j][0]; by[k] += w * fx[j][1]
        A[k, k] = tot
    A = A.tocsr()
    X = spsolve(A, bx); Y = spsolve(A, by)
    out = np.zeros((N, 2))
    for i, v in fx.items(): out[i] = v
    for k, i in enumerate(livres): out[i] = (X[k], Y[k])
    return out

dist = lambda a, b: float(np.hypot(*(L[a] - L[b])))
mw = dist(61, 291)                      # largura da boca
eyeh = lambda e: float(np.mean([L[l,1] - L[u,1] for u, l in zip(e["up"], e["lo"])]))
U = mw / 160.0                          # unidade (~1 px na foto de 1024)

def pinos(lista):
    return {i: (0.0, 0.0) for i in lista}

NARIZ = [1,2,4,5,6,19,94,98,327,168,197,195,129,358,48,278,64,294]
OLHOS = EYE_E["up"] + EYE_E["lo"] + EYE_D["up"] + EYE_D["lo"] + EYE_E["cant"] + EYE_D["cant"]
TESTA = [10,338,109,67,103,54,21,297,332,284,251,151,9,8]
BOCA_CIMA = UI + UO + [164,167,393,165,391,92,322,186,410,206,426]
bases = {}

# --- abrir a boca (mandíbula)
J = 30 * U
f = pinos(NARIZ + OLHOS + TESTA + BOCA_CIMA + BROW_E + BROW_D + [234,454,93,323,127,356])
for i in LI[1:-1]: f[i] = (0, J * 0.92)
for i in LO[1:-1]: f[i] = (0, J * 0.95)
for i in [17,18,200,199,175,152,201,421,208,428,83,313,32,262,171,396,140,369]: f[i] = (0, J)
for i in [148,377]: f[i] = (0, J*0.9)
for i in [176,400]: f[i] = (0, J*0.85)
for i in [149,378]: f[i] = (0, J*0.7)
for i in [150,379]: f[i] = (0, J*0.5)
for i in [136,365]: f[i] = (0, J*0.3)
for i in [172,397,58,288]: f[i] = (0, J*0.12)
cx = (L[61,0] + L[291,0]) / 2
for i, s in ((61, 1), (291, -1)): f[i] = (s * 3 * U, J * 0.38)
for i in (78, 308): f[i] = (0, J * 0.42)
bases["jaw"] = harm(f)

# --- lábios esticados (E, I) e arredondados (O, U), apertados (P, B, M)
def boca(cantos_dx, cantos_dy, cima_dy, baixo_dy, centro_k=0.0):
    f = pinos(NARIZ + OLHOS + TESTA + [152,148,377,176,400])
    for lado, i in ((1, 61), (-1, 291)): f[i] = (lado * cantos_dx, cantos_dy)
    for lado, i in ((1, 78), (-1, 308)): f[i] = (lado * cantos_dx * 0.9, cantos_dy)
    for grupo, dy in ((UI[1:-1] + UO[1:-1], cima_dy), (LI[1:-1] + LO[1:-1], baixo_dy)):
        for i in grupo:
            t = (L[i,0] - cx) / (mw / 2)            # -1..1
            f[i] = (t * cantos_dx * centro_k * -1, dy * (1 - 0.55 * t * t))
    return harm(f)

bases["wide"] = boca(-9 * U, -2 * U, -1.5 * U, 1.0 * U)
bases["round"] = boca(20 * U, 1 * U, -4 * U, 5 * U, centro_k=0.35)
bases["press"] = boca(-2 * U, 0, 2.2 * U, -2.2 * U)
# lábio de baixo encosta nos dentes de cima (F, V)
f = pinos(NARIZ + OLHOS + TESTA + UI + UO)
for i in LI[1:-1] + LO[1:-1]:
    t = (L[i,0] - cx) / (mw / 2)
    f[i] = (0, -3.5 * U * (1 - 0.5 * t * t))
bases["ff"] = harm(f)

# --- sorriso a mais / cantos para baixo (sério)
def cantos(dx, dy, bochecha):
    f = pinos(NARIZ + OLHOS + TESTA + [152,148,377])
    for lado, i in ((1, 61), (-1, 291)): f[i] = (lado * dx, dy)
    for lado, i in ((1, 78), (-1, 308)): f[i] = (lado * dx * 0.9, dy)
    for lado, grupo in ((1, [146,91,185,40]), (-1, [375,321,409,270])):
        for i in grupo: f[i] = (lado * dx * 0.5, dy * 0.6)
    for lado, grupo in ((1, [205,187,207,216,206,50,123]), (-1, [425,411,427,436,426,280,352])):
        for i in grupo: f[i] = (lado * dx * 0.35 * bochecha, dy * 0.6 * bochecha)
    return harm(f)

bases["smile"] = cantos(-9 * U, -8 * U, 1.0)
bases["frown"] = cantos(7 * U, 17 * U, 1.3)

# --- piscar (cada olho)
def piscar(e, brow):
    f = pinos(brow + e["cant"] + NARIZ + [151, 9, 8])
    for u, l in zip(e["up"], e["lo"]):
        alvo = L[u] + (L[l] - L[u]) * 0.86
        f[u] = tuple(alvo - L[u])
        f[l] = tuple((L[u] - L[l]) * 0.08)
    for i in e["iris"]:  # íris some atrás da pálpebra: desce junto, achatando
        f[i] = (0, (L[e["lo"][3], 1] - L[i, 1]) * 0.7)
    return harm(f)

bases["blinkE"] = piscar(EYE_E, BROW_E)
bases["blinkD"] = piscar(EYE_D, BROW_D)

# --- olhos apertados (pálpebra de baixo sobe) – vem com o sorriso
def apertar(e):
    f = pinos(e["up"] + e["cant"] + NARIZ)
    for u, l in zip(e["up"], e["lo"]): f[l] = tuple((L[u] - L[l]) * 0.22)
    return harm(f)
sq = [apertar(EYE_E), apertar(EYE_D)]
bases["squint"] = sq[0] + sq[1]

# --- sobrancelhas
BR = 12 * U
def sobr(ladoE, ladoD, interno):
    f = pinos(OLHOS + NARIZ + [151, 9] + TESTA[:1])
    for grupo, k in ((BROW_E, ladoE), (BROW_D, ladoD)):
        xs = L[grupo, 0]; cxm = L[[133, 362], 0].mean()
        for i in grupo:
            t = abs(L[i, 0] - cxm) / (abs(xs - cxm).max())   # 0 = dentro, 1 = fora
            k2 = interno * (1 - t) + k * t if interno is not None else k
            f[i] = (0, -BR * k2)
    return harm(f)

bases["browUp"] = sobr(1, 1, None)
bases["browInner"] = sobr(0, 0, 1)
bases["browOutE"] = sobr(1, 0, 0)
bases["browOutD"] = sobr(0, 1, 0)
f = pinos(OLHOS + NARIZ + [151])
for grupo in (BROW_E, BROW_D):
    cxm = L[[133, 362], 0].mean()
    for i in grupo:
        dx = -np.sign(L[i, 0] - cxm) * 2.5 * U
        f[i] = (dx, 5 * U)
bases["browDown"] = harm(f)

# --- olhar (íris anda dentro do olho)
for nome, dxy in (("gazeX", (1, 0)), ("gazeY", (0, 1))):
    f = pinos(EYE_E["up"] + EYE_E["lo"] + EYE_E["cant"] + EYE_D["up"] + EYE_D["lo"] + EYE_D["cant"])
    for i in EYE_E["iris"] + EYE_D["iris"]:
        f[i] = (dxy[0] * 5 * U, dxy[1] * 3 * U)
    bases[nome] = harm(f)

# --- girar a cabeça (paralaxe pela profundidade) e peso da cabeça
z = P[:, 2]
zc = np.median(z[OVAL])
for nome, eixo in (("yaw", 0), ("pitch", 1)):
    f = {}
    for i in range(NL):
        v = -(z[i] - zc) * 0.12
        f[i] = (v, 0) if eixo == 0 else (0, v)
    bases[nome] = harm(f)

chin = L[152]; top = L[10]
fh = {i: (1.0, 0.0) for i in range(NL)}
for i in range(NL, N):
    if Bpos[i, 1] > chin[1] + 0.22 * H: fh[i] = (0.0, 0.0)
hw = harm(fh)[:, 0]
hw = np.clip(hw, 0, 1)

centro = (L[152] + L[10]) / 2
pivot = [float(L[152,0]), float(L[152,1] + 0.12 * H)]

out = {
    "w": W, "h": H, "n": N,
    "pos": np.round(Bpos, 2).flatten().tolist(),
    "tri": tris.flatten().tolist(),
    "head": np.round(hw, 3).tolist(),
    "pivot": pivot,
    "ui": UI, "li": LI,
    "unit": U,
    "bases": {k: np.round(v, 2).flatten().tolist() for k, v in bases.items()},
}
json.dump(out, open(sys.argv[2], "w"), separators=(",", ":"))
print("bases", list(bases), "U", round(U, 3))
