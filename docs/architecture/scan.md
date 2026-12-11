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
- 처음 시작하면 goal만 만들고 첫 intent는 planner가 쓰며, 다시 시작하면 있는 goal을 다시 열고 노드는 그대로 둔다.
- Artex처럼 체크리스트나 참고 목록은 두지 않는다.
- 점검이 하나도 없으면 complete_goal을 거절하고, planner가 점검을 하나도 만들지 않고 실행이 끝나면 실패로 남긴다.
- 예전 스캔의 체크리스트 점검 제목은 화면에서 계속 번역해 보여 준다.
- planner, worker, 재현 확인 프롬프트는 Artex의 planner, worker, 재테스트 프롬프트를 영어로 옮기고, 도구 이름, 등록 호스트와 쓰기 허용 범위, 앱 언어 출력 규칙만 바꿨다.
- intent는 정해진 메뉴가 아니라 planner가 한 문장으로 쓰는 열린 탐색 방향이다.
- 에이전트 루프와 LLM 호출은 pi(`@mariozechner/pi-agent-core`, `@mariozechner/pi-ai`)를 쓴다.
- planner 하나가 intent를 더하거나 complete_goal로 goal을 닫는다.
- planner 도구는 add_intent, complete_goal, node_detail, list_facts, list_findings, get_worker_output, get_worker_trace, steer_work, kill_work, todo_write, list_assets, curl이다.
- planner의 curl은 GET과 HEAD만 보내고, 그래프에 fact가 하나라도 있으면 거절하며, 한 라운드에 3번까지다.
- planner의 curl 호출은 특정 intent에 속하지 않는 도구 호출로 남고, 찾은 URL은 자산으로 기록한다.
- Artex처럼 탐색 폭은 체크리스트 대신 대상의 발견 자산으로 넓힌다.
- planner 개요의 assets는 웹 경로, 포트, TLS 자산 수와 아직 시험하지 않은 웹 경로 수를 보여 주고, worker 개요에는 넣지 않는다.
- 웹 경로는 상태 코드가 있거나(요청한 적이 있거나) 어떤 intent가 asset_ids로 겨눴으면 시험한 것으로 센다.
- planner는 list_assets로 자산을 종류, 미시험 여부, 검색어로 나눠 보고, add_intent의 asset_ids로 intent가 겨눌 자산을 지정한다.
- intent 하나의 asset_ids는 20개까지다.
- 이 대상의 자산이 아닌 id가 asset_ids에 있으면 그 intent는 만들지 않고 거절하며, 지정한 자산은 worker의 첫 메시지에 목록으로 들어간다.
- planner는 steer_work로 도는 worker에게 방향 수정을 보내고, kill_work로 도는 worker를 멈출 수 있다.
- planner의 todo 목록은 실행이 도는 동안 라운드를 넘어 유지되고 다음 입력에 붙는다.
- planner는 intent가 끝날 때마다, worker가 도는 동안 10분마다, 그리고 열린 intent가 없을 때 깨어난다.
- complete_goal은 열리거나 도는 intent가 있으면 거절한다.
- goal이 met이 되면 실행을 끝낸다.
- 진행 표시는 숫자 비율 대신 goal 상태와 상태별 intent 수로 보여 준다.
- 열린 intent가 없는데 planner가 두 라운드 연속 아무것도 더하지 않으면 goal을 연 채로 실행을 끝낸다.
- 깨어난 뒤 1.5초를 기다려 그 사이에 끝난 intent를 한 번에 묶어 본다.
- planner 입력은 이번 라운드를 깨운 변화(끝난 intent와 그 결론, 새 fact와 finding id, 새 finding, 소유자 힌트)를 먼저 보여 주고, 그 뒤에 그래프 요약 JSON을 붙인다.
- 변화가 없는 라운드는 정기 점검으로 알리고, 열리거나 도는 intent도 없으면 새 intent를 반드시 내라고 알린다.
- 그래프 요약은 열린 intent 30개, 도는 intent, 최근 끝난 intent 12개, finding 10개, 최근 fact 20개와 각 수, 그리고 intent의 parents와 yields를 담는다.
- 그래프 요약은 끝난 intent를 하나도 빠뜨리지 않고, 최근 12개를 뺀 나머지는 주제 요약이나 제목 목록으로 보여 준다.
- 주제에 묶이지 않은 오래된 끝난 intent가 6개 이상이면 planner 라운드 앞에서 planner 모델이 그것들을 주제로 묶고 주제마다 무엇을 해 봤고 무엇을 알았는지 요약한다.
- 주제는 `intent_topic` 테이블에, intent와 주제의 연결은 `intent_topic_member` 테이블에 두고, intent 하나는 주제 하나에만 속한다.
- 주제 요약은 한 번에 30개까지 묶고, 모델이 빠뜨린 intent는 다음 라운드에 다시 묶을 때까지 제목 목록에 남는다.
- 끝난 intent를 다시 열면 그 intent는 주제에서 빠지고, 비게 된 주제는 지운다.
- 주제 요약 호출은 planner 메시지로 남아 토큰 합계에 들어간다.
- 끝난 intent는 요약에서 done, exhausted(턴 예산을 다 씀), blocked 중 하나로 보인다.
- planner는 열리거나 도는 intent가 없고 goal이 열려 있으면 intent를 적어도 하나 더하거나 complete_goal을 불러야 한다.
- planner는 한 라운드에 intent를 4개까지 더하고, 라운드마다 16턴 뒤에 마무리 지시를 받고 4턴 더 돈다.
- 실행 한 번에 planner가 도는 라운드 수와 더하는 intent 수에는 상한이 없다.
- 대상 설정의 메모는 planner, worker, 재검증 에이전트의 시스템 프롬프트에 소유자 입력으로 들어가고, 범위와 제한을 넓히지 못한다고 함께 알린다.
- target에서 쓰기 메서드를 켜면 planner, worker, 재검증 에이전트에게 작고 되돌릴 수 있는 쓰기를 허용한다고 알리고, 끈 대상은 읽기 위주만 허용한다.
- planner와 worker는 노드 제목, 설명, 요약을 앱 언어로 쓰고, 명령, 페이로드, URL, 요청과 응답 원문, 도구 인자는 그대로 둔다.
- planner는 intent를 더할 때 근거가 된 fact와 finding의 id를 parent_ids로 여럿 넘길 수 있고, 각각에서 derived_from으로 잇는다.
- parent_ids가 비어 있으면 goal에서 spawns로 잇고, 이 그래프의 fact나 finding이 아닌 id가 섞이면 그 intent는 만들지 않고 거절한다.
- worker는 시작할 때 맡은 intent가 근거로 삼은 노드의 id, 제목, 설명을 받는다.
- 확인 intent의 worker는 대신 finding을 증명하는 fact를 근거 목록으로 받는다.
- worker는 finding을 기록할 때 근거가 된 fact의 id를 basedOn으로 여럿 넘길 수 있고, 증거 fact와 함께 각각 proves로 잇는다.
- worker 하나는 intent 하나를 맡아 실행한다.
- worker는 첫 입력으로 맡은 intent와 그래프 요약을 받고, 요약은 중복을 피하고 단서를 fact로 넘기기 위한 참고로만 쓴다.
- worker는 record_fact로 관찰을 한 건의 fact(요약, 상세, 근거 한 줄, observed 또는 inferred)로 묶어 남기고, 직접 재현한 취약점만 report_finding으로 남긴다.
- worker가 턴 예산을 다 쓰면 요청 도구를 막고 마무리 지시를 보낸 뒤 10턴 안에 기록과 finish를 하게 하며, 그 안에 끝내면 intent는 exhausted로 남는다.
- 동시에 도는 worker 수는 설정값으로 제한하고 기본값은 3이다.
- 동시에 도는 worker들은 스캔의 guard 하나를 함께 써서 요청 간격과 요청 상한을 나눠 쓴다.
- worker당 최대 턴 수(기본 40)를 둔다.
- 스캔 전체에는 제한 시간이 없고, planner가 complete_goal을 부르거나, 사용자가 멈추거나, 실패할 때만 끝난다.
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
- 이어 간 실행은 앱 언어와 planner 사용 여부를 `scan_run`에 저장한 값으로 되살린다.
- 돌던 intent가 끝나지 못한 채 세 번 연속 이어 간 실행이 또 중단되면 다시 켜질 때 이어 가지 않고 failed로 닫는다.
- 모델을 못 찾는 등 이어 갈 수 없으면 그 원인으로 실행을 failed로 닫고, 되돌린 intent는 사용자가 다시 시작할 때 이어 간다.
- intent가 돌았는데 끝난 것이 하나도 없는 실행은 failed로 닫는다.
- 스캔을 취소하면 대기 중이거나 진행 중인 요청도 바로 중단한다.
- 스캔이 돌고 있는 target은 지울 수 없다.
- planner와 worker의 assistant 메시지는 본문, 생각, 도구 호출, 토큰 수와 함께 `agent_message` 테이블에 남긴다.
- 스캔 상세는 스캔 전체의 입력과 출력 토큰 합계를 보여 준다.
- planner는 intent에 high, normal, low 우선순위를 줄 수 있고, 열린 intent는 우선순위가 높은 것부터 실행한다.
- 스캔을 일시정지하면 진행 중인 worker와 planner 라운드를 바로 멈추고, 재개하기 전까지 새 intent와 planner는 시작하지 않는다.
- 일시정지로 멈춘 intent는 open으로 되돌리고, 재개하면 그 worker는 이미 보낸 요청과 기록한 fact를 프롬프트로 받아 멈춘 곳부터 계속한다.
- 일시정지로 멈춘 planner 라운드는 재개한 뒤 다시 돈다.
- 진행 중인 스캔에서는 에이전트 탭에서 intent 하나를 취소할 수 있다.
- 끝난 intent의 worker에게 메시지를 보내면 그 intent를 다시 연다.
- 취소한 intent는 blocked로 닫히고 나머지 intent는 계속 돈다.
- 스캔이 취소되거나 중단되면 시작하지 못한 intent도 그 이유와 함께 blocked로 닫는다.
- 에이전트 메시지는 실행 한 번에 1500개까지만 남긴다.
- 사용자는 intent 하나의 worker에게 메시지를 보낼 수 있고, 도는 worker는 다음 턴에 받는다.

## 미정

- 동시 worker 수와 제한값을 화면에서 바꾸는 방법
- 로그인이 필요한 화면을 점검할 때 인증 정보를 넘기는 방법
- 실행 기록별로 그래프의 어느 부분이 바뀌었는지 보여 주는 방법
