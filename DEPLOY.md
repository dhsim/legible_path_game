# Firebase 배포 안내

화면은 **Firebase Hosting**, 응답 저장은 **Cloud Functions(2세대)** 가 맡습니다. Hosting 이 `/api/start`, `/api/submit` 요청을 함수 `apiStart`, `apiSubmit`(서울 리전 `asia-northeast3`)으로 넘기고, 함수는 기존 `api/` 코드 그대로 응답을 검사한 뒤 Google 스프레드시트에 한 행씩 붙입니다. 함수는 **자기 실행 서비스 계정**으로 시트에 쓰므로 시트 키(JSON)는 필요 없습니다. 시트를 그 계정 이메일에 공유만 하면 됩니다.

main 에 push 하면 GitHub Actions(`.github/workflows/firebase-deploy.yml`)가 테스트, 빌드 후 Hosting 과 Functions 를 같이 배포합니다. main 이 아닌 브랜치에 push 하면 그 브랜치 이름의 미리보기 주소(30일, 실행 요약에 표시)에 화면만 올라가고, 저장하지 않는 시험 모드로 빌드됩니다. PR 에는 화면 미리보기 주소가 달립니다.

> Cloud Functions 는 **Blaze(종량제) 요금제**에서만 배포됩니다. 이 정도 사용량(참가자 수백 명)은 무료 사용량 안이라 보통 0원이지만, 카드 등록이 필요합니다. 예산 알림(예: 1,000원)을 걸어 두세요.

## 1. Firebase 프로젝트 주인(의서)이 할 일

