# legible_path_game

사람이 로봇의 목적지 방문 순서와 구간별 경로를 고르는 휴대폰 웹 게임입니다(HRI CSI6501 팀 프로젝트).

지금은 시제품입니다. 로봇은 두산 M0609 공식 공개 모델이고, 장면(로봇을 두른 선반 틀, 봉, 상자)은 콘셉트입니다. 경로 후보는 이 장면에서 실제 기구학과 충돌 검사로 계산한 것이며, 실제 공장 데이터가 아닙니다. 장면과 숫자의 정의는 팀 회의에서 정한 뒤 바꿀 수 있습니다.

## 로컬에서 실행

```bash
npm install
npm run paths           # public/data/paths.json (로봇 경로 후보) 계산, 32스레드 PC 에서 약 20분 걸림(결과는 실행마다 같음)
npm run dev             # http://localhost:5173/?dryrun=1 로 열기
npm test                # 자동 검사 전체(기구학, 시간 배분, 경로 데이터, 응답 검사, 저장 서버, 화면 글)
```

주소 뒤 옵션입니다.

- `?dryrun=1`: 서버에 저장하지 않고 화면만 시험합니다. 보낼 내용은 브라우저 콘솔에 찍힙니다.
- `?test=1`: 저장은 하되 시험 응답(`is_test: true`)으로 표시해 분석에서 뺍니다.
- `?lang=en` 또는 `?lang=ko`: 그 언어로 시작합니다(없으면 브라우저 언어). 시작 화면에서도 바꿀 수 있고, 고른 언어는 응답에 `lang` 으로 저장됩니다.
- `?src=class` 처럼 모집 경로를 붙이면 응답에 `src` 로 저장됩니다. 값은 `lib/config.js` 의 `SOURCES`(class, club, friend, sns, pilot)만 쓰고 나머지는 `other` 로 바뀝니다. 예비시험은 `?src=pilot` 으로 열면 `is_pilot` 표시가 붙어 본 분석에서 뺍니다.

## 저장(API)까지 시험

응답은 Google 스프레드시트에 저장합니다(DB 는 쓰지 않습니다).

1. 시트 주인이 스프레드시트를 만들고 탭 `sessions`, `submissions` 를 만듭니다. 각 탭 첫 행에 `npm run sheet:headers` 가 출력하는 열 이름을 붙여 넣습니다.
2. Google Cloud 에서 서비스 계정을 만들고 Google Sheets API 를 켠 뒤 키(JSON)를 받습니다(회사 계정은 쓰지 않습니다). 스프레드시트를 서비스 계정 이메일에 편집자로 공유하고, 팀원 외에는 공유하지 않습니다.
3. `.env.example` 을 `.env` 로 복사하고 `GOOGLE_SHEET_ID`(시트 주소의 `/d/` 와 `/edit` 사이), `GOOGLE_SA_EMAIL`, `GOOGLE_SA_KEY`(키 JSON 의 `private_key`, 줄바꿈은 `\n` 그대로)를 채웁니다. `.env` 와 키 파일은 커밋하지 않습니다.
4. `npx vercel dev` 로 화면과 `/api/start`, `/api/submit` 을 함께 실행합니다.

분석할 때:

- `submissions` 는 한 판이 한 행입니다. `payload_1` 과 `payload_2` 를 이어 붙이면 저장한 응답 전체(JSON)이고, 선택별 행은 여기서 펼칩니다.
- 시트에는 고유 키가 없어 재전송으로 같은 `submission_id`, `session_id` 행이 생길 수 있습니다. 번호마다 첫 행만 쓰고, 같은 번호인데 `payload_hash` 가 다르면 따로 확인합니다.
- CSV 로 내보낸 파일을 Excel 로 바로 열지 않습니다. 참가자가 쓴 글이 `=` 로 시작하면 수식으로 실행될 수 있습니다(시트 안에서는 글자로 저장됩니다).

## 배포

