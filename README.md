# legible_path_game

사람이 로봇의 목적지 방문 순서와 구간별 경로를 고르는 휴대폰 웹 게임입니다(HRI CSI6501 팀 프로젝트).

지금은 시제품입니다. 로봇은 두산 M0609 공식 공개 모델이고, 장면은 작업(`tasks/<id>/`)마다 직접 만든 단순 도형(콘셉트)입니다. 참가자는 연습 한 화면 뒤 작업 2개(칼 건네기 C1, 침대에 약 가져다주기 C4)를 하고(작업마다 목적지 5곳, C4 는 물건 4개를 하나씩 집어 손에 가져다주므로 물건 순서만 고르고 구간은 8개, 참가자에게 작업 수는 알리지 않음), 작업마다 카드에 숫자 3개(첫째는 이동 시간)가 보입니다. 경로 후보는 각 장면에서 실제 기구학과 충돌 검사로 계산한 것이며, 실제 공장 데이터가 아닙니다. 등록된 작업은 `tasks/index.mjs` 의 `TASKS` 에 있고(연습은 선반 장면 `shelf`), 본 실험 작업 `lib/config.js` 의 `STUDY_TASKS`(C1, C4)가 등록돼 있지 않으면 게임은 `shelf` 한 작업을 시험 응답으로 돌립니다.

## 로컬에서 실행

```bash
npm install
npm run paths -- --task shelf --workers 4   # public/data/tasks/shelf.json (로봇 경로 후보) 계산, 4워커 약 4분(결과는 실행마다 같음)
npm run dev             # http://localhost:5173/?dryrun=1 로 열기
npm test                # 자동 검사 전체(기구학, 시간 배분, 경로 데이터, 응답 검사, 저장 서버, 화면 글)
```

주소 뒤 옵션입니다.

- `?dryrun=1`: 서버에 저장하지 않고 화면만 시험합니다. 보낼 내용은 브라우저 콘솔에 찍힙니다.
- `?tasks=shelf` 또는 `?tasks=C1,C4`: 등록된 작업 중 고른 것(최대 `STUDY_TASKS` 개수)을 합니다. 시험 응답(`is_test: true`)으로 표시됩니다.
- `?test=1`: 저장은 하되 시험 응답(`is_test: true`)으로 표시해 분석에서 뺍니다.
- `?lang=en` 또는 `?lang=ko`: 그 언어로 시작합니다(없으면 브라우저 언어). 시작 화면에서도 바꿀 수 있고, 고른 언어는 응답에 `lang` 으로 저장됩니다.
- `?src=class` 처럼 모집 경로를 붙이면 응답에 `src` 로 저장됩니다. 값은 `lib/config.js` 의 `SOURCES`(class, club, friend, sns, pilot)만 쓰고 나머지는 `other` 로 바뀝니다. 예비시험은 `?src=pilot` 으로 열면 `is_pilot` 표시가 붙어 본 분석에서 뺍니다.

## 저장(API)까지 시험

응답은 Google 스프레드시트에 저장합니다(DB 는 쓰지 않습니다).

1. 시트 주인이 스프레드시트를 만들고 탭 `sessions`, `submissions` 를 만듭니다. `npm run sheet:headers` 는 탭마다 `탭 이름:` 줄과 그 아래 열 이름 줄을 출력합니다. 열 이름 줄만 그 탭 첫 행에 붙여 넣습니다(머리글은 1행에 한 줄만).
2. Google Cloud 에서 서비스 계정을 만들고 Google Sheets API 를 켠 뒤 키(JSON)를 받습니다(회사 계정은 쓰지 않습니다). 스프레드시트를 서비스 계정 이메일에 편집자로 공유하고, 팀원 외에는 공유하지 않습니다.
3. `.env.example` 을 `.env` 로 복사하고 `GOOGLE_SHEET_ID`(시트 주소의 `/d/` 와 `/edit` 사이), `GOOGLE_SA_EMAIL`, `GOOGLE_SA_KEY`(키 JSON 의 `private_key`, 줄바꿈은 `\n` 그대로)를 채웁니다. `.env` 와 키 파일은 커밋하지 않습니다.
4. `npx vercel dev` 로 화면과 `/api/start`, `/api/submit` 을 함께 실행합니다.

분석할 때:

- `submissions` 는 한 판이 한 행입니다. `payload_1` 과 `payload_2` 를 이어 붙이면 저장한 응답 전체(JSON)이고, 선택별 행은 `tasks[].segments[]` 를 펼쳐 만듭니다.
- 참가자 정보와 게임 전 척도(ATI 9문항, 자동화 신뢰 성향 3문항)는 문항마다 한 열입니다. 척도 값은 1..점수 수이고 빈칸은 답하지 않음입니다. `ati_mean`, `ptt_mean` 은 역문항을 바꾼 평균이며 빈 문항이 하나라도 있으면 빈칸입니다. `attn_pass` 는 지시 응답 문항(`attn_01`)에 정한 답(2, 대체로 그렇지 않다)을 골랐는지이고, 화면은 막지 않으므로 제외 여부는 분석에서 정합니다. 문항 출처와 채점 규칙은 `lib/config.js` 의 `ATI`, `PTT` 주석에 있습니다. 열이 바뀌면(`STUDY_VERSION` 을 올릴 때) 시트 머리글도 `npm run sheet:headers` 로 다시 붙입니다.
- 작업 순서(AB/BA)는 `/api/start` 가 `sessions` 탭에 붙인 행 번호로 정합니다(4명씩 ABBA, BAAB). 그래서 `sessions` 탭은 정렬하거나 행을 지우지 않습니다. 응답의 `assignment` 에 배정 출처(`server`, 서버가 늦거나 실패하면 화면의 무작위 `fallback`)와 행 번호가 남습니다.
- 시트에는 고유 키가 없어 재전송으로 같은 `submission_id`, `session_id` 행이 생길 수 있습니다. 번호마다 첫 행만 쓰고, 같은 번호인데 `payload_hash` 가 다르면 따로 확인합니다.
- CSV 로 내보낸 파일을 Excel 로 바로 열지 않습니다. 참가자가 쓴 글이 `=` 로 시작하면 수식으로 실행될 수 있습니다(시트 안에서는 글자로 저장됩니다).

