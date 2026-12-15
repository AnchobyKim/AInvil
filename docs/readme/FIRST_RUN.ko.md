# AInvil 2.9.1 첫 실행과 문제 해결

[README로 돌아가기](../../README.ko.md) · [English](FIRST_RUN.md)

아래 순서대로 확인하세요. 한 단계에 성공했다고 전체 연결이 확인된 것은 아닙니다.

| 확인 단계 | 무엇을 확인하나요? | 여기서 확인되지 않는 것 |
|---|---|---|
| 내려받은 패키지 | SHA-256이 [릴리스 체크섬](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/SHA256SUMS.txt)과 일치하고, 압축을 푼 폴더에서 `node ./plugins/ainvil/cli/ainvil-cli.mjs --version`이 `2.9.1`을 반환합니다. | Codex가 이 복사본을 읽었는지 여부. |
| Codex 플러그인 | 신뢰하는 작업공간의 새 세션에서 선택된 로컬 마켓, AInvil `2.9.1`, 스킬 9개를 확인합니다. | 두 MCP 서버의 초기화 여부. |
| 플랫폼 MCP | `ainvil-platform`이 `2.9.1` 버전과 `ainvil_automation`, `ainvil_context`, `ainvil_strategy_search`를 표시합니다. | Unity Editor 연결 여부. |
| Unity MCP | 내장 `unity-bridge` 표준 입출력 서버가 `0.7.0` 버전과 도구 55개를 표시합니다. | 의도한 Editor의 응답, 도구 55개의 개별 실행 여부. |
| 실제 Editor | 변경 전에 프로젝트 경로, 활성 씬, 기능 리비전, 컴파일 상태를 읽습니다. | 새 컴파일 실행, Play Mode 전환, 플레이어 입력. |

[2.9.1 플러그인 설정](../../releases/2.9.1/plugins/ainvil/.mcp.json)의 MCP 명령은 **플러그인 폴더** 기준입니다. 마켓의 `source.path`는 **마켓 루트**를 기준으로 하며 저장소 단위 마켓이라면 저장소 루트가 기준입니다. 두 경로는 서로 다릅니다. 저장소 단위 시험에는 구버전 루트 스크립트, 전역 MCP 등록, 캐시 수정이 필요하지 않습니다.

## Unity 없이 전략 탐색 시험하기

전략 도구는 모든 상태를 관찰할 수 있는 유한 그래프를 데이터로 받습니다. 게임을 직접 열거나 숨겨진 난수 값을 읽지 않습니다. 플랫폼 도구가 **모두 읽기 전용인 것은 아닙니다.** `ainvil_context`는 인덱스 또는 의미 기록 대기열을 갱신할 수 있으며, `ainvil_automation`은 선택한 작업에 따라 동작이 달라집니다. 두 도구에는 승인된 프로젝트 경로와 작업공간만 사용하세요.

2.9.1의 플랫폼 MCP가 연결된 Codex 세션에서 이렇게 요청해 보세요.

> 프로젝트를 열거나 수정하지 말고 AInvil 전략 도구를 사용해 줘. 예보에서 건조와 비가 각각 같은 확률로 공개돼. 예보를 본 플레이어는 '열기'와 '덮기' 중 하나를 골라. 건조할 때 열면 승리하고 비가 오면 패배해. 덮으면 반대야. 선택 뒤 게임이 끝나. '예보를 본 뒤 항상 열기'라는 고정 행동과 공개 예보에 따라 고르는 전략을 비교해 줘. 정확한 승률, 고정 행동이 패배하는 경로, 계산 범위를 알려 줘. 직접 계산했다면 도구를 썼다고 하지 마.

**기대 결과:** 고정 행동의 승률은 **1/2**, 예보에 대응하는 전략은 **1/1**입니다. 비가 온다는 예보를 보고도 열면 고정 행동은 패배합니다. 공개 2.9.1 플랫폼 서버에서 상태 5개로 이를 재현했습니다. Unity Editor나 활성 Codex 세션은 실행하지 않고 격리한 표준 입출력 시험에서 계산했습니다. 이 결과는 입력한 작은 규칙의 검산이며 실제 게임 밸런스 검증이 아닙니다. 도구를 사용할 수 없다면 같은 결과를 산술로 확인하되 수동 검산으로 구분하세요.

## Unity 호환성과 연결 확인

