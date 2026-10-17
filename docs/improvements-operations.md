# 운영 감사 개선 구현과 검증

기준일: 2026-10-14. 이 문서는 운영 범위의 구현과 실제 증거를 구분한다. 기존 감사 원문은 당시 발견 근거로 보존한다.

| 감사 ID | 변경 | 확인 |
| --- | --- | --- |
| OPS-06 | 기존 npm lockfile, Node 22.22.3, lint/typecheck/unit/build, 소유 서버/원본 JSON/hash 검증, Windows zip 검증과 3엔진 UI 게이트를 CI에 연결 | workflow 작성. GitHub 원격 실행 기록은 아직 별도. 로컬 scripts lint 통과 |
| OPS-07 | Edge 기본 suite를 유지하고 Chromium/Firefox/WebKit의 PC·작은 화면 설정을 분리. 실기기 기준과 7일 자연 플레이 절차 작성 | 자동 검증 결과와 실제 기기·사람 검증을 분리. 실제 기기와 사람의 평가를 실시했다고 주장하지 않음 |
| OPS-08 | 순수 이전·검증·정상 세대 보존·원본 백업·미래 버전 보호·호스트 롤백의 정책을 ADR로 기록 | 실제 schema 이전과 fixture는 도메인/저장 개선 코드 및 최종 릴리스 검증에 연결 |
| OPS-09 | HTML 이름 대신 manifest build·실제 dist 경로·PID·host·port를 검사. 다른 실행본/빌드 재사용 거절 | 비 ASCII 경로 서버 identity, 실제 4184 실행/재사용/상태 확인; 서로 다른 서버 보존 테스트 |
| OPS-10 | Node 실제 실행 경로와 숫자 버전을 검사, 22.13.0 미만 거절. source와 built 실행 요구 조건 분리 | Windows PowerShell 5에서 Node 22.22.3 및 UTF-8 BOM 실행 통과. 설치 없음/미지원 버전 안내는 명시적 분기 |
| OPS-11 | status.cmd/stop.cmd와 토큰 소유 기록. 이름으로 전체 Node 종료하지 않음 | 토큰 누락/변조/다른 Origin/GET 종료 거절, 한 서버 종료 후 다른 서버 정상 응답 |
| OPS-12 | MIME·nosniff·CSP·Referrer/Permissions·불변 해시 자산 cache·worker/manifest 재검증·실제 경로와 symlink 경계 검사 | localhost 4184의 정확한 빌드 105 HTTP/hash/헤더/경로 검사 통과. 원격 URL은 최종 실제 응답으로 별도 확인 |
| OPS-13 | 실행본 readme의 저장·서버 관리·가상 재화 범위, 지원 정책과 크레딧을 확인할 문서 | 게임 내 정보 화면은 UI 개선 코드가 담당 |
| OPS-14 | 초보 5~8명과 7일 관찰 목표, 측정·동의·익명 기록·자연/가속 분리. 오프라인 JSON 기록 도구 | 문서와 실행 가능한 관찰 도구 제공. 참여자 모집·관찰 결과를 자동 테스트로 대체하지 않음 |

## 변경 파일과 운영 API

- `scripts/serve-static.mjs`: 기본 4173, `node scripts/serve-static.mjs 4184`로 별도 포트. localhost에만 bind. GET `/__company_idle/status`의 공개 identity는 토큰을 포함하지 않는다. 종료는 로컬 소유 기록의 토큰을 가진 POST `/__company_idle/stop`만 받는다.
- `scripts/manage-server.ps1`: `-Action Start|Status|Stop -Mode Source|Built -Port 4173`. source 실행은 빌드, built는 빌드하지 않는다. 상태와 종료는 Node 재설치나 회사 초기화를 하지 않는다.
- `.company-idle/server-<port>.json`: 폴더가 소유한 서버 기록. 민감한 종료 토큰은 Git·zip·진단 stdout에 포함하지 않는다. 서버가 정상 종료되면 자신의 기록만 제거한다.
- `scripts/verify-release-http.mjs <URL>`: 실행본의 모든 manifest 파일을 실제 HTTP body hash와 비교하며, HTTPS(원격), MIME, 필수 헤더, worker/manifest 캐시, 실패 경로를 검사한다.
- `scripts/verify-canonical-sources.mjs`: 56개 원본 JSON의 runtime-authority SHA 확인. 원본 PNG/PDF는 배포 소스에 포함되지 않으므로 전체 보존은 로컬 `tools/verify_source_preservation.py`의 별도 출시 게이트로 유지한다.
- `scripts/package-game.mjs`와 `verify-package.mjs`: zip에 빌드와 파일별 hash manifest, 상태/종료 관리자를 넣고 SHA·파일 크기·내용·누락·위험 경로를 확인한다. 기존 v1.0 파일은 별도로 보존한다.

## 실제 로컬 검증

