# AInvil

[English](README.md) · **한국어** &nbsp; | &nbsp; [빠른 시작](#빠른-시작) · [요청 예시](#요청-예시) · [아키텍처](#아키텍처) · [문서](#문서)

**AInvil은 게임 기획 의도가 Unity에서 실제 플레이로 이어지는지 확인하도록 돕는 Codex용 게임 개발 도구입니다.**

다음 턴의 예보를 보면 최선의 선택이 달라질까요? 클릭 요청은 성공했는데 정작 게임 속 버튼은 반응하지 않은 건 아닐까요? AInvil은 기획자와 개발자가 이런 질문을 게임 규칙, 코드, 실제 실행 상태와 대조해 확인할 수 있도록 돕습니다.

![기획 의도와 구현, 실행 검증을 연결하는 AInvil](docs/readme/overview.svg)

> **어떤 버전을 사용할 수 있나요?** 이 저장소에서 받을 수 있는 코드는 [0.6.0 프로토타입](plugins/ainvil/.codex-plugin/plugin.json)입니다. 아래에서 소개하는 **2.9.1**은 개인 실사용 버전으로, 이 저장소의 소스나 공개 릴리스에 포함되어 있지 않습니다. 빠른 시작은 공개 코드만 사용합니다.

| | 공개 소스 · 0.6.0 | 개인 실사용 버전 · 2.9.1 |
|---|---|---|
| 게임 제작 | 기획, 작업 조율, Unity, 입력을 담당하는 스킬 4개 | 스킬 9개와 선택형 전문 자료, 검증 조건을 포함한 카탈로그 65개 항목 |
| 분석 | 기획 검토와 프로젝트별 검사 | 자동화, 문맥 선택, 계산 범위를 제한한 전략 탐색용 플랫폼 MCP 도구 3개 |
| Unity | Bridge 도구 정의 50개, `Content-Length` 방식 | 도구 정의 55개, `Content-Length` 및 줄바꿈 기반 JSON-RPC |
| 작업 방식 | CLI, 프로젝트 상태, 검증 보고서 | 호환 호스트에서 모델이 계획을 세우고 승인 범위 안에서 실행한 뒤 결과 검토 |

## 기획 문장 한 줄을 실제 플레이로 확인하기

**“플레이어가 모든 회수 대상에 도달할 수 있어야 한다.”** 방이 그래프에서 서로 연결돼 있어도 플레이어는 벽을 바라보며 시작하거나 좁은 출입구를 놓칠 수 있습니다. 목표 근처까지 갔는데 상호작용이 안 될 수도 있습니다.

| 시작 지점에서 본 화면 | 시선을 돌린 뒤의 화면 |
|:---:|:---:|
| ![시작 지점에서 좁은 통로를 바라보는 1인칭 화면](plugins/ainvil/reports/visual_review/screenshots/procedural_1226226135_spawn_initial.png) | ![노란 표시가 보이는 넓은 공간](plugins/ainvil/reports/visual_review/screenshots/procedural_1296144439_after_mouse_look.png) |

두 화면은 절차적으로 생성한 **서로 다른 맵**에서 찍은 Unity 화면입니다. 수정 전후를 비교한 사진이 아닙니다. 별도의 [Dungeon Recovery 사례](docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md)에서는 고정 시드 3개 각각에서 목표 3곳 모두에 도달할 수 있음을 확인했습니다. 그래도 화면을 보고 판단할 질문이 하나 남습니다. *처음 플레이하는 사람도 어디로 가야 할지 알 수 있을까요?*

## 빠른 시작

### 1. 공개 프로토타입 살펴보기

Git과 `fetch`를 내장한 최신 Node.js 환경을 준비합니다. 아래 명령은 Unity 프로젝트나 플러그인 설치 없이 실행할 수 있습니다.

```sh
git clone https://github.com/AnchobyKim/AInvil.git
cd AInvil
node plugins/ainvil/cli/ainvil-cli.mjs help
node plugins/ainvil/cli/ainvil-cli.mjs status
```

도움말에 `AInvil CLI Prototype`이 표시되는지 확인합니다. `status`는 저장소에 포함된 작업 상태와 보고서를 읽습니다. 현재 실행 중인 Unity Editor를 조회하거나 내 프로젝트를 검증하는 명령은 아닙니다.

<details>
<summary><b>2. Codex에서 스킬 4개 사용하기</b></summary>

로컬 플러그인을 지원하는 호스트에서 [로컬 마켓 등록 안내](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually)를 따릅니다. 새로 복제한 저장소의 `.agents/plugins/marketplace.json`에서 다음과 같이 플러그인을 가리킬 수 있습니다.

```json
{
  "name": "ainvil-local",
  "plugins": [{
    "name": "ainvil",
    "source": { "source": "local", "path": "./plugins/ainvil" },
    "policy": { "installation": "AVAILABLE", "authentication": "ON_INSTALL" },
    "category": "Productivity"
  }]
}
```

한 곳에만 등록합니다. 파일이 이미 있다면 덮어쓰지 말고 기존 목록에 항목을 병합하세요. 저장소에서 호스트를 다시 열고 **ainvil-local**에서 **ainvil**을 설치한 뒤 [스킬 4개](plugins/ainvil/skills)가 표시되는지 확인합니다. 지원 여부는 호스트마다 다릅니다. 예전 설치 스크립트는 개인 설정과 캐시를 변경할 수 있으며 이 방식에서는 필요하지 않습니다.

처음에는 자신의 게임 기획서(GDD)를 제공하고 검토만 요청해 보세요.

> 파일을 수정하지 말고 이 기획서를 검토해 줘. 언제나 같은 행동이 유리해 보이는 선택지를 하나 찾아서 반례를 제시하거나, 판단하려면 어떤 정보가 더 필요한지 알려 줘.

</details>

<details>
<summary><b>3. Unity 프로젝트 복제본 연결 후 수정 전에 확인하기</b></summary>

1. 프로젝트 복제본에서 Package Manager → **Add package from disk**로 [Bridge의 package.json](plugins/ainvil/unity-package/Packages/com.codex.unity-bridge/package.json)을 선택합니다. 패키지에 명시된 최소 버전은 Unity 2021.3이며 모든 Editor 버전과의 호환을 보장하지는 않습니다.
2. 컴파일이 끝나면 대상 Editor에서 **Tools → Codex Unity Bridge → Start Server**를 선택합니다. 기본 로컬 포트는 해당 인스턴스 하나만 사용하도록 합니다.
3. PowerShell에서 아래 명령으로 Editor 상태를 읽습니다.

```powershell
$response = Invoke-RestMethod -Uri 'http://127.0.0.1:17777/rpc' -Method Post -ContentType 'application/json' -Body '{"method":"unity_get_status","params":{}}'
$response.result | Select-Object projectPath, activeScene, unityVersion, isCompiling
```

`projectPath`가 대상 프로젝트의 `Assets` 폴더를 가리키고 현재 씬도 일치하는지 확인합니다. 하나라도 다르면 중단하세요. HTTP 응답은 Editor가 요청을 받았다는 뜻이지 **MCP(Model Context Protocol) 연결까지 확인했다는 뜻은 아닙니다.**

4. MCP를 연결할 때는 특정 PC에 맞춰진 루트 설정 대신 [플러그인 설정](plugins/ainvil/.mcp.json)을 확인합니다. 공개 [Node 서버](plugins/ainvil/mcp-server/server.mjs)는 표준 입출력에서 `Content-Length`를 지원하는 클라이언트가 필요합니다. 줄바꿈 방식만 지원하는 클라이언트로는 연결할 수 없습니다. 변경을 승인하기 전에 호스트에서 `unity_get_status`와 `unity_compile_status`를 조회하세요. 작업을 마치면 **Stop Server**로 종료합니다.

</details>

## 요청 예시

답에 따라 실제 결정이 바뀔 만한 질문 하나로 시작해 보세요. 필요한 규칙, 파일, 화면을 함께 제공합니다. 실제 Editor 조작에는 연결과 해당 변경에 대한 권한이 필요합니다.

| 작업 | 이렇게 요청해 보세요 |
|---|---|
| 시스템 설계 | “지금 돈을 쓸지 다음 스테이지를 위해 모을지 고민되는 정비소를 설계해 줘. 서로 다른 선택이 유리해지는 두 턴을 예로 들어 줘.” |
| 밸런스 | “공개된 규칙만 사용해서 한 번 다시 굴릴 때와 그대로 둘 때의 기대 보상을 비교해 줘. 확률과 가정도 보여 줘.” |
| Unity 구현 | “이 씬 복제본의 스위치에 재사용 대기시간을 추가해 줘. 점수 코드는 건드리지 말고 저장 후 다시 열어서 값도 확인해 줘.” |
| 플레이테스트 | “시작을 눌러도 반응이 없어. 입력, 버튼 이벤트, 게임 상태를 따로 추적하고 실제로 어디까지 관찰했는지 알려 줘.” |
| UI | “두 화면을 비교해 줘. 처음 하는 사람이 생산이 멈춘 이유를 알 수 있을까? 판단 근거가 되는 화면 영역도 짚어 줘.” |
| 3D 아트 | “이 소품을 게임 카메라 거리에서 Blender와 Unity로 비교해 줘. 면을 늘리기 전에 크기, 재질 반응, 실루엣부터 확인해 줘.” |
| 픽셀 아트 | “카메라가 움직이면 아이콘이 떨려 보여. 원본 픽셀, 임포트 설정, UI 배율을 확인하고 가장 작은 수정으로 시험할 방법을 제안해 줘.” |

위 문장은 모델에 전달하는 요청 예시입니다. 각 작업을 자동 실행하는 명령어는 아닙니다. 이미지를 제공해 검토받을 때는 Blender 자동 연결이 필요하지 않습니다. 아래의 전략 탐색기는 개인 실사용 버전에만 포함됩니다.

## 아키텍처

**2.9.1**에서는 모델이 추가 조사, 수정 제안, 재계획 중 필요한 행동을 고릅니다. 작업 계약에는 허용 범위와 권한, 반드시 확인할 항목을 기록합니다. 문구 수정은 파일 차이만 확인해도 되지만, 입력 오류를 고쳤다면 실제 게임 반응까지 확인해야 합니다.

```mermaid
flowchart TB
  H["Codex / 모델 호스트"] --> C["모델 주도 Core · 작업 계약"]
  C <--> S["스킬과 선택한 전문 자료"]
  C --> P["플랫폼 MCP"]
  P --> A["전략 탐색"]
  C --> U["Unity Bridge"]
  U --> E["Unity Editor"]
  H -.-> X["외부 도구 · Blender, 빌드 호스트"]
  E --> R["실행 근거와 검토"]
  A --> R
  X -.-> R
  R --> H
```

각 구성 요소의 역할을 나타낸 그림으로, 모든 요청이 이 순서를 따라야 하는 것은 아닙니다. 점선은 외부 도구를 사용한 경로입니다. 일부 개발 시험에서는 모델과 호스트를 직접 연결하지 않고 요청과 결과를 수동으로 중계했습니다. 이 저장소의 구현은 [공개 프로토타입 아키텍처](docs/ainvil/ARCHITECTURE.md)를 참고하세요.

### 스킬과 전문 지식

| 적용 버전 | 스킬별 역할 |
|---|---|
| 공통 | `orchestrator`는 작업 순서와 인계를 조율하고 `gdd-agent`는 핵심 루프, 성장, 경제 구조를 검토합니다. |
| 공통 | `unity-agent`는 Editor 작업을 담당하고 `input-agent`는 장치 입력부터 실제 게임 반응까지 추적합니다. |
| 2.9.1 | `game-systems`는 상태 전이, `game-feel`은 타이밍과 피드백을 검토합니다. `qa-root-cause`는 원인 후보를 구별할 시험을 설계합니다. |
| 2.9.1 | `deterministic-content-qa`는 재현 가능한 이벤트 기록을 대조합니다. `face-asset-qa`는 3D 에셋의 물리적인 면과 게임의 논리 값이 일치하는지 확인합니다. |

픽셀 아트 전달이나 화면 검토 등 작업에 맞는 자료를 선택할 수 있습니다. 카탈로그 65개 항목이 독립 에이전트 65개를 뜻하지는 않으며, 매번 모두 읽는 것도 아닙니다.

### Unity와 전략 분석 활용 사례

Bridge는 프로젝트·씬 조회, 오브젝트·컴포넌트 편집, 에셋·재질, UI·애니메이션, Play Mode·입력, 컴파일·테스트 관련 도구를 제공합니다. 개인 실사용 버전에는 UI 레이아웃 작업 4개와 콘텐츠 처리 도구 1개가 추가됐습니다. **도구 목록에 나타나는 것과 전체 기능의 실행 검증은 다릅니다.**

- **예보가 생존보다 기록에 영향을 주는 경우.** 전력 관리 게임 *심야 배전실*에서 미래 예보를 쓰지 않는 전략은 분석 조건 720개 중 719개에서 승리했습니다. 예보를 쓰면 720개 모두에서 승리했고, 기대 출고량은 95.07에서 98.88로 올랐습니다. 승률만 봤다면 놓쳤을 차이입니다. 게임 규칙과 대조한 계산 결과이며 사용자 플레이 실험 결과는 아닙니다.
- **렌더만으로 알 수 없는 임포트 문제.** K-17 측정기는 외부 제작 도구인 Blender에서 렌더를 검토한 뒤 Unity에서 재질, 거리별 LOD, 충돌을 별도로 확인했습니다. Blender에서 잘 보인다고 Unity에서도 제대로 작동하는 것은 아니기 때문입니다.

## 지원 범위와 검증 근거

| 상태 | 범위 |
|---|---|
| **지원** | 공개 CLI 조회와 스킬 소스. 별도의 2.9.1 설치 환경에서는 플러그인 432개 파일이 배포 명세와 일치했으며 활성 Bridge로 Unity 6000.6.8f1의 프로젝트와 컴파일 상태를 조회했습니다. |
| **조건부 지원** | Editor 조작은 전송 방식, 프로젝트 구성, 권한에 따라 달라집니다. 가상 입력은 Input System 1.20.1 전용 구성에서 확인했습니다. 정확 전략 계산은 검토된 공개 게임 상태 모델과 제한된 탐색 범위가 필요합니다. |
| **실험 단계** | 특정 호스트와 프로젝트에서의 모델 주도 수정·빌드·재플레이, 독립 검토, 체크포인트 복구. |
| **아직 미지원** | 네이티브 모델 연결, 클라우드 에이전트 자동 연결, 모든 입력 방식 지원, 임의 프로젝트의 자동 재개, 범용 완전 자율 게임 제작. |

전략 분석 호출과 독립 검산은 2.9.0에서 수행했고 2.9.1 전환 후 새로 반복하지 않았습니다. 플랫폼 MCP 응답 프로세스와 실행 스크립트 경로의 직접 연결은 확인하지 못했습니다. 실제 모델 토큰 절감과 통계적 모델 성능 우위도 입증되지 않았습니다.

## 문서

[Core](plugins/ainvil/core) · [스킬](plugins/ainvil/skills) · [CLI](plugins/ainvil/cli) · [Unity 패키지](plugins/ainvil/unity-package) · [검증](docs/ainvil/VALIDATION.md) · [릴리스 단계](docs/ainvil/RELEASE_LEVELS.md)

**다음 개선 후보:** 간단한 작업의 절차 축소, 문맥 선택 효율, 셰이더·소스 탐색, 독립 검토 연결, 입력·실행 환경 호환성 확대, 재현 가능한 평가입니다.

**기여 안내:** 문제를 제보할 때 공개 코드 리비전, 호스트와 Editor 버전, 최소 재현 절차, 예상 동작과 실제 결과를 포함해 주세요. 로그와 화면에서는 비공개 프로젝트 정보를 제거해 주세요.

**라이선스:** [플러그인 명세](plugins/ainvil/.codex-plugin/plugin.json)에는 MIT가 표시돼 있습니다. 이 저장소에는 전체에 적용되는 별도 라이선스 파일이 없습니다. 코드나 에셋을 재배포하기 전에 적용 조건을 확인하세요.
