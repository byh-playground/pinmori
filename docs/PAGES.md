# GitHub Pages 공개 배포

Pinmori는 [BLOOM 공통 관리 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/project-management.md)의 **원본 무빌드 배포** 원칙을 따릅니다.

- 실행 URL: https://byh-playground.github.io/pinmori/
- 게시 원본: `main` 커밋에 있는 루트 `index.html` 및 동일 커밋의 정적 자산
- `.github/workflows/deploy-pages.yml`: `main` 푸시 또는 수동 실행 시 **소스 그대로** 업로드. CI에서 `build.py`를 돌리거나 배포 전용 결과를 만들지 않습니다.
- `.github/workflows/ci.yml`: JavaScript/Python 문법 검사만 수행합니다. 이 검사만으로 브라우저 플레이, 저장/복원, WebGL 성능이 검증되었다고 간주하지 않습니다.
- 제품 버전: `0.2.2` 유지(배포 자동화만 추가).
- 외부 BLOOM GameKit은 `build.py`의 기존 불변 SHA를 변경하지 않습니다.

## 최초 공개 조건

저장소의 **Settings → Pages → Build and deployment → Source**가 **GitHub Actions**여야 합니다. 워크플로는 Pages 자동 활성화를 시도하지만, 조직 정책·토큰 권한에 따라 설정을 직접 활성화해야 할 수도 있습니다. 워크플로 성공 및 위 URL의 실제 브라우저 실행까지 확인하기 전에는 공개 완료라고 보고하지 않습니다.

## 소스 수정 시

`src/` 변경으로 인한 실행 파일 갱신은 개발자가 로컬에서 `python3 build.py`로 생성한 `dist/index.html`과 루트 `index.html`을 일치시켜 같은 PR에 커밋합니다. `dist/`는 커밋하지 않고, CI/Pages가 빌드하지 않습니다. 이미 저장소에 포함된 호환 파일 이름과 저장 스키마는 계약을 검증하지 않고 변경하지 않습니다.

## 미검증 범위

이번 배포 연결 작업은 게임의 판정, 저장, 렌더, UI를 수정하지 않습니다. 모바일 GPU·브라우저 실제 플레이·저장 복원은 이번 인프라 변경의 통과 항목이 아닙니다.
