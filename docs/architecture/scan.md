# 스캔 구조

등록한 호스트 하나를 점검하는 작업이 어떤 단위로 나뉘고, 에이전트가 그 단위를 어떻게 처리하는지 정한다.

## 배경

aegis-hub는 사용자가 등록한 호스트 전체(포트, 웹, API, LLM 기능)의 취약점을 LLM 에이전트로 찾는다. 에이전트가 무엇을 해 봤고 무엇을 알아냈는지 추적하려면 작업과 결과를 같은 구조에 쌓아야 한다.

## 내용

- target 하나는 작업(scan 행) 하나와 그래프 하나를 가지며, scan.target_id는 유일하다.
- 시작할 때마다 같은 그래프를 이어서 돌리고, 한 번 돈 기록은 `scan_run` 테이블에 남긴다.
- 화면에는 스캔 목록이 따로 없고, 대상 상세가 그 대상의 작업 화면이다.
- 진행은 goal, intent, fact, finding 네 종류의 노드로 이루어진 그래프로 기록한다.
- 노드 사이의 관계는 spawns(goal에서 intent로), derived_from(fact나 finding에서 intent로), yields(intent에서 fact로), proves(fact에서 finding으로) 네 가지다.
- 노드 하나는 부모를 여럿 가질 수 있어서, 여러 fact가 한 intent나 한 finding을 함께 가리킬 수 있다.
- 처음 시작하면 goal과 정찰 체크리스트 intent 하나만 만들고, 다시 시작하면 있는 goal을 다시 열고 노드는 그대로 둔다.
- 나머지 체크리스트는 planner 프롬프트의 메뉴로 들어가고, planner가 정찰 결과에 맞는 항목만 골라 intent로 만든다.
- 메뉴 항목으로 만든 intent는 planner가 쓴 설명 뒤에 체크리스트 본문을 붙이고, 같은 항목은 스캔당 한 번만 고를 수 있다.
- 에이전트 루프와 LLM 호출은 pi(`@mariozechner/pi-agent-core`, `@mariozechner/pi-ai`)를 쓴다.
- planner 하나가 intent를 더하거나 complete_goal로 goal을 닫는다.
- planner는 intent가 끝날 때마다, worker가 도는 동안 10분마다, 그리고 열린 intent가 없을 때 깨어난다.
- complete_goal은 열리거나 도는 intent가 있으면 거절한다.
- goal이 met이 되면 실행을 끝낸다.
- 진행 표시는 숫자 비율 대신 goal 상태와 상태별 intent 수로 보여 준다.
- 열린 intent가 없는데 planner가 두 라운드 연속 아무것도 더하지 않으면 goal을 연 채로 실행을 끝낸다.
- 깨어난 뒤 1.5초를 기다려 그 사이에 끝난 intent를 한 번에 묶어 본다.
- planner 입력은 지난 라운드 이후 바뀐 노드를 먼저 보여 주고, 그 뒤에 전체 그래프를 짧게 보여 준다.
- planner는 열리거나 도는 intent가 없고 goal이 열려 있으면 intent를 적어도 하나 더하거나 complete_goal을 불러야 한다.
- planner는 한 번에 intent를 5개까지 더하고, 실행 한 번에 20번까지 돈다.
- planner와 worker는 노드 제목, 설명, 요약을 앱 언어로 쓰고, URL, 헤더, 요청과 응답, 도구 인자는 그대로 둔다.
- planner는 intent를 더할 때 근거가 된 fact와 finding의 id를 basedOn으로 여럿 넘길 수 있고, 각각에서 derived_from으로 잇는다.
- basedOn이 비어 있으면 goal에서 spawns로 잇고, 이 그래프의 fact나 finding이 아닌 id가 섞이면 intent를 만들지 않고 거절한다.
- worker는 시작할 때 맡은 intent가 근거로 삼은 노드의 id, 제목, 설명을 받는다.
- 확인 intent의 worker는 이 근거 목록을 받지 않는다.
- worker는 finding을 기록할 때 근거가 된 fact의 id를 basedOn으로 여럿 넘길 수 있고, 증거 fact와 함께 각각 proves로 잇는다.
- worker 하나는 intent 하나를 맡아 실행한다.
- 동시에 도는 worker 수는 설정값으로 제한하고 기본값은 3이다.
- 동시에 도는 worker들은 스캔의 guard 하나를 함께 써서 요청 간격과 요청 상한을 나눠 쓴다.
- 실행 한 번에 planner가 더하는 intent 수(기본 20, 확인 intent 제외), worker당 최대 턴 수(기본 40), 전체 제한 시간(기본 1시간)을 둔다.
- 에이전트는 server 프로세스에서 돈다.
- LLM 연결은 `llm_connection` 테이블에 여러 개 둔다.
- 연결 하나는 공급자, 모델, Base URL, API 키, temperature, 최대 출력 토큰, 컨텍스트 길이를 가진다.
- planner, worker, 재현 확인 역할은 `llm_role_chain` 테이블에서 각각 연결 순서를 고를 수 있다.
- 역할에 연결이 없으면 다른 역할의 연결을, 둘 다 없으면 가장 먼저 만든 연결을 쓴다.
- 처음 만든 연결이 두 역할을 모두 맡는다.
- 모델을 비워 둔 연결은 공급자의 추천 모델을 쓴다.
- OpenAI 호환 연결은 서버의 `/models`에서 모델 목록을 불러올 수 있다.
- 연결 테스트는 텍스트 응답과 도구 호출을 따로 확인한다.
- LLM API 키는 사용자가 모델 화면에서 입력하고, Electron safeStorage로 암호화한 값만 DB에 저장한다.
- 저장한 키가 없으면 pi가 읽는 provider의 환경 변수를 쓴다.
- 키는 renderer로 돌려주지 않고, 키가 어디서 왔는지만 알려 준다.
- OS 키체인이 없어 safeStorage가 약한 암호화만 쓰는 Linux에서는 화면에 그 사실을 경고한다.
- pi 패키지가 ESM 전용이라 main과 server 번들은 ESM(.mjs)으로 낸다.
- 앱이나 server 프로세스가 다시 켜지면 running 상태로 남은 실행을 같은 실행 기록으로 자동으로 이어 간다.
- 이어 갈 때 돌던 intent는 open으로 되돌리고, 그 worker는 이미 보낸 요청과 기록한 fact를 프롬프트로 받아 멈춘 곳부터 계속한다.
- 일시정지한 스캔은 이어 간 뒤에도 일시정지 상태로 남는다.
- 이어 간 실행은 앱 언어와 planner 사용 여부를 `scan_run`에 저장한 값으로 되살리고, 제한 시간과 planner 라운드는 처음부터 다시 센다.
- 돌던 intent가 끝나지 못한 채 세 번 연속 이어 간 실행이 또 중단되면 다시 켜질 때 이어 가지 않고 failed로 닫는다.
- 모델을 못 찾는 등 이어 갈 수 없으면 그 원인으로 실행을 failed로 닫고, 되돌린 intent는 사용자가 다시 시작할 때 이어 간다.
- intent가 돌았는데 끝난 것이 하나도 없는 실행은 failed로 닫는다.
- 스캔을 취소하면 대기 중이거나 진행 중인 요청도 바로 중단한다.
- 스캔이 돌고 있는 target은 지울 수 없다.
- planner와 worker의 assistant 메시지는 본문, 도구 호출, 토큰 수와 함께 `agent_message` 테이블에 남긴다.
- 스캔 상세는 스캔 전체의 입력과 출력 토큰 합계를 보여 준다.
- planner는 intent에 high, normal, low 우선순위를 줄 수 있고, 열린 intent는 우선순위가 높은 것부터 실행한다.
- 스캔을 일시정지하면 진행 중인 worker는 끝까지 돌고, 재개하기 전까지 새 intent와 planner는 시작하지 않는다.
- 일시정지 중에도 전체 제한 시간은 흐른다.
- 진행 중인 스캔에서는 intent 하나를 취소하거나, 끝난 intent를 다시 실행할 수 있다.
- 취소한 intent는 blocked로 닫히고 나머지 intent는 계속 돈다.
- 스캔이 취소되거나 중단되면 시작하지 못한 intent도 그 이유와 함께 blocked로 닫는다.
- 에이전트 메시지는 실행 한 번에 1500개까지만 남긴다.
- 사용자는 intent 하나의 worker에게 메시지를 보낼 수 있고, 도는 worker는 다음 턴에 받는다.

## 미정

- 동시 worker 수와 제한값을 화면에서 바꾸는 방법
- 로그인이 필요한 화면을 점검할 때 인증 정보를 넘기는 방법
- 실행 기록별로 그래프의 어느 부분이 바뀌었는지 보여 주는 방법
