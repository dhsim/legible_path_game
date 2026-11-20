"""설문 분석: 시트 submissions 탭을 내려받은 CSV(또는 TSV)를 읽어 설문·분석 계획(2026-10-17)의 분석을 돌린다.

시트 머리글에 기대지 않는다. 행마다 응답 원문(payload_1 + payload_2 의 JSON)을 찾아 읽으므로 머리글이 옛 판이어도 된다.
카드 숫자는 public/data/tasks/<작업>.json 에서 읽는다. 응답의 data_hash 가 지금 파일과 다르면 그 작업은 빼고 수를 알린다.
작업마다 카드 숫자가 달라서(C1 칼, C4 약) 주 분석은 작업마다 따로 한다. 첫 숫자는 두 작업 모두 이동 시간이다.

  처음부터 뺌    시험(is_test), 예비시험(is_pilot), 다른 판(--version), 같은 브라우저 번호의 두 번째 이후 완료
  검토 표시      설문 화면 문항당 2초 미만, 구간 80% 이상이 1초 미만, 모든 구간 같은 위치, 지시 응답 문항 틀림
                 주 분석에는 넣고, 뺀 결과를 민감도 분석으로 함께 낸다
  RQ1(확인)      작업마다 조건부 로짓. 숫자는 좋은 쪽이 + 가 되게 부호를 맞추고, 묶음 평균을 뺀 뒤 그 작업 전체 묶음에서 구한
                 고정 표준편차로 나눈다(power_sim.py 와 같은 방식). 사람 단위로 묶은 표준오차, 작업마다 세 가중치 Holm 보정
  위치           화면 위치(가운데, 아래) 열을 더한 모형
  RQ2(부)        말한 기준(path_reason) × 숫자 상호작용 모형
  RQ3(탐색)      로봇 경험, 화면 언어, 주로 본 것별 '그 숫자가 가장 좋은 카드를 고른 비율'(결과 화면과 같은 비교 기준)
  RQ4(탐색)      남은 목적지 중 가장 가까운 곳(그 구간 카드의 최소 이동 시간)을 고른 비율과 무작위 기대값
  RQ5(탐색)      1~5점 세 문항 분포
  1차에서 뺀 것  혼합 로짓, 순서형 회귀, 단순 규칙 모형 비교(필요하면 xlogit 등으로 더함)

usage: python -I scripts/analyze.py data/export/submissions.csv [--sessions data/export/sessions.csv] [--version proto-1.3] [--out data/export/analysis]
       python -I scripts/analyze.py --selftest
필요: numpy, scipy, matplotlib. 결과(results.json, report.md, 그림 PNG)는 --out 에 쓴다. data/export/ 는 git 에서 빠진다.
"""
import argparse, csv, json, pathlib, sys
from collections import Counter
import numpy as np
from scipy.stats import norm

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))   # python -I 는 스크립트 폴더를 경로에 넣지 않는다
from power_sim import fit, holm   # 조건부 로짓(사람 단위 robust 표준오차)과 Holm 보정을 그대로 쓴다

ROOT = pathlib.Path(__file__).resolve().parent.parent
TASKS = ROOT / 'public/data/tasks'
N_SURVEY = 6   # 답을 고르는 설문 문항 수(path_reason, order_reason, look_at, clarity, security, frustration). 자유 응답은 뺌
LIKERT = ['clarity', 'security', 'frustration']
csv.field_size_limit(10 ** 8)


def vals(entry, ids, keys):
    by = {c['id']: c for c in entry['cards']}
    return np.array([[by[i][k] for k in keys] for i in ids], float)


def load_tasks():
    """작업마다 카드 데이터, 지표, 좋은 쪽 부호, 고정 표준편차(전체 묶음에서 묶음 평균을 뺀 값의 표준편차)."""
    out = {}
    for t in json.load(open(TASKS / 'index.json'))['tasks']:
        d = json.load(open(TASKS / t['file']))
        keys = [m['key'] for m in d['metrics']]
        dev = np.vstack([v - v.mean(0) for e in d['segments'].values() for s in e['sets'] for v in [vals(e, s, keys)]])
        out[t['id']] = dict(data=d, hash=t['hash'], keys=keys, metrics=d['metrics'], sd=dev.std(0),
                            sign=np.array([-1.0 if m['better'] == 'asc' else 1.0 for m in d['metrics']]))
    return out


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
    if d['timestamps']['survey_submit'] - d['timestamps']['survey_shown'] < 2000 * N_SURVEY:
        out.append('fast_survey')
    if segs and np.mean([s['decision_ms'] < 1000 for s in segs]) >= 0.8:
        out.append('fast_segments')
    picked = [next(x['pos'] for x in s['shown'] if x['cand_id'] == s['chosen']) for s in segs if len(s['shown']) >= 3]
    if len(picked) > 1 and len(set(picked)) == 1:
        out.append('same_position')
    if d['ati'].get('attn_pass') is False:
        out.append('attention_fail')
    return out


