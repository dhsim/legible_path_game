"""설문 분석: 시트 submissions 탭을 내려받은 CSV(또는 TSV)를 읽어 설문·분석 계획(2026-10-17)의 분석을 돌린다.

시트 머리글에 기대지 않는다. 행마다 응답 원문(payload_1 + payload_2 의 JSON)을 찾아 읽으므로 머리글이 옛 판이어도 된다.
카드 숫자는 public/data/tasks/<작업>.json 에서 읽는다. 응답의 data_hash 가 지금 파일과 다르면 그 작업은 빼고 수를 알린다.
작업마다 카드 숫자가 달라서(C1 칼, C4 약) 주 분석은 작업마다 따로 한다. 첫 숫자는 모든 작업에서 이동 시간이다.
1.4(로컬 재설계): 목적지마다 카드 숫자가 다른 작업(metricsByGoal, C4 약 접시 MED = 시간·이동 거리·물체 거리, 컵 받침 WATER = 시간·기울기·컵 가속도)은
  '분석 단위'를 작업·목적지로 나눈다(C4:MED, C4:WATER). 데이터 파일에 metricsByGoal 이 없으면 화면(lib/route_review.js)과 같은 값을 쓴다.
  작업 흐름(목적지를 몇 곳 고르는지, 출발점에서 따로 가는지, 순서가 정해졌는지)은 lib/task_flow.js 와 같은 규칙.
  한 단위의 선택 상황(서로 다른 카드 묶음)이 지표 수만큼의 정보를 주지 못하면(묶음 수 × (카드 수 − 1) < 지표 수, 또는 묶음 안 차이의 행렬 계수가 모자람)
  조건부 로짓은 '식별 불가'로 두고 기술 통계(카드별 선택 비율, 가장 좋은 카드를 고른 비율)만 낸다.

  처음부터 뺌    시험(is_test), 예비시험(is_pilot), 다른 판(--version), 같은 브라우저 번호의 두 번째 이후 완료
  검토 표시      설문 화면 문항당 2초 미만, 구간 80% 이상이 1초 미만, 모든 구간 같은 위치, 지시 응답 문항 틀림
                 주 분석에는 넣고, 뺀 결과를 민감도 분석으로 함께 낸다
  RQ1(확인)      작업마다 조건부 로짓. 숫자는 좋은 쪽이 + 가 되게 부호를 맞추고, 묶음 평균을 뺀 뒤 그 작업 전체 묶음에서 구한
                 고정 표준편차로 나눈다(power_sim.py 와 같은 방식). 사람 단위로 묶은 표준오차, 작업마다 세 가중치 Holm 보정
  위치           화면 위치(가운데, 아래) 열을 더한 모형
  RQ2(부)        말한 기준(path_reason) × 숫자 상호작용 모형
  RQ3(탐색)      로봇 경험, 화면 언어, 주로 본 것별 '그 숫자가 가장 좋은 카드를 고른 비율'(결과 화면과 같은 비교 기준)
  RQ4(탐색)      남은 목적지 중 가장 가까운 곳(그 구간 카드의 최소 이동 시간)을 고른 비율과 무작위 기대값(목적지를 직접 고른 작업만, C4 처럼 순서가 정해진 작업은 뺌)
  RQ5(탐색)      1~5점 세 문항 분포
  1차에서 뺀 것  혼합 로짓, 순서형 회귀, 단순 규칙 모형 비교(필요하면 xlogit 등으로 더함)

usage: python -I scripts/analyze.py data/export/submissions.csv [--sessions data/export/sessions.csv] [--version proto-1.4] [--out data/export/analysis]
       python -I scripts/analyze.py --selftest
필요: numpy, scipy, matplotlib. 결과(results.json, report.md, 그림 PNG)는 --out 에 쓴다. data/export/ 는 git 에서 빠진다.
"""
import argparse, csv, json, pathlib, sys
from collections import Counter
import numpy as np
from scipy.stats import norm, binomtest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))   # python -I 는 스크립트 폴더를 경로에 넣지 않는다
from power_sim import fit, holm   # 조건부 로짓(사람 단위 robust 표준오차)과 Holm 보정을 그대로 쓴다

ROOT = pathlib.Path(__file__).resolve().parent.parent
TASKS = ROOT / 'public/data/tasks'
N_SURVEY = 6   # 1.3 설문 문항 수(path_reason, order_reason, look_at, clarity, security, frustration). 자유 응답은 뺌
N_FINAL = 3    # 1.4 마지막 화면 문항 수(clarity, security, frustration). 경로 다시 보기 답은 구간마다 따로 있음
LIKERT = ['clarity', 'security', 'frustration']
csv.field_size_limit(10 ** 8)


def vals(entry, ids, keys):
    by = {c['id']: c for c in entry['cards']}
    return np.array([[by[i][k] for k in keys] for i in ids], float)


# 목적지별 지표(화면 lib/route_review.js routeReviewMetrics 와 같음). 데이터 파일의 metricsByGoal 이 있으면 그쪽이 우선
METRICS_BY_GOAL = {'C4': {'MED': ['time_s', 'motion_cm', 'C4_object_clearance_cm'], 'WATER': ['time_s', 'tilt_deg', 'C4_cup_acc']}}
# 데이터 파일 metrics 에 없는 지표 정보(lib/metrics.js tilt_deg, tasks/C4/metrics.mjs C4_cup_acc 에서 옮김)
EXTRA_METRICS = {
    'tilt_deg': dict(key='tilt_deg', label={'ko': '툴 최대 기울기', 'en': 'Max. tool tilt'}, unit={'ko': '°', 'en': '°'}, better='asc', minDiff=1),
    'C4_cup_acc': dict(key='C4_cup_acc', label={'ko': '컵 최대 가속도', 'en': 'Peak cup acceleration'}, unit={'ko': 'm/s²', 'en': 'm/s²'}, better='asc', minDiff=0.1),
}


