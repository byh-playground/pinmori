# 핀모리 개발 진입 문서

작업 전에 [BLOOM 공통 개발 규칙](https://github.com/byh-playground/bloom-reference/blob/main/AGENTS.md)을 전체 읽고, [GameKit 모듈 색인](https://github.com/byh-playground/bloom-gamekit#하려는-일--모듈)을 확인한다. 이 문서는 핀모리 고유 사항만 기록한다.

- 제품 표시 이름은 **핀모리 / Pinmori**, 현재 제품 버전은 `0.2.5`다. [CONTRACT.md](CONTRACT.md)와 [PRD.md](PRD.md)를 구현 계약으로 삼는다.
- 권위 상태와 게임 규칙은 `src/sim.js`, 콘텐츠 수치는 `src/content.js`, 마을 외곽 계산은 `src/village-footprint.js`가 각각 소유한다. 입력과 렌더는 판정을 중복하지 않는다.
- 실행 원본은 `src/`와 `build.py`다. `index.html`은 이 원본으로 만든 **직접 실행 가능한 정적 HTML 스냅샷**이며 GitHub Pages에 빌드 없이 게시할 수 있다. 소스를 바꾼 경우 `python build.py`로 생성한 `dist/index.html`과 저장소 루트의 `index.html` 바이트가 일치해야 한다. `dist/`와 자동 생성 `.openai/`는 커밋하지 않는다.
- 외부 GameKit은 `build.py`의 **고정 배포 SHA**를 사용한다. CDN 의존성을 임의로 최신 브랜치 주소로 바꾸지 않는다.
- 브라우저 사용 환경은 WebGL2와 인터넷 연결을 전제한다. 게임 로직과 화면 검증을 구분하며, 실제 기기를 확인하지 못한 성능은 검증 완료라고 쓰지 않는다.
- 자동 저장을 추가하지 않는다. 기존 저장 스키마·DB·내보내기 식별자·진단 이름은 호환 근거 없이 바꾸지 않는다.
- 현재 승인된 마을·기판 참고 이미지 3개는 `assets/`에 보존한다.
- 아군 9병종 그림의 원본은 `assets/units/<병종>/<파츠>.png`, 배치와 동작은 `src/unit-rig.js`다. `art.js`가 시작할 때 동작 장면을 아틀라스에 굽는다. 병사는 마을 건물과 같은 평면 단색 블록 그림이며, 한 방향(사이드 뷰) 그림을 좌우로 뒤집어 모든 방향에 쓴다. 쿼터뷰로 그리지 않고 병사에만 외곽선을 두르지 않는다. 파츠 원본은 이미지 생성 도구가 만든 파츠 시트라 SVG 대신 투명 PNG를 쓴다.
- 작업 브랜치 → PR → 검증 → `main` 머지 순서를 적용한다. CI는 정적·문법 검사만 실행하고 게임을 빌드하여 배포하지 않는다. 릴리즈 태그는 공통 규칙의 불변 태그 정책을 따른다.
