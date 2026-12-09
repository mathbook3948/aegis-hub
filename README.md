# Aegis Hub

Electron + React + TypeScript + Tailwind CSS v4 (electron-vite) 데스크톱 앱.

## 실행

Node 버전은 `mise.toml`에 고정되어 있다 (`mise install`).

```bash
npm install      # postinstall에서 Electron 바이너리도 받음
npm run dev      # HMR 개발 모드
npm run build    # 타입체크 + 번들 (out/)
npm run dist     # 설치 파일 패키징 (dist/)
```

## 구조

```
src/
├─ main/        Electron main 프로세스: 창/앱 생명주기, 서버 프로세스 관리
│  ├─ index.ts
│  ├─ window.ts
│  └─ server-host.ts   utilityProcess 실행과 재시작, renderer↔서버 MessagePort 브로커
├─ server/      백그라운드 서버 (utilityProcess, 별도 Node 프로세스)
│  ├─ index.ts
│  ├─ rpc.ts           요청 디스패치 / 이벤트 broadcast
│  └─ handlers/        기능별 핸들러
├─ preload/     contextBridge로 window.bridge (invoke/on)만 노출
├─ renderer/    React UI
│  └─ src/lib/server.ts  타입이 입혀진 서버 클라이언트
└─ shared/      프로세스 공통 타입 (API 계약, 프로토콜, IPC 채널명)
```

```
renderer ──(MessagePort, 직접 통신)──▶ server (utilityProcess)
    ▲                                     ▲
    └──── main: 포트 생성과 전달, 서버 감시/재시작 ────┘
```

- renderer와 서버는 main이 만들어 준 `MessagePort`로 **직접** 통신하므로 main 프로세스(UI 스레드)에 부하가 걸리지 않는다.
- 서버가 죽으면 main이 1초 뒤 재시작하고 열린 창들에 새 포트를 다시 연결한다.

## 새 API 추가하기

1. `src/shared/api.ts`의 `ServerMethods`(또는 `ServerEvents`)에 타입 추가
2. `src/server/handlers/`에 구현 후 `handlers/index.ts`에 등록 (빠지면 타입 에러)
3. renderer에서 `server.call('method.name', params)` / `server.on('event', cb)`

## 라이선스

[GNU Affero General Public License v3.0](LICENSE)