# 작업 흐름(lib/task_flow.js 와 같은 규칙)
def picks_of(d):
    return [g['id'] for g in d['goals'] if g['id'] != d.get('deliver')]


def step_count(d):
    c, n = d.get('goalChoiceCount'), len(picks_of(d))
    return c if isinstance(c, int) and 0 < c <= n else n


def is_independent(d):
    if isinstance(d.get('independentGoals'), bool):
        return d['independentGoals']
    keys = list(d.get('segments', {}))
    return bool(keys) and all(k.startswith('start>') for k in keys)


def is_fixed_order(d):
    if isinstance(d.get('fixedOrder'), bool):
        return d['fixedOrder']
    return is_independent(d) and not d.get('deliver') and step_count(d) == len(picks_of(d))


def identifiable(entries, keys, sign, sd):
    """서로 다른 카드 묶음(선택 상황)의 묶음 안 차이로 지표 가중치를 따로 구할 수 있는지: 자유도와 행렬 계수, 조건수."""
    dev = [sign * (v - v.mean(0)) / sd for e in entries for st in e['sets'] for v in [vals(e, st, keys)]]
    df = sum(len(v) - 1 for v in dev)
    if df < len(keys):
        return False, f'선택 상황 자유도 {df} < 지표 수 {len(keys)}'
    M = np.vstack(dev)
    sv = np.linalg.svd(M, compute_uv=False)
    if sv.min() < 1e-6 * sv.max() or np.linalg.matrix_rank(M) < len(keys):
        return False, f'묶음 안 차이의 행렬 계수 {np.linalg.matrix_rank(M)} < 지표 수 {len(keys)}'
    if sv.max() / sv.min() > 30:
        return False, f'지표끼리 거의 같이 움직임(조건수 {sv.max() / sv.min():.0f})'
    return True, ''


SAFE_ROLE, DIRECT_ROLE = 'lateral-horizontal', 'direct-fast'


def make_unit(uid, tid, d, h, goals, metrics):
    keys = [m['key'] for m in metrics]
    entries = [e for k, e in d['segments'].items() if goals is None or k.split('>')[1] in goals]
    entries = [e for e in entries if all(k in c for c in e['cards'] for k in keys)]
    dev = np.vstack([v - v.mean(0) for e in entries for st in e['sets'] for v in [vals(e, st, keys)]])
    sd = dev.std(0); sd[sd == 0] = 1.0
    sign = np.array([-1.0 if m['better'] == 'asc' else 1.0 for m in metrics])
    ok, why = identifiable(entries, keys, sign, sd)
    gname = lambda lang: ', '.join(g['name'][lang] for g in d['goals'] if g['id'] in goals)
    name = {lang: f"{d['name'][lang]} · {gname(lang)}" if goals else d['name'][lang] for lang in ('ko', 'en')}   # 한국어(보고서)·영어(그림)
    # 이진 선택 설계(C1, 2026-11-21 owner 결정 유지): 구간마다 '곧은 길(direct-fast)' 대 '안전하게 돌아 건네는 길(lateral-horizontal)' 두 장.
    # 숫자 가중치를 따로 구하는 설계가 아니므로(식별 불가가 정상) 안전한 길을 고른 비율을 목적지마다 본다(binary_choice)
    roles = {c.get('design_role') for e in entries for c in e['cards']}
    binary = bool(entries) and roles == {SAFE_ROLE, DIRECT_ROLE} and all(len(st) == 2 for e in entries for st in e['sets'])
    return dict(uid=uid, task=tid, goals=goals, data=d, hash=h, keys=keys, metrics=metrics, sd=sd, sign=sign, name=name,
                n_sets=sum(len(e['sets']) for e in entries), identifiable=ok, why=why, binary=binary)


def load_tasks(index=None):
    """분석 단위(작업, 목적지별 지표가 다르면 작업·목적지)마다 카드 데이터, 지표, 좋은 쪽 부호, 고정 표준편차(전체 묶음에서 묶음 평균을 뺀 값의 표준편차)."""
    out = {}
    tasks = index if index is not None else [(t['id'], json.load(open(TASKS / t['file'], encoding='utf-8')), t['hash']) for t in json.load(open(TASKS / 'index.json', encoding='utf-8'))['tasks']]
    for tid, d, h in tasks:
        meta = {m['key']: m for m in d['metrics']} | {k: m for k, m in EXTRA_METRICS.items() if k not in {x['key'] for x in d['metrics']}}
        by_goal = d.get('metricsByGoal') or METRICS_BY_GOAL.get(tid)
        by_goal = {g: ks for g, ks in (by_goal or {}).items() if g in {x['id'] for x in d['goals']}}
        if by_goal and len({tuple(ks) for ks in by_goal.values()}) > 1:
            for g, ks in by_goal.items():
                out[f'{tid}:{g}'] = make_unit(f'{tid}:{g}', tid, d, h, [g], [meta[k] for k in ks])
        else:
            out[tid] = make_unit(tid, tid, d, h, None, d['metrics'])
    return out


def unit_of(T, tid, to):
    return next((u for u in T.values() if u['task'] == tid and (u['goals'] is None or to in u['goals'])), None)


def load_docs(path):
    """행마다 응답 원문을 찾아 doc 으로 돌려준다. 원문이 없는 행(머리글)은 건너뛴다."""
    docs = []
    with open(path, newline='', encoding='utf-8') as f:
        for row in csv.reader(f, delimiter='\t' if str(path).endswith('.tsv') else ','):
            i = next((k for k, c in enumerate(row) if c.startswith('{"submission_id"')), None)
            if i is not None:
                docs.append(json.loads(row[i] + (row[i + 1] if i + 1 < len(row) else '')))
    return docs


