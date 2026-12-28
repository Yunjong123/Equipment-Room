# Vercel 배포: Neon PostgreSQL과 비공개 사진 저장소

이 문서는 이 저장소의 Vercel 배포 패치를 적용한 뒤 실행하는 순서이다. 정적 화면만 표시되고 상단에 `The request failed. Try again.`이 나타난다면 먼저 `/api/health`를 확인한다. 응답이 404이면 API 함수가 배포되지 않았거나 경로가 연결되지 않은 것이다. 응답이 500이면 Vercel Runtime Logs에서 실제 오류를 확인한다.

## 1. 로컬에서 패치 검증

프로젝트 루트에서 실행한다. Node.js 22.12 이상이 필요하다.

```powershell
npm ci --include=dev
npm run check
```

`npm run check`는 타입, 단위, DB, 인증, API 테스트와 빌드를 실행한다. 사진 업로드를 포함한 브라우저 실습은 배포 후 6단계에서 수행한다.

빌드가 `server/vercel-entry.ts`와 연결된 서버 코드를 `api/index.mjs` 하나로 묶는다. 이 파일은 Vercel이 함수로 인식할 수 있도록 Git에도 포함한다. `api/index.mjs`를 직접 수정하지 않고 서버 코드를 바꾼 뒤 `npm run build`로 다시 생성한다.

## 2. Neon 접속 정보 준비

대화나 화면 공유에 노출했던 Neon 비밀번호는 Neon에서 먼저 재설정한다. 바뀐 **pooled connection string**을 로컬 `.env`의 `DATABASE_URL`과 Vercel의 `DATABASE_URL`에 각각 입력한다. URL 전체를 Git, 안내 문서, 스크린샷에 넣지 않는다.

로컬 `.env`는 Git에서 제외된다. 기존 개발용 값과 별도로 배포 준비 시에는 다음 항목을 확인한다.

```dotenv
NODE_ENV=production
DATABASE_URL=<새 Neon pooled connection string>
DB_SSL=true
APP_ORIGIN=https://equipment-room-ten.vercel.app
SESSION_SECRET=<32자 이상의 임의 문자열>
DEMO_MODE=false
ALLOW_SIGNUP=false
TRUST_PROXY_HOPS=1
```

`SESSION_SECRET`은 재배포 때마다 바꾸지 않는다. 기존 세션이 무효화되기 때문이다. `APP_ORIGIN`은 실제 Vercel 배포 주소의 **origin**과 정확히 같아야 한다. 끝에 `/`를 붙이지 않는다. 다른 주소로 배포했다면 그 주소로 변경한다.

## 3. DB 마이그레이션과 계정 확인

새 데이터베이스라면 위 `.env`가 적용된 로컬 PowerShell에서 한 번 실행한다.

```powershell
npm run db:migrate
```

이미 이 DB에 마이그레이션과 계정을 만들었다면 다시 만들 필요가 없다. 필요한 경우에만 `ACCOUNT_NAME`, `ACCOUNT_EMAIL`, `ACCOUNT_PASSWORD`를 현재 셸의 환경 변수로 설정한 뒤 다음을 실행한다.

```powershell
$env:ACCOUNT_NAME = 'Equipment Manager'
$env:ACCOUNT_EMAIL = 'manager@example.com'
$env:ACCOUNT_PASSWORD = '<학생이 정한 새 비밀번호>'
npm run account:create -- staff
Remove-Item Env:ACCOUNT_NAME, Env:ACCOUNT_EMAIL, Env:ACCOUNT_PASSWORD
```

명령이 끝나면 셸에서 계정용 환경 변수를 지운다. 운영 DB에 `npm run db:seed`를 실행하지 않는다. `DEMO_MODE=false`이므로 데모 계정도 자동 생성되지 않는다.

## 4. Vercel 프로젝트 설정

Vercel 프로젝트의 **Settings → Build and Deployment**에서 Root Directory를 저장소 루트로 둔다. 패치의 `vercel.json`은 설치 명령을 `npm ci --include=dev`, 빌드 명령을 `npm run build`, 출력 폴더를 `dist/web`으로 설정한다. 대시보드에 이전 수동 설정이 있다면 같은 값인지 확인한다. 설치 로그에 `tsc: command not found`가 다시 나오면 설치 단계에서 개발 의존성이 빠진 것이다.

**Settings → Environment Variables**에서 Production 범위에 아래 값을 설정한다.

