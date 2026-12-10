# 문서

이 목록은 `mise run docs`로 만든다. 직접 고치지 않는다. 문서 규칙은 `docs/CLAUDE.md`에 있다.

## architecture

- [에이전트 도구](architecture/agent-tools.md): 점검 에이전트에게 어떤 도구를 주고, 그 도구가 대상에 닿는 범위를 어떻게 제한하는지 정한다.
- [DB 이름 규칙](architecture/db-naming.md): DB 테이블, 컬럼, 인덱스의 이름 규칙을 정한다.
- [Finding 관리와 보고서](architecture/findings.md): 대상 그래프에 쌓인 finding을 어떻게 모아 보여 주고, 다시 확인하고, 보고서로 내보내는지 정한다.
- [프로세스 구조](architecture/processes.md): aegis-hub를 어떤 프로세스로 나눠 실행하고, 프로세스끼리 어떻게 말하는지 정한다.
- [스캔 구조](architecture/scan.md): 등록한 호스트 하나를 점검하는 작업이 어떤 단위로 나뉘고, 에이전트가 그 단위를 어떻게 처리하는지 정한다.
- [로컬 저장](architecture/storage.md): 로컬 데이터를 수명주기에 따라 어떤 저장소로 나누는지 정한다.

## engineering

- [가드](engineering/guards.md): 프로젝트 규칙을 문서 대신 코드로 강제하는 방법을 정한다.
- [화면 effect](engineering/react-effects.md): renderer 코드에서 `useEffect` 같은 effect hook을 언제 쓸 수 있는지 정한다.
- [테스트](engineering/testing.md): 앱을 어떤 층으로 테스트하고, 에이전트가 앱을 어떻게 직접 확인하는지 정한다.
- [개발 도구](engineering/tooling.md): 검사와 의존성 설치에 쓰지 않을 도구와 막아 둘 동작을 정한다.
- [UI](engineering/ui.md): renderer 화면을 어떤 컴포넌트와 스타일로 만드는지 정한다.