def exclude(docs, version):
    flow = [('rows with a payload', len(docs))]
    for name, keep in [('not test', lambda d: not d['is_test']), ('not pilot', lambda d: not d['is_pilot']),
                       (f'study_version {version}', lambda d: d['study_version'] == version)]:
        docs = [d for d in docs if keep(d)]
        flow.append((name, len(docs)))
    seen, first = set(), []
    for d in sorted(docs, key=lambda d: d['timestamps']['survey_submit']):   # 먼저 끝낸 응답이 첫 완료
        if d['browser_id'] not in seen:
            seen.add(d['browser_id'])
            first.append(d)
    flow.append(('first completion per browser', len(first)))
    return first, flow


def flags(d):
    segs = [s for t in d['tasks'] for s in t['segments']]
    out = []
    # 1.4 의 survey_shown 은 첫 작업의 경로 다시 보기 때 찍혀 두 번째 작업 시간까지 들어간다. 다시 보기 답이 있으면 마지막 화면(마지막 다시 보기 제출 → 설문 제출)만 잰다
    reviewed = [r['t_submit'] for r in (d.get('survey') or {}).get('route_reviews') or [] if r.get('t_submit')]
    shown, n_items = (max(reviewed), N_FINAL) if reviewed else (d['timestamps']['survey_shown'], N_SURVEY)
    if d['timestamps']['survey_submit'] - shown < 2000 * n_items:
        out.append('fast_survey')
    if segs and np.mean([s['decision_ms'] < 1000 for s in segs]) >= 0.8:
        out.append('fast_segments')
    picked = [next(x['pos'] for x in s['shown'] if x['cand_id'] == s['chosen']) for s in segs if len(s['shown']) >= 3]
    if len(picked) >= 3 and len(set(picked)) == 1:   # 카드 3장 선택이 2번(1.4 C4)뿐이면 우연히 같은 자리가 1/3 이라 세지 않는다
        out.append('same_position')
    if (d.get('ati') or {}).get('attn_pass') is False:   # 1.4 로봇 기대 문항 판(robot_trust)에는 지시 응답 문항이 없음
        out.append('attention_fail')
    return out


def stated_reason(d, tid, index):
    """그 구간에서 말한 기준: 경로 다시 보기 답(route_reviews)의 1순위, 없으면 마지막 설문의 path_reason."""
    for r in (d.get('survey') or {}).get('route_reviews') or []:
        if r.get('task_id') == tid and r.get('segment_index') == index and r.get('path_reason_ranking'):
            return r['path_reason_ranking'][0]
    return (d.get('survey') or {}).get('path_reason')


def choices(docs, T):
    """구간마다 한 줄: 분석 단위, 작업, 사람 번호, 보인 카드 숫자(원래 단위), 고른 카드 순번, 화면 위치, 그 구간에서 말한 기준."""
    rows, mismatch = [], Counter()
    hashes = {u['task']: u['hash'] for u in T.values()}
    for pid, d in enumerate(docs):
        for t in d['tasks']:
            if t['task_id'] not in hashes or t['data_hash'] != hashes[t['task_id']]:
                mismatch[t['task_id']] += 1
                continue
            for j, s in enumerate(t['segments']):
                tk = unit_of(T, t['task_id'], s['to'])
                if tk is None:
                    continue
                ids = [x['cand_id'] for x in s['shown']]
                rows.append(dict(unit=tk['uid'], task=t['task_id'], pid=pid, seg=s, y=ids.index(s['chosen']), said=stated_reason(d, t['task_id'], j),
                                 raw=vals(tk['data']['segments'][f"{s['from']}>{s['to']}"], ids, tk['keys']),
                                 pos=np.array([x['pos'] for x in s['shown']])))
    return rows, mismatch


def z(r, tk):
    return tk['sign'] * (r['raw'] - r['raw'].mean(0)) / tk['sd']


def logit(rows, X):
    """조건부 로짓. 추정이 안 되면(사람 1명, 완전 분리 등) None."""
    pid = np.array([r['pid'] for r in rows])
    if len(set(pid)) < 2:
        return None
    try:
        b, se = fit(X, np.array([r['y'] for r in rows]), pid)
    except np.linalg.LinAlgError:
        return None
    if not (np.all(np.isfinite(b)) and np.all(np.isfinite(se))) or np.abs(b).max() > 10:
        return None
    return b, se, 2 * norm.sf(np.abs(b / se))


def bh(p):
    """Benjamini-Hochberg 조정 p(탐색 분석용)."""
    p = np.asarray(p, float); o = np.argsort(p); n = len(p)
    q = np.minimum.accumulate((p[o] * n / np.arange(1, n + 1))[::-1])[::-1]
    out = np.empty(n); out[o] = np.minimum(q, 1)
    return out


def rq1(rows, tk):
    if not tk['identifiable']:
        return None
    fitted = logit(rows, [z(r, tk) for r in rows])
    if fitted is None:
        return None
    b, se, p = fitted
    rej = holm(p)
    res = [dict(key=m['key'], label=m['label']['ko'], label_en=m['label']['en'], unit=m['unit']['ko'], unit_en=m['unit']['en'], beta_sd=b[k], se=se[k], ci95=[b[k] - 1.96 * se[k], b[k] + 1.96 * se[k]],
                p=p[k], holm_reject=bool(rej[k]), odds_per_sd=float(np.exp(b[k])), beta_per_unit=b[k] / tk['sd'][k], sd_unit=tk['sd'][k])
           for k, m in enumerate(tk['metrics'])]
    # 이동 시간 1단위(초)를 줄이는 것과 맞먹는 다른 숫자의 개선량. 나누는 쪽 가중치가 유의하지 않으면 해석하지 않는다
    for k in range(1, len(res)):
        res[k]['per_time_unit'] = res[0]['beta_per_unit'] / res[k]['beta_per_unit'] if rej[k] and rej[0] else None
    return res