Vercel 에 이 저장소를 연결하고, 프로젝트 환경 변수에 `GOOGLE_SHEET_ID`, `GOOGLE_SA_EMAIL`, `GOOGLE_SA_KEY` 를 넣습니다. 화면은 정적 파일로, `api/` 는 서버 함수로 배포됩니다.

화면(`dist/`)은 main 이 바뀔 때마다 GitHub Actions(`.github/workflows/firebase-hosting.yml`)가 Firebase Hosting 에 배포합니다. Firebase 무료 요금제로는 서버 함수를 올릴 수 없어 `api/` 는 위처럼 따로 둡니다.

1. Firebase 프로젝트 주인이 Google Cloud 의 서비스 계정 페이지에서 배포용 서비스 계정을 만들고 역할 Firebase Hosting 관리자(`roles/firebasehosting.admin`), API 키 뷰어(`roles/serviceusage.apiKeysViewer`), Firebase 인증 관리자(`roles/firebaseauth.admin`)를 줍니다. 그 계정의 JSON 키를 받습니다([설명](https://github.com/FirebaseExtended/action-hosting-deploy/blob/main/docs/service-account.md)).
2. 저장소 주인이 저장소 설정에 비밀 값 `FIREBASE_SERVICE_ACCOUNT`(JSON 키 내용)와 변수 `FIREBASE_PROJECT_ID`(Firebase 프로젝트 ID)를 넣습니다. 변수가 없으면 배포 작업은 건너뜁니다.
3. 키 파일은 커밋하지 않고, 다 넣은 뒤에는 지웁니다.

## 로봇 모델

두산 M0609 는 두산이 공개한 공식 모델(BSD-3)을 씁니다. 출처, 커밋, 라이선스 원문은 `public/models/m0609/LICENSE.txt` 에 있습니다. 회사 내부 메시와 코드는 넣지 않습니다.

- 관절 값과 한계: `lib/robot.js` (공식 xacro, MoveIt 설정에서 옮김)
- 화면용 메시: `public/models/m0609/m0609.glb`, 충돌 근사 구: `lib/m0609_spheres.json`
- 다시 만들기: `python -I scripts/convert_m0609_mesh.py <m0609_white 폴더> public/models/m0609/m0609.glb lib/m0609_spheres.json`

## 폴더

- `src/`: 화면(three.js 장면 `scene.js`, 진행 흐름 `main.js`, 화면 글 한국어·영어 `i18n.js`)
- `api/submit.js`: 응답 검사 후 Google 시트 `submissions` 탭에 한 행으로 저장. IP 는 저장하지 않습니다
- `api/start.js`: 시작한 세션 등록(`sessions` 탭). 제출(`submissions`)이 없는 세션이 중도 이탈입니다
- `api/_shared.js`: 두 서버 함수가 함께 쓰는 시트 기록(서비스 계정 인증)과 요청 읽기(`_` 로 시작해 주소로 열리지 않음)
- `lib/`: 화면과 API 가 함께 쓰는 설정값(`config.js`), 성향 점수(`scoring.js`), 응답 검사(`validate.js`)
- `scripts/make_paths.mjs`: 장면(콘셉트 선반 틀)과 두산 M0609 경로 후보 계산(충돌 검사, 시간 배분, 정보량 기준 카드 묶음 고르기)
- `public/data/paths.json`: 경로 후보 데이터(계산 결과). 구간마다 카드 후보(`cards`)와 카드 묶음 버전(`sets`)이 있고, 화면은 버전 하나를 무작위로 보여 줍니다. `hash` 가 서버와 다르면 응답을 받지 않습니다
- `scripts/power_sim.py`: 표본 크기 모의 실험(`python -I scripts/power_sim.py --help`, numpy·scipy 필요)
- `test/`: 단위 테스트

저장되는 항목과 규칙은 [GUIDELINES.md](GUIDELINES.md) 4절을 따릅니다.
