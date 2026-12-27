# 핀모리 객체 소유권 검수 지도

검토 기준: [BLOOM Reference DEV-003](https://byh-playground.github.io/bloom-reference/rules/development.html#composition). 이 문서는 원 규칙을 재정의하지 않는다. 함수 개수가 아니라 **누가 데이터를 소유하고 수정하며, 실행 전·후 같은 결과가 관찰되는가**를 확인한다.

| 흐름 | 상태를 변경하는 주체 | 읽기/경계 · 검증 |
|---|---|---|
| 플레이어 명령 → 게임 | VillageOrderBook → VillageOrders. 공방은 VillageWorkshop, 도약/착지는 VillageFlight | 입력 DTO, 싱글/멀티 동일 stepGame, 연계·자원 차감·복구 시드 비교 |
| 자원 회수 | SalvageFleet의 마을별 VillageSalvage가 SalvageRoster를 소유. 1인 작업/공동 작업 취소, 광산 → 화물 → 지갑 전환 및 마그넷 충전을 담당 | 새 필드를 저장하지 않는다. 사망·철거·포털 전환에서 운반 중의 화물을 동일하게 처리 |
| 전장 접촉·후처리 | RamContactFrame, CombatVitals, BoardAftermath, BoardShots | 틱 당시 충돌 후보와 우선순위, 비행·착탄·피해 순서 유지. 스냅샷에 콜백/인스턴스 저장 금지 |
| 장비·부대·AI | VillageSquads, VillageArsenal, VillageOrbitBattery, VillageMind, TacticalStudies, ForecastBattle | DeckObservation은 관측한 배치만 복사. ForecastBattle은 실전과 같은 stepGame을 실행하는 독립 전장 |
| 포털·영역·관측 | RegionAuthority, BoardEncounterLeases, ExplorationContacts, WorldEcology, BoardPopulation | 임대와 진입 권한은 시뮬 소유. 화면·레이더는 가시성으로 제한된 관측만 소비. 분할·리더 이관·복원 회귀 |
| 온라인 | 릴레이 방/좌석/확정 입력과 클라이언트/Worker는 서로 다른 객체 수명 | 공개 자동 매치·8 클라이언트 CI, 기존 프로토콜 38. 로컬 진입 화면만 뜬 것으로 온라인 검증을 대체하지 않음 |
| 게임 화면 | FacilityPlanningSession, MinimapView/RadarPanel, ExpeditionGuide/FieldObjectives, CombatHud, WorldLabelView/HudPulseView, PlayerSettings | 화면별 상태 수명. 미니맵 점→입력 해석, 배치 멀티터치, HUD 노드 재사용, 모션 감소와 저장 호환 |
| 배경·거인·시설 | GameRenderer, TerrainPresentation/SurfaceDetails/BoardMaterials, ArtworkAtlas/FacilityPainter, GiantMotion | 정적 지형 형상·투영·외형 계산은 도메인 정적 메서드. 6보드 형상 골든 + 16종 × 120프레임 수치/드로우 회귀 |

### 클래스화하지 않는 경계

- 현행 저장 및 리플레이 스키마의 월드·개체·좌표·명령은 직렬화 DTO다. 로더에서 클래스 프로토타입을 저장하지 않는다. 새 복제본을 받으면 그 복제본 단위로 Working owner가 다시 생성된다.
- 물리 광역 질의, PBR/인스턴스 렌더 제출, 빠른 위치 변환의 typed buffer와 재사용 output은 루프 성능 경계다. 레지스트리/프레임 객체가 수명을 보장한다. 별도 개체를 위치마다 생성하지 않는다.
- GameKit/브라우저 진입, DOM 이벤트 콜백, Worker 메시지·릴레이 핸들러, 저장·플랫폼 ABI는 기존 호출 계약을 유지한다. 어댑터에 도메인 상태를 키우지 않는다. 모음 계산을 임의의 전역 Utils에 옮기지 않는다.
- src/community의 세 파일은 원본 고정 Community SDK다. 게임에서 임의 편집하지 않고 npm run expedition:check의 원본 대조를 통과시킨다. 과거 버전 replay/player-*.js도 원본 내용으로만 재생한다.

### 추가 확인한 상태 전환

- `UnitSpecialAttack`은 개체별 예고·발동·회복과 포털 도착 초기화를 소유한다. `BossActionCycle`의 보스 판정은 공유하지 않는다. `PortalMovement`는 경로, 보류·중단·복원을, 각 기판 인구는 출발·도착 명단을 관리한다.
- 싱글 원정과 멀티 규칙은 같은 원정 행동에 필요한 차이만 상속한다. 예측 전투의 승패나 모드별 전리품 차이는 별도 정책에 남겼다. 체크포인트 프레이밍과 리플레이 입력 투영은 서로 다른 순수 변환이다.
- `ScreenSession`은 화면·일시정지·결과 표시, 접속 세션은 대기/취소/합류/종료의 수명을 가진다. 게임의 기존 내비게이션·접속 모듈과 입력 경로를 그대로 쓴다.

### 검수 범위

시뮬레이션 단위 및 씨드별 전체 저장·복원 비교, 멀티 기판과 포털 이동, 장비 히트·점프, 지형 및 조명 재질, 설치·재생·브라우저의 실제 조작을 별도로 확인한다. 문법상 모든 함수가 없어졌다는 뜻은 아니다. 조립 진입부와 물리 접촉 루프, Worker 메시지 어댑터 및 ECS 데이터의 판정은 객체 수를 늘리기보다 소유자·검증 경계를 기준으로 판단한다. 거대한 시뮬레이션 조립부나 렌더러가 이 검수로 모두 분해됐다는 뜻도 아니다.

### 0.74.22: 권위와 표현의 재검수

- 같은 게임 상태에는 하나의 원정 턴 소유자만 연결한다. 확인된 지역이 없으면 입력을 원래 epoch/순서에 보류하고 틱만 진행한다. 병사의 타깃·재사용 대기·수복/사격과 마을의 주행·동력 지출·경로 막힘 복구를 해당 개체가 처리한다. 시뮬레이션 객체가 DTO를 공유하며 저장·프로토콜에는 필드를 추가하지 않는다.
- 마을이동 배치 계산은 기존 GameKit solver의 고정소수점 배열과 동시 충돌 순서를 유지한다. 배열 행마다 클래스 객체를 만들지 않는다. 포털 전환·입력 보류/복구 및 동일 틱 타격 순서를 각각 검사한다.
- 안내 세션은 입장·스냅샷 전승·진행 저장·정찰 복귀를 분리한다. 시설 도감은 탭/언어/그림 Promise를, 미니맵은 표식 배치를 소유한다. 월드 입력은 실제 좌표를 사용하며 표시 위치 이동은 명령 좌표를 바꾸지 않는다.
- 설치 프롬프트/대기/페이지 종료는 PWA 생애주기 객체가, 채널과 명령의 유효성은 프로토콜 클래스의 static 메서드가 처리한다. GameKit의 설치와 멀티 통신 자체를 재구현하지 않는다.
- 투영·유닛 표시·효과 순서·쇼케이스 배경·시설 기하·색상은 각각 명명된 렌더 영역이며, 캔버스 작업은 렌더러 메서드다. 고정 도형 DTO/키 프레임, GameKit 어댑터와 등록 콜백, 핫패스 배열 쓰기는 곧바로 객체 설계 위반이 아니다.
- 검수 증거: 3개 시드·18개 보드·30개 진행 스냅샷과 포털 반복/취소, 16개 종/120프레임, 실제 렌더 명령 7,981건을 이전 버전과 대조한다. 이 동등성은 모든 화면·성능이나 실제 모바일 하드웨어를 증명하지 않는다.
- 잔여 구조 부채는 함수 개수가 아니라 책임을 기준으로 관리한다. main의 지도·시설·전투 HUD 조립/이벤트 바인딩과 sim의 대형 물리 접촉/이동 루프, 렌더러의 기존 긴 메서드들은 여전히 크기·복잡도 검수 대상이다. 본 변경은 엔진 전체의 기존 린트 경고 제거를 뜻하지 않는다.
