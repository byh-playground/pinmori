# 핀모리 멀티 입력 중계 배포 인계

**현재 개발 PR #82 검수 중. 아직 배포 전용 인계 상태가 아니다.** 실제 지역 전환과 브라우저 검증 결과를 확인하고 이 문서의 게이트를 통과한 다음 dot이 배포한다.

## 런타임

- GitHub Pages 게임 원본은 현재처럼 정적 배포한다. 별도의 게임 서버 렌더/물리/AI 계산 및 DB는 없다.
- `server/region-relay-core.mjs`는 Node 검수와 Cloudflare의 동일 입력/영역 조정기를 소유한다. `server/cloudflare/worker.mjs`는 표준 WebSocket API와 단일 Durable Object의 타이머만 연결한다.
- 100ms 입력 확정, 영역 소유권/참가자/위치 메타데이터, 전환 경계의 압축 스냅샷 전달만 수행한다. 플레이어가 없으면 interval을 제거한다.
- 활성 연결 동안 타이머를 사용하므로 Hibernation을 기대하지 않는다. Worker/DO 재시작 또는 모든 상태 보유자의 이탈 시 그 비어 있는 영역의 진행이 보존되지 않는다. 영속 상태 보존을 위한 별도 저장소는 이번 범위가 아니다.
- 32MiB WebSocket 상한 안에서 gzip 체크포인트를 중계한다. 평상시 월드 스냅샷은 전송하지 않는다.
- Cloudflare 공식 문서: https://developers.cloudflare.com/durable-objects/best-practices/websockets/ , https://developers.cloudflare.com/workers/runtime-apis/websockets/

## 배포 명령 (dot이 실행, 현재는 미실행)

```sh
git clone --no-checkout https://github.com/byh-playground/bloom-gamekit.git .qa-gamekit
git -C .qa-gamekit fetch --depth=1 origin b198fcc5fa0af5f0f6ca89a89b90fedd3b301f0f
git -C .qa-gamekit checkout --detach b198fcc5fa0af5f0f6ca89a89b90fedd3b301f0f
test "$(git -C .qa-gamekit rev-parse HEAD)" = b198fcc5fa0af5f0f6ca89a89b90fedd3b301f0f
npx --yes wrangler@4.171.0 deploy --dry-run
# 최종 검수 통과 뒤, 사용자의 Cloudflare 계정에서만:
npx --yes wrangler@4.171.0 deploy
```

SDK는 고정 배포 커밋에서 읽고 임의 최신 버전을 설치하지 않는다. 실제로 받은 HTTPS Worker URL의 `/health` 및 WSS `/multiplayer`를 검증한다. 배포 결과 URL을 `index.html`의 `<meta name="pinmori-multiplayer-endpoint" content="wss://실제-주소/multiplayer">`로 설정한다. 확인 전 주소를 추측해서 등록하지 않는다. 공개 페이지에서 멀티 버튼 한 번으로 입장·다인 연결·지역 분리/병합·퇴장·싱글 복귀를 확인한다.

## 인계 완료 조건

- 고정 시드 단일/다중 지역 테스트, 실제 WebSocket 분리/병합, 실제 브라우저 시나리오, Worker dry-run/로컬 runtime 검증이 통과해야 한다.
- 서버 전체 배포는 사용자 요청대로 dot이 담당한다. 검수 실패가 있는 상태에서 배포를 지시하지 않는다.
