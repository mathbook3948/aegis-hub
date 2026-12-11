# Finding 관리와 내보내기

대상 그래프에 쌓인 finding을 어떻게 모아 보여 주고, 다시 확인하고, 파일로 내보내는지 정한다.

## 배경

스캔 하나의 노드 트리만으로는 대상 전체에서 무엇을 고쳐야 하는지 한눈에 보기 어렵다. 고친 뒤 정말 고쳐졌는지 확인하는 방법과 결과를 공유할 문서도 필요하다.

## 내용

- Findings 화면은 모든 대상의 finding을 심각도 순으로 모아 보여 준다.
- finding의 증거는 record_finding이 함께 만든 fact의 내용이고, 그 밖에 proves로 가리키는 fact는 근거로 노드 상세에 나온다.
- 사용자가 정하는 finding 상태는 open, in_progress, fixed, accepted, false_positive 다섯 가지이고 `finding_triage` 테이블에 둔다.
- open과 in_progress는 미해결로 센다.
- false_positive로 바꾸면 그래프의 finding 노드를 dismissed로, 다른 상태로 바꾸면 confirmed로 맞춘다.
- 사용자가 심각도를 바꾸면 덮어쓴 값만 저장하고, 에이전트가 매긴 원래 심각도는 노드에 그대로 둔다.
- finding마다 메모를 4000자까지 남길 수 있다.
- finding 목록은 CSV로만 내보내고, 대상 하나로 좁힐 수 있다.
- Markdown과 JSON 내보내기는 쓰임이 적어 두지 않는다.
- 내보내기 버튼은 Findings 화면과 대상 상세의 취약점 탭에 있고, 취약점 탭에서는 그 대상의 finding만 내보낸다.
- 스캔 전체를 정리한 보고서는 두지 않으며, 결과 공유는 finding 내보내기로 한다.
- CSV는 Excel이 UTF-8로 읽도록 BOM을 붙이고, `=`, `+`, `-`, `@`, 탭, CR로 시작하는 칸은 앞에 작은따옴표를 붙여 수식으로 실행되지 않게 한다.
- report_finding은 같은 엔드포인트에 이미 finding이 있으면 거절하고 그 finding을 알려 주며, worker가 다른 취약점이라며 distinct_from에 그 id를 넣을 때만 기록한다.
- finding이 기록되면 같은 그래프에 그 finding을 재현하는 확인 intent를 바로 만들고, finding에서 derived_from으로 잇는다.
- 확인 intent는 payload의 verifies에 finding id를 두고, 재현 확인 역할의 모델로 돈다.
- 확인 worker는 report_finding 대신 record_verification만 쓸 수 있고, 판정(reproduced, not_reproduced, inconclusive)과 단계, 근거를 intent의 verdict에 남긴다.
- 확인 worker는 로그인이 필요하면 기록된 근거의 자격 증명과 단계로 스스로 다시 로그인한다.
- 다시 로그인해도 세션을 얻지 못하거나 대상이 응답하지 않는 등 근거가 부족하면 inconclusive이고, 요청 한 번이 실패했다고 not_reproduced로 보지 않는다.
- 확인 worker는 finding을 proves로 가리키는 fact를 근거 목록으로 받는다.
- 확인 intent의 설명에는 짧은 지시와 recorded-data 구획만 두고, 원래 근거는 그 안에 데이터로만 넣으며, 재테스트 규칙은 재현 확인 시스템 프롬프트에 둔다.
- 확인 worker도 guard 안에서 점검하고 익스플로잇 코드는 만들지 않는다.
- 쓰기 메서드를 끈 대상에서는 읽기 요청과, 이미 저장된 값을 그대로 다시 쓰는 쓰기 요청만 보낸다.
- 쓰기 메서드를 켠 대상에서는 작고 되돌릴 수 있는 쓰기도 보낸다.
- finding의 재현 상태는 가장 최근 확인 intent로 정하며, 열려 있거나 돌면 checking, verdict가 있으면 그 판정, 없으면 inconclusive다.
- 사용자는 finding을 다시 확인할 수 있고, 작업이 멈춰 있으면 planner 없이 확인 intent만 돈다.
- 사용자가 누른 다시 확인은 payload에 retest를 두고, 그 verdict로 상태를 바꾼다.
- not_reproduced면 open, in_progress, accepted를 fixed로, reproduced면 fixed를 open으로 바꾸고, inconclusive와 false_positive는 상태를 그대로 둔다.
- finding이 기록된 직후 자동으로 도는 확인은 상태를 바꾸지 않는다.
- 다시 확인이 상태를 바꾸면 그 확인 intent와 시각을 `finding_triage`의 retest_id, retest_at에 남기고, 사용자가 상태를 손으로 바꾸면 지운다.

## 미정

- PDF나 HTML 같은 다른 내보내기 형식
