# UI

renderer 화면을 어떤 컴포넌트와 스타일로 만드는지 정한다.

## 배경

직접 만든 컴포넌트는 화면마다 모양이 갈라지기 쉽다. 이미 쓰는 Tailwind CSS 위에서 검증된 컴포넌트를 가져다 쓰면 적은 코드로 일관된 화면을 만들 수 있다.

## 내용

- 컴포넌트는 shadcn/ui를 쓴다.
- shadcn/ui 컴포넌트는 고치지 않고 가져온 그대로 쓰고, 화면에 맞춘 조합은 별도 컴포넌트로 만든다.
- 색과 반경은 `src/renderer/src/assets/main.css`의 CSS 변수로만 정한다.
- 다크 모드는 운영체제 설정을 따른다.
- 화면 틀은 shadcn Sidebar의 inset 레이아웃이다.
- 왼쪽 사이드바는 Features(Dashboard, Targets, Findings)와 System(Model, Settings) 두 묶음으로 나눈다.
- 한 번에 한 페이지만 보여 주고, 페이지는 `src/renderer/src/pages/`에 하나씩 둔다.
- 페이지는 제목과 설명, 필요하면 숫자 카드 한 줄, 그 아래 테이블 순서로 짠다.
- 목록은 카드를 나열하지 않고 shadcn Table로 보여 준다.
- 행을 누르면 그 항목의 상세가 열리고, 따로 열기 버튼을 두지 않는다.
- 행 끝의 동작 버튼은 `RowActions`에 넣어 눌러도 행이 열리지 않게 한다.
- 테이블은 가로로 넘치지 않게 긴 열 하나가 남는 폭을 차지하고 말줄임하며, 덜 중요한 열은 좁은 창에서 숨긴다.
- 목록은 한꺼번에 가져오지 않고 서버에서 커서 기반으로 한 페이지(기본 50개)씩 받아 끝에 가까워지면 다음 페이지를 더 받는다.
- 목록은 `src/renderer/src/components/virtual-list.tsx`의 `VirtualTable`이나 `VirtualList`로 그리며, shadcn ScrollArea 안에서 보이는 행만 그린다.
- 목록 데이터는 `useCursorList`로 받고, 새로고침할 때는 이미 불러온 만큼을 다시 받는다.
- 검색과 필터는 서버 쿼리로 걸고, 개수 카드는 서버 요약(`finding.summary`, `target.summary`)으로 채운다.
- 페이지끼리 같이 쓰는 조합은 `src/renderer/src/components/page.tsx`에 둔다.
- 설정 화면은 `FormSection` 하나에 `FormRow`를 쌓아 왼쪽에 이름과 설명, 오른쪽에 입력을 두고, 저장 버튼은 섹션 아래에 하나만 둔다.
- 서버 연결 상태는 따로 페이지를 두지 않고 헤더 오른쪽에 작게 보여 준다.
- 화면에는 PID나 메모리 같은 개발용 정보를 두지 않는다.
- 공급자는 id 대신 `src/renderer/src/lib/providers.ts`의 표시 이름으로 보여 준다.
- 선택 상자, 체크박스, 토글 같은 입력은 브라우저 기본 요소 대신 shadcn 컴포넌트를 쓴다.
- 화면 문구는 `src/shared/i18n/`의 영어(`en.ts`)와 한국어(`ko.ts`) 사전에서만 가져온다.
- `en.ts`가 사전의 모양을 정하고, `ko.ts`는 같은 타입을 따라야 컴파일된다.
- 처음 실행할 때 언어는 운영체제 언어가 한국어면 한국어, 아니면 영어다.
- 사용자가 설정 페이지에서 고른 언어는 renderer의 localStorage에 남는다.
- 백그라운드 서버는 문장 대신 메시지 코드와 파라미터(`AppMessage`)를 보낸다.
- 메시지 코드의 문구는 `src/shared/i18n/codes-en.ts`와 `codes-ko.ts`에 있고, renderer가 현재 언어로 그린다.
- 서버가 에이전트나 로그에 쓰는 문장은 같은 코드를 영어 사전으로 그린 것이다.
- 상태 값은 `nodeState`, `scanStatus` 같은 사전 항목과 색 표를 거쳐 항상 배지로 보여 준다.
- 보고서는 내려받을 때 고른 언어로 쓴다.
- 심각도와 상태 색은 `--warning`, `--info`, `--success`, `--destructive` 변수로 칠한다.
- 스캔 상세의 노드 그래프는 `@xyflow/react`로 그리고, 배치는 `src/renderer/src/lib/graph-layout.ts`가 정한다.
- 그래프는 부모보다 한 칸 오른쪽 열에 자식을 두고, 같은 열에서는 부모 위치에 가깝게 줄을 세운다.
- 노드를 누르면 오른쪽 패널에 설명, 결과, 연결 노드, 도구 호출 기록이 열린다.
- 그래프와 같은 노드를 목록 보기로도 볼 수 있다.
- 실행 중인 스캔 상세는 2초마다 다시 읽는다.
- 스캔 상세는 개요, 노드 그래프, 타임라인, 도구 호출, 취약점, 보고서 탭으로 나누고, 처음에는 노드 그래프 탭을 연다.
- 타임라인과 도구 호출 표의 행을 누르면 그 일을 한 노드의 상세가 열린다.
- 보고서 탭은 서버가 만든 Markdown을 직접 짠 작은 파서로 제목, 목록, 코드 블록, 문단만 그리고, HTML로 해석하지 않는다.
- 가져온 shadcn 파일에서는 주석만 지운다.
- 가져온 shadcn 파일에 걸리는 oxlint 규칙은 `.oxlintrc.json`에서 `components/ui`와 `hooks`에만 끈다.

## 미정

- 실행 중인 그래프를 주기적으로 다시 읽는 대신 서버 이벤트로 갱신할지