def choices(docs, T):
    """구간마다 한 줄: 작업, 사람 번호, 보인 카드 숫자(원래 단위), 고른 카드 순번, 화면 위치."""
    rows, mismatch = [], Counter()
    for pid, d in enumerate(docs):
        for t in d['tasks']:
            tk = T.get(t['task_id'])
            if tk is None or t['data_hash'] != tk['hash']:
                mismatch[t['task_id']] += 1
                continue
            for s in t['segments']:
                ids = [x['cand_id'] for x in s['shown']]
                rows.append(dict(task=t['task_id'], pid=pid, seg=s, y=ids.index(s['chosen']),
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
    fitted = logit(rows, [z(r, tk) for r in rows])
    if fitted is None:
        return None
    b, se, p = fitted
    rej = holm(p)
    res = [dict(key=m['key'], label=m['label']['ko'], label_en=m['label']['en'], unit=m['unit']['ko'], beta_sd=b[k], se=se[k], ci95=[b[k] - 1.96 * se[k], b[k] + 1.96 * se[k]],
                p=p[k], holm_reject=bool(rej[k]), odds_per_sd=float(np.exp(b[k])), beta_per_unit=b[k] / tk['sd'][k], sd_unit=tk['sd'][k])
           for k, m in enumerate(tk['metrics'])]
    # 이동 시간 1단위(초)를 줄이는 것과 맞먹는 다른 숫자의 개선량. 나누는 쪽 가중치가 유의하지 않으면 해석하지 않는다
    for k in range(1, len(res)):
        res[k]['per_time_unit'] = res[0]['beta_per_unit'] / res[k]['beta_per_unit'] if rej[k] and rej[0] else None
    return res


def with_position(rows, tk):
    X = [np.column_stack([z(r, tk), r['pos'] == 1, r['pos'] == 2]) for r in rows]
    fitted = logit(rows, X)
    return None if fitted is None else dict(zip(['middle', 'bottom'], [dict(beta=fitted[0][k], p=fitted[2][k]) for k in (-2, -1)]))


def rq2(rows, tk, docs):
    """말한 기준이 그 숫자인 사람에게서 그 숫자의 가중치가 더 큰지(상호작용 계수 > 0)."""
    said = [docs[r['pid']]['survey']['path_reason'] for r in rows]
    X = [np.column_stack([z(r, tk)] + [z(r, tk)[:, k] * (s == key) for k, key in enumerate(tk['keys'])]) for r, s in zip(rows, said)]
    n_said = Counter(docs[p]['survey']['path_reason'] for p in {r['pid'] for r in rows})
    fitted = logit(rows, X)
    k0 = len(tk['keys'])
    return [dict(key=key, n_said=n_said.get(key, 0), beta=None if fitted is None else fitted[0][k0 + k], p=None if fitted is None else fitted[2][k0 + k])
            for k, key in enumerate(tk['keys'])]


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


def rq4(rows, tk):
    d = tk['data']; deliver = d.get('deliver')
    items = [g['id'] for g in d['goals'] if g['id'] != deliver]
    hit = n = chance = 0
    for pid in sorted({r['pid'] for r in rows}):
        visited = set()
        for r in (r for r in rows if r['pid'] == pid):
            s = r['seg']
            if s['to'] == deliver:
                continue
            left = [g for g in items if g not in visited]
            if len(left) > 1:
                cost = {g: min(c['time_s'] for c in d['segments'][f"{s['from']}>{g}"]['cards']) for g in left}
                best = min(cost.values()); near = [g for g in left if cost[g] == best]   # 같은 최소 시간이면 모두 가장 가까운 곳
                n += 1; hit += s['to'] in near; chance += len(near) / len(left)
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
    res['describe'] = {k: count(lambda d, k=k: d.get(k)) for k in ['lang', 'age_range', 'major', 'academic_status', 'robot_exp_kind', 'robot_use_freq']}
    res['describe']['task_order'] = count(lambda d: '>'.join(d['task_order']))
    res['describe']['attn_pass'] = count(lambda d: d['ati'].get('attn_pass'))
    for k in ['path_reason', 'order_reason', 'look_at']:
        res['describe'][k] = count(lambda d, k=k: d['survey'][k])
    months = [d['robot_exp_months'] for d in docs if d.get('robot_exp_months') is not None]
    mins = [(d['timestamps']['survey_submit'] - d['timestamps']['start']) / 60000 for d in docs]
    res['describe']['robot_exp_months_median'] = float(np.median(months)) if months else None
    res['describe']['minutes_median_iqr'] = [float(x) for x in np.percentile(mins, [50, 25, 75])] if mins else None
    res['likert'] = {k: dict(Counter(str(d['survey'][k]) for d in docs)) for k in LIKERT}
    rows, mismatch = choices(docs, T)
    res['data_hash_mismatch'] = dict(mismatch)
    clean = {i for i, x in enumerate(fl) if not x}
    groups = {'robot_exp': lambda d: '없음' if d.get('robot_exp_kind') == '없음' else '있음', 'lang': lambda d: d['lang'], 'look_at': lambda d: d['survey']['look_at']}
    res['tasks'] = {}
    rq2_p = []
    for tid in dict.fromkeys(r['task'] for r in rows):
        tk, tr = T[tid], [r for r in rows if r['task'] == tid]
        out = dict(n_people=len({r['pid'] for r in tr}), n_choices=len(tr), rq1=rq1(tr, tk), position=with_position(tr, tk),
                   rq1_without_flagged=rq1([r for r in tr if r['pid'] in clean], tk), rq2=rq2(tr, tk, docs), best=best_rate(tr, tk), rq4=rq4(tr, tk),
                   rq3={g: {v: best_rate([r for r in tr if f(docs[r['pid']]) == v], tk) for v in sorted({f(docs[r['pid']]) for r in tr})} for g, f in groups.items()})
        rq2_p += [x for x in out['rq2'] if x['p'] is not None]
        res['tasks'][tid] = out
    for x, q in zip(rq2_p, bh([x['p'] for x in rq2_p]) if rq2_p else []):
        x['q_bh'] = q
    return res


def report(res, T):
    """report.md: 팀이 읽는 요약(한국어). 그림 글자는 영어 발표 자료에 그대로 넣도록 영어."""
    L = [f"# 설문 분석 결과 ({res['version']})", '', '## 흐름', *[f'- {name}: {n}' for name, n in res['flow']]]
    if 'started' in res:
        L.append(f"- 시작 등록 {res['started']}명 중 완료 {res['completed_of_started']}명")
    L += [f"- 검토 표시: {res['flags']}", f"- 데이터 판이 달라 뺀 작업 수: {res['data_hash_mismatch'] or 0}", '', '## RQ1 숫자별 가중치(표준화, 사람 단위 표준오차, 작업마다 Holm)']
    for tid, t in res['tasks'].items():
        L.append(f"### {T[tid]['data']['name']['ko']} ({tid}): {t['n_people']}명, 선택 {t['n_choices']}번")
        if t['rq1'] is None:
            L.append('- 추정 불가(사람 수 부족 또는 완전 분리)'); continue
        for m in t['rq1']:
            line = f"- {m['label']}: β={m['beta_sd']:.2f} [{m['ci95'][0]:.2f}, {m['ci95'][1]:.2f}], p={m['p']:.3g}, Holm {'유의' if m['holm_reject'] else '유의 아님'}"
            if m.get('per_time_unit') is not None:
                line += f", 이동 시간 1초 단축 ≈ {m['label']} {abs(m['per_time_unit']):.2f} {m['unit']}"
            L.append(line)
        if t['rq1_without_flagged']:
            L.append('- 검토 표시 뺀 β: ' + ', '.join(f"{m['label']} {m['beta_sd']:.2f}" for m in t['rq1_without_flagged']))
        if t['position']:
            L.append('- 위치(맨 위 대비): ' + ', '.join(f"{k} β={v['beta']:.2f} p={v['p']:.3g}" for k, v in t['position'].items()))
        L.append('- 가장 좋은 카드를 고른 비율(무작위 기대): ' + ', '.join(f"{b['label']} {b['k']}/{b['n']} ({b['chance']:.2f})" for b in t['best'] if b['n']))
        L.append(f"- RQ2 말한 기준 × 숫자: " + ', '.join(f"{x['key']}(말한 {x['n_said']}명) β={x['beta']:.2f} q={x.get('q_bh', float('nan')):.3g}" if x['beta'] is not None else f"{x['key']} 추정 불가" for x in t['rq2']))
        r4 = t['rq4']
        if r4['n']:
            L.append(f"- RQ4 가장 가까운 목적지를 고른 비율: {r4['k']}/{r4['n']} (무작위 기대 {r4['chance']:.2f})")
    L += ['', '## 응답자와 설문', *[f'- {k}: {v}' for k, v in res['describe'].items()], *[f'- {k}(1~5): {v}' for k, v in res['likert'].items()]]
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
            ax.set_title(T[tid]['data']['name']['en']); ax.set_xlabel('Weight (logit per 1 SD toward the better value)')
        fig.tight_layout(); fig.savefig(out / 'fig_weights.png', dpi=200); plt.close(fig)
    if not res['tasks']:
        return
    fig, axes = plt.subplots(1, len(res['tasks']), figsize=(5 * len(res['tasks']), 3), squeeze=False)
    for ax, (tid, t) in zip(axes[0], res['tasks'].items()):   # 가장 좋은 카드를 고른 비율과 무작위 기대
        b = [x for x in t['best'] if x['n']]
        ax.bar(range(len(b)), [x['rate'] for x in b]); ax.scatter(range(len(b)), [x['chance'] for x in b], color='k', marker='_', s=400, label='Chance')
        ax.set_xticks(range(len(b)), [fill(x['label_en'], 16) for x in b]); ax.set_ylim(0, 1); ax.set_title(T[tid]['data']['name']['en']); ax.legend(loc='upper right')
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
    """알려진 가중치로 가상 응답을 만들어 다시 추정하고, 제외 규칙도 확인한다."""
    T = load_tasks(); rng = np.random.default_rng(1)
    true = {'C1': np.array([0.8, 0.5, 0.0]), 'C4': np.array([0.8, 0.0, 0.5])}

    def fake(i, **kw):
        tasks = []
        for position, tid in enumerate(['C1', 'C4'] if i % 2 else ['C4', 'C1']):
            tk = T[tid]; d = tk['data']; deliver = d.get('deliver')
            path = ['start']
            for g in rng.permutation([g['id'] for g in d['goals'] if g['id'] != deliver]):
                path += [g] + ([deliver] if deliver else [])
            segs = []
            for a, b in zip(path, path[1:]):
                e = d['segments'][f'{a}>{b}']; ids = list(e['sets'][rng.integers(len(e['sets']))])
                u = z({'raw': vals(e, ids, tk['keys'])}, tk) @ true[tid] + rng.gumbel(size=len(ids))
                segs.append({'from': a, 'to': b, 'shown': [{'cand_id': c, 'pos': k} for k, c in enumerate(ids)], 'chosen': ids[int(u.argmax())], 'decision_ms': 3000})
            tasks.append({'task_id': tid, 'position': position, 'data_hash': tk['hash'], 'segments': segs})
        doc = dict(submission_id=f's{i}', session_id=f'x{i}', browser_id=f'b{i}', is_test=False, is_pilot=False, study_version='proto-1.3', lang='ko',
                   robot_exp_kind='없음' if i % 3 else '연구·실험', robot_exp_months=0, task_order=[t['task_id'] for t in tasks], ati={'attn_pass': True}, tasks=tasks,
                   timestamps={'start': 1.7e12 + i, 'survey_shown': 1.7e12 + 1e5, 'survey_submit': 1.7e12 + 2e5},
                   survey={'path_reason': 'time_s' if i % 2 else '기준 없음', 'order_reason': '가까운 순서', 'look_at': '주로 숫자', 'clarity': 4, 'security': 3, 'frustration': 2, 'free_text': ''})
        doc.update(kw)
        return doc
    docs = [fake(i) for i in range(150)] + [fake(900, is_test=True), fake(901, browser_id='b0', timestamps={'start': 1.8e12, 'survey_shown': 1.8e12, 'survey_submit': 1.8e12 + 1e5})]
    res = analyze(docs, T, 'proto-1.3')
    assert [n for _, n in res['flow']] == [152, 151, 151, 151, 150], res['flow']
    for tid, t in res['tasks'].items():
        for m, b in zip(t['rq1'], true[tid]):
            assert abs(m['beta_sd'] - b) < 3 * m['se'], (tid, m['key'], m['beta_sd'], b)
            assert m['holm_reject'] == (b != 0), (tid, m['key'], m['p'])
    report(res, T)
    print('selftest ok:', {tid: [round(m['beta_sd'], 2) for m in t['rq1']] for tid, t in res['tasks'].items()})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('submissions', nargs='?')
    ap.add_argument('--sessions')
    ap.add_argument('--version', default='proto-1.3')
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
