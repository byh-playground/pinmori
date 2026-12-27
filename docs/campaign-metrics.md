# 싱글 원정 성능 측정

전장 렌더링·시뮬레이션·카메라를 변경하면 기준본과 변경본을 같은 PC에서 순차 측정한다. 시간 측정은 CI 및 정합성 검사와 분리한다. 기준본과 변경본 실행 순서를 바꿔 한 번 더 측정하고, 결과가 엇갈리면 해당 장면을 추가로 확인한다.

## 실행

저장소 루트에서 npm ci로 의존성을 설치하고 Chrome과 인터넷 연결을 준비한다. 다른 Chromium 실행 파일을 사용하려면 PINMORI_CHROMIUM_PATH를 지정한다. 기준본 경로는 해당 커밋의 index.html, src, assets, pwa가 있는 별도 체크아웃이다. 각 버전에서 `buildRect`로 1×2 궤도 회전기와 1×4 유도 미사일을 배치해 총 121개 시설을 구성한다. 측정 장면에서만 필요한 기술을 미리 개방한다. 0.43.0과 0.44.0은 배치와 칸 수가 같지만 두 칸과 네 칸 시설의 기능이 달라 최대 장면의 부하가 다르다.

```sh
npm run --silent metrics:campaign -- ../pinmori-baseline > before.jsonl
npm run --silent metrics:campaign > after.jsonl
```

로컬 Playwright 세션에서만 장면을 준비한다. 사용자 저장을 읽거나 쓰지 않는다. 시드 271828, 안내 끔, 1배속, PC 1280×800과 터치 뷰포트 390×844에서 각각 네 장면을 실행한다. 장면마다 새 원정을 만들고 1.4초 대기한 뒤 계측 창을 비운다. 4.8초 뒤 내장 GameKit FrameMetrics에 남은 최근 최대 360개 RAF 샘플을 읽는다. 실제 구간 길이는 windowMs에 기록된다.

| 장면 | 조건 |
| --- | --- |
| start | 새싹 회로 시작 공터 |
| portal | 출발 위치를 맞추고 포털 명령으로 메모리 정원에 도착한 후 |
| max | 검수용 부품으로 17회 확장, 40×21칸·시설 121개(코어·병영·궤도 회전기 71·유도 미사일 48), 초기 부대 자동 충원 |
| maxMove | 같은 최대 마을로 0.44배에서 시작점 기준 (+1100, +500)으로 이동 |

## 기계 장착 비교

PowerShell에서 아래 명령을 실행하면 같은 기판에 기계를 장착하기 전과 후를 비교한다. 각 버전에서 정지한 두 장면과 이동하는 두 장면을 PC와 터치 뷰포트별로 측정한다.

```powershell
$env:PINMORI_LOADOUT = '1'
npm.cmd run --silent metrics:campaign -- ../pinmori-baseline > before-loadout.jsonl
npm.cmd run --silent metrics:campaign > after-loadout.jsonl
Remove-Item Env:PINMORI_LOADOUT
```

| 장면 | 시설 수 | 장착 상태 | 이동 명령 |
| --- | ---: | --- | --- |
| bare | 121 | 빈 장착 위치 | 정지 |
| equipped | 124 | 회전 막대·추진기·회전체 | 정지 |
| bareMove | 121 | 빈 장착 위치 | 시작점 기준 (+1100, +500) |
| equippedMove | 124 | 회전 막대·추진기·회전체 | 시작점 기준 (+1100, +500) |

네 장면 모두 40×21 기판에 코어, 병영, 궤도 회전기 71개, 유도 미사일 48개를 같은 자리에 배치한다. 기계 자리를 비우기 위해 기본 측정 장면에서 일부 시설을 19행으로 옮긴다. 장착 장면은 남겨 둔 자리에 기계 3개를 추가한다. 실제 사각형 건설 명령을 사용하며 완공 여부와 시설 종류를 검사한다. 초기 배율은 0.44배로 고정한다. setup에서 측정 준비 시점의 틱, 방향, 장착 목록을 확인한다. 추진기가 작동하면 같은 시간에 더 멀리 이동하므로 travel도 함께 비교한다.

실제 원정과 같은 실행 환경으로 이동 장면만 비교할 때는 `PINMORI_LOADOUT=worker`를 사용한다. 두 장면 모두 같은 방식으로 배치를 완성한 뒤 스냅샷을 원정 클라이언트에 넘긴다. 결과의 adapter를 확인해 같은 실행 방식끼리 비교한다. 이때 시뮬레이션은 별도 원정 루프가 맡으므로 메인 루프의 simulationMsPerTick과 droppedMs를 시뮬레이션 성능으로 해석하지 않는다.

## 판독

- 출력은 장면당 한 줄의 JSON이다. 커밋, Chrome 버전, graphics.renderer, 그리기 버퍼 크기, seed, setup, travel과 표시 유닛 수를 먼저 대조한다. 모바일 뷰포트는 같은 PC의 GPU를 쓴다. 휴대폰 실측과 구분한다.
- rates.renderedFPS는 초당 렌더 제출 수다. rates.rafFPS는 브라우저 콜백 빈도다. GPU 처리 완료나 디스플레이에 표시된 프레임 수는 별도로 측정하지 않는다.
- submissionIntervalP95Ms와 submissionIntervalP99Ms는 연속 제출 시각 간격의 95·99백분위다. over33_5Ms는 33.5ms를 넘은 간격 수다. 평균 FPS가 같아도 긴 간격이 늘었는지 본다.
- drawCpuMedianMs와 drawCpuP95Ms는 그리기 구간 CPU 경과 시간의 중앙값과 95백분위다. counters의 drawCalls, vertices, uploadedBytes, textureUploads와 함께 보고한다. rates.TPS, rates.simulationMsPerTick, droppedMs로 시뮬레이션 지연도 확인한다.
- 변경한 장면이 위 네 가지에 포함되지 않으면 같은 기준으로 해당 장면을 별도 측정한다. 측정 환경과 미실행 범위를 명시하고 성능 회귀 판단을 보류한 경우 이유를 함께 남긴다.
