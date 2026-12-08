# 핀모리 멀티 입력 중계 배포 인계

운영 게임은 GitHub Pages 정적 원본과 Cloudflare Worker `pinmori-relay`를 사용한다. 아래 절차는 같은 Worker 및 고정 SDK를 갱신하고 검증하는 방법이다.

## 런타임

- GitHub Pages 게임 원본은 현재처럼 정적 배포한다. 별도의 게임 서버 렌더/물리/AI 계산 및 DB는 없다.
- `server/region-relay-core.mjs`는 Node 검수와 Cloudflare의 동일 입력/영역 조정기를 소유한다. `server/cloudflare/worker.mjs`는 표준 WebSocket API와 단일 Durable Object의 타이머만 연결한다.
- 100ms 입력 확정, 영역 소유권/참가자/위치 메타데이터, 전환 경계의 압축 스냅샷 전달만 수행한다. 플레이어가 없으면 interval을 제거한다.
- 평상시 입력은 수신 후 아직 확정하지 않은 첫 틱에 배치한다(추가 대기 0틱). 영역 전환은 체크포인트 경계를 합의할 수 있도록 기존처럼 다음 확정 틱 기준 3틱 앞에 예약한다. 틱 간격과 네트워크·화면 반영 시간은 별도다.
- 활성 연결 동안 타이머를 사용하므로 Hibernation을 기대하지 않는다. Worker/DO 재시작 또는 모든 상태 보유자의 이탈 시 그 비어 있는 영역의 진행이 보존되지 않는다. 영속 상태 보존을 위한 별도 저장소는 이번 범위가 아니다.
- 32MiB WebSocket 상한 안에서 gzip 체크포인트를 중계한다. 평상시 월드 스냅샷은 전송하지 않는다.
- Cloudflare 공식 문서: https://developers.cloudflare.com/durable-objects/best-practices/websockets/ , https://developers.cloudflare.com/workers/runtime-apis/websockets/

## 같은 마을 재연결 (0.32.3)

- 같은 브라우저 탭에서 일시 단절이나 입력 버퍼 초과가 발생하면 1회 자동 복구한다. 백그라운드 탭은 화면으로 돌아왔을 때만 재시도한다. 두 번째 실패는 로비로 돌아가고 자동 재시도를 반복하지 않는다.
- 다른 접속자가 같은 영역을 계속 시뮬레이션하는 동안, 끊어진 플레이어의 마을은 최대 30초 동안 기존 월드에 남는다. 복구 전환에서 기존 마을 ID와 상태를 유지한 체크포인트를 받는다. 새 연결 시도는 최대 12초이며, 실제 참가자는 공통 체크포인트 경계에 잠깐 멈춘다. 오프라인 마을은 일반 전환 준비 신호를 막지 않는다.
- 의도적으로 나가거나, 탭을 닫거나 새로고침했거나, 모든 상태 보유자가 나가거나, Worker가 재시작하면 복구할 영속 상태는 없다. 멀티 마을에 새 저장 구조를 추가하지 않았다.

## 운영 호환성 및 무중단 퇴장 (0.35.0)

- Pages와 Worker를 같은 릴리즈인 `pinmori-expedition-5`로 함께 반영한다. 기존 탭은 새로고침이 필요하다. 고정 GameKit 배포 SHA는 변경하지 않는다.
- 일반 퇴장이 반영되면 `/health`의 `liveLeaves`가 증가한다. 일반 퇴장만으로는 `transitions` 또는 `checkpointTransfers`가 증가하지 않는다. 병합·분리, 복구 또는 입력 주소 정리 등 별개 전환과 구분한다.
- 검증은 남은 플레이어가 계속 입력을 보내는 동안 한 플레이어가 나가는 시나리오로 한다. 퇴장 시 다른 복제본의 준비를 기다리지 않고 틱과 입력이 진행되며, 뒤늦게 따라잡은 복제본은 같은 확정 틱에서 같은 결과여야 한다. 화면 정지 시간은 이 검증과 별개다.

