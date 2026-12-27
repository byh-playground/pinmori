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

### 남은 검토 경계

단위가 큰 src/sim.js의 개체별 특수 공격/진로와 main.js의 화면 전환·진행중인 네트워크 세션/모달은 저장 호환·실제 상호작용을 함께 확인하면서 나눠야 한다. 개별 함수가 남아 있다는 사실도, 새 클래스의 존재도 전체 준수를 증명하지 않는다. 소유권 바깥의 지속 상태 쓰기가 확인되면 해당 상태의 복제·복원, 데스크톱·터치, 멀티 기준 원본/후보를 대조하고 이전 실행물은 그대로 보관한다.
