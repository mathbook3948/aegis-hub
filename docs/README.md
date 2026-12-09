# 문서

이 목록은 `mise run docs`로 만든다. 직접 고치지 않는다. 문서 규칙은 `docs/CLAUDE.md`에 있다.

## architecture

- [DB 이름 규칙](architecture/db-naming.md): DB 테이블, 컬럼, 인덱스의 이름 규칙을 정한다.
- [프로세스 구조](architecture/processes.md): aegis-hub를 어떤 프로세스로 나눠 실행하고, 프로세스끼리 어떻게 말하는지 정한다.
- [로컬 저장](architecture/storage.md): 로컬 데이터를 수명주기에 따라 어떤 저장소로 나누는지 정한다.

## engineering

- [가드](engineering/guards.md): 프로젝트 규칙을 문서 대신 코드로 강제하는 방법을 정한다.
- [테스트](engineering/testing.md): 앱을 어떤 층으로 테스트하고, 에이전트가 앱을 어떻게 직접 확인하는지 정한다.
- [개발 도구](engineering/tooling.md): 검사와 의존성 설치에 쓰지 않을 도구와 막아 둘 동작을 정한다.

## service

- [데이터 모델](service/data-model.md): 취약점 탐색의 핵심 데이터를 어떻게 나누는지 정한다.