def with_position(rows, tk):
    if not tk['identifiable']:
        return None
    X = [np.column_stack([z(r, tk), r['pos'] == 1, r['pos'] == 2]) for r in rows]
    fitted = logit(rows, X)
    return None if fitted is None else dict(zip(['middle', 'bottom'], [dict(beta=fitted[0][k], p=fitted[2][k]) for k in (-2, -1)]))


def rq2(rows, tk, docs):
    """말한 기준이 그 숫자인 선택에서 그 숫자의 가중치가 더 큰지(상호작용 계수 > 0). 1.4: 구간마다 경로 다시 보기에서 말한 1순위 기준을 쓴다."""
    said = [r['said'] for r in rows]
    n_said = Counter(s for s in said)
    fitted = None
    if tk['identifiable']:
        Z = [z(r, tk) for r in rows]
        X = [np.column_stack([zr] + [zr[:, k] * (s == key) for k, key in enumerate(tk['keys'])]) for zr, s in zip(Z, said)]
        fitted = logit(rows, X)
    k0 = len(tk['keys'])
    return [dict(key=key, n_said=n_said.get(key, 0), beta=None if fitted is None else fitted[0][k0 + k], p=None if fitted is None else fitted[2][k0 + k])
            for k, key in enumerate(tk['keys'])]


def card_shares(rows):
    """카드 묶음마다 카드별 선택 수(식별 불가 단위의 기술 통계, 모든 단위에 함께 냄)."""
    out = {}
    for r in rows:
        ids = [x['cand_id'] for x in r['seg']['shown']]
        key = f"{r['seg']['from']}>{r['seg']['to']} [{', '.join(sorted(ids))}]"
        c = out.setdefault(key, Counter())
        c[r['seg']['chosen']] += 1
    return {k: dict(v.most_common()) for k, v in out.items()}


def binary_choice(rows, tk):
    """이진 선택 설계 단위(C1): 안전한 길(바깥으로 돌아 수평으로 건넴)을 고른 비율. 목적지마다와 전체, Wilson 95% 구간, 0.5 대비 정확 이항검정(양쪽).
    사람마다 C1 선택은 1번(목적지 하나)이라 선택 = 사람이고, 전체 비율은 목적지를 합친 값."""
    if not tk.get('binary'):
        return None
    d = tk['data']

    def stat(rs):
        n = len(rs)
        if not n:
            return dict(n=0, k=0, share=None, ci95=None, p=None)
        k = 0
        for r in rs:
            e = d['segments'][f"{r['seg']['from']}>{r['seg']['to']}"]
            k += next(c for c in e['cards'] if c['id'] == r['seg']['chosen']).get('design_role') == SAFE_ROLE
        ph, zz = k / n, 1.959963984540054
        c, h = (ph + zz * zz / (2 * n)) / (1 + zz * zz / n), zz * np.sqrt(ph * (1 - ph) / n + zz * zz / (4 * n * n)) / (1 + zz * zz / n)
        return dict(n=n, k=int(k), share=ph, ci95=[c - h, c + h], p=float(binomtest(int(k), n, 0.5).pvalue))
    goals = [g['id'] for g in d['goals']]
    per = {g: dict(name=next(x['name'] for x in d['goals'] if x['id'] == g), **stat([r for r in rows if r['seg']['to'] == g])) for g in goals}
    return dict(safe_role=SAFE_ROLE, direct_role=DIRECT_ROLE, all=stat(rows), per_goal=per)


def best_rate(rows, tk):
    """지표마다 카드 사이 차이가 minDiff 이상인 구간만 세고, 그중 그 지표가 가장 좋은 카드(같은 값 포함)를 고른 비율(lib/scoring.js 와 같은 기준)."""
    out = []
    for k, m in enumerate(tk['metrics']):
        hit = n = chance = 0
        for r in rows:
            v = r['raw'][:, k]
            if v.max() - v.min() < m['minDiff']:
                continue
            top = v.min() if m['better'] == 'asc' else v.max()
            n += 1; hit += v[r['y']] == top; chance += np.mean(v == top)
        out.append(dict(key=m['key'], label=m['label']['ko'], label_en=m['label']['en'], k=int(hit), n=n, rate=hit / n if n else None, chance=chance / n if n else None))
    return out


def rq4(rows, d):
    """남은 목적지 중 가장 가까운 곳을 고른 비율. 목적지를 직접 고른 작업만(순서가 정해진 작업 C4 는 None)."""
    if is_fixed_order(d):
        return None
    deliver = d.get('deliver'); items = picks_of(d)
    hit = n = chance = 0
    by_pid = {}
    for r in rows:
        by_pid.setdefault(r['pid'], []).append(r)
    fastest = {k: min(c['time_s'] for c in e['cards']) for k, e in d['segments'].items() if e.get('cards')}
    for pid in sorted(by_pid):
        visited = set()
        for r in by_pid[pid]:
            s = r['seg']
            if s['to'] == deliver:
                continue
            left = [g for g in items if g not in visited]
            if len(left) > 1:
                cost = {g: fastest[f"{s['from']}>{g}"] for g in left if f"{s['from']}>{g}" in fastest}
                best = min(cost.values()); near = [g for g in cost if cost[g] == best]   # 같은 최소 시간이면 모두 가장 가까운 곳
                n += 1; hit += s['to'] in near; chance += len(near) / len(cost)
            visited.add(s['to'])
    return dict(k=int(hit), n=n, rate=hit / n if n else None, chance=chance / n if n else None)


