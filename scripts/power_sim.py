"""표본 크기 모의 실험: 실제 카드 데이터(public/data/paths.json)에 가상의 참가자를 넣고 조건부 로짓으로 다시 추정한다.

참가자마다 방문 순서는 무작위, 구간마다 카드 묶음 버전도 무작위(화면과 같은 방식). 세 숫자는 구간 평균을 빼고
전체에서 구한 고정 표준편차로 나눈다(설문·분석 계획의 주 분석과 같은 방식). --sd 를 주면 그 값으로 나눠,
카드 묶음이 다른 두 데이터를 원래 단위(초, cm)로 같은 효과 크기에서 비교한다. 검정은 사람 단위로 묶은 표준오차와
세 가중치 Holm 보정(유의수준 5%). 반복 R 번의 검출 비율은 몬테카를로 오차가 있다(검출 비율 p 의 표준오차 √(p(1−p)/R)).

시나리오
  base    모든 사람이 세 숫자를 저울질(평균 가중치 ±beta, 사람 간 표준편차 het)
  ana     ana 비율의 사람이 최소 여유 거리를 보지 않음(가중치 0). 평균 가중치 추정이 얼마나 줄어드는지도 출력
usage: python -I scripts/power_sim.py [--beta 0.25 0.5] [--het 0 0.5] [--n 30 50 80 120] [--reps 200] [--scenario base|ana] [--ana 0.3] [--seed 1] [--sd 0.73 9.79 2.36]
필요: numpy, scipy (pip install numpy scipy)
"""
import argparse, json, pathlib
import numpy as np
from scipy.stats import norm

K = ['time_s', 'motion_cm', 'clearance_cm']
SIGN = np.array([-1.0, -1.0, 1.0])   # 좋은 방향: 시간·거리는 작을수록, 여유는 클수록


def load(path, sd=None):
    d = json.load(open(path))
    segs = {}
    for key, e in d['segments'].items():
        by = {c['id']: c for c in e['cards']}
        segs[key] = [np.array([[by[i][m] for m in K] for i in s], float) for s in e['sets']]
    dev = np.vstack([x - x.mean(0) for sets in segs.values() for x in sets])
    sd = dev.std(0) if sd is None else np.array(sd, float)
    Z = {k: [(x - x.mean(0)) / sd for x in sets] for k, sets in segs.items()}
    return d, Z, sd, dev


def simulate(rng, goals, Z, n, beta, het, ana):
    X, y, pid = [], [], []
    for p in range(n):
        b = beta + het * rng.standard_normal(3)
        if rng.random() < ana: b[2] = 0.0   # 최소 여유 거리를 보지 않는 사람
        order, prev = rng.permutation(goals), 'start'
        for g in order:
            sets = Z[f'{prev}>{g}']; z = sets[rng.integers(len(sets))]
            u = z @ b; pr = np.exp(u - u.max()); pr /= pr.sum()
            X.append(z); y.append(rng.choice(len(z), p=pr)); pid.append(p); prev = g
    return X, np.array(y), np.array(pid)


def fit(X, y, pid):
    b = np.zeros(X[0].shape[1])   # 열 수만큼(세 숫자, 또는 위치·상호작용 열을 더한 분석 모형)
    for _ in range(30):
        g = np.zeros(len(b)); H = np.zeros((len(b), len(b))); S = []
        for z, c in zip(X, y):
            u = z @ b; p = np.exp(u - u.max()); p /= p.sum(); m = p @ z
            s = z[c] - m; g += s; S.append(s)
            H -= (z * p[:, None]).T @ z - np.outer(m, m)
        step = np.linalg.solve(H, g); b -= step
        if np.abs(step).max() < 1e-8: break
    S = np.array(S); Hi = np.linalg.inv(-H)
    G = np.array([S[pid == p].sum(0) for p in np.unique(pid)])   # 참가자 묶음 robust 분산
    return b, np.sqrt(np.diag(Hi @ (G.T @ G) @ Hi))


def holm(p, alpha=0.05):
    rej = np.zeros(len(p), bool)
    for k, i in enumerate(np.argsort(p)):
        if p[i] < alpha / (len(p) - k): rej[i] = True
        else: break
    return rej


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--data', default=str(pathlib.Path(__file__).resolve().parent.parent / 'public/data/paths.json'))
    ap.add_argument('--beta', type=float, nargs='+', default=[0.25, 0.5])
    ap.add_argument('--het', type=float, nargs='+', default=[0.0, 0.5])
    ap.add_argument('--n', type=int, nargs='+', default=[30, 50, 80, 120])
    ap.add_argument('--reps', type=int, default=200)
    ap.add_argument('--scenario', choices=['base', 'ana'], default='base')
    ap.add_argument('--ana', type=float, default=0.3)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--sd', type=float, nargs=3, help='표준화에 쓸 시간·거리·여유 표준편차(없으면 이 데이터에서 계산)')
    a = ap.parse_args()
    d, Z, sd, dev = load(a.data, a.sd)
    goals = [g['id'] for g in d['goals']]
    print(f"data {d['version']} hash {d['hash'][:12]}  sets {sum(len(s) for s in Z.values())}  within-set SD {np.round(dev.std(0), 2)}  scale {np.round(sd, 2)}")
    print('corr of within-set deviations:\n', np.round(np.corrcoef(dev.T), 2))
    ana = a.ana if a.scenario == 'ana' else 0.0
    rng = np.random.default_rng(a.seed)
    for het in a.het:
        for scale in a.beta:
            beta = SIGN * scale
            for n in a.n:
                hit, est = np.zeros(3), []
                for _ in range(a.reps):
                    X, y, pid = simulate(rng, goals, Z, n, beta, het, ana)
                    b, se = fit(X, y, pid)
                    hit += holm(2 * norm.sf(np.abs(b / se))) & (np.sign(b) == np.sign(beta)); est.append(b)
                pw = hit / a.reps
                print(f'{a.scenario} het={het} beta={scale} n={n:4d} power(time,motion,clear)={np.round(pw, 2)} '
                      f'MC-SE<={np.round(np.sqrt(pw * (1 - pw) / a.reps).max(), 3)} mean est={np.round(np.mean(est, 0), 3)}')


if __name__ == '__main__':
    main()
