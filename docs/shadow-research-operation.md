# 격리된 Shadow 실행 및 장기 원장
- 코드 Draft PR은 #137에 기반한 별도 브랜치. 기존 PR, main, automation-data는 변경 금지.
- GitHub schedule은 기본 브랜치 워크플로만 실행한다. main 변경 없이 기본 브랜치의 native cron 활성화는 불가능하다. 연구 전용 별도 저장소를 만들 수 있다면 그 저장소의 기본 브랜치에서 cron을 실행하고, 운영 저장소에는 읽기 권한만 부여하는 것이 최종 권장안이다.
- 이번 격리 경로: research/shadow-executor-20261229의 research-clock.json 한 파일 변경(push) → Isolated Shadow research cycle. Actions 권한은 contents:read/actions:read, checkout persist-credentials:false, 결과는 append plan artifact. 별도 외부 스케줄러가 연구 전용 브랜치만 CAS로 갱신할 수 있다. 운영 workflow_dispatch, main/automation-data 쓰기, 기존 PR 수정 금지.
- research/shadow-ledger-20261229는 데이터 전용 브랜치. ledger/index.json 과 ledger/events/<sha256>.json. 기존 이벤트 파일은 덮어쓰거나 삭제하지 않는다. 첫 실제 CI 원본 파일과 후속 artifact는 원래 바이트 그대로 보존된다. 원래 recordId, source IDs, model version, 전체 확률, 선택/배당과 hash를 저장한다.
- 발행자는 실행 완료 및 plan artifact의 run ID/attempt/head/branch 확인, baseCommit이 현재 원장 branch head와 일치하는지 확인, 이전 index·event 파일과 chain hash를 검증하고 새 이벤트와 늘어난 index만 단일 commit으로 fast-forward(CAS). 충돌 시 재검증/재시도, FORCE 금지. 완료된 append plan 발행 전 다음 연구 실행을 시작하지 않는다. capture artifact 생성 시간이 kickoff 이후라면 신규 capture를 확정하지 않으며 오류로 보고한다.
- 원장 인덱스만 업데이트되며 기존 event 파일과 원본 fixture/offer 기록은 변경되지 않는다. 실패한 실행에서도 checkpoint가 prekickoff이고 전체 검증을 통과할 때만 해당 계획을 저장한다. 원장 접근/해시 오류는 fail closed.
- 공식 PRE가 저장된 정확 fixture만 후보, 공개 공식 snapshot 2시간 이내/10~180분 prekickoff, exact Betman identity + fixtureKey + market ID/type/line, 공식 동일 기록 존재. 새 브라우저 평가 시점에서 기존 공식 수식과 후보 비교하되 원래 공식 PRE와 별도 연구 baseline. 전후 평가 시점의 차이를 명시. 이미 연구 잠금된 fixture를 다시 선택하지 않는다.
- 결과는 원래 공식 tracker + 독립 ledger에서 동일 경기 ESPN provider ID 및 정규시간 결과가 모두 확인됐을 때만 append. 기존 capture에는 result를 덮어쓰지 않는다. unresolved는 pending으로 남긴다. 공식 기록 정정과 연구 결과 분리.
- 매 실행 scan summary: capture/verified/pending, 오류/누락/중복, form 5/10, 후보별 동일 대조 MAE/Brier/Log Loss/적중, 개선/악화, 80/28 진행, 무결성. 원본 선택 규칙 고정과 calibrated argmax는 독립 보고. Elo는 진단만 (사전 모형 미검증), 미확보 후보는 보류. NBA/유료 API 없고 자동승격 금지.
- 연구 자동화는 운영 기록·모형을 변경하지 않는다. 기존 캠페인 유지. native schedule은 별도 승인/별도 저장소 설정 필요. 실행 오류는 실패 및 다음 주기 재시도/알림으로 관리한다.

별도 저장소 기본 브랜치용 native cron 템플릿: `docs/shadow-dedicated-scheduler.yml.example`. 20분 주기이며 원본 프로젝트에서는 활성화하지 않는다. 설정은 (1) 별도 저장소 생성, (2) 연구 원장 branch 복제, (3) 해당 저장소 variables SHADOW_DEDICATED_REPO 및 승인된 SHADOW_CODE_SHA, (4) 원본 저장소 Contents/Actions 읽기 전용 fine-grained token을 SHADOW_SOURCE_READ_TOKEN으로 등록, (5) native cron 파일을 별도 저장소 default에 설치. publish job은 별도 저장소의 GITHUB_TOKEN만 가지며 원본 저장소 token을 받지 않는다. 이전 plan 미발행 시 신규 capture를 차단하고 발행 job을 재시도한다. 원본 프로젝트의 운영 권한을 가진 외부 자동 발행 스케줄은 설정하지 않는다.
