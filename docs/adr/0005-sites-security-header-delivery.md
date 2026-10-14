# ADR 0005: Sites 응답 보안 정책의 배포 계층 적용

상태: 검증 중, 2026-10-14.

## 문제와 범위

최종 게임 빌드 `1117def79fccedc6`의 로컬 실행 서버는 CSP, nosniff와 캐시 정책을 적용한다. 같은 빌드를 배포한 Sites 정적 호스트에서는 108개 응답 모두에 CSP와 nosniff가 없었다. `_headers` 파일을 저장하는 것만으로 실제 적용을 주장할 수 없다.

공식 Sites Worker ESM 계약은 `default.fetch(request, env, ctx)`와 필수 그림 바이트를 포함한 한 개의 Worker 파일을 지원한다. 공식 static-to-Worker 전환 절차에 따라 기존 저장소, 프로젝트 ID, URL과 소유자 전용 접근을 보존한다. 게임 UI, 경제, 저장 형식, 그림 원본과 백업 계약은 수정하지 않는다.

## 구현 순서와 데이터 흐름

1. 별도 시험 산출물에서 이미 검증된 정적 게임 파일을 경로별 데이터로 포장한다.
2. 요청한 파일만 바이트로 변환하여 동일 MIME, CSP, nosniff와 캐시 정책을 붙여 응답한다. 별도 저장소, ASSETS 바인딩과 외부 URL 요청은 사용하지 않는다.
3. 보안 정책을 반영한 배포 버전을 계산하고 서비스 워커와 캐시 manifest 두 파일만 버전을 갱신한다. 원래 게임 빌드 ID와 새 배포 ID를 보고서에 함께 기록한다.
4. GET/HEAD, 존재하지 않는 경로, 인코딩 경로, 파일 전수 SHA, 기동 시간과 메모리를 검사한다.
5. 기존 회사의 확정 저장 → 새 워커 설치 → 사용자의 명시적 업데이트 → 백업과 회사 복원 → 새 CSP가 포함된 오프라인 응답을 검사한다.
6. 지원 범위와 성능 확인 후 같은 private Site에 새 소스 commit의 산출물을 배포한다. 원격 파일 전수 검증과 실제 Edge 플레이를 다시 실행한다.

## 위험과 검증 한계

그림을 포함하는 Worker는 일반적인 소형 서버보다 크다. 현재 공식 Worker 한도는 uncompressed 64 MiB, isolate memory 128 MB, startup 1초이지만 Sites의 실제 업로드와 기동 성공이 최종 근거다. 로컬 Node 실행 시간이나 메모리만으로 Workers 수용을 주장하지 않는다.

기존 서비스 워커의 응답 캐시는 이전 헤더를 보존하므로 같은 캐시 버전을 재사용하지 않는다. 기존 저장은 IndexedDB에 있으며 캐시 갱신이 회사를 초기화해서는 안 된다. 플랫폼이 삽입하는 HTML과 인증 코드의 동작도 원격에서 확인한다.

## 복구

게임의 저장 데이터는 삭제하지 않는다. 새 버전이 배포 또는 검증에 실패하면 이미 성공한 private 버전 `appgprj_6acf0d32ed14819193a2e3e637a43cca~appgver_d135858a4b348191aa84844dedd48b34`를 같은 프로젝트에 재배포한다. 기존 Windows ZIP과 로컬 게임 빌드는 그대로 보존한다. 접근 권한을 넓히지 않는다.

근거: Sites `templates/worker-esm-starter/README.md`, `references/troubleshooting.md`, [Cloudflare Workers 공식 한도](https://developers.cloudflare.com/workers/platform/limits/).
