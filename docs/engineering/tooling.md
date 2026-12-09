# 개발 도구

검사와 의존성 설치에 쓰지 않을 도구와 막아 둘 동작을 정한다.

## 배경

typescript-eslint는 이 프로젝트가 쓰는 TypeScript를 지원하지 않는다. npm은 의존성의 install 스크립트를 막아서, Electron 바이너리는 루트에서 따로 받아야 한다.

## 내용

- ESLint는 들이지 않는다.
- 의존성의 install 스크립트는 허용하지 않는다.

## 미정

없음