def sessions_flow(path, version):
    """시작 등록(sessions 탭) 중 시험이 아니고 같은 판인 세션 수. 열 순서는 lib/validate.js START_COLS(맨 앞 received_at)."""
    ids = set()
    with open(path, newline='', encoding='utf-8') as f:
        for row in csv.reader(f, delimiter='\t' if str(path).endswith('.tsv') else ','):
            if len(row) > 9 and row[1] != 'session_id' and row[5] == version and row[8].lower() != 'true' and row[9].lower() != 'true':   # 시험·예비시험 제외
                ids.add(row[1])
    return ids


def analyze(docs, T, version, sessions=None):
    docs, flow = exclude(docs, version)
    res = dict(version=version, flow=flow, n=len(docs))
    if sessions is not None:
        res['started'] = len(sessions); res['completed_of_started'] = len({d['session_id'] for d in docs} & sessions)
    fl = [flags(d) for d in docs]
    res['flags'] = dict(Counter(f for x in fl for f in x), any=sum(bool(x) for x in fl))
    count = lambda f: dict(Counter(str(f(d)) for d in docs).most_common())
    multi = lambda v: '|'.join(v) if isinstance(v, list) else v   # 1.4: 로봇 경험은 여러 개 고름
    res['describe'] = {k: count(lambda d, k=k: multi(d.get(k))) for k in ['lang', 'age_range', 'major', 'academic_status', 'robot_exp_kind', 'robot_use_freq']}
    res['describe']['task_order'] = count(lambda d: '>'.join(d['task_order']))
    if any('ati' in d for d in docs):
        res['describe']['attn_pass'] = count(lambda d: (d.get('ati') or {}).get('attn_pass'))
    for k in ['path_reason', 'order_reason', 'look_at']:
        res['describe'][k] = count(lambda d, k=k: d['survey'].get(k))
    months = [d['robot_exp_months'] for d in docs if d.get('robot_exp_months') is not None]
    mins = [(d['timestamps']['survey_submit'] - d['timestamps']['start']) / 60000 for d in docs]
    res['describe']['robot_exp_months_median'] = float(np.median(months)) if months else None
    res['describe']['minutes_median_iqr'] = [float(x) for x in np.percentile(mins, [50, 25, 75])] if mins else None
    res['likert'] = {k: dict(Counter(str(d['survey'].get(k)) for d in docs)) for k in LIKERT}
    # 1.4: 게임 전 로봇 기대 6문항(문항별로 보고 합산하지 않음, lib/config.js ROBOT_TRUST)
    rt = [d['robot_trust'] for d in docs if isinstance(d.get('robot_trust'), dict)]
    res['robot_trust'] = {k: dict(Counter(str(x.get(k)) for x in rt)) for k in sorted({k for x in rt for k in x if k.startswith(('re_', 'rt_'))})}
    rows, mismatch = choices(docs, T)
    res['data_hash_mismatch'] = dict(mismatch)
    clean = {i for i, x in enumerate(fl) if not x}
    groups = {'robot_exp': lambda d: '없음' if multi(d.get('robot_exp_kind')) == '없음' else '있음', 'lang': lambda d: d['lang'], 'look_at': lambda d: d['survey'].get('look_at')}
    res['tasks'] = {}
    rq2_p = []
    for uid in dict.fromkeys(r['unit'] for r in rows):
        tk, tr = T[uid], [r for r in rows if r['unit'] == uid]
        out = dict(task=tk['task'], goals=tk['goals'], name=tk['name'], identifiable=tk['identifiable'], why_not=tk['why'], n_sets=tk['n_sets'],
                   n_people=len({r['pid'] for r in tr}), n_choices=len(tr), rq1=rq1(tr, tk), position=with_position(tr, tk),
                   rq1_without_flagged=rq1([r for r in tr if r['pid'] in clean], tk), rq2=rq2(tr, tk, docs), best=best_rate(tr, tk), shares=card_shares(tr), binary=binary_choice(tr, tk),
                   rq3={g: {v: best_rate([r for r in tr if f(docs[r['pid']]) == v], tk) for v in sorted({f(docs[r['pid']]) for r in tr})} for g, f in groups.items()})
        rq2_p += [x for x in out['rq2'] if x['p'] is not None]
        res['tasks'][uid] = out
    # RQ4 는 작업 단위(목적지를 고르는 흐름은 작업 전체)
    res['order'] = {}
    for tid in dict.fromkeys(r['task'] for r in rows):
        d = next(u['data'] for u in T.values() if u['task'] == tid)
        res['order'][tid] = rq4(sorted((r for r in rows if r['task'] == tid), key=lambda r: (r['pid'], r['seg'].get('index', 0))), d)
    for x, q in zip(rq2_p, bh([x['p'] for x in rq2_p]) if rq2_p else []):
        x['q_bh'] = q
    return res


