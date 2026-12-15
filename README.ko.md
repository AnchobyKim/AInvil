# AInvil

[English](README.md) · **한국어** · [2.9.1 받기](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) · [빠른 시작](#빠른-시작) · [요청 예시](#요청-예시) · [아키텍처](#아키텍처)

**게임 기획 의도가 Unity에서 실제 플레이로 이어지는지 확인하는 Codex용 게임 개발 도구입니다.**

다음 턴의 예보를 알면 최선의 선택이 바뀔까요? 클릭 요청은 성공했는데 정작 게임 속 버튼은 반응하지 않은 건 아닐까요? AInvil은 게임 규칙, 코드, 실제 실행 상태를 대조해 이런 질문에 답할 수 있도록 돕습니다.

![기획 의도와 구현, 실행 검증을 연결하는 AInvil](docs/readme/overview.svg)

**최신 릴리스: [AInvil 2.9.1](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1).** 시작하려면 릴리스 ZIP을 받거나 [2.9.1 소스 스냅샷](releases/2.9.1)을 살펴보세요. 저장소 루트의 `plugins/ainvil`과 `UnityPackage`는 이전 버전의 참고 자료입니다. 2.9.1은 그 경로에서 설치하지 않습니다.

| 기능 | 할 수 있는 일 |
|---|---|
| **기획과 전문 지식** | 스킬 9개로 기획, 시스템, 게임 필, 아트 에셋, 구현, 입력, QA를 검토합니다. 카탈로그의 65개 항목은 선택형 자료와 검증 요건을 포함하며 독립 에이전트 65개를 뜻하지 않습니다. |
| **전략 분석** | 플레이어에게 공개된 게임 상태를 제한된 범위에서 탐색해 고정 정책과 상황에 대응하는 정책을 비교합니다. 플랫폼 MCP는 자동화, 문맥, 전략 탐색 도구 3개를 제공합니다. |
| **Unity 연동** | 프로젝트와 씬을 조회하고, 승인된 에셋과 컴포넌트를 다루며, 컴파일 및 Play Mode 상태를 확인합니다. Unity Bridge 0.7.0은 도구 정의 55개와 `Content-Length` 및 줄바꿈 기반 JSON-RPC를 지원합니다. |
| **실행 근거로 완료 판단** | 모델의 계획, 작업 요청, 검증된 결과를 구분합니다. 모델 주도 수정 및 플레이테스트에는 적절한 호스트, 프로젝트 구성, 권한이 필요합니다. |

## 빠른 시작

### 1. 압축을 풀기 전에 배포 파일 확인하기

신뢰할 수 있는 [2.9.1 릴리스](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1)에서 받으세요. 릴리스는 **Windows x64와 Node.js v24.15.0**에서 확인했습니다. 아래 CLI 확인에는 Git, Codex, Unity가 필요하지 않습니다.

[AInvil-2.9.1.zip](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-2.9.1.zip)과 [SHA256SUMS.txt](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/SHA256SUMS.txt)를 같은 폴더에 받습니다. 그 폴더에서 PowerShell을 열고 실행하세요.

```powershell
$expected = @(Get-Content -LiteralPath .\SHA256SUMS.txt | Where-Object {
  $_ -match '^[0-9a-fA-F]{64}\s+AInvil-2\.9\.1\.zip$'
})
if ($expected.Count -ne 1) { throw 'Expected one AInvil-2.9.1.zip checksum' }
$actual = (Get-FileHash -LiteralPath .\AInvil-2.9.1.zip -Algorithm SHA256).Hash
if ($actual -ne ($expected[0] -split '\s+')[0]) { throw 'SHA-256 mismatch. Do not extract.' }
'Checksum matches: AInvil-2.9.1.zip'
```

해시가 일치하면 지정된 ZIP을 새 폴더에 풉니다. 압축을 푼 폴더의 최상위에서 PowerShell을 열고 실행하세요.

```powershell
node .\plugins\ainvil\cli\ainvil-cli.mjs --version
node .\plugins\ainvil\cli\ainvil-cli.mjs help
```

버전 명령은 `"name":"ainvil"`과 `"version":"2.9.1"`이 담긴 JSON을 반환합니다. 이 명령은 압축을 푼 CLI만 확인하며, 실제 Codex 세션이 어떤 플러그인을 읽었는지는 확인하지 않습니다. 위 체크섬은 GitHub가 자동 생성한 소스 압축 파일에 적용되지 않습니다.

### 2. Codex에서 2.9.1 스킬 사용하기

로컬 플러그인을 지원하는 Codex 호스트에서 **신뢰하는 시험용 저장소**를 엽니다. **압축을 푼 2.9.1 ZIP**의 `plugins/ainvil` 폴더를 통째로 시험용 저장소의 `plugins/ainvil`에 복사하세요. 해당 저장소의 `.agents/plugins/marketplace.json`에서 `source.path`는 명세 파일이 있는 폴더가 아니라 **저장소 루트**를 기준으로 지정합니다. [OpenAI 로컬 마켓 등록 안내](https://developers.openai.com/plugins/build/plugins#install-a-local-plugin-manually)를 참고하세요.

<details>
<summary><b>마켓 설정 파일 예시</b></summary>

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

파일이 이미 있다면 덮어쓰지 말고 항목만 추가하세요. AInvil 등록은 사용할 복사본 한 곳만 유지합니다. 호스트의 플러그인 캐시를 직접 덮어쓰거나 저장소 루트의 구버전 설치기를 실행하지 마세요.

</details>

데스크톱 앱을 완전히 종료한 뒤 다시 실행합니다. 플러그인 디렉터리에서 로컬 **ainvil-local** 마켓을 선택해 **ainvil**을 설치하거나 활성화하세요. 시험용 저장소에서 새 Codex 채팅을 시작해 **2.9.1**과 아래의 스킬 9개가 보이는지 확인합니다. 구버전의 스킬 4개만 보이면 캐시를 건드리기 전에 선택된 마켓과 플러그인 경로부터 확인하세요.

플러그인에 등록된 MCP 서버는 두 개입니다. **`ainvil-platform`**은 플랫폼 도구 3개를, **`unity-bridge`**는 Editor 도구 정의 55개를 노출합니다. 플러그인이 목록에 보이는 것만으로 실제 연결을 확인할 수는 없습니다. Unity를 실행하지 않고 먼저 [공개 상태 전략 분석 예제](docs/readme/FIRST_RUN.ko.md#unity-없이-전략-탐색-시험하기)를 시도해 보세요.

### 3. 필요할 때만 Unity 연결하기

1. 압축을 푼 패키지의 `plugins/ainvil/unity-package/Packages`에 있는 `com.codex.unity-bridge` 폴더를 **신규 또는 복제 Unity 프로젝트**의 `Packages` 아래에 복사합니다. 패키지 파일의 위치는 `Packages/com.codex.unity-bridge/package.json`입니다. [별도 Bridge ZIP](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-Bridge-2.9.1.zip)은 동일 구현을 담고 있으므로 둘 중 하나만 사용하세요. 프로젝트에 기존 Bridge가 있다면 버전과 호환 조건을 확인하기 전에는 교체하지 마세요.
2. 컴파일이 끝나면 대상 Editor의 **Tools → Codex Unity Bridge → Start Server**를 선택합니다. 기본 주소는 `http://127.0.0.1:17777/rpc`입니다. 그 포트는 대상 Editor 하나만 사용하도록 합니다.
3. **수정 없이** `unity_get_status`와 `unity_compile_status`를 조회해 달라고 요청합니다. 응답의 프로젝트 경로, 씬, 컴파일 상태가 맞는지 확인하세요. 다른 프로젝트 또는 Bridge에서 응답했다면 쓰기 작업을 허용하지 마세요. 마치면 **Stop Server**를 사용합니다.

Unity Bridge **0.7.0** 패키지에 명시된 최소 버전은 **Unity 2021.3**이며, 활성 Bridge의 실제 읽기 연동은 **Unity 6000.6.8f1**에서 검증했습니다. 이전 전용 입력 시험은 **Input System 1.20.1** 구성으로 수행했으며 모든 입력 방식을 검증한 것은 아닙니다. Editor에 직접 상태를 조회하거나 전송, 포트, 버전 문제를 확인하려면 [호환성 및 문제 해결 안내](docs/readme/FIRST_RUN.ko.md#unity-호환성과-연결-확인)를 참고하세요.

## 요청 예시

모델이 판단하는 데 필요한 규칙, 파일, 화면을 함께 제공하세요. 실제 Editor 작업이 필요한 경우에만 연결합니다.

| 작업 | 이렇게 요청해 보세요 |
|---|---|
| 시스템 설계 | “지금 돈을 쓸지 다음 스테이지를 위해 모을지 고민되는 정비소를 설계해 줘. 서로 다른 선택이 유리한 두 턴을 보여 줘.” |
| 밸런스 | “공개된 규칙만 써서 다시 굴릴 때와 그대로 둘 때의 기대 보상을 비교해 줘. 가정과 확률, 결론이 바뀌는 경우를 알려 줘.” |
| Unity 구현 | “이 씬 복제본의 스위치에 재사용 대기시간을 추가해 줘. 점수 코드는 그대로 두고, 저장한 뒤 다시 열어서 값을 확인해 줘.” |
| 플레이테스트 | “시작을 눌러도 반응이 없어. 입력, 버튼 이벤트, 게임 상태를 따로 추적하고 실제로 어디까지 관찰했는지 알려 줘.” |
| UI | “두 화면을 비교해 줘. 처음 하는 사람이 생산이 멈춘 이유를 알 수 있을까? 판단 근거가 되는 화면 영역도 짚어 줘.” |
| 3D 아트 | “이 소품을 게임 카메라 거리에서 Blender와 Unity로 비교해 줘. 면을 늘리기 전에 크기, 재질 반응, 실루엣부터 확인해 줘.” |
| 픽셀 아트 | “카메라가 움직이면 아이콘이 떨려 보여. 원본 픽셀, 임포트 설정, UI 배율을 확인하고 가장 작은 수정으로 시험할 방법을 제안해 줘.” |

자연어 요청만으로 도구 접근 권한을 부여하거나 Blender를 자동으로 연결할 수는 없습니다. 정확한 전략 계산에는 지원 형식에 맞고 범위가 제한된 게임 모델이 필요합니다.

## 아키텍처

모델이 추가 조사, 수정 제안, 재계획 중 필요한 행동을 고릅니다. 작업 계약에는 범위, 권한, 반드시 확인할 항목을 명시할 수 있습니다. 문구 수정은 파일 차이 확인으로 충분할 수 있지만 입력 문제를 고쳤다면 게임이 실제로 반응했는지 확인해야 합니다.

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

구성 요소의 역할을 나타낸 그림으로, 모든 작업이 이 순서를 따르지는 않습니다. 점선 경로는 외부 도구가 필요합니다. 일부 개발 시험에서는 모델과 호스트 사이에서 요청과 결과를 수동으로 중계했습니다. 모델 직접 연결이나 클라우드 에이전트 자동 호출은 기본 구성에 포함되지 않습니다.

| 전문 스킬 | 역할 |
|---|---|
| `orchestrator`, `gdd-agent` | 작업 간 의존 관계를 조율하고 핵심 루프, 성장, 경제를 검토합니다. |
| `unity-agent`, `input-agent` | Editor 작업을 수행하고 장치 입력부터 실제 게임 반응까지 추적합니다. |
| `game-systems`, `game-feel`, `qa-root-cause` | 상태 전이, 타이밍과 피드백을 검토하고 원인 후보를 구별할 시험을 설계합니다. |
| `deterministic-content-qa`, `face-asset-qa` | 재현 가능한 이벤트 기록을 대조하고 3D 에셋의 실제 면과 게임의 논리 값이 일치하는지 확인합니다. |

## 기획 문장 한 줄을 실제 플레이로 확인하기

| 시작 지점에서 본 화면 | 시선을 돌린 뒤의 화면 |
|:---:|:---:|
| ![시작 지점에서 좁은 통로를 바라보는 1인칭 화면](plugins/ainvil/reports/visual_review/screenshots/procedural_1226226135_spawn_initial.png) | ![노란 표시가 보이는 넓은 공간](plugins/ainvil/reports/visual_review/screenshots/procedural_1296144439_after_mouse_look.png) |

“플레이어가 모든 회수 대상에 도달할 수 있을까?” 이전 [Dungeon Recovery 사례](docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md)에서는 고정 시드 3개 각각에서 목표 3곳에 모두 도달할 수 있음을 확인했습니다. 위 Unity 화면은 **서로 다른 절차 생성 맵**입니다. 수정 전후 비교나 2.9.1 회귀 시험이 아닙니다. 도달할 수 있다는 사실만으로 처음 하는 사람이 *어디로 가야 할지 알아볼 수 있는지*는 판단할 수 없습니다.

- **생존보다 기록에 더 큰 영향을 주는 예보.** *심야 배전실* 프로토타입에서 예보를 안 쓰는 전략은 분석 조건 720개 중 719개에서 승리했습니다. 예보를 쓰면 720개에서 승리했고, 기대 출고량은 95.07에서 98.88로 올랐습니다. 게임 규칙과 대조한 계산이며 참가자 플레이 실험이나 AI 모델 간 비교가 아닙니다.
- **렌더링과 임포트는 별개입니다.** K-17 측정기는 Blender 렌더를 보고 수정한 뒤 Unity에서 재질, 거리별 LOD, 충돌을 따로 확인했습니다. Blender 제작에는 별도 도구를 사용했으며 기본 Unity Bridge에 포함된 기능이 아닙니다.

## 지원 범위와 검증 근거

| 상태 | 범위 |
|---|---|
| **지원** | 배포된 CLI와 스킬, 플랫폼 MCP, 활성 Bridge 읽기 연동. 최종 설치에서 플러그인 432개 파일이 배포 명세와 일치했고, 스킬 9개가 선택됐으며 Bridge 도구 55개가 표시됐습니다. 활성 Bridge는 프로젝트와 컴파일 상태를 반환했습니다. |
| **조건부 지원** | 실제 수정과 플레이테스트는 호스트, 프로젝트, 권한에 따라 달라집니다. 가상 입력은 Input System 1.20.1 전용 구성에서 확인했으며 모든 입력 구성을 인증한 것은 아닙니다. 정확 전략 계산은 신뢰할 수 있고 지원 범위를 만족하는 공개 상태 입력이 필요합니다. |
| **실험 단계** | 특정 호스트와 프로젝트에서의 모델 주도 수정·빌드·재플레이, 독립 검토, 체크포인트 재개. |
| **아직 미지원** | 네이티브 모델 연결, 클라우드 에이전트 자동 연결, 모든 입력 방식 지원, 임의 프로젝트의 자동 재개, 범용 완전 자율 게임 제작. |

전략 분석 호출의 독립 검산은 활성 2.9.0 환경에서 진행했고, 2.9.1 전환 후 활성 설치에서는 반복하지 않았습니다. 이와 별도로 [전략 분석 예제](docs/readme/FIRST_RUN.ko.md#unity-없이-전략-탐색-시험하기)는 공개 2.9.1 스냅샷에서 Codex나 Unity 실행 없이 검증했습니다. 응답한 플랫폼 MCP 프로세스와 실행 스크립트 경로의 직접 연결 및 최종 활성 설치에서의 롤백은 미검증입니다. 실제 모델 토큰 절감 또는 통계적 성능 향상을 주장하지 않습니다.

## 문서

[릴리스 및 다운로드](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) · [2.9.1 소스](releases/2.9.1) · [2.9.1 스킬](releases/2.9.1/plugins/ainvil/skills) · [2.9.1 MCP 설정](releases/2.9.1/plugins/ainvil/.mcp.json) · [첫 실행 및 문제 해결](docs/readme/FIRST_RUN.ko.md) · [이전 버전 검증 자료](docs/ainvil/VALIDATION.md)

다음 개선 후보는 간단한 작업의 절차 축소, 문맥 선택 효율, 셰이더·소스 탐색, 독립 검토 연결, 입력·실행 환경 호환성 확대, 재현 가능한 평가입니다.

**기여 안내:** 문제를 제보할 때 제품 버전, 호스트와 Editor 버전, 재현 절차, 예상 동작과 실제 결과를 포함해 주세요. 로그나 화면에서는 비공개 경로와 프로젝트 정보를 제거해 주세요.

**라이선스:** [2.9.1 플러그인 명세](releases/2.9.1/plugins/ainvil/.codex-plugin/plugin.json)에는 MIT가 표시돼 있습니다. 저장소 전체에 적용되는 별도 LICENSE 파일은 없습니다. 코드나 에셋을 재배포하기 전에 적용 조건을 확인하세요.
