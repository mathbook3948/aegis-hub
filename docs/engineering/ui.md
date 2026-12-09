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
- 왼쪽 사이드바는 Features(Dashboard, Targets, Scans, Findings)와 System(Model, Server) 두 묶음으로 나눈다.
- 한 번에 한 페이지만 보여 주고, 페이지는 `src/renderer/src/pages/`에 하나씩 둔다.
- 페이지는 제목과 설명, 필요하면 숫자 카드 한 줄, 그 아래 테이블 순서로 짠다.
- 목록은 카드를 나열하지 않고 shadcn Table로 보여 주며, 행마다 오른쪽 끝에 동작 버튼을 둔다.
- 페이지끼리 같이 쓰는 조합은 `src/renderer/src/components/page.tsx`에 둔다.
- 심각도와 상태 색은 `--warning`, `--info`, `--success`, `--destructive` 변수로 칠한다.
- 가져온 shadcn 파일에서는 주석만 지운다.
- 가져온 shadcn 파일에 걸리는 oxlint 규칙은 `.oxlintrc.json`에서 `components/ui`와 `hooks`에만 끈다.

## 미정

- 노드 그래프를 그림으로 보여 줄지