| 이름               | 값                                                          |
| ------------------ | ----------------------------------------------------------- |
| `NODE_ENV`         | `production`                                                |
| `DATABASE_URL`     | 재설정한 Neon pooled connection string                      |
| `DB_SSL`           | `true`                                                      |
| `APP_ORIGIN`       | 실제 배포 주소, 예: `https://equipment-room-ten.vercel.app` |
| `SESSION_SECRET`   | 32자 이상 임의 문자열                                       |
| `DEMO_MODE`        | `false`                                                     |
| `ALLOW_SIGNUP`     | `false`                                                     |
| `TRUST_PROXY_HOPS` | `1`                                                         |
| `PHOTO_STORAGE`    | `blob`                                                      |

`VERCEL`은 플랫폼이 설정하므로 직접 추가하지 않는다. `DATA_DIR`도 설정하지 않는다. 앱은 함수의 `/tmp`를 임시 파일용으로 사용하고 DB와 사진은 각각 Neon과 Blob에 저장한다.

## 5. 비공개 Blob 저장소 연결

프로젝트의 **Storage → Create Database → Blob**에서 접근 설정을 **Private**로 선택하고 Production 환경에 연결한다. 프로젝트에 연결하면 Blob 인증에 필요한 설정이 자동으로 주입되는지 확인한다. 이 프로젝트는 사진을 서버에서 변환한 뒤 비공개 Blob에 올리고, 사진을 보여줄 때 로그인·권한을 확인한 API가 다시 읽어 전달한다. Blob URL을 브라우저에 직접 공개하지 않는다.

기존 로컬 `.data/uploads`의 사진은 자동 이전되지 않는다. 운영에서 필요한 사진은 배포 뒤 다시 올린다. Vercel 함수의 요청·응답 크기 제한을 고려하여 배포 화면에서는 한 장에 4 MiB를 허용한다. 로컬 화면의 기존 제한은 8 MiB이다.

## 6. 배포와 확인

패치 파일을 학생 Git 저장소에 넣고 `npm run check`가 통과한 뒤, 별도 커밋·푸시 단계에서 Vercel이 연결된 브랜치로 푸시한다. Vercel의 **Deployments**에서 새 배포가 Ready인지 확인한다. 환경 변수 변경은 새 배포에만 반영되므로 값이 달라졌다면 다시 배포한다.

1. `https://equipment-room-ten.vercel.app/api/health`를 연다. 정상일 때 `{"status":"ok"}`가 나온다. 404이면 배포 소스의 `api/index.mjs`와 `vercel.json`, Root Directory를 확인한다. 500이면 Vercel **Runtime Logs**에서 첫 오류를 확인한다. `ERR_MODULE_NOT_FOUND`로 `server/*.ts`를 찾지 못했다면 기존 `api/index.ts`가 남아 있거나 `api/index.mjs`가 푸시되지 않은 것이다. DB나 마이그레이션 오류가 나오면 2~3단계를 다시 확인한다.
2. `https://equipment-room-ten.vercel.app/api/auth/session`을 연다. 로그인 전에도 404나 HTML 화면이 아닌 JSON 응답이어야 한다.
3. 배포 주소의 첫 화면을 열어 상단 오류가 사라지는지 확인한다. 새로고침한 뒤에도 화면이 유지되어야 한다.
4. 직원 계정으로 로그인하고 장비 목록을 연다. 기존 장비가 없다면 직원 화면에서 장비를 하나 추가한다.
5. 직원이 작은 JPEG/PNG 사진 한 장을 업로드하고, 장비 화면에서 보이는지 확인한다. 로그아웃한 뒤에는 접근 권한이 필요한 사진을 직접 열었을 때 거부되는지 확인한다.
6. 회원 계정이 있다면 회원으로 로그인해 예약을 만들고, 직원 계정에서 대여·반납한다. 다른 역할의 권한 차단도 확인한다.

## 문제별 확인 지점

| 현상                     | 우선 확인할 항목                                                   |
| ------------------------ | ------------------------------------------------------------------ |
| `tsc: command not found` | Vercel 설치 명령 `npm ci --include=dev`, Root Directory            |
| 첫 화면 404              | 빌드 결과 `dist/web/index.html`, 출력 폴더, `vercel.json`          |
| `/api/health` 404        | `api/index.mjs`가 배포 소스에 있는지, API rewrite 순서             |
| `/api/health` 500        | Vercel Runtime Logs의 첫 오류. 모듈 누락인지 설정·DB 오류인지 구분 |
| 로그인만 실패            | `APP_ORIGIN`, 계정 생성 대상 DB, 브라우저 Network 응답             |
| 사진 업로드 실패         | Private Blob 연결, `PHOTO_STORAGE`, 4 MiB 제한, 함수 로그          |

참고: [Vercel 경로 재작성](https://vercel.com/docs/routing/rewrites), [비공개 Blob 저장소](https://vercel.com/docs/vercel-blob/private-storage), [함수 제한](https://vercel.com/docs/functions/limitations), [환경 변수](https://vercel.com/docs/environment-variables).