| 항목 | 범위 |
|---|---|
| AInvil과 Bridge 버전 | AInvil **2.9.1**, Node 및 Unity Bridge 패키지 **0.7.0**, Editor 상태 응답의 기능 리비전 **`0.7.0-content-ui`**입니다. Editor 리비전은 AInvil 플러그인 버전이 아닙니다. |
| Unity Editor | 패키지에 명시된 최소 버전은 **2021.3**이며, 최종 활성 연결의 읽기는 **6000.6.8f1**에서 확인했습니다. 전 버전의 호환성을 시험한 것은 아닙니다. |
| Unity Input System | 이전 가상 입력 전용 시험에서 **1.20.1**을 사용했습니다. Editor 상태를 읽는 데 필요한 조건은 아니며 다른 입력 구성의 작동을 보장하지도 않습니다. |
| 호스트와 Node 사이 | 표준 입출력 MCP. 2.9.1의 내장 Bridge는 `Content-Length`와 한 줄당 UTF-8 JSON 메시지 1개인 전송을 모두 처리합니다. |
| Node와 Unity 사이 | 기본 주소 `http://127.0.0.1:17777/rpc`의 로컬 HTTP JSON RPC입니다. Node 서버가 Editor의 동일한 루프백 주소에 접근할 수 있어야 합니다. |

대상 Editor의 Bridge를 시작했다면 선택적으로 아래 PowerShell 명령으로 **로컬 HTTP 지점**을 점검할 수 있습니다. 이 명령은 Codex 플러그인을 거치지 않습니다.

```powershell
$uri = 'http://127.0.0.1:17777/rpc'
$status = Invoke-RestMethod -Uri $uri -Method Post -ContentType 'application/json' -Body '{"method":"unity_get_status","params":{}}'
$compile = Invoke-RestMethod -Uri $uri -Method Post -ContentType 'application/json' -Body '{"method":"unity_compile_status","params":{}}'
if (-not $status.result -or -not $compile.result) { throw 'Editor status check failed' }
$status.result | Select-Object projectPath, capabilityVersion, unityVersion
$status.result.activeScene.path
$compile.result | Select-Object isCompiling, compileErrorCount
```

`projectPath`가 시험 프로젝트의 `Assets` 폴더를, `activeScene.path`가 대상 씬을 가리키는지 확인합니다. `compileErrorCount`가 0이면 그 조회에서 보고된 컴파일 오류가 없었다는 뜻입니다. 명령이 새 빌드를 실행한 것은 아닙니다. 이어서 Codex의 MCP 읽기 응답 두 개와 비교하면 호스트에서 Editor까지 의도한 대로 연결됐는지 확인할 수 있습니다.

### 결과가 다를 때

| 증상 | 재시도하기 전에 확인할 것 |
|---|---|
| CLI에서 `node`를 찾지 못함 | `Get-Command node`와 `node --version`으로 의도한 Node를 실행할 수 있는지 확인하세요. 릴리스 검증에 사용한 버전은 v24.15.0입니다. |
| Codex에서 구버전 스킬 또는 `0.6.0`이 보임 | 선택된 로컬 마켓과 소스 경로를 확인한 뒤 앱을 완전히 종료하고 다시 실행하세요. 새 채팅에서 확인하고, 기존 캐시에 2.9.1 파일을 복사하지 마세요. |
| 플랫폼 도구 목록은 보이지만 Unity 연결이 안 됨 | 두 서버는 별개입니다. 프로젝트용 Unity 패키지의 컴파일, **Start Server**, 루프백 응답을 확인하세요. 클라우드 호스트의 `127.0.0.1`은 Windows PC의 주소가 아닙니다. 포트를 외부에 노출하거나 방화벽 설정을 바꾸지 마세요. |
| `initialize` 시간 초과 또는 메시지 형식 오류 | 구버전 별도 Bridge가 아니라 2.9.1 내장 Bridge가 선택됐는지 확인하세요. 직접 작성한 표준 입출력 클라이언트는 UTF-8 JSON 객체 하나 뒤에 줄바꿈을 붙이거나, **UTF-8 바이트 수**를 헤더에 지정한 `Content-Length` 프레임을 사용해야 합니다. 줄바꿈 기반 MCP 메시지를 Editor의 HTTP 주소로 보내지 마세요. |
| 포트가 이미 사용 중이거나 다른 프로젝트가 응답함 | 수정하지 마세요. `127.0.0.1:17777`을 사용하는 Editor와 선택된 Bridge 등록을 확인합니다. 종료 권한이 있는 시험용 Editor라면 메뉴의 **Stop Server**를 사용하세요. 별도 포트를 쓰려면 Editor 포트와 Node 클라이언트의 `UNITY_BRIDGE_URL`이 일치해야 합니다. |
| Editor는 응답하지만 씬이나 컴파일 상태가 맞지 않음 | 조회된 프로젝트와 씬 경로가 시험 복제본과 일치하는지 확인하고 컴파일이 끝날 때까지 기다리세요. 변경 전에 대상 Editor의 컴파일 오류를 해결하세요. 상태 조회만으로 입력 동작까지 정상이라고 판단하지 마세요. |