def report(res, T):
    """report.md: 팀이 읽는 요약(한국어, 영어 이름 병기). 그림 글자는 영어 발표 자료에 그대로 넣도록 영어."""
    L = [f"# 설문 분석 결과 ({res['version']})", '', '## 흐름', *[f'- {name}: {n}' for name, n in res['flow']]]
    if 'started' in res:
        L.append(f"- 시작 등록 {res['started']}명 중 완료 {res['completed_of_started']}명")
    L += [f"- 검토 표시: {res['flags']}", f"- 데이터 판이 달라 뺀 작업 수: {res['data_hash_mismatch'] or 0}", '', '## RQ1 숫자별 가중치(표준화, 사람 단위 표준오차, 분석 단위마다 Holm)']
    for uid, t in res['tasks'].items():
        L.append(f"### {t['name']['ko']} / {t['name']['en']} ({uid}): {t['n_people']}명, 선택 {t['n_choices']}번, 카드 묶음 {t['n_sets']}개")
        if t.get('binary'):
            b = t['binary']
            fmt = lambda x: f"{x['k']}/{x['n']} = {x['share']:.2f} [{x['ci95'][0]:.2f}, {x['ci95'][1]:.2f}], 0.5 대비 p={x['p']:.3g}" if x['n'] else '선택 없음'
            L.append('- 이진 선택 설계(곧은 길 대 안전하게 돌아 건네는 길): 숫자별 가중치 대신 안전한 길을 고른 비율(Wilson 95%, 정확 이항검정)')
            L.append(f"  - 전체: {fmt(b['all'])}")
            for g, x in b['per_goal'].items():
                L.append(f"  - {x['name']['ko']} ({g}): {fmt(x)}")
        elif not t['identifiable']:
            L.append(f"- 조건부 로짓 식별 불가: {t['why_not']}. 아래 기술 통계만 해석")
        elif t['rq1'] is None:
            L.append('- 추정 불가(사람 수 부족 또는 완전 분리)')
        else:
            for m in t['rq1']:
                line = f"- {m['label']} ({m['label_en']}): β={m['beta_sd']:.2f} [{m['ci95'][0]:.2f}, {m['ci95'][1]:.2f}], p={m['p']:.3g}, Holm {'유의' if m['holm_reject'] else '유의 아님'}"
                if m.get('per_time_unit') is not None:
                    line += f", 이동 시간 1초 단축 ≈ {m['label']} {abs(m['per_time_unit']):.2f} {m['unit']}"
                L.append(line)
            if t['rq1_without_flagged']:
                L.append('- 검토 표시 뺀 β: ' + ', '.join(f"{m['label']} {m['beta_sd']:.2f}" for m in t['rq1_without_flagged']))
            if t['position']:
                L.append('- 위치(맨 위 대비): ' + ', '.join(f"{k} β={v['beta']:.2f} p={v['p']:.3g}" for k, v in t['position'].items()))
        L.append('- 가장 좋은 카드를 고른 비율(무작위 기대): ' + (', '.join(f"{b['label']} {b['k']}/{b['n']} ({b['chance']:.2f})" for b in t['best'] if b['n']) or '비교할 구간 없음'))
        L.append('- 카드별 선택 수: ' + '; '.join(f"{k}: {v}" for k, v in t['shares'].items()))
        L.append(f"- RQ2 말한 기준 × 숫자: " + ', '.join(f"{x['key']}(말한 선택 {x['n_said']}번) β={x['beta']:.2f} q={x.get('q_bh', float('nan')):.3g}" if x['beta'] is not None else f"{x['key']}(말한 선택 {x['n_said']}번) 추정 불가" for x in t['rq2']))
    L += ['', '## RQ4 가장 가까운 목적지를 고른 비율(목적지를 직접 고른 작업)']
    for tid, r4 in res.get('order', {}).items():
        name = next(u['data']['name']['ko'] for u in T.values() if u['task'] == tid)
        L.append(f"- {name} ({tid}): " + ('순서가 정해진 작업이라 해당 없음' if r4 is None else f"{r4['k']}/{r4['n']} (무작위 기대 {r4['chance']:.2f})" if r4['n'] else '고른 구간 없음'))
    L += ['', '## 응답자와 설문', *[f'- {k}: {v}' for k, v in res['describe'].items()], *[f'- {k}(1~5): {v}' for k, v in res['likert'].items()]]
    if res.get('robot_trust'):
        L += ['', '## 로봇 기대 문항(1~5, 문항별)', *[f'- {k}: {v}' for k, v in res['robot_trust'].items()]]
    return '\n'.join(L) + '\n'


def figures(res, T, out):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from textwrap import fill
    from matplotlib import font_manager
    names = {f.name for f in font_manager.fontManager.ttflist}   # 한글 글꼴: 리눅스, 맥, 윈도우에서 있는 것
    plt.rcParams['font.family'] = [f for f in ('Noto Sans CJK KR', 'NanumGothic', 'AppleGothic', 'Malgun Gothic') if f in names] + ['DejaVu Sans']
    plt.rcParams['axes.unicode_minus'] = False
    tasks = [(tid, t) for tid, t in res['tasks'].items() if t['rq1']]
    if tasks:   # 가중치와 95% 신뢰구간
        fig, axes = plt.subplots(1, len(tasks), figsize=(5 * len(tasks), 3), squeeze=False)
        for ax, (tid, t) in zip(axes[0], tasks):
            m = t['rq1'][::-1]
            ax.errorbar([x['beta_sd'] for x in m], range(len(m)), xerr=[[x['beta_sd'] - x['ci95'][0] for x in m], [x['ci95'][1] - x['beta_sd'] for x in m]], fmt='o', capsize=4)
            ax.axvline(0, color='gray', lw=1); ax.set_yticks(range(len(m)), [fill(x['label_en'], 20) for x in m])
            ax.set_title(fill(t['name']['en'], 40)); ax.set_xlabel('Weight (logit per 1 SD toward the better value)')
        fig.tight_layout(); fig.savefig(out / 'fig_weights.png', dpi=200); plt.close(fig)
    if not res['tasks']:
        return
    fig, axes = plt.subplots(1, len(res['tasks']), figsize=(5 * len(res['tasks']), 3), squeeze=False)
    for ax, (tid, t) in zip(axes[0], res['tasks'].items()):   # 가장 좋은 카드를 고른 비율과 무작위 기대
        b = [x for x in t['best'] if x['n']]
        ax.bar(range(len(b)), [x['rate'] for x in b]); ax.scatter(range(len(b)), [x['chance'] for x in b], color='k', marker='_', s=400, label='Chance')
        ax.set_xticks(range(len(b)), [fill(x['label_en'], 16) for x in b]); ax.set_ylim(0, 1); ax.set_title(fill(t['name']['en'], 40)); ax.legend(loc='upper right')
        ax.set_ylabel('Share choosing the best card')
    fig.tight_layout(); fig.savefig(out / 'fig_best_rate.png', dpi=200); plt.close(fig)
    fig, ax = plt.subplots(figsize=(6, 2.6))   # 1~5점 세 문항
    names = {'clarity': 'Clear intent', 'security': 'Felt safe', 'frustration': 'Frustration'}
    for i, k in enumerate(LIKERT):
        left = 0
        for v in ['1', '2', '3', '4', '5']:
            c = res['likert'][k].get(v, 0); ax.barh(i, c, left=left, color=plt.cm.RdYlGn((int(v) - 1) / 4)); left += c
    ax.set_yticks(range(len(LIKERT)), [names[k] for k in LIKERT]); ax.set_xlabel('People (1 red to 5 green)')
    fig.tight_layout(); fig.savefig(out / 'fig_likert.png', dpi=200); plt.close(fig)


