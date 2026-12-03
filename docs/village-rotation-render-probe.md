# 마을 회전 시설 렌더링 — 1단계 검수 후보 (0.13.1 기준)

## 의도와 결정
- 기존 판의 이동 방향이 고정되어 전방에 둔 포탑의 사거리 이점을 방향 변경 후에도 유지하기 어렵다. 승인한 목표는 360° 자유 회전, 이동과 회전 동시 진행, 정지 시 방향 유지, 독립 포탑 조준, 카메라 고정이다. 초당 180°는 검수용 임시값이다.
- 이번 브랜치는 **렌더링 1단계만** 분리한다. 기존 시설 SVG의 box3/topSurface/wallSurface/line3/atWorld 생성자를 캡처하고, 실제 원본의 코어·공장·속사포 색/치수/장식을 재사용한다. 반대편 일반 창문을 복제하는 것은 PoC 아트 가정이다. 실험은 6×4 격자 위 코어/공장/속사포 3개를 한 마을로 조립해 회전하며, 실제 배치·장애물 판정과는 분리된다. 모서리 하이라이트/모든 지붕 부품 가림 및 반대편 상세 표현은 아직 승인되지 않았다. 본 게임의 렌더링, 상태, 밸런스, 저장, 배포는 변경하지 않는다.
- 내부 레퍼런스 [A064 Render Batching](https://github.com/byh-playground/bloom-reference/blob/main/algorithms/index.html), DEV-032/033/034. 고정 GameKit 0.67.5 `c864b689c0e9ee89470e842fff14b8660694ab21`의 VectorContext.fillTriangleFan/drawRegion/transform API 재사용. 시설마다 drawMesh, 고유 material, shader, 텍스처, 프레임별 SVG 굽기 금지.
- 고정 버전의 drawRegion은 texture array의 layer/filter를 정점 데이터로 넘기고, fillTriangleFan과 같은 VectorContext 스트림에 섞인다. 실제 flush/정점 버퍼 한계에 따라 제출 수는 달라질 수 있으므로 동일 draw 수를 보장하지 않는다.

## 재현 및 검수 계약
루트에서 HTTP 정적 서버를 열고 `experiments/village-rotation.html`을 방문한다. 개발 실험 페이지이며 메인 UI에 연결하지 않는다. 고정 SDK와 실제 전체 생산 아틀라스를 먼저 로드한 후 추가 면 텍스처가 기존 3개 레이어 예산 안에 들어가는지 확인한다. 별도 빌드 없음.

| Given/When | Then |
|---|---|
| 코어·공장·속사포, 0°/90°/180°/270° 및 중간각 | 지붕 수평, 벽 가시 면만 표시, 시설 실루엣·장식 보존; 원본 0°와 비교 |
| 3/30/120/360 시설, 동일 1200×720, 동일 배치 | 실제 GPU 제출 drawCalls, vectorSubmissions, vertices, uploadedBytes, CPU submit ms 수집. ABBA 24각도씩, 준비 프레임 제외 |
| 화면 회전 중 | textureUploads=0, 신규 pipeline/texture 생성 없음, 건물별 flush 없음 |
| 수량 증가 | drawCalls가 시설 수에 선형 비례하면 반려. 대표 3/30/120에서 기준과 같은 제출 수 목표, 360의 추가 제출은 버퍼 용량 원인 확인. 아틀라스 3층 유지 |
| 검수 실행 불가/시각 차이 | 미검증·후보 상태 유지. 생산 경로에 연결하지 않음 |

실제 브라우저에서 실행하면 페이지에 JSON 결과가 표시된다. 실제 게임의 기존 끊김 진단에도 drawCalls/vertices/uploadedBytes/textureUploads/vectorSubmissions/visibleUnits의 제출된 프레임 기준 mean/max와 최신 pipelineCount/gpuTextureBytes를 추가한다. 고정 용량 FrameMetrics만 사용하며 진단을 복사할 때 통계를 계산한다. 실험 장면의 데이터와 인게임 데이터는 혼합하지 않는다. 브라우저의 CPU 제출 시간은 GPU 완료 시간/실기기 FPS가 아니다. 기존 아틀라스 전체를 포함하되 장면은 시설 중심 합성 장면이다. 실전 동일 seed/tick/viewport 전후 FPS, p95, 활성/가시 수와 컨텍스트 복구는 통합 이후 별도로 확인한다.

## 후속 통합 조건
1. 10종 시설 및 압착기 상태, 모든 방향/줌의 화면을 검수하고 가림/정렬을 정리한다. SVG 원본에서 면 모델로 한 번만 변환하고 중복 리소스를 제거한다.
2. Village transform 단일 원본: heading 권위 상태, 보간 ANGLE, localToWorld/worldToLocal. 기존 col/row/w/h는 유지. 모든 건물 좌표, 발사/표식, 건설 선택/미니맵 일치.
3. 기존 AABB broadphase + 로컬 OBB narrowphase, 회전 swept 검사, 길찾기 캐시 재사용. 회전으로 통과 불가능한 좁은 통로를 무조건 차단하지 않도록 회전 제한/경로 재계획. 유닛·마을·지형·포털/증축 경계 포함.
4. 저장 마이그레이션/대전 네트워크 호환, 동일 명령 결정론 검수. 10TPS, 청크/시야, 기존 포탑 수치 유지.
5. 실제 화면 및 성능 검수/독립 리뷰 통과 뒤에만 생산 반영 및 병합.

현재 실행 기록: 기존 10종 시설 12가지 SVG 상태(압착기 idle/charge/slam 포함)의 문자열과 크기 메타데이터가 기존 커밋과 완전히 동일하다. 360개 각도의 가시 벽/행렬식 검사, 실제 후보 면 렌더 함수의 3종×360각도(1,080) 모의 VectorContext 제출 검사(유한 좌표/균형 잡힌 save/restore) 통과. 18개 고유 SVG 장식 조각을 한 번 굽는다. 시설별 모의 제출: 코어 13~21 quad 및 4 path, 공장 14~21 quad 및 5 path, 속사포 14~21 quad 및 0 path. 기존 시설은 1 quad이며 quad 수는 실제 GPU draw call 수가 아니다. WebGL 화면, 실제 drawCalls, GPU/모바일 FPS, 아틀라스 수용량 및 독립 검수는 미실행(현재 실행 환경에서 GitHub/CDN 네트워크 접근 차단).

## 2차 검수 — 고정 SDK 제출 스트림 (2026-12-03)

GameKit 0.67.5 배포 원본의 실제 VectorContext/VectorRenderer를 실행하고 WebGLDevice 경계만 기록 장치로 대체했다. 실험 페이지의 draw 함수를 동일 1200×720, 시설 3/30/120/360개, 15° 간격 24각도로 실행. atlas UV는 모의 데이터다. 실제 GPU 호출 완료 시간 및 화면/픽셀 검수는 아님.

| 시설 수 | 기존 제출 | 회전 제출 | 기존 정점 | 회전 최소~최대 정점 | 회전 최대 vertex upload bytes |
|---:|---:|---:|---:|---:|---:|
| 3 | 1 | 1 | 168 | 492~672 | 56,448 |
| 30 | 1 | 1 | 1,680 | 4,920~6,600 | 554,400 |
| 120 | 1 | 1 | 6,720 | 19,680~26,160 | 2,197,440 |
| 360 | 1 | 1~2 | 20,160 | 59,040~78,120 | 6,562,080 |

- 360개에서 2회인 경우 마지막 외 제출은 65,532개 이상 정점: 65,536개 버퍼 상한에 따른 분할. 건물별 별도 제출 없음. 기록 장치의 프레임 중 텍스처 업로드 0.
- 면 텍스처의 UV/localRects를 준비 단계에서 계산하고 단일 affine 행렬과 drawQuads 옵션을 재사용한다. 면별 save/restore 제거. 수정 전후 4개 수량×24각도=96개 쌍에서 실제 SDK가 기록 장치에 넘긴 float 정점 스트림의 최대 차이 0, 제출 및 정점 수 동일. CPU 실행 시간 개선량은 미측정.
- 기존 시트 예상 크기 1280×1024, 유닛 시트 1600×1112, 바닥 시트 1633×1174 세 장. 고정 SDK의 estimateTextureAtlasLayers로 5개 생산 영역의 120가지 순서를 검토했으며 추가 768×1800 이하 영역은 3층에 수용 가능한 것으로 계산된다. 실제 DOM getBBox와 GPU 할당 검증은 남아 있다.
- 진단: 고정 SDK FrameMetrics에 실제 performanceReport를 연결한 4프레임(렌더 성공 2, 미제출 2)에서 drawCalls 평균 2/최대 3, vertices 평균 120/최대 180, textureUploads 0, 빈 창·초기화 시 null 검사 통과.
- 정점 수가 최대 약 4배 증가한다. 인게임 FPS 및 전체 전장 제출량/실제 GPU 전송 검수 전 회전 시설을 게임에 연결하지 않는다.
- 독립 검수자 실행 수단 없음. 독립 승인을 가장하지 않는다. 브라우저/CDN 네트워크 접근 제한으로 실물 시각 및 GPU 검증은 미실행. 기존 main의 회전 기능은 미반영.

## 3차 확인 — 실험 보존 범위 (2026-12-03)

- 실험 코드 e38ee650c0c46641955d822303aa345342c217a7의 시설 명령을 추출하고 장식 프리미티브 및 투영식을 별도의 SVG 재현기로 옮겨 1440×720, 0/45/90/135/180/225/270/315° 격자 마을을 래스터화해 직접 확인했다. 코어/공장/속사포가 설치 칸을 유지하며 벽/지붕 투영이 바닥판을 따라 바뀌는 것을 관찰했다. 이는 실제 게임이나 GameKit WebGL 화면 캡처가 아니며 픽셀 동등성 판정도 아니다.
- 로컬 Chromium GPU 초기화 실패, GitHub/CDN 접근 제한으로 실제 게임 브라우저 실행과 GPU/FPS는 미검증. Copilot 독립 리뷰 요청은 시도했지만 리뷰 결과를 받지 못했다. 독립 승인/전체 검수루프 완료를 주장하지 않는다.
- 실험의 저장소 보존과 출시 승인을 분리한다. 이 브랜치는 별도 검수용 페이지와 원본 출력이 동일한 생성 코드 리팩터링만 포함하며, 플레이 진입 경로에서 회전 면 코드가 호출되지 않는다. 실제 게임 회전/충돌/포털/멀티플레이 구현과 생산 반영의 검수·독립 승인 조건은 유지한다. 인게임 진단 변경은 PR #48에서 이미 main 반영됐다.

## 실제 WebGL2 재검수 — GitHub Actions (2026-12-03)

- 검수 실행: [1차](https://github.com/byh-playground/pinmori/actions/runs/47073814476), [2차 — 전체 마을 캡처](https://github.com/byh-playground/pinmori/actions/runs/47074165446). 두 실행 모두 성공. Ubuntu 러너의 Chromium WebGL2 / ANGLE Vulkan SwiftShader Device(Subzero). 고정 GameKit SHA를 별도 checkout한 뒤 CDN 요청에 동일 파일을 전달했다. 모의 렌더러가 아니다.
- 2차의 시설 수 3/30/120/360, 기존 0° 및 회전 8방향 총 36프레임에서 WebGL API 직접 호출 횟수와 SDK 카운터 일치, GL 오류 0, 페이지 오류 0. 별도 ABBA 24각도씩 실행. 시설 회전 프레임 텍스처 업로드 0, 리소스 수 안정, 초기 추가 면 시트 768×236, GPU 텍스처 할당 61,341,696 bytes 유지(기존 3층).
- 1차 캡처는 마을 일부가 잘리는 오류로 시각 판정을 보류했다. 2차에서 전체 마을의 픽셀 경계 검사를 추가했고 기준 0°와 후보 8방향의 실제 캔버스 캡처를 직접 확인했다. 0°의 기존 외형과 유사하고 회전된 격자에 건물들이 일치한다. 코어/공장/속사포 실험에 한정하며 모든 시설/인게임 충돌과 독립 리뷰는 미검증이다.
- 2차 측정: 기존 → 회전 최대 draw calls 3/30/120/360 시설 각각 1→1, 1→1, 1→1, 1→2. 최대 정점 168→672, 1,680→6,600, 6,720→26,160, 20,160→78,120. CPU submit 중앙값(ms) 0.1→0.2, 0.3→1.1, 1.0→4.4, 3.0→14.1. 1차 CPU submit 중앙값은 각각 0.2→0.3, 0.4→1.4, 1.3→6.8, 4.2→21.1이었다. 소프트웨어 GPU 러너에 따른 실행 시간 차이가 있으므로 하드웨어 FPS 또는 GPU 실행 시간이라고 해석하지 않는다. 드로우콜 목표 통과, CPU 정점 비용은 생산 적용 전 최적화 대상.
- [검수 결과 JSON과 실제 WebGL 캡처](https://github.com/byh-playground/pinmori/actions/runs/47074165446/artifacts/15704245490) (Actions 보존 기간 7일, 만료 후 재실행).
- 재현: 별도 `Pinmori rotation WebGL review` workflow의 workflow_dispatch 또는 `qa/village-rotation-webgl` 브랜치 push. 기존 main 문법 CI와 게임 빌드는 변경하지 않는다. 기본 SwiftShader; 실제 GPU larger/self-hosted Linux 러너가 설정된 경우에만 해당 runner label 및 hardware backend를 지정한다. hardware 모드는 소프트웨어 렌더러로 폴백 시 실패하도록 했다. 실제 하드웨어 러너 접근 권한/라벨은 확인하지 못했으며 hardware 모드는 미실행.