## 배포

Vercel 에 이 저장소를 연결하고, 프로젝트 환경 변수에 `GOOGLE_SHEET_ID`, `GOOGLE_SA_EMAIL`, `GOOGLE_SA_KEY` 를 넣습니다. 화면은 정적 파일로, `api/` 는 서버 함수로 배포됩니다. `api/submit.js` 는 작업 데이터 파일을 실행 중에 읽으므로 `vercel.json` 이 그 폴더를 함수에 넣습니다.

Firebase 로도 배포할 수 있습니다. 화면은 Firebase Hosting, `api/` 는 같은 코드를 감싼 Cloud Functions(`functions/`)가 맡고, Hosting 이 `/api/start`, `/api/submit` 을 함수로 넘깁니다. main 에 push 하면 GitHub Actions(`.github/workflows/firebase-deploy.yml`)가 둘 다 배포하고, PR 에는 화면 미리보기 주소를 답니다. 콘솔 설정, 서비스 계정 역할, 저장소 비밀 값은 [DEPLOY.md](DEPLOY.md) 에 있습니다.

응답에는 문항(화면)별 걸린 시간도 들어갑니다(`item_times`, `q_times`, 시트 열 `ms_*`, `t_*`). 정의는 `lib/item_times.js`. 시트 열은 작업마다 구간 `lib/config.js` 의 `SHEET_SEGMENTS` 개만큼 있으므로, 이 값이 바뀌면 시트 첫 행을 `npm run sheet:headers` 로 다시 넣습니다.

## 로봇 모델

두산 M0609 는 두산이 공개한 공식 모델(BSD-3)을 씁니다. 출처, 커밋, 라이선스 원문은 `public/models/m0609/LICENSE.txt` 에 있습니다. 회사 내부 메시와 코드는 넣지 않습니다.

- 관절 값과 한계: `lib/robot.js` (공식 xacro, MoveIt 설정에서 옮김)
- 화면용 메시: `public/models/m0609/m0609.glb`, 충돌 근사 구: `lib/m0609_spheres.json`
- 다시 만들기: `python -I scripts/convert_m0609_mesh.py <m0609_white 폴더> public/models/m0609/m0609.glb lib/m0609_spheres.json`

## 폴더

- `tasks/`: 작업 정의(`<id>/scene.mjs`: 장면, 툴, 사람 모형, 목적지 5곳, 카드 숫자 3개)와 작업 목록 `index.mjs`. 작업을 더하는 규칙은 `tasks/index.mjs` 맨 위 주석
- `src/`: 화면(three.js 장면 `scene.js`, 진행 흐름 `main.js`, 화면 글 한국어·영어 `i18n.js`)
- `api/submit.js`: 응답 검사 후 Google 시트 `submissions` 탭에 한 행으로 저장. IP 는 저장하지 않습니다
- `api/start.js`: 시작한 세션 등록(`sessions` 탭)과 작업 순서 배정. 제출(`submissions`)이 없는 세션이 중도 이탈입니다
- `api/_shared.js`: 두 서버 함수가 함께 쓰는 시트 기록(서비스 계정 인증)과 요청 읽기(`_` 로 시작해 주소로 열리지 않음)
- `lib/`: 화면과 API 가 함께 쓰는 설정값(`config.js`), 카드 숫자 정의와 계산(`metrics.js`), 성향 점수(`scoring.js`), 응답 검사(`validate.js`)
- `scripts/make_paths.mjs`: 작업마다 두산 M0609 경로 후보 계산(충돌 검사, 시간 배분, 카드 숫자, 정보량 기준 카드 묶음 고르기). `--index` 는 작업 목록만 다시 만듦
- `public/data/tasks/<id>.json`: 작업별 경로 후보 데이터(계산 결과). 구간마다 카드 후보(`cards`)와 카드 묶음 버전(`sets`)이 있고, 화면은 버전 하나를 무작위로 보여 줍니다. `hash` 가 서버와 다르면 응답을 받지 않습니다. `index.json` 은 작업 목록
- `scripts/power_sim.py`: 표본 크기 모의 실험(`python -I scripts/power_sim.py --help`, numpy·scipy 필요)
- `scripts/analyze.py`: 설문 분석. 시트 `submissions` 탭(필요하면 `sessions` 탭도)을 CSV 로 내려받아 `data/export/` 에 두고 `python -I scripts/analyze.py data/export/submissions.csv --sessions data/export/sessions.csv` 로 돌립니다. 결과(`results.json`, `report.md`, 그림)는 `data/export/analysis/` 에 생기고 git 에서 빠집니다. `--selftest` 는 가상 응답으로 추정과 제외 규칙을 확인합니다(numpy·scipy·matplotlib 필요).
- `test/`: 단위 테스트

저장되는 항목과 규칙은 [GUIDELINES.md](GUIDELINES.md) 4절을 따릅니다.
