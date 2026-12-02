# 핀모리 PWA

## 원본과 실행

GameKit 0.67.3 / dist `3538dc46a909c4d785464423041b72c9b797246c`의 `registerPwa`와 `buildPwa`를 재사용한다. vendor 생성기는 해당 배포의 원본과 동일하다. 저장 스키마 5, 대전 호환 버전 pinmori-duel5, 수동 저장과 게임 규칙은 유지한다.

- `assets/pwa/icon.svg`: 승인된 B안 IC 마을, 정사각형 전체 배경. 미리 둥글게 자르지 않는다.
- `assets/pwa/maskable.svg`: 동일한 마을을 중앙 안전 영역에 넣고 배경을 사방으로 연장한 별도 원본. 생성기는 자체 패딩을 추가하지 않는다.
- `assets/pwa/share.svg`: 승인된 가로 시안 1200:630. 세 SVG의 이미지 데이터는 자체 포함한다.
- GameKit은 192·512·maskable 512·Apple 180 PNG와 1200×630 공유 이미지, manifest, sw.js, HTML 메타 태그를 생성한다.

## 로컬 생성 및 정적 배포

1. `npm ci`, `npx playwright install chromium` (Playwright 1.63.0).
2. `npm run pwa:build` — dist에 게임 HTML 및 PWA 산출물 생성. 기존 3개 HTML 이름은 같은 내용.
3. `npm run pwa:publish` — 생성된 정적 파일을 루트에 복사. `npm run pwa:check` — 루트와 새 생성본의 일치 검사. PNG는 Chromium/OS에 따라 달라질 수 있으므로 동일한 실행 환경을 사용한다. 시스템 Chromium을 명시적으로 사용할 때만 `PINMORI_CHROMIUM_PATH`를 지정한다.
4. 루트 index.html, manifest.webmanifest, sw.js, pwa/*.png를 커밋한다. CI/Pages에서 빌드하지 않는다.
5. `python build.py`만 실행하면 기존 비설치형 단일 HTML도 생성할 수 있다. PWA 게시에는 위 명령을 사용한다.

## 동작 계약

- HTTPS 또는 안전한 localhost의 일반 최상위 페이지에서 등록한다. iframe, debug/showcase 쿼리, file://, manifest 없는 HTML은 등록하지 않는다.
- 브라우저 설치 가능 이벤트가 들어오면 홈 좌측 상단에 다운로드 아이콘과 앱 설치 문구를 표시한다. 하단 시작 영역에는 설치 버튼을 두지 않는다. iOS Safari에서는 홈 화면 추가 안내를 표시한다. 설치 완료, standalone, 설치 불가 또는 홈 이외의 화면에서는 버튼을 숨긴다(오른쪽 도움말/설정 배치 유지).
- 온라인 새로고침은 항상 서버 최신 파일을 확인한다. worker 제어 후 다시 방문한 페이지/고정 SDK를 오프라인에서 사용한다. 첫 방문 직후 바로 오프라인 시작은 보장하지 않는다. 1:1 대전은 인터넷이 필요하다.
- 자동 저장, 플레이 중 강제 리로드, 백그라운드 업데이트, 저장 DB 변경은 없다. 갱신 전 기존 수동 저장을 사용한다.
- 설치 등록 실패는 콘솔에 남기고 기존 게임 부팅을 막지 않는다.

## 검수 범위

원본 시안에서 사각 아이콘/가로 공유 이미지를 분리하고 Chromium 144.0.7559.96으로 GameKit과 같은 SVG 래스터화 경로에서 PNG를 생성했다. 크기와 불투명 여부, 원본과 배포 이미지 해시를 확인했다. 고정 Playwright 1.63.0 전체 생성기 실행 및 전체 게임의 실제 CDN 로드·실기기 설치 검수는 별도 확인이 필요하다.
