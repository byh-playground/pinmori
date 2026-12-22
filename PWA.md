# 핀모리 PWA

## 원본과 실행

브라우저의 `registerPwa`는 게임과 함께 고정한 GameKit 0.67.57/dist `25cbd14d03860cb0a84610b9347502e06904c1f6`을 사용한다. 개발·CI의 공통 생성기 `pwa-build.mjs`는 GameKit 0.67.80/dist `afac57630ebb91363e6a47b2cd4d1c4e40f55912`에서 가져오며 SHA-256은 `7bd796984e64061a8c175bb0233e740b87b5f27434baec6fc532aa1b65859d81`이다. 런타임 SDK·저장·대전 계약은 변경하지 않는다.

- `assets/pwa/icon.svg`: 승인된 B안 IC 마을, 정사각형 전체 배경. 미리 둥글게 자르지 않는다.
- `assets/pwa/maskable.svg`: 동일한 마을을 중앙 안전 영역에 넣고 배경을 사방으로 연장한 별도 원본. 생성기는 자체 패딩을 추가하지 않는다.
- `assets/pwa/share.svg`: 승인된 가로 시안 1200:630. 세 SVG의 이미지 데이터는 자체 포함한다.
- GameKit은 192·512·maskable 512·Apple 180 PNG와 1200×630 공유 이미지, manifest, sw.js, HTML 메타 태그를 생성한다.

## 개발용 PWA 생성과 배포용 빌드

1. 개발 환경에서 루트 index.html이 src/ 및 assets/ 원본을 직접 읽는다.
2. 앱 코드가 바뀌면 `node scripts/pwa.mjs --release`로 import map과 코드 URL을 갱신한다. PWA 아이콘·메타데이터를 수정할 때는 npm ci 및 npx playwright install chromium (Playwright 1.63.0)을 실행한다.
3. npm run pwa:build — 루트 index.html의 bloom-pwa head 블록과 manifest, sw.js 및 PNG만 갱신한다. npm run pwa:check — 원본과 PWA 생성물 일치 검사. PNG는 동일 Chromium/OS에서 대조한다. 시스템 Chromium을 지정할 때만 PINMORI_CHROMIUM_PATH를 사용한다.
4. 변경한 원본 및 PWA 산출물을 커밋한다. Pages CI는 `npm run build:pages`로 공통 브라우저 번들을 만들고 dist의 PWA 주소와 무결성을 다시 생성·검증한다.

## 동작 계약

- HTTPS 또는 안전한 localhost의 일반 최상위 페이지에서 등록한다. iframe, debug/showcase 쿼리, file://, manifest 없는 HTML은 등록하지 않는다.
- 브라우저 설치 가능 이벤트가 들어오면 홈 좌측 상단에 다운로드 아이콘과 앱 설치 문구를 표시한다. 하단 시작 영역에는 설치 버튼을 두지 않는다. iOS Safari에서는 홈 화면 추가 안내를 표시한다. 설치 완료, standalone, 설치 불가 또는 홈 이외의 화면에서는 버튼을 숨긴다(오른쪽 도움말/설정 배치 유지).
- 온라인 새로고침은 항상 서버 최신 파일을 확인한다. worker 제어 후 다시 방문한 페이지/고정 SDK를 오프라인에서 사용한다. 메인 스레드의 JS·CSS URL에 소스 해시를 포함해 서로 다른 배포의 캐시를 섞지 않는다. 현재 릴리스가 아직 캐시되지 않은 상태에서 업데이트 도중 연결이 끊기면 이전 모듈로 실행하지 않고 다시 불러오기 화면을 표시한다. 처음 방문하거나 처음 업데이트한 직후 오프라인 시작은 보장하지 않는다. 1:1 대전은 인터넷이 필요하다.
- 자동 저장, 플레이 중 강제 리로드, 백그라운드 업데이트, 저장 DB 변경은 없다. 갱신 전 기존 수동 저장을 사용한다.
- 설치 등록 실패는 콘솔에 남기고 기존 게임 부팅을 막지 않는다.

## 검수 범위

원본 시안에서 사각 아이콘/가로 공유 이미지를 분리하고 Chromium 144.0.7559.96으로 GameKit과 같은 SVG 래스터화 경로에서 PNG를 생성했다. 크기와 불투명 여부, 원본과 배포 이미지 해시를 확인했다. 고정 Playwright 1.63.0 전체 생성기 실행 및 전체 게임의 실제 CDN 로드·실기기 설치 검수는 별도 확인이 필요하다.
