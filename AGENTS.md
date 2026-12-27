# 핀모리 개발 진입 문서

작업 전에 [BLOOM 공통 개발 규칙](https://github.com/byh-playground/bloom-reference/blob/main/AGENTS.md)을 전체 읽고, [GameKit 모듈 색인](https://github.com/byh-playground/bloom-gamekit#하려는-일--모듈)을 확인한다. 이 문서는 핀모리 고유 사항만 기록한다.

- 제품 표시 이름은 **핀모리 / Pinmori**, 현재 제품 버전은 `0.74.15`이다. [CONTRACT.md](CONTRACT.md)와 [PRD.md](PRD.md)를 구현 계약으로 삼는다.
- 권위 상태와 게임 규칙은 `src/sim.js`, 콘텐츠 수치 및 병종 기준/역할 배율(`UNIT_BASE`/`UNIT_STATS`)은 `src/content.js`, 마을 외곽 계산은 `src/village-footprint.js`가 각각 소유한다. AI-008에 따라 확정된 수치와 내부 물리 정밀도를 보존하고, 사용자 표시 반올림을 시뮬레이션에 적용하지 않는다. 입력과 렌더는 판정을 중복하지 않는다.
- 실행 원본은 루트 `index.html`, `src/`, `assets/`다. GitHub Pages의 게시 소스는 GitHub Actions다. [Pages 워크플로](.github/workflows/pages.yml)가 PM-016에 따라 `npm run build:pages`에서 GameKit 브라우저 빌드 및 PWA 검사를 마친 dist만 게시한다. 공유 원정의 전용 Worker 런타임과 매칭된 GameKit 어댑터만 npm run expedition:build로 불변 자산을 생성해 함께 커밋한다. [PWA.md](PWA.md)의 `npm run pwa:build` 및 `npm run pwa:check`는 PWA 메타·아이콘·worker만 생성·대조한다.
- 외부 GameKit은 루트 `index.html` import map의 **버전 태그 고정**(`@0.80.1`, PM-015)을 사용한다. 커밋 해시·브랜치 주소로 바꾸지 않는다. SDK 검증값의 원본은 [src/gamekit-release.js](src/gamekit-release.js)다.
- 공유 원정 판정과 입력 변환은 GameKit 결정론 연산을 사용한다. 공통 재생 계약과 [원정 기록 절차](docs/expedition-simulation-host.md#월드-리플레이)에 따라 `npm run smoke:replay`와 Pages 재생 패키지 보존을 검증한다.
- 브라우저 사용 환경은 WebGL2와 인터넷 연결을 전제한다. 게임 로직과 화면 검증을 구분하며, 실제 기기를 확인하지 못한 성능은 검증 완료라고 쓰지 않는다.
- 원정 자동 저장을 추가하지 않는다. 싱글에서 달성한 도전 과제 ID만 현재 브라우저의 독립된 `challenge-profile` 키에 합집합으로 기록한다. 공유 원정은 매번 기본 개방 상태로 시작한다. 기존 저장 스키마·DB·내보내기 식별자·진단 이름은 호환 근거 없이 바꾸지 않는다.
- 현재 승인된 마을·기판 참고 이미지 3개는 `assets/`에 보존한다.
- 일반 적 병사는 아군과 같은 병종·수치·그림을 쓰고 적 색상을 사용한다(적 자폭병의 경고 램프만 노랑). 원정 거대 보스의 모델 번호와 전용 패턴은 src/giants.js에서 관리한다. tools/giants의 모델을 바꾸면 npm run art:giants로 assets/giants-*.png 네 장을 다시 생성한다. 보스는 일반 유닛과 같은 UnitLighting으로 조명 처리하고 npm run smoke:giant-lighting으로 광원 반응과 묶음 렌더링을 확인한다. campaign-encounters.js는 보스에게 전용 공격 하나만 배정한다. 패턴을 추가할 때 병종의 공격·방어·특수 공격을 수정하지 않는다. 모든 아군·AI·필드 개체는 `unit-growth.js`의 UNIT_LEVEL 및 단일 unit.level을 사용한다(레벨당 성능 ×2, 크기 +25%p·상한2.25). 플레이어는 src/rect-build.js의 직사각형 크기로 후보를 정하고 buildRect로 한 번에 확정한다. 선택한 탭에 맞는 후보만 표시한다. 기계 한 단위는 일반 2×2이며 전면·후면·외곽에 하나씩만 장착한다. 일반 IC도 같은 사각형과 비용을 쓴다. 도전 과제 26종은 `src/challenges.js`에 정의한다. 해금은 기술 사용 권한만 부여하며 첫 건설부터 부품을 지불한다. 코어가 일꾼을 맡는다. 설치 영역은 시작점과 끝점으로 정하고 `getRectPreview`로 검증한다. 정원은 SQUAD_BUILDINGS를 따르며 점유 칸 수는 유닛 능력치를 높이지 않는다. 유닛의 buildingId로 소속을 확인하며 시설 위치가 집결 방향을 결정한다. 마을 없는 야생 순찰대는 두지 않는다. 거대 보스는 기판마다 네 서식지에 종을 고정해 단독 배치하고, 죽으면 같은 서식지에 같은 종이 다시 나타난다. 보스 유닛은 명시적 giant 종 ID와 종별 체력·속도·반경·전리품·질량을 저장하며 병종 배율로 정체성을 정하지 않는다. 적 IC는 플레이어와 같은 확장, 체력·전류·병력 규칙을 사용한다. 싱글 원정 schema30, 공유 원정 38을 사용한다. 이전 원정은 변환하지 않고 삭제 여부를 물어본다. 확인 시 설정을 유지하고 원정만 삭제한다.
- 전투 화면은 지형을 가리지 않는 것을 우선한다. 상자·테두리 대신 작은 알약과 버튼을 쓰되, 판단에 필요한 정보(자원·목표·코어 체력·부품 수치)는 숨기지 않는다. 배속·정지처럼 급히 누르는 것은 엄지가 닿는 아래쪽에 두고 누르는 영역은 44px 이상으로 한다.
- 건설 패널은 휴대폰 세로에서 아래 절반만 쓰고 병종·건물·기계 토글과 조합표는 스크롤 없이 담는다. 토글을 누르면 그에 맞는 조합표만 보이고, 배치 중에도 표와 토글을 유지한다. 병사와 시설은 글 설명 전에 게임 속 그림과 효과 기호로 알아볼 수 있어야 한다.
- 첫 원정 안내는 `src/guide.js`의 단계 선언이 원본이다. 직사각형 드래그와 새 부대 선택, 마을 점프, 약한 첫 적 마을 공략, 부품 회수와 레이더 완공, 전력에 맞는 적 한 곳과 교전 순으로 현재 상태에서 판단한다. 거점과 포털은 지도에서 자유롭게 선택한다. 안내는 입력을 막지 않고 건너뛸 수 있으며 저장 형식을 바꾸지 않는다.
- 병종 10종 그림의 원본은 `assets/units/<병종>/<파츠>.png`, 배치와 동작은 `src/unit-rig.js`다. `art.js`가 시작할 때 동작 장면을 아틀라스에 굽는다. 병사는 사이드 뷰 원본을 사용한다. unit-materials.js에서 파츠별 재질을 만들고 unit-lighting.js에서 양 방향의 자세별 PBR 결과를 공유한다. 기판은 board-materials.js와 board-lighting.js가 담당한다. 쿼터뷰로 그리지 않고 병사에만 외곽선을 두르지 않는다. 파츠 원본은 이미지 생성 도구가 만든 파츠 시트라 SVG 대신 투명 PNG를 쓴다.
- 작업 브랜치 → PR → 검증 → `main` 머지 순서를 적용한다. CI에서 정적 검사와 실시간·예측 시뮬레이션 정합성 검사를 실행한다. Pages 워크플로 변경 PR에서는 게시 파일을 패키징하고, 실제 게시는 main에서만 수행한다. 릴리즈 태그는 공통 규칙의 불변 태그 정책을 따른다.
- 전장 렌더링·시뮬레이션·카메라 변경은 같은 환경에서 기준본과 변경본의 성능 메트릭을 측정해 보고한다. 싱글 원정은 [원정 성능 측정](docs/campaign-metrics.md)의 `npm run metrics:campaign`을 사용하고, 변경한 장면이 빠졌다면 해당 장면도 비교한다. 시간 측정은 정합성 CI와 분리한다.
- 공개 반영 전에 `npm run smoke:startup`으로 일반 타이틀 시연이 첫 공격을 지난 뒤 새 원정이 계속 실행되는지 Chromium에서 확인한다.

- 지도용 단기 모의전과 근접 교전 AI는 `src/battle-forecast.js`에서 관측값만 받아 `createBattleWorld`와 `stepGame`을 사용한다. 지도 Worker의 응답은 화면용이다. AI 판단은 `src/tactical-forecast.js`의 고정 틱 예산만 사용한다. Worker 로딩은 `npm run smoke:battle-worker`로 확인한다.
- 실시간 실행과 예측은 `src/sim.js`의 `stepGame`과 같은 순서의 `boardSystems`를 공유한다. 예측 전용 전투 수치나 병종 분기를 만들지 않는다. 출력 처리는 `src/simulation-output.js`, 독립 실행의 입력과 종료 조건은 `src/forecast.js`를 사용한다. 별도 런타임 상태가 다음 판정이나 입력에 영향을 주면 `forkGame` 복제와 `npm run test:simulation`에서 함께 검증한다.
- 캠페인·공유 원정·체험·모의전의 모드별 차이는 `src/mode-rules.js`의 규칙 객체(`rulesOf(state)`)가 소유한다. 공통 규칙은 `BASE_RULES` 한 곳에 두고 모드는 다른 항목만 얹는다. `sim.js`와 다른 모듈은 모드 이름을 비교하지 않고 규칙 값을 읽는다. 새 모드 차이는 규칙 항목을 추가해 표현한다.

- 생태 생성은 `src/world-ecology.js`, 활성·휴면 처리는 `src/board-runtime.js`가 소유한다. 싱글과 공유 원정의 전투·성장·이동 판정은 `src/sim.js`에서 공유한다.

- 마을과 광맥의 지역 가치는 `src/world-ecology.js`의 위치 기준으로 결정한다. 싱글 일반 마을과 지도 추천은 `src/expedition-value.js`의 공통 비용 계산을 사용한다. 공격 대상을 평가할 때 플레이어 여부를 점수에 넣지 않는다.
- 싱글 일반 IC의 이름·문양은 `src/village-identity.js`, 관측과 기판별 소식은 `src/village-news.js`에서 관리한다. 소속 슬롯을 재사용해도 세대별 전적은 이어지지 않는다. 전적과 소식은 표시용이며 AI와 보상에 반영하지 않는다. 레이더는 마지막 유료 탐지의 전적을 복사하고, 탐지에서 사라진 것만으로 멸망을 알리지 않는다.
- 일반 IC는 기판의 생성 슬롯마다 독립 소속이다. `src/content.js`의 villageFaction·factionsHostile을 사용하고 공간 질의용 두 그룹을 소속 판정에 사용하지 않는다. 싱글의 먼 마을은 시야와 독립된 경제 주기로 움직이며 `src/remote-encounter.js`에서 정밀 교전할 쌍을 순환한다. 원격 교전으로 플레이어의 시야나 안개를 열지 않는다.
- 초기 생성과 실시간 건설은 `src/settlement-layout.js`의 사각형 선택을 공유한다. 기계 밸런스 변경 시 npm run train:equipment로 실제 엔진의 장비별 모의전 결과를 갱신하고 차이를 검토한다. `src/village-ai.js`와 `src/village-tactics.js`에서 주변 관측과 경제·전술 결정을 묶는다. 원정 IC의 성향과 전력 한도는 생성 시 고정하며 획득한 부품만 지출한다.
- 제품 UI 버전과 네트워크 호환성 버전은 구분한다. 게임 규칙·명령/스냅샷/네트워크 호환이 깨지면 `src/multiplayer-protocol.js`의 공유 원정 프로토콜을 갱신한다. 연결 상태는 GameKit의 실제 이벤트를 표시하며 실패 원인을 기록한다.

- 캠페인은 처음부터 연결된 6개 40,000×40,000 기판의 자유 탐험과 실제 필드 전투를 사용한다. 기초 원정은 선택형 안내다. 스폰/생성은 CONTRACT.md 0.10.0, 플레이어 인접 활성화 및 수면은 0.11.0, 활성 청크와 일치하는 원정 시야는 0.11.1 계약을 따른다. 방문했던 다른 기판은 틱을 실행하지 않는다. 별도 등급 선택·외곽 도전 생성 시스템을 재도입하지 않는다. 포털 연결 및 설정은 src/content.js, 이동 판정과 지역 개방은 src/sim.js를 단일 기준으로 유지한다. 같은 포털 재선택은 진행 경로를 초기화하지 않으며, 실제 지형과 접촉을 유지하면서 막힌 접근/도착을 재검토한다. 렌더러와 UI는 해당 상태를 표시한다.

- 원정 지도/포털 UX 및 표현 전용 반도체 장식은 CONTRACT.md 0.12.0과 0.16.1을 따른다. 장식의 배치는 `src/world-scenery.js`, 장식의 입체 투영은 `src/art.js`가 관리한다.

- `src/combat-power.js`는 표시용 전투력과 위험도, `src/settlement-profile.js`는 모든 모드의 IC 특화와 목표 전력, 부품 보상을 관리한다. 설계와 증설은 `src/settlement-layout.js`에서 공통 건설 미리보기로 병영·소켓 한 칸의 결과를 계산하고 가중 추첨한다. 성향에 따라 시설을 강제로 지급하지 않는다. 표시 전투력을 거대 보스 성장 점수로 사용하지 않는다. 필드 IC 코어 보상은 완성 배치의 완편 전력과 투자액에 연동한다. 지도에는 탐지 당시 배치만 사용한다. 원정의 최근 교전 통계는 src/encounters.js에서 세션 동안만 보관한다.
- 싱글 원정의 지도·목표·이동 목록은 `src/exploration.js`의 현재 시야와 완공된 레이더의 탐지 결과를 사용하되, 거대 보스 서식지와 기판 관문 마을은 랜드마크로 상시 표시한다. 미니맵은 `src/minimap-projection.js`에서 렌더러의 실제 BoardProjection 및 CameraViewport를 재사용한다. CONTRACT.md 0.12.1 참조.

- 모바일 그래픽 복구는 GameKit WebGLDevice의 `retainImagePixels` 및 기존 context loss/restored 경로를 사용한다. 별도 게임 내 텍스처 재생성이나 권위 상태 초기화를 하지 않는다. 현재 복구 상태는 끊김 진단에서 확인한다.

- 첫 원정 FTUE 및 시작 필드 분포는 CONTRACT.md 0.13.0을 따른다. 0.53.0부터 새 싱글 원정에 생성 버전 11과 고밀도 마을 격자를 쓴다. 이전 캠페인 저장은 비호환으로 안내하며 자동 삭제·변환하지 않는다.

- 마을 회전과 회전기 공통 궤도는 `village-footprint.js`의 로컬↔월드 변환과 OBB 권위 판정을 공유한다. 판의 로컬 +X는 정면이다. 시설 면 투영을 기존 아틀라스/스트림에 제출하며 회전 때문에 개별 드로우콜을 만들지 않는다. 검수: [마을 회전](docs/village-rotation-0.14.0.md).

## 거대 보스 동작

- GameKit 0.80.1의 procedural-motion과 kinematics를 사용한다. 마디 배치는 src/body-layout.js에서 정의하고, 위치·속도·접촉은 src/articulated-body.js와 공통 물리 틱에서 관리한다. 발의 역기구학과 접지 그림자만 표시 좌표를 사용한다. 부품 슬롯은 src/giant-parts.js를 기준으로 하고 변경 후 npm run art:giants와 npm run test:motion을 실행한다.

## 접촉과 피해

- 기계·궤도 회전기·돌파병 돌진·마을 간 충돌은 `impulseDamage`를 공유한다. 회전 무기와 충각은 접촉 중 같은 표적에 반복 피해를 주지 않는다. 새 규칙은 `scripts/physical-contact-smoke.mjs`에서 고속으로 검증한다.

## 반복 검증

- 경제·건설·전투·해금은 먼저 렌더링 없이 고정 틱으로 재현한다. 처음에는 `npm run prepare:relay`로 GameKit을 준비한다. `npm run test:fast`는 기본 시드에서 첫 점프로 약한 적 마을에 접근하고 두 번째 점프로 격파한 뒤 착지 광맥으로 돌아와 모은 부품으로 충각을 완공하는 순간 종료한다. `-- --seed 271828 --seconds 180`으로 시드와 게임 시간 상한을 지정한다. 시드에 따라 같은 조작으로 달성하지 못할 수 있고 상한 내 미완공은 실패로 보고한다.
- `npm run test:fast -- --verify`는 기록한 입력을 일반 `stepGame`으로 다시 실행해 해금·완공 틱과 최종 저장 상태를 비교한다. 전체 검증은 `npm run test:simulation`에 포함된다. 배속은 환경에 따라 달라지며 통과 조건으로 쓰지 않는다.
- 새로운 시나리오는 `ForecastBranch`의 `commands`와 `until`에 입력과 종료 조건을 정의한다. 틱을 건너뛰거나 판정 시간을 늘리지 않는다. 직접 플레이는 조작감과 가독성처럼 시뮬레이션으로 판단할 수 없는 항목에 집중한다. 렌더링 성능과 네트워크 지연은 실제 시간으로 측정한다.
