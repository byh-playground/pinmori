# 핀모리 (Pinmori)

반도체 기판 위를 걷는 집적회로 마을을 키우는 2.5D 전략 게임입니다. 부품을 수집하고 시설을 건설하며, 병력을 생산·합성해 새로운 기판과 거대 적에 도전합니다.

**[바로 플레이](https://byh-playground.github.io/pinmori/)** · [BLOOM PLAYGROUND](https://byh-playground.github.io/bloom-world/playground/)

## 플레이 화면

![핀모리 실제 플레이](docs/media/gameplay.gif)

## 주요 특징

- 이동식 IC 마을의 격자를 확장하고 시설을 건설·강화합니다.
- 기본 병력을 생산하고 합성해 다양한 특수 병종을 편성합니다.
- 원정에서 연결된 기판을 탐험하고 거점을 공략합니다.
- AI 대전과 친구와의 1대1 대전을 즐길 수 있습니다.

## 플레이 방법

전장 바닥을 눌러 진격하고 적을 눌러 집중 공격합니다. 성장 메뉴에서 유닛·시설·연구를 관리하며, 탐험 지도에서 거점과 포털을 찾습니다. 원정 기록은 설정에서 직접 저장합니다.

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


### 멀티 원정 (개발 브랜치 / 로컬 검증)

GameKit dist `e0cd67f713c6d481c250cd62bf6f77fbac7b04fb` 체크아웃을 `.qa-gamekit`에 준비한 뒤:

```sh
npm ci
PINMORI_GAMEKIT_DIR=.qa-gamekit npm run server:multiplayer
```

http://127.0.0.1:8787/ 을 여러 브라우저 창에서 열어 멀티플레이를 선택한다. 서버 주소 기본값은 로컬에서 동일 출처의 `/multiplayer`다. 공개 GitHub Pages에는 아직 운영 WSS endpoint가 없으며 `?relay=wss://...` 또는 서버 주소 입력으로 연결한다. 1개 공유 그룹 최대 8인 검증판이다. 공간 기준 영역 병합/분할은 아직 미구현이다. `npm run smoke:multiplayer`, `npm run smoke:multiplayer:network`로 검증한다.


멀티 영역 소유권/배포 인계: [개발 및 Cloudflare 배포 계약](docs/multiplayer-deployment.md).

멀티 원정 테스트에 실제 클라이언트 AI를 투입하는 방법은 [로컬 AI 운영 도구](docs/multiplayer-deployment.md#이동-ai를-필요할-때-동원하기)를 참고하세요.
