# 화면 effect

renderer 코드에서 `useEffect` 같은 effect hook을 언제 쓸 수 있는지 정한다.

## 배경

effect는 렌더 뒤에 따로 도는 코드라 상태 흐름을 따라가기 어렵게 하고, 파생 값이나 이벤트 처리에 잘못 쓰이기 쉽다.
React 밖의 시스템과 맞출 때만 필요하다.

## 내용

- `src/renderer/` 아래에서 `useEffect`, `useLayoutEffect`, `useInsertionEffect`, `useEffectEvent`는 `guards/react-effects.txt`에 적힌 곳에서만 부른다.
- 허용 목록의 한 줄은 파일, 최상위 함수, hook, 기준, 이유 순서이고, 함수 하나에 effect hook은 한 번만 부른다.
- effect hook은 다른 이름으로 가져오지 않는다.
- 기준은 `load`, `subscription`, `timer`, `layout`, `vendored` 다섯 가지이고, `scripts/guards/react-effects.ts`가 기준마다 쓸 수 있는 hook과 파일을 확인한다.
- `load`는 화면이 뜨거나 입력이 바뀔 때 서버에서 데이터를 받는 일이고, `lib/hooks.ts`의 `useLoad` 한 곳에 모은다.
- `subscription`은 읽을 수 있는 현재 값이 없는 외부 이벤트 구독이다.
- `timer`는 주기적으로 일을 하는 타이머이고, `lib/hooks.ts`의 `usePolling` 한 곳에 모은다.
- `layout`은 커밋 직후 DOM을 재서 그리기 전에 스크롤 같은 위치를 맞추는 `useLayoutEffect`다.
- `vendored`는 `components/ui`와 `hooks`에 가져온 shadcn/ui 파일이다.
- 다른 값에서 계산되는 값은 렌더 중에 계산하고 state에 담지 않는다.
- 사용자 동작에 따른 일은 그 이벤트 핸들러에서 한다.
- prop이 바뀔 때 state를 처음으로 되돌리려면 `key`를 바꾼다.
- 현재 값을 읽을 수 있는 외부 저장소는 `useSyncExternalStore`로 구독한다.
- DOM 노드에 붙는 관찰자(`ResizeObserver`, `IntersectionObserver`)는 정리 함수를 돌려주는 ref 콜백에서 건다.
- 앱 시작 때 한 번 하는 DOM 설정은 `main.tsx`에서 렌더 전에 한다.

## 미정

없음
