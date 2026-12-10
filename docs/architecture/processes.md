# 프로세스 구조

aegis-hub를 어떤 프로세스로 나눠 실행하고, 프로세스끼리 어떻게 말하는지 정한다.

## 배경

무거운 작업이 main 프로세스에 있으면 창 전체가 멈춘다. renderer는 웹 콘텐츠라서 Node와 Electron API에 직접 닿으면 안 된다.

## 내용

- 무거운 작업은 utilityProcess로 띄운 백그라운드 서버에 둔다.
- main은 창과 프로세스 관리만 맡는다.
- 개발 서버 없이 띄운 앱(빌드, 배포)은 메뉴에서 새로고침과 개발자 도구를 빼고 DevTools를 끈다.
- renderer와 서버는 main이 건네준 MessagePort로 직접 통신한다.
- 기능을 늘릴 때 `ipcMain` 채널을 추가하지 않는다.
- preload는 서버와 말하는 통로만 노출하고, Node와 Electron API는 노출하지 않는다.
- 서버가 죽으면 main이 다시 띄우고, 열린 창마다 새 포트를 건넨다.
- 서버가 DB를 열지 못해 시작에 실패하면 main은 다시 띄우지 않는다.
- safeStorage는 main에서만 쓸 수 있어서, 서버는 암호화와 복호화를 utilityProcess 메시지로 main에 요청한다.
- 브라우저 창도 main에서만 만들 수 있어서, 서버는 playwright 도구의 페이지 열기를 같은 방식으로 main에 요청한다.

## 미정

- 서버 시작 실패를 사용자에게 보여 주는 방법