- `node --test scripts/server-manager.test.mjs`: 9/9 통과. identity, 실행 중 빌드 보존, 보안·경로·MIME·cache, 승인된 종료와 다른 서버 보존, 잘못된 포트 거절, 다른 checkout의 서버 재사용 거절, 미지원 Node 숫자 버전 안내, 실제 ZIP entry hash 확인과 변조 탐지, 한글·공백·따옴표 경로의 중첩 패키징과 정상 압축 해제 및 위험 원문 경로 거부.
- `node node_modules/eslint/bin/eslint.js scripts playwright.crossbrowser.config.ts`: 통과.
- crossbrowser 설정의 별도 strict TypeScript 검사: 통과.
- Edge에서 로컬 `acceptance-runner.html`의 익명 과제 기록과 JSON 다운로드: 통과. 이는 도구 동작 검사이며 사람의 수용 평가가 아니다.
- `node scripts/verify-canonical-sources.mjs`: 56/56 원본 JSON 변경 없음.
- Windows PowerShell 5 `scripts/play-built.ps1 -Port 4184` 및 `manage-server.ps1 -Action Status -Port 4184`: 빌드 `7aab575cbeabd197`, PID·경로·시각 일치.
- `node scripts/verify-release-http.mjs http://127.0.0.1:4184/`: 동일 빌드 105항목 통과. 이는 최종 수정 이후 빌드나 원격 호스팅 결과를 대신하지 않는다.
- 동결된 빌드 `1117def79fccedc6`의 v1.1.0 실행 ZIP을 재생성하고 `node scripts/verify-package.mjs`로 117개 entry와 116개 파일의 크기·SHA를 확인했다. 24,416,058 bytes, ZIP SHA-256 `c5178b5ff7d312d271e249392be61f74ed98f8ca796ed26efdffe6474c36442b`. `package-report.json`과 `package-validation.json`에 결과를 보관한다. 기존 v1.0 ZIP SHA `2030c27e6756126c800f0927c57b3ad87fe984274d22c875eb01cfdf24cf7f47`은 변경되지 않았다. 새 CI 원격 실행과 crossbrowser 전체 결과는 최종 검증 문서에서 보고한다.

Windows PowerShell의 `Compress-Archive`가 중첩 ZIP 원문 경로에 역슬래시를 쓰는 결함은 manifest의 `/` 경로로 `ZipArchive.CreateEntry`를 생성하여 교정했다. Windows Python `zipfile`의 정규화된 `filename`만 보면 이 결함을 놓칠 수 있어 실제 ZIP 헤더/`.NET FullName`/`orig_filename`을 확인했다. 검증기의 위험 경로 거부 규칙은 그대로 유지한다. 신규 회귀는 한글·공백·따옴표 경로, 중첩 바이너리의 동일 바이트, 한글 실행 안내, 압축 해제와 위험 역슬래시 entry 거부까지 확인한다. 패키징 변경 중 게임 소스·dist·운영 중인 4186 서버는 변경하지 않았다.

## 제한과 복구

주소·포트 변화는 다른 브라우저 저장 origin을 만든다. 다른 서버가 포트를 사용하면 버전·경로를 알려 주고 다른 프로그램을 자동 종료하지 않는다. 기존 실행본의 소유한 stop 명령이나 사용자가 고른 다른 포트를 사용한다. 저장과 JSON 백업 확인을 먼저 안내한다.

지원 정책과 acceptance 도구가 제공된 것은 사람의 재미·재접속·실기기 성능의 검증 결과가 아니다. 해당 관찰은 실제 참여자와 기기가 필요하며 미실시 상태를 유지한다. 운영 중 원격 분석·계정·결제·금융 API 도입은 별도 제품 범위이다.

## 최종 릴리스 증거

최종빌드1117def79fccedc6의 Windows Edge100/100, Chromium·Firefox200/200, 운영9/9, 실제로컬HTTP112/112,116개패키지파일크기·SHA검증과20장면60캡처가통과했다. 이전7aab/2005개발검증과최종수치를합산하지않는다. WebKit100은Windows CodeIntegrity 서명정책으로게임시작전에차단되어통과가아니다. 실제이벤트근거는output/game/webkit-diagnostics/report.json에있으며보안정책을약화하지않았다. 원격CI·실기기·사람의수용과원격호스트응답은각각별도의증거범위다.


## 2026-10-17 배포 정책 종결

정적 호스트가 _headers를 적용하지 않는 문제는 같은 private Site의 Worker ESM 포장으로 해결했다. 요청한 파일만 디코딩하고 4 MiB 캐시를 사용한다. 원본 107개 파일은 그대로 포장하며 서비스 워커·manifest 두 파일만 배포 버전으로 갱신한다. HTML에는 응답마다 새 128비트 CSP nonce를 넣어 호스트 보안 스크립트와 호환한다. 비 HTML의 제한은 유지한다.

새 포장/nonce 경계 시험9개와 기존 운영9개가 통과했다. 실제 원격109개 파일의 제공 바이트·MIME·보안 정책, 익명401, 소유자 Edge의 저장·106개 오프라인 캐시·회사 복원이 통과했다. 이 결과는 일반 방문자 로그인이나 물리 휴대전화 수용을 대신하지 않는다. 소스·배포·산출물 식별자와 SHA는 최종 release-report.json에 기록한다. Windows 공식 포장 도구의 cpSync 실패 때문에 검증된 같은 소스 commit을 native Linux 빌드로 배포했으며, 실제 원격 바이트를 전수 비교했다.
