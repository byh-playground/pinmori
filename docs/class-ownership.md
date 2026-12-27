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
