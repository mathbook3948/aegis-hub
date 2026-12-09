# Finding 관리와 보고서

스캔이 남긴 finding을 어떻게 모아 보여 주고, 다시 확인하고, 보고서로 내보내는지 정한다.

## 배경

스캔 하나의 노드 트리만으로는 대상 전체에서 무엇을 고쳐야 하는지 한눈에 보기 어렵다. 고친 뒤 정말 고쳐졌는지 확인하는 방법과 결과를 공유할 문서도 필요하다.

## 내용

- Findings 화면은 모든 대상의 finding을 심각도 순으로 모아 보여 준다.
- finding의 근거는 그 finding을 proves로 가리키는 fact의 내용이다.
- 사용자는 finding을 dismissed로 숨기거나 다시 confirmed로 되돌릴 수 있다.
- 재점검은 finding 하나만 다시 확인하는 별도 스캔이고, scan의 retest_of가 원래 finding을 가리킨다.
- 재점검 스캔은 그 finding의 근거 요청만 되풀이하는 intent 하나로 시작하고 planner를 돌리지 않는다.
- 재점검 결과는 저장하지 않고 가장 최근 재점검 스캔의 상태와 그 스캔의 finding 수로 정한다.
- 재점검 스캔이 끝났고 finding이 있으면 still-present다.
- 재점검 스캔이 끝났고 finding이 없으며 성공한 요청이 하나 이상이면 fixed다.
- 그 밖의 경우, 곧 요청 없이 끝났거나 실패하거나 취소되면 inconclusive다.
- 재점검 intent는 지시를 먼저 두고, 원래 근거는 recorded-data 구획 안에 데이터로만 넣는다.
- 원래 finding 노드가 지워지면 그 재점검 스캔도 함께 지워진다.
- 재점검 스캔에서 나온 finding은 Findings 화면에 따로 나오지 않는다.
- 보고서는 스캔 하나를 Markdown으로 만들고, renderer가 파일로 내려받게 한다.
- 보고서에는 대상, 스캔 상태, 심각도별 개수, finding과 근거, 체크 결과, 관찰한 fact를 넣는다.
- 보고서의 심각도별 개수와 Findings 절은 confirmed finding만 다루고, dismissed finding은 따로 Dismissed findings 절에 둔다.
- 보고서의 한 줄 필드는 공백을 합치고 Markdown 기호를 escape하며, finding의 설명과 근거는 코드 블록에 넣는다.

## 미정

- PDF나 HTML 같은 다른 보고서 형식
- 여러 스캔을 묶은 대상 단위 보고서