## 관전 연결과 무중단 합류 (0.34.0)

- 이 버전에서 관전 입장을 도입했다. 현재 배포 호환성은 위 0.35.0 절을 따른다.
- 입장 단계는 서버 연결 → 입장 대기 → 관전 연결/따라잡기 → 미래 틱에 마을 생성 → 조작 가능. 대기 중에는 슬롯을 예약하되 진행 중인 영역의 준비·입력 확인 조건에는 넣지 않는다.
- Worker는 핀된 GameKit의 영역별 짧은 확정 배치 저널만 유지한다. 스냅샷은 기존 브라우저가 만들어 중계하며 Worker가 월드를 시뮬레이션하지 않는다. 상태 이력 전체나 입력 원문은 로그에 남기지 않는다.
- **설정 → 끊김 진단 → 진단 내용 복사 → multiplayerNetwork.join**: 스냅샷 수신·복원, 따라잡기·활성화 틱, 조작 가능 시점. 제공 클라이언트에는 스냅샷 직렬화/인코딩 시간이 별도로 남는다. Worker health의 liveJoins와 observerRestarts도 확인할 수 있다.
- 별개로 실제 기기에서 기존 유저의 프레임 멈춤 및 입력→화면 지연을 보며, 지역 병합·분리·복구 자체로 인한 전환은 입장 대기와 구분한다.

## 이전 릴리즈 호환성 (0.33.0)

마을 이동 시뮬레이션 변경으로 클라이언트와 Worker는 모두 `pinmori-expedition-3`이어야 한다. 배포 전 `/health`에서 접속자가 없는지 확인하고, Pages의 새 소스와 Worker의 새 프로토콜이 모두 반영된 후 입장을 검증한다. 구 탭은 새로고침이 필요하다.

## 멀티 입력 진단 (0.32.4)

- 브라우저 **설정 → 끊김 진단 → 진단 내용 복사**의 `multiplayerNetwork`에서 최근 48개 입력의 송신 여부, 확정 틱, 클라이언트 수신·적용 지연, 이동 결과를 확인한다. 직전 세션에서 퇴장한 직후에도 해당 리포트를 복사할 수 있다.
- Cloudflare **Workers & Pages → pinmori-relay → Observability → Logs**에서 `event = pinmori-net-window`로 찾는다. `peerId + epoch + sequence`가 양쪽의 연결 키다. 10초 단위로 중계 입력 수신/수락/거절/확정, 전송 시도 결과, 클라이언트가 보고한 수신/적용 틱, 전환 상태를 묶는다. 로그에는 직전 12개 입력 단계의 표본만 남고 합계는 창 전체다.
- `sentBatches`는 서버 WebSocket이 큐에 담았다는 뜻이며 기기 도착 증명은 브라우저 수신 항목이다. 지역 보류 중 확정된 입력은 `deferredTick`으로 따로 표시한다. 입력 적용은 시뮬레이션 틱 기준이고 실제 프레임 표시는 기존 FPS/프레임 지표로 별도 확인한다.
- `rttMs`는 탭이 보이는 동안 5초마다 보낸 WebSocket 메시지가 돌아온 왕복 시간이다. 단방향 지연이나 입력 대기값이 아니며 중계 예약에 쓰지 않는다. 구버전은 제어 메시지 지원을 협상하지 않으므로 기존 게임 흐름 그대로 동작한다.
- 커스텀 로그는 비공개 운영 계정에만 남는다. IP·명령 내용·좌표·복구 키는 기록하지 않으며, 공개 `/health`는 인원/틱 등 기존 집계만 반환한다.

## 배포 명령

