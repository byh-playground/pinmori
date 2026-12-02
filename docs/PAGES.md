# GitHub Pages 정적 브랜치 배포

Pinmori 공개 페이지: https://byh-playground.github.io/pinmori/

배포 방식은 GitHub Pages의 **Deploy from a branch**입니다. GitHub Actions 배포 워크플로를 사용하지 않습니다.

## Pages 저장소 설정

GitHub 저장소 [Settings → Pages](https://github.com/byh-playground/pinmori/settings/pages) 에서 다음처럼 설정합니다.

- **Build and deployment / Source**: `Deploy from a branch`
- **Branch**: `main`
- **Folder**: `/(root)`
- **Save**를 눌러 적용

저장소 루트의 `index.html`을 그대로 공개합니다. 브라우저에 필요한 정적 파일 또한 해당 커밋에서 직접 제공합니다. `main`을 수정하면 GitHub Pages가 자동으로 새 정적 스냅샷을 게시합니다. 게임 빌드 또는 배포 전용 브랜치는 필요하지 않습니다. GitHub가 내부적으로 사용하는 Pages 게시 프로세스는 사용자 게임 소스 빌드와 다릅니다.

## 소스·버전 정책

- 제품 버전은 현재 실행 계약을 따른다. PWA 도입 시 게임 로직·저장 스키마·GameKit 불변 SHA는 유지했다.
- 개발 원본은 `src/` 및 `build.py`. 루트 `index.html`은 개발자가 생성하여 함께 커밋하는 **정적 실행 스냅샷**입니다.
- 소스 코드를 바꾼 경우 로컬에서 [PWA 생성·게시](../PWA.md)의 `npm run pwa:publish` 및 `npm run pwa:check`를 실행하고 루트 정적 산출물을 커밋합니다. `dist/`를 커밋하지 않고, CI 및 Pages에서는 빌드를 실행하지 않습니다.
- 기존 `.github/workflows/ci.yml`은 JavaScript/Python 정적 문법 검사용으로만 유지합니다.
- Stable/Nightly 불변 태그 운영은 BLOOM [공통 프로젝트 관리 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/project-management.md#tag-preview)에 별도로 따릅니다.

## 검증 범위

현재 페이지의 실제 HTTP 응답과 브라우저 플레이 및 모바일 WebGL 성능 검증은 별도입니다. Pages Source가 브랜치로 지정되어 있는지 GitHub 설정에서 확인하고 공개 URL 접속 결과를 확인하기 전까지 배포 완료로 단정하지 않습니다.
