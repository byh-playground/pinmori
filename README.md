# 핀모리 (Pinmori)

반도체 기판 위를 걷는 집적회로 마을을 키우는 2.5D 전략 게임입니다. 부품을 수집하고 시설을 건설하며, 같은 시설을 합쳐 새로운 기판과 거대 적에 도전합니다.

**[바로 플레이](https://byh-playground.github.io/pinmori/)** · [BLOOM PLAYGROUND](https://byh-playground.github.io/bloom-world/playground/)

## 플레이 화면

![핀모리 실제 플레이](docs/media/gameplay.gif)

## 주요 특징

- 이동식 IC 마을의 격자를 확장하고 시설을 건설·강화합니다.
- 병영 하나가 한 부대를 맡습니다. 같은 병영 두 곳을 합치면 한 칸에 방패병 부대가 생깁니다.
- 원정에서 연결된 기판을 탐험하고 거점을 공략합니다.
- AI 대전과 친구와의 1대1 대전을 즐길 수 있습니다.

## 플레이 방법

전장 바닥을 눌러 진격하고 적을 눌러 집중 공격합니다. 건설에서 부대 시설을 지으세요. 시설을 옮기면 부대의 집결 방향도 바뀝니다. 회로 지도에서 거점과 포털을 찾습니다. 원정 기록은 설정에서 직접 저장합니다.

첫 싱글 원정은 금빛 화살표를 따라가면 마을이 빨라지고 청록색 패드에서 충전됩니다. 거점을 격파하면 부품을 얻습니다. 포털로 곧장 가도 됩니다. 위험한 무리 앞에서 멈추면 **계속 이동** 또는 **집결**을 선택하세요. 적이 가까워지면 **방전**으로 밀쳐 내고 주변 부품을 회수할 수 있습니다.

전투 부대는 10명, 작업장과 수리대는 5명까지 2초에 1명씩 무료로 충원합니다. 발전소와 포탑을 변이 맞닿게 지으면 전류를 절약합니다.

WebGL2를 지원하는 PC·모바일 브라우저와 초기 인터넷 연결이 필요합니다. 설치 가능한 웹 앱(PWA)도 지원합니다.

## 로컬 실행

저장소 루트에서 다음 명령을 실행하고 터미널에 표시된 주소 또는 `http://localhost:8000/`을 엽니다.

```sh
python -m http.server 8000
```

게임은 별도 번들 없이 원본 HTML과 모듈을 HTTP 서버에서 읽습니다. `npm run smoke:startup`으로 시작 화면과 원정 진입을 확인합니다.

## 관련 문서

- [제품 기획](PRD.md)
- [실행·호환 계약](CONTRACT.md)
- [PWA](PWA.md)
- [개발 이력](HISTORY.md)
- [개발 지침](AGENTS.md)
- [이전 README 기록](docs/readme-archive.md)
- [공통 개발 규칙](https://github.com/byh-playground/bloom-reference)


### 멀티 원정

공개 게임의 멀티 원정은 [핀모리 릴레이](https://pinmori-relay.byh-playground.workers.dev/health)에 연결합니다. [GitHub Actions](.github/workflows/pages.yml)에서 조직 공용 인증으로 Worker를 배포 또는 재사용하고 실제 입장과 퇴장을 검증한 뒤 Pages를 게시합니다.

로컬 검증은 Node.js 26에서 다음 명령을 사용합니다.

```sh
npm ci
npm run prepare:relay
npm run smoke:multiplayer
npm run smoke:multiplayer:network
PINMORI_GAMEKIT_DIR=.qa-gamekit npm run server:multiplayer
```

http://127.0.0.1:8787/ 을 여러 브라우저 창에서 열어 멀티 원정을 선택합니다. 로컬은 같은 출처의 `/multiplayer`로 연결되며 `?relay=`로 검증 서버를 지정할 수 있습니다. [Cloudflare 배포 및 검증 방법](docs/multiplayer-deployment.md)

멀티 원정 테스트에 실제 클라이언트 AI를 투입하는 방법은 [로컬 AI 운영 도구](docs/multiplayer-deployment.md#이동-ai를-필요할-때-동원하기)를 참고하세요.