```sh
git clone --no-checkout https://github.com/byh-playground/bloom-gamekit.git .qa-gamekit
git -C .qa-gamekit fetch --depth=1 origin 835e51b077b0f6fc44adfb98006296e44a725a98
git -C .qa-gamekit checkout --detach 835e51b077b0f6fc44adfb98006296e44a725a98
test "$(git -C .qa-gamekit rev-parse HEAD)" = 835e51b077b0f6fc44adfb98006296e44a725a98
npx --yes wrangler@4.171.0 deploy --dry-run
# 최종 검수 통과 뒤, 사용자의 Cloudflare 계정에서만:
npx --yes wrangler@4.171.0 deploy
```

SDK는 고정 배포 커밋에서 읽고 임의 최신 버전을 설치하지 않는다. 실제로 받은 HTTPS Worker URL의 `/health` 및 WSS `/multiplayer`를 검증한다. 배포 결과 URL을 `index.html`의 `<meta name="pinmori-multiplayer-endpoint" content="wss://실제-주소/multiplayer">`로 설정한다. 확인 전 주소를 추측해서 등록하지 않는다. 공개 페이지에서 멀티 버튼 한 번으로 입장·다인 연결·지역 분리/병합·퇴장·싱글 복귀를 확인한다.

## 인계 완료 조건

- 고정 시드 단일/다중 지역 테스트, 실제 WebSocket 분리/병합, 실제 브라우저 시나리오, Worker dry-run/로컬 runtime 검증이 통과해야 한다.
- 서버 전체 배포는 사용자 요청대로 dot이 담당한다. 검수 실패가 있는 상태에서 배포를 지시하지 않는다.

## 확인한 로컬 검증 결과

- 검증 커밋 `cfd3454b5b53e9858051eb6684f1c6e91b3b0693`, [Actions 실행](https://github.com/byh-playground/pinmori/actions/runs/47862967108): review 및 worker-runtime 모두 성공.
- 3인 결정론적 복제 및 체크포인트 복원, 개별 패배/재건, 실제 WebSocket 입장·퇴장, 평상시 상태 미전송, 독립 영역 분할/병합과 자원·ID 보존, 버려진 빈 영역 복원, 실제 포털 명령 왕복 통과.
- 공간 전환은 제어된 위치 fixture를 이용한 실제 WebSocket 검증이며, Chromium 검증은 실제 UI 원클릭 입장, 독립 생산, 이탈 및 싱글 복귀를 검증했다. 브라우저로 긴 거리 직접 이동·전투·공간 전환을 연결한 시나리오와 실제 기기 장시간 부하는 아직 미검증이다.
- Wrangler 4.171.0 dry-run 성공: 총 63.49 KiB, gzip 15.89 KiB. 로컬 workerd Durable Object에서 실제 3인 WebSocket 동기화 성공.
- 로컬 네트워크 테스트에서 신규 입장 체크포인트 2회 합계 684,596 B. 공간 분리 때 추가 체크포인트 0회, 재병합 때 2회. 제어/입력 송신 및 WS 오버헤드는 포함하지 않는다.

## 운영 배포 후 공개 반영 게이트

1. 이 PR 브랜치에서 Worker를 배포하고 실제 `/health`, `wss://…/multiplayer`를 점검한다. Cloudflare 요금제/활성 DO 시간 요금과 단일 공개 월드 8인 초기 상한을 확인한다.
2. 배포로 얻은 URL만 `index.html` endpoint 메타 설정에 커밋한다. `PINMORI_RELAY_URL`로 실제 서버에 네트워크 검증을 실행한다.
3. 배포 주소를 연결한 후보 페이지에서 실제 브라우저 원클릭 입장 및 공간 이동·전투·포털·재접근, 이탈/싱글 복귀를 확인한다. 테스트 누락/실패 시 PR은 draft 상태 유지.
4. 공개 게이트 통과 및 최신 main과의 통합을 확인한 후 PR을 머지하고 Pages 배포를 검증한다.

Worker의 일반 틱 처리에는 시뮬레이션이나 게임 상태 저장 DB가 없다. 마지막 상태 보유자가 모두 이탈한 영역은 필요 시 재생성되는 비영속 계약이다.
