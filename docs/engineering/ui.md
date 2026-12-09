# UI

renderer 화면을 어떤 컴포넌트와 스타일로 만드는지 정한다.

## 배경

직접 만든 컴포넌트는 화면마다 모양이 갈라지기 쉽다. 이미 쓰는 Tailwind CSS 위에서 검증된 컴포넌트를 가져다 쓰면 적은 코드로 일관된 화면을 만들 수 있다.

## 내용

- 컴포넌트는 shadcn/ui를 쓴다.
- shadcn/ui 컴포넌트는 `src/renderer/src/components/ui/`에 두고, 설정은 루트의 `components.json`에 둔다.
- 색과 반경은 `src/renderer/src/assets/main.css`의 CSS 변수로만 정한다.
- 다크 모드는 운영체제 설정을 따른다.
- 화면은 Targets, Scan, Findings, Settings 네 개로 시작한다.

## 미정

- 노드 그래프를 그림으로 보여 줄지
