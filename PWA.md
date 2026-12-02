# PWA 개발 후보

GameKit 0.67.3 / dist `3538dc46a909c4d785464423041b72c9b797246c`의 `registerPwa`와 `buildPwa`를 재사용한다. vendor 생성기는 해당 배포의 원본과 동일하다. 시뮬레이션, 저장 스키마 5, 대전 호환 버전 pinmori-duel5, 기존 단일 HTML 실행 및 GitHub Pages의 무빌드 배포는 유지한다.

## 빌드·게시
1. `npm install` 및 `npx playwright install chromium` (Playwright 1.63.0).
2. 썸네일 시안을 확정하고 assets/pwa/icon.svg (정사각형), assets/pwa/share.svg (1200:630)를 교체한다. 외부 파일 참조 금지. 현재 SVG는 임시 시안이다.
3. `npm run pwa:build`로 dist에 HTML, manifest, worker, PNG를 생성한다. HTTP localhost 또는 HTTPS에서 검수한다.
4. `npm run pwa:publish`로 정적 산출물을 루트에 복사한 후 `npm run pwa:check`. 루트 index.html, manifest.webmanifest, sw.js, pwa/*.png와 lockfile을 커밋한다. 빌드하지 않는 Pages 배포 구조를 유지한다.
5. `python build.py`만 실행하면 기존 단일 HTML 패키지가 생성된다(앱 설치 버튼은 숨김). PWA 배포본은 반드시 위 PWA 명령으로 만든다.

## 동작·검수 기준
- 정상 페이지에서만 등록. iframe, debug 쿼리, showcase 쿼리, file://, manifest 없는 단일 HTML에서는 등록하지 않는다.
- 홈 화면의 작은 앱 설치 버튼은 실제 브라우저 설치 이벤트에서만 표시한다. iOS Safari는 공유 메뉴를 안내한다. 이미 설치되었으면 표시하지 않는다.
- GameKit 정책대로 온라인 새로고침 때 최신 파일을 확인하고, worker 제어 상태에서 한 번 더 방문한 후 오프라인 재실행한다. 고정 SDK만 별도 캐시하고 폰트 등 외부 요청은 캐시하지 않는다. 오프라인 원정 시작·이어하기·수동 저장을 직접 확인한다. 1:1 대전은 네트워크 필요.
- 서비스 워커는 저장소/자동 저장을 다루지 않는다. 업데이트를 강제하거나 플레이 중 리로드하지 않는다. 저장 성공을 확인한 뒤 사용자가 직접 새로고침한다.
- iOS 및 Android 실기기, 설치 승인/취소, 새 배포 후 온라인 새로고침, 다른 BLOOM 게임 캐시 격리, 디버그와 iframe에서 미등록, 오프라인 초기 원정 및 저장 복원을 확인한 뒤 정식 PR로 전환한다.

현재 후보는 아트 확정 전 소스 변경만 포함한다. 로컬 Chromium 검수와 생성된 PNG·manifest·worker·루트 HTML 및 lockfile 커밋 전에는 머지하지 않는다.