def selftest():
    """(1) 지금 작업 데이터(C1, C4 약 접시·컵 받침)로 1.4 화면 흐름의 가상 응답을 만들어 끝까지 돌린다(제외 규칙, 목적지별 분석 단위, 식별 판정, RQ4, 보고서·그림).
    (2) 카드 묶음이 넉넉한 가상 작업으로 알려진 가중치를 다시 추정한다(조건부 로짓, 사람 단위 표준오차, Holm)."""
    import tempfile
    T = load_tasks(); rng = np.random.default_rng(1)
    assert {'C1', 'C4:MED', 'C4:WATER'} <= set(T), sorted(T)
    assert T['C4:MED']['keys'] == ['time_s', 'motion_cm', 'C4_object_clearance_cm'] and T['C4:WATER']['keys'] == ['time_s', 'tilt_deg', 'C4_cup_acc']
    # 2026-11-21 카드 묶음 재설계(scripts/make_paths.mjs 분석 단위별 D 최적, C1 은 scripts/build_c1_sets.mjs): 세 단위 모두 세 가중치를 따로 구할 수 있어야 함
    for u in ('C4:MED', 'C4:WATER'):
        assert T[u]['identifiable'], (u, T[u]['why'])
    assert T['C1']['binary'] and not T['C1']['identifiable'], 'C1 keeps the two-card design: binary choice analysis, no per-metric weights'

    def legs(d, order):
        ind, dl = is_independent(d), d.get('deliver')
        out = []
        for i, g in enumerate(order):
            a = 'start' if i == 0 or ind else (dl or order[i - 1])
            out += [(a, g)] + ([(g, dl)] if dl else [])
        return out

    def fake(i, T, tids, true, version, **kw):
        tasks, reviews = [], []
        for position, tid in enumerate(tids):
            d = next(u['data'] for u in T.values() if u['task'] == tid); h = next(u['hash'] for u in T.values() if u['task'] == tid)
            order = picks_of(d)[:step_count(d)] if is_fixed_order(d) else [str(g) for g in rng.permutation(picks_of(d))[:step_count(d)]]
            segs = []
            for j, (a, b) in enumerate(legs(d, order)):
                tk = unit_of(T, tid, b); e = d['segments'][f'{a}>{b}']; ids = list(e['sets'][rng.integers(len(e['sets']))])
                u = z({'raw': vals(e, ids, tk['keys'])}, tk) @ true[tk['uid']] + rng.gumbel(size=len(ids))
                segs.append({'index': j, 'from': a, 'to': b, 'shown': [{'cand_id': c, 'pos': k} for k, c in enumerate(ids)], 'chosen': ids[int(u.argmax())], 'decision_ms': 3000})
                reviews.append({'task_id': tid, 'segment_index': j, 'path_reason_ranking': [tk['keys'][0] if i % 2 else '자연스러워 보여서']})
            tasks.append({'task_id': tid, 'position': position, 'data_hash': h, 'order': order, 'segments': segs})
        doc = dict(submission_id=f's{i}', session_id=f'x{i}', browser_id=f'b{i}', is_test=False, is_pilot=False, study_version=version, lang='ko',
                   robot_exp_kind=['없음'] if i % 3 else ['프로그래밍', '실험·데이터 수집'], robot_exp_months=0, task_order=tids, tasks=tasks,
                   robot_trust={'instrument': 'task-expectations-v2', **{f're_0{k}': int(rng.integers(1, 6)) for k in range(1, 7)}},
                   timestamps={'start': 1.7e12 + i, 'survey_shown': 1.7e12 + 1e5, 'survey_submit': 1.7e12 + 2e5},
                   survey={'path_reason': 'time_s' if i % 2 else '기준 없음', 'order_reason': None, 'look_at': '주로 숫자', 'clarity': 4, 'security': 3, 'frustration': 2, 'free_text': '', 'route_reviews': reviews})
        doc.update(kw)
        return doc

    # (1) 지금 데이터, 1.4 흐름: C1 은 4곳 중 1곳을 골라 1구간, C4 는 약 접시 → 컵 받침을 출발점에서 따로(2구간, 정하기 화면 없음)
    true = {uid: np.array([0.8, 0.4, 0.0]) for uid in T}
    V = 'proto-1.4'
    docs = [fake(i, T, ['C1', 'C4'] if i % 2 else ['C4', 'C1'], true, V) for i in range(150)]
    docs += [fake(900, T, ['C1', 'C4'], true, V, is_test=True), fake(901, T, ['C1', 'C4'], true, V, browser_id='b0', timestamps={'start': 1.8e12, 'survey_shown': 1.8e12, 'survey_submit': 1.8e12 + 1e5})]
    res = analyze(docs, T, V)
    assert [n for _, n in res['flow']] == [152, 151, 151, 151, 150], res['flow']
    assert set(res['tasks']) == {'C1', 'C4:MED', 'C4:WATER'}, set(res['tasks'])
    assert all(res['tasks'][u]['n_choices'] == 150 for u in res['tasks']), {u: t['n_choices'] for u, t in res['tasks'].items()}
    assert all(res['tasks'][u]['rq1'] is not None for u in ('C4:MED', 'C4:WATER')) and any(b['n'] for b in res['tasks']['C4:WATER']['best'])
    bc = res['tasks']['C1']['binary']
    assert res['tasks']['C1']['rq1'] is None and bc['all']['n'] == 150 and sum(x['n'] for x in bc['per_goal'].values()) == 150, bc
    assert all(0 <= x['ci95'][0] <= x['share'] <= x['ci95'][1] <= 1 for x in [bc['all'], *bc['per_goal'].values()] if x['n'])
    assert res['order']['C4'] is None and res['order']['C1']['n'] == 150, res['order']
    assert res['tasks']['C1']['rq2'][0]['n_said'] == 75 and len(res['robot_trust']) == 6
    # 1.4 fast_survey: only the final page counts (from the last route review submit); two 3-card choices never make same_position
    t0 = 1.7e12
    seg = lambda pos: dict(decision_ms=5000, chosen='a', shown=[dict(cand_id='a', pos=pos), dict(cand_id='b', pos=1 - pos), dict(cand_id='c', pos=2)])
    base = dict(tasks=[dict(segments=[seg(0), seg(0)])], timestamps={'survey_shown': t0, 'survey_submit': t0 + 60000})
    assert flags({**base, 'survey': {'route_reviews': [dict(t_submit=t0 + 58000)]}}) == ['fast_survey']
    assert flags({**base, 'survey': {'route_reviews': [dict(t_submit=t0 + 30000)]}}) == []
    md = report(res, T)
    assert '환자의 복약 돕기 · 컵 받침' in md and 'Helping a patient take medicine · cup coaster' in md, md[:400]
    with tempfile.TemporaryDirectory() as tmp:
        figures(res, T, pathlib.Path(tmp))
        made = sorted(p.name for p in pathlib.Path(tmp).iterdir())
        assert {'fig_best_rate.png', 'fig_likert.png'} <= set(made), made

    # (1b) 지금 카드 묶음으로 알려진 가중치를 다시 찾는지(단위마다 사람 1200명 = 선택 1200개, 묶음은 사람마다 무작위 한 판)
    true = {uid: np.array([0.8, 0.4, 0.0]) for uid in T}
    res = analyze([fake(2000 + i, T, ['C1', 'C4'] if i % 2 else ['C4', 'C1'], true, V) for i in range(1200)], T, V)
    for u in ('C4:MED', 'C4:WATER'):
        for m, b in zip(res['tasks'][u]['rq1'], true[u]):
            assert abs(m['beta_sd'] - b) < 3.5 * m['se'], (u, m['key'], m['beta_sd'], b, m['se'])
    recovered = {u: [round(float(m['beta_sd']), 2) for m in res['tasks'][u]['rq1']] for u in ('C4:MED', 'C4:WATER')}
    c1_safe = round(res['tasks']['C1']['binary']['all']['share'], 2)

    # (2) 가상 작업: 목적지 3곳(출발점에서 따로), 구간마다 카드 12장에서 3장씩 6묶음, 숫자 3개. 알려진 가중치를 다시 찾는지
    meta = T['shelf']['metrics'] if 'shelf' in T else T['C4:MED']['metrics']
    keys = [m['key'] for m in meta]
    goals = [{'id': f'G{k}', 'name': {'ko': f'목적지{k}', 'en': f'goal {k}'}} for k in range(3)]
    segs = {}
    for g in goals:
        cards = [{'id': f"start>{g['id']}:{c}", **{k: float(v) for k, v in zip(keys, rng.normal([5, 100, 5], [1.5, 30, 2]))}} for c in range(12)]
        segs[f"start>{g['id']}"] = {'cards': cards, 'sets': [[cards[i]['id'] for i in rng.choice(12, 3, replace=False)] for _ in range(6)]}
    syn = {'id': 'SYN', 'name': {'ko': '가상 작업', 'en': 'Synthetic task'}, 'goals': goals, 'segments': segs, 'metrics': meta, 'independentGoals': True}
    TS = load_tasks([('SYN', syn, 'h-syn')])
    assert TS['SYN']['identifiable'], TS['SYN']['why']
    true = {'SYN': np.array([0.8, 0.4, 0.0])}
    res = analyze([fake(i, TS, ['SYN'], true, V) for i in range(300)], TS, V)
    for m, b in zip(res['tasks']['SYN']['rq1'], true['SYN']):
        assert abs(m['beta_sd'] - b) < 3 * m['se'], (m['key'], m['beta_sd'], b)
        assert m['holm_reject'] == (b != 0), (m['key'], m['p'])
    report(res, TS)
    print('selftest ok:', {'units': sorted(set(T)), 'C4:WATER identifiable': T['C4:WATER']['identifiable'],
                           'C1 identifiable': T['C1']['identifiable'], 'C4:MED identifiable': T['C4:MED']['identifiable'],
                           'real-card beta (true 0.8, 0.4, 0)': recovered, 'C1 safe-route share': c1_safe,
                           'SYN beta': [round(float(m['beta_sd']), 2) for m in res['tasks']['SYN']['rq1']]})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('submissions', nargs='?')
    ap.add_argument('--sessions')
    ap.add_argument('--version', default='proto-1.4')
    ap.add_argument('--out', default=str(ROOT / 'data/export/analysis'))
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    if not a.submissions:
        ap.error('submissions file is required')
    T = load_tasks()
    res = analyze(load_docs(a.submissions), T, a.version, sessions_flow(a.sessions, a.version) if a.sessions else None)
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True)
    json.dump(res, open(out / 'results.json', 'w'), ensure_ascii=False, indent=1, default=float)
    (out / 'report.md').write_text(report(res, T), encoding='utf-8')
    figures(res, T, out)
    print(f"included {res['n']} of {res['flow'][0][1]} rows; wrote {out}/results.json, report.md, fig_*.png")


if __name__ == '__main__':
    main()