1. **프로젝트**: [Firebase 콘솔](https://console.firebase.google.com/)에서 프로젝트를 만들거나 고릅니다. 프로젝트 ID 를 적어 둡니다(예: `lpg-hri`).
2. **Blaze 요금제**: 콘솔 왼쪽 아래 요금제에서 Blaze 로 올리고, Google Cloud 결제에서 예산 알림을 만듭니다.
3. **Hosting 시작**: 콘솔의 Hosting 에서 "시작하기"를 한 번 눌러 둡니다(사이트 생성).
4. **Google Sheets API 켜기**: [Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com) 에서 같은 프로젝트를 고르고 "사용"을 누릅니다.
5. **스프레드시트 준비**
   - 새 스프레드시트를 만들고 탭 이름을 `sessions`, `submissions` 로 만듭니다.
   - 저장소에서 `npm run sheet:headers` 를 실행하면 탭마다 `탭 이름:` 줄과 그 아래 열 이름 줄이 나옵니다. 열 이름 줄만 그 탭 첫 행에 붙여 넣습니다(탭 문자로 나뉘어 있어 그대로 붙이면 칸이 나뉩니다).
   - 시트 주소 `https://docs.google.com/spreadsheets/d/<시트 ID>/edit` 의 `<시트 ID>` 를 적어 둡니다.
   - **공유**: 함수 실행 계정 `<프로젝트 번호>-compute@developer.gserviceaccount.com` 에 **편집자**로 공유합니다(알림 보내기 끔). 프로젝트 번호는 Firebase 콘솔 프로젝트 설정에 있습니다. 팀원 외에는 공유하지 않습니다.
6. **첫 배포는 내 PC 에서 한 번**(필요한 Cloud API 켜기와 이미지 정리 정책 설정을 주인 권한으로 끝내 두기 위해. 이후엔 GitHub Actions 가 함)
   ```bash
   npm install -g firebase-tools
   firebase login
   npm ci && npm run build
   npm ci --prefix functions
   echo GOOGLE_SHEET_ID=<시트 ID> > functions/.env      # 커밋하지 않음(.gitignore)
   firebase deploy --only hosting,functions --project <프로젝트 ID>
   ```
   이미지 정리 정책을 물으면 기본값(1일)으로 둡니다.
7. **배포용 서비스 계정**(GitHub Actions 가 씀): [서비스 계정 페이지](https://console.cloud.google.com/iam-admin/serviceaccounts)에서 같은 프로젝트를 고르고 `github-deploy` 같은 이름으로 만든 뒤, [IAM](https://console.cloud.google.com/iam-admin/iam) 에서 이 계정에 아래 역할을 줍니다.

   | 역할(콘솔 이름) | ID | 왜 |
   | --- | --- | --- |
   | Firebase 호스팅 관리자 | `roles/firebasehosting.admin` | 화면 배포, PR 미리보기 |
   | Cloud Functions 관리자 | `roles/cloudfunctions.admin` | 함수 만들기·고치기, 공개 호출 권한 설정 |
   | 서비스 계정 사용자 | `roles/iam.serviceAccountUser` | 함수를 실행 계정(compute 기본 계정)으로 돌리기 |
   | Cloud Run 관리자 | `roles/run.admin` | 2세대 함수는 Cloud Run 서비스라 공개 호출(allUsers) 설정에 필요 |
   | Artifact Registry 관리자 | `roles/artifactregistry.admin` | `--force` 배포 때 함수 이미지 정리 정책 확인·설정 |
   | API 키 뷰어 | `roles/serviceusage.apiKeysViewer` | firebase CLI 가 웹 앱 설정을 읽을 때 |
   | 서비스 사용량 소비자 | `roles/serviceusage.serviceUsageConsumer` | CLI 가 필요한 API 가 켜졌는지 확인 |

   Cloud Build 와 Secret Manager 역할은 필요 없습니다(빌드는 Google 쪽 서비스 에이전트가 하고, 이 구성은 비밀 값을 쓰지 않음). 배포가 권한 오류(403)로 멈추면, 오류에 나온 권한을 확인하고 임시로 `Firebase 관리자(roles/firebase.admin)` 를 더해 보세요.

8. **JSON 키**: 그 서비스 계정의 "키" 탭, "키 추가", "새 키 만들기", JSON 을 고르면 파일이 받아집니다. 이 파일은 배포 권한이 있는 비밀이라 커밋하거나 단톡방에 올리지 않습니다.

## 2. 저장소 주인(dhsim)에게 부탁할 것

저장소 Settings, Secrets and variables, Actions 에서:

- **Secrets** 탭, New repository secret
  - 이름 `FIREBASE_SERVICE_ACCOUNT`, 값: 위 JSON 키 파일 **내용 전체**(`{` 부터 `}` 까지)
- **Variables** 탭, New repository variable
  - `FIREBASE_PROJECT_ID` = Firebase 프로젝트 ID
  - `GOOGLE_SHEET_ID` = 스프레드시트 ID

JSON 은 1:1 로만 보내고, 등록이 끝나면 양쪽 모두 파일과 메시지를 지웁니다. `FIREBASE_PROJECT_ID` 가 비어 있으면 배포 작업은 건너뜁니다(기존 test 작업은 그대로 돎). `.firebaserc` 의 `YOUR_FIREBASE_PROJECT_ID` 는 로컬에서 `--project` 없이 쓰고 싶을 때만 고칩니다.

## 3. 확인

1. main 에 머지되면 저장소 Actions 탭에서 `firebase-deploy` 가 초록색인지 봅니다.
2. `https://<프로젝트 ID>.web.app/?test=1` 을 휴대폰으로 열고 끝까지 한 판 합니다.
3. 시트 `sessions` 에 한 행, `submissions` 에 한 행이 생기고 `is_test` 가 TRUE 인지, `ms_intro`, `ms_task1_route_1`, `ms_survey` 같은 시간 열이 채워졌는지 봅니다.
4. 저장이 안 되면 [Cloud Run 로그](https://console.cloud.google.com/run)에서 `apisubmit` 로그를 봅니다.
   - `append to submissions failed: 403`: 시트를 compute 계정에 편집자로 공유했는지, Sheets API 를 켰는지
   - `server not configured`: `GOOGLE_SHEET_ID` 변수(로컬은 `functions/.env`)
   - `400 ... data_version`: 화면과 함수가 다른 버전. 다시 배포

## 시간 측정 열

화면마다 `ms_<화면>`(걸린 ms), `t_<화면>_start`, `t_<화면>_end`(epoch ms) 세 열이 있습니다. 화면은 `intro`(시작 화면), `ati`, `ptt`(게임 전 척도), `practice`(연습), `task1_intro`, `task2_intro`(작업 소개), `task1_goal_1`~`task2_goal_5`(목적지 정하기), `task1_route_1`~`task2_route_5`(구간 경로 고르기), `survey`(설문), `check`(확인 문제, 숫자 보이는 조건만) 입니다. `task1`, `task2` 는 작업을 한 순서이고, 어떤 작업인지는 `task_order` 열에 있습니다.
질문마다 `ms_q_<질문>`(화면이 열린 뒤 마지막 답까지 ms), `t_q_<질문>_first`, `t_q_<질문>_last` 가 있습니다. 질문은 `age_range, major, academic_status, robot_exp_kind, robot_exp_months, robot_use_freq, consent, privacy_consent`, 척도 문항(`ati_01`~`ati_09`, `attn_01`, `ptt_01`~`ptt_03`), `path_reason, order_reason, look_at, clarity, security, frustration, free_text, time_s, motion_cm, clearance_cm` 입니다(마지막 세 개는 확인 문제의 연습 카드 지표). 탭을 가린 시간은 빼지 않았고 `hidden_ms` 열로 따로 봅니다.
