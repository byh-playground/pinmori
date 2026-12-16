# 한 월드에서 다른 명령 시험하기

실시간 게임과 예측은 모두 `src/sim.js`의 `stepGame`을 매 틱 한 번씩 호출한다. 실행 속도와 입력만 다르다. 예측은 현재 월드의 복제본에서 주어진 명령을 실행한 결과다. 플레이어의 다음 조작이나 승리 확률을 추정하지 않는다.

## 사용법

게임의 import map이 있는 환경에서 틱 처리가 끝난 로컬 월드를 넘긴다. 같은 출발점에서 서로 다른 선택을 시도할 수 있다.

```js
import { createForecast } from '@game/forecast';

function compareOrders(world, target) {
    const attack = { type: 'attack', x: target.x, y: target.y, targetId: target.id };
    return [attack, { type: 'recall' }].map(order => {
        const run = createForecast(world);
        const ticks = run.advance(100, {
            commands: (_, index) => index === 0 ? [order] : [],
            until: state => state.base.hp <= state.base.maxHp / 4,
        });
        const { base, stats } = run.state;
        return { order: order.type, ticks, coreHp: base.hp, losses: stats.losses - world.stats.losses };
    });
}
```

- `run.state`는 독립된 실행 상태다. `run.step(commands)`는 명령 한 묶음을 처리한 뒤 상태를 반환한다. 패배 후 재건 같은 명령도 원래 규칙을 따른다.
- `run.advance(ticks, { commands, until })`는 최대 틱 수만큼 진행하고 실제 진행한 틱 수를 반환한다. 각 틱 전에 종료 조건을 먼저 확인한다. 플레이 중이 아니면 중지한다. 콜백의 인덱스는 호출마다 0에서 시작하므로 여러 번에 나눠 진행할 때는 `state.tick`으로 명령 시점을 정할 수 있다.
- 두 함수 모두 동기 실행한다. 긴 전투 전체를 그리기 루프에서 매번 계산하면 화면이 멈출 수 있다. 실시간 입력 판정에는 프레임 소요 시간이나 비동기 작업의 도착 순서를 쓰지 않는다.
- 싱글 원정, 로컬 대전 월드, 전투 체험을 지원한다. 대전의 외부 컨트롤러가 생성하는 명령은 플레이어 명령과 함께 직접 넘긴다. 월드에 들어 있는 필드 마을 AI는 분기에서도 계속 작동한다. 공유 원정은 네트워크 권한과 입력 순서를 관리하는 기존 체크포인트 경로를 사용한다.
- 이 API는 전체 월드에 접근하는 개발·검증용이다. 전장의 안개 속 정보가 포함되므로 레이더나 적 AI에 그대로 노출하지 않는다. 이번 버전은 게임 도중 자동으로 예측을 돌리지 않는다.

## 규칙을 추가할 때

1. 병종·시설의 수치와 동작은 기존 콘텐츠와 전투 처리부에 한 번만 추가한다. 새로운 독립 처리 단계가 필요한 경우 `boardSystems`의 실행 순서에 한 번 등록한다. 모드별 차이는 기존 `mode-rules.js`에서 결정한다.
2. 다음 틱의 판정에 필요한 값은 복제되는 상태에 둔다. 별도 런타임 캐시는 복제 후 재구성할 수 있어야 한다. 정적 기판 정의만 읽기 전용으로 공유한다. 저장 파일과 달리 포털 이동 중인 경로 및 첫 입력에 필요한 전투 경보도 유지한다.
3. 표시용 기록은 `simulation-output.js`에서 관리한다. 알림이나 이펙트 배열의 내용을 전투 조건으로 사용하지 않는다. 기존 이펙트도 개체 ID를 소비하므로 표시를 생략할 때 같은 번호를 예약한다.
4. 실제 명령으로 새 기능을 사용하는 정합성 사례를 추가한다. 같은 명령에서 상태가 달라지면 두 경로의 차이를 고친다. 예측기에 별도 규칙을 추가하지 않는다.

## 검증

Node.js 26 환경에서 다음을 실행한다.

```sh
npm run prepare:relay
npm run test:simulation
```

첫 명령은 게임과 같은 버전의 GameKit을 내려받아 무결성을 확인한다. 두 번째 명령은 건설과 충원, 포털 이동 도중의 복제, 비행 중인 포탄, 방전, 패배와 재건, 대전 및 체험을 검사한다. 게임 결과와 ID 순서, 원본 상태와 출력 보존을 확인한다. 시간 측정은 정합성 검사와 분리한다.
