# GitHub Pages 게시

[핀모리](https://byh-playground.github.io/pinmori/)의 게시 소스는 GitHub Actions다. [Pages 워크플로](../.github/workflows/pages.yml)가 PR과 main에서 같은 패키지를 만든다. main에서는 원정 서버 가용성도 확인한 후 검증한 dist 디렉터리를 게시한다.

## 소스와 배포물

- `index.html`, `src/`, `assets/`에서 개발한다. Worker와 [PWA 산출물](../PWA.md)은 소스와 함께 커밋한다.
- [README](../README.md)의 준비 절차에 따라 GameKit 배포 도구를 설치하고 `npm run build:pages`를 실행한다. 브라우저 코드만 게임 진입점과 공용 청크로 묶는다. 원정 Worker는 별도로 고정된 자산을 유지한다.
- 새 모듈 그래프에 PWA URL 및 무결성 검사를 적용하고 공통 로더·진입점·청크를 검증한다. 산출물이 누락되면 게시하지 않는다.
- Stable/Nightly 태그는 [공통 개발 규칙](https://github.com/byh-playground/bloom-reference/blob/main/rules/project-management.md#tag-preview)에 따른다.
