<h1 align="center"><img src="docs/readme/overview.svg" alt="AInvil" width="1080"></h1>

<p align="center"><strong>규칙을 설계하고, 선택을 검산하고, Unity에서 확인하세요.</strong></p>

<p align="center">
  <a href="https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1"><img alt="릴리스 v2.9.1" src="https://img.shields.io/badge/Release-v2.9.1-2563eb"></a>
  <a href="#빠른-시작"><img alt="Codex 로컬 플러그인" src="https://img.shields.io/badge/Codex-local_plugin-334155"></a>
  <a href="docs/readme/FIRST_RUN.ko.md#unity-호환성과-연결-확인"><img alt="Unity Bridge 0.7.0" src="https://img.shields.io/badge/Unity_Bridge-0.7.0-334155"></a>
  <a href="#검증한-범위"><img alt="표준 입출력 MCP" src="https://img.shields.io/badge/MCP-stdio-334155"></a>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1">2.9.1 다운로드</a> ·
  <a href="#실제-사례">실제 사례</a> ·
  <a href="#빠른-시작">빠른 시작</a> ·
  <a href="#이렇게-써-보세요">활용 방법</a> ·
  <a href="docs/readme/INSTALL.ko.md">설치 안내</a>
</p>


**AInvil은 게임 기획, 전략 분석, Unity 제작을 돕는 Codex용 도구입니다.** 규칙이 의미 있는 선택을 만드는지 검토하고, 프로젝트 복제본에서 바꿔 본 뒤 게임이 실제로 어떻게 반응했는지 확인할 수 있습니다. 기획 질문부터 시작하고, Editor가 필요할 때 Unity를 연결하세요.

> **이렇게 먼저 묻기:** “파일 수정 없이 이 정비소 규칙을 검토해 줘. 항상 같은 선택이 유리한지 보고, 반례나 플레이테스트 방법 하나를 알려 줘.”

## 실제 사례

### Unity · 플레이어가 정말 도달할 수 있을까?

| 첫 번째 맵: 시작 화면 | 두 번째 맵: 시선을 돌린 뒤 |
|:---:|:---:|
| ![시작 지점에서 좁은 통로를 바라보는 1인칭 화면](plugins/ainvil/reports/visual_review/screenshots/procedural_1226226135_spawn_initial.png) | ![노란 표시가 보이는 넓은 공간](plugins/ainvil/reports/visual_review/screenshots/procedural_1296144439_after_mouse_look.png) |

이전 [Dungeon Recovery 사례](docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md)에서는 고정 시드 3개마다 회수 대상 3곳에 모두 도달할 수 있었습니다. 위 Unity 화면은 **서로 다른 생성 맵**을 찍은 것으로, 수정 전후 비교나 2.9.1 회귀 시험이 아닙니다. 길이 있어도 처음 하는 사람이 그 길을 알아보기 어려울 수 있습니다.

### 전략 분석 · 예보를 보여 줄 가치가 있을까?

> 건조와 비는 같은 확률로 발생합니다. 건조하면 열기, 비가 오면 덮기가 이깁니다. 선택 전에 예보를 볼 수 있습니다.

| 항상 열기 | 예보에 맞춰 선택하기 |
|:---:|:---:|
| 승률 **1/2** | 승률 **1/1** |

공개 **2.9.1 전략 도구**로 상태 5개를 계산해 위 결과를 재현했습니다. Unity를 실행하지 않고 [같은 예제를 따라해 볼 수 있습니다](docs/readme/FIRST_RUN.ko.md#unity-없이-전략-탐색-시험하기). 입력한 규칙에 대한 계산이며 실제 플레이어가 선택을 이해하거나 재미있어하는지는 별도 검증이 필요합니다.

## 빠른 시작

1. **받기:** [AInvil-2.9.1.zip](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-2.9.1.zip)을 받습니다. [SHA-256 확인](docs/readme/INSTALL.ko.md#1-배포-파일-받고-확인하기) 후 새 폴더에 풀고 아래 명령을 실행하세요. `"version":"2.9.1"`이 표시되어야 합니다.

   ```powershell
   node .\plugins\ainvil\cli\ainvil-cli.mjs --version
   ```

2. **Codex에서 켜기:** 신뢰하는 시험용 저장소에서 [압축을 푼 플러그인을 로컬 마켓에 등록](docs/readme/INSTALL.ko.md#2-codex에서-플러그인-켜기)합니다. 데스크톱 앱을 재시작하고 해당 로컬 마켓의 **ainvil**을 선택합니다. 새 채팅에서 **2.9.1**과 **스킬 9개**를 확인하세요.
3. **필요할 때 Unity 연결:** 새 프로젝트 또는 복제본의 `Packages` 폴더에 내장 Bridge를 넣습니다. 컴파일 뒤 **Tools → Codex Unity Bridge → Start Server**를 선택합니다. 수정에 앞서 프로젝트 경로, 현재 씬, 컴파일 상태를 읽어 달라고 하세요. [패키지 경로와 연결 확인 방법 →](docs/readme/INSTALL.ko.md#3-unity-프로젝트-복제본-연결하기)

검증 환경은 **Windows x64 / Node.js v24.15.0**입니다. 최신 버전은 [2.9.1 릴리스](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1)와 [버전별 소스](releases/2.9.1)에 있습니다. 저장소 루트의 `plugins/ainvil`과 `UnityPackage`는 구버전 참고 자료입니다.

## 이렇게 써 보세요

| 작업 | 이렇게 요청할 수 있습니다 |
|---|---|
| **기획 및 시스템** | “기획서를 수정하지 말고 검토해 줘. 항상 유리해 보이는 선택을 찾아서 반례나 플레이테스트 방법을 제안해 줘.” |
| **밸런스 및 전략 분석** | “고정 행동과 플레이어에게 보이는 정보만 쓰는 전략을 비교해 줘. 고정 행동이 지는 경로가 있으면 보여 줘.” |
| **Unity 제작** | “이 씬 복제본의 스위치에 재사용 대기시간을 추가해 줘. 점수 코드는 건드리지 말고, 저장했다가 다시 열어서 값을 확인해 줘.” |
| **조작감 및 화면 가독성** | “클릭은 보냈는데 버튼이 안 눌렸어. 입력, UI, 게임 상태를 따로 추적해 줘.” 또는 “처음 하는 사람이 이 화면을 보고 생산이 왜 멈췄는지 알 수 있을까?” |
| **3D 및 픽셀 아트** | “게임 카메라 거리에서 이 소품을 Blender와 Unity로 비교해 줘.” 또는 “흐릿한 아이콘을 다시 그리기 전에 픽셀 아트 임포트와 UI 배율부터 확인해 줘.” |

**구성:** Codex가 작업을 선택하고 [전문 스킬](releases/2.9.1/plugins/ainvil/skills)이 관련 지식을 제공합니다. 작업 계약에는 권한과 필요한 검증 근거를 지정할 수 있습니다. [플러그인 설정](releases/2.9.1/plugins/ainvil/.mcp.json)은 자동화·문맥·전략 분석용 `ainvil-platform`과 로컬 Editor 작업용 `unity-bridge`를 연결합니다. 기획서 검토만 요청했다면 Editor나 전체 제작 파이프라인을 실행할 필요가 없습니다.

<details>
<summary><strong>전문 스킬 9개와 역할</strong></summary>

| 스킬 | 역할 |
|---|---|
| `orchestrator`, `gdd-agent` | 작업 순서를 조율하고 게임 루프, 성장, 경제를 검토합니다. |
| `game-systems`, `game-feel`, `qa-root-cause` | 규칙과 상태 변화, 타이밍과 피드백을 검토하고 오류 원인을 구별합니다. |
| `unity-agent`, `input-agent` | Editor에서 작업하고 입력부터 게임 반응까지 추적합니다. |
| `deterministic-content-qa`, `face-asset-qa` | 재현 가능한 이벤트를 대조하고 3D 에셋의 실제 면을 게임의 논리 값에 연결합니다. |

카탈로그의 **65개 항목**은 선택형 자료와 검증 요건을 포함합니다. 독립 에이전트 65개를 의미하지 않으며, 작업에 맞는 자료를 골라 사용합니다.

</details>

## 검증한 범위

| 확인 항목 | 근거 |
|---|---|
| **실제 Codex의 2.9.1** | 활성 플러그인의 **432개 파일**이 명세와 일치했고 **스킬 9개**가 선택됐습니다. |
| **플랫폼 및 Bridge 도구 목록** | 공개 스냅샷을 독립 실행했을 때 플랫폼 도구 **3개**와 Bridge 도구 **55개**가 표시됐습니다. Bridge 목록은 `Content-Length`와 줄바꿈 기반 JSON-RPC 양쪽에서 확인했으며 Unity는 실행하지 않았습니다. |
| **실제 Unity 읽기 연동** | 활성 Bridge가 격리된 **Unity 6000.6.8f1** 프로젝트와 컴파일 상태를 조회했습니다. 패키지의 최소 Unity 버전은 2021.3이며 그 사이 모든 버전에서 시험한 것은 아닙니다. |

<details>
<summary><strong>조건과 지원 한계</strong></summary>

- Editor를 변경하려면 대상 프로젝트와 Bridge가 맞는지 확인하고 권한을 승인해야 합니다. **도구 정의 55개**를 각각 실환경에서 실행한 것은 아닙니다. 이전 가상 입력 시험은 **Input System 1.20.1** 전용 구성이며 모든 입력 방식에 적용할 수는 없습니다.
- 활성 설치에서의 전략 분석 호출은 2.9.0에서 검증했습니다. 위 2.9.1 예제는 플랫폼 MCP만 별도 실행한 결과로, 활성 Codex 설치에서 새로 반복한 것이 아닙니다. 활성 플랫폼 MCP 프로세스와 실행 스크립트의 직접 연결, 최종 활성 제품의 롤백은 미검증입니다.
- 모델 주도 수정·빌드·재플레이와 체크포인트 재개는 특정 호스트와 프로젝트에서 시험했습니다. 기본 제품은 네이티브 모델 연결, 클라우드 에이전트 자동 호출, 임의 프로젝트 자동 재개, 범용 자율 게임 제작을 제공하지 않습니다. 실제 토큰 절감이나 통계적 모델 성능 우위도 입증되지 않았습니다.

</details>

## 문서

[설치 및 무결성 확인](docs/readme/INSTALL.ko.md) · [첫 실행과 문제 해결](docs/readme/FIRST_RUN.ko.md) · [릴리스 노트](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) · [이전 검증 기록](docs/ainvil/VALIDATION.md)

문제를 제보할 때 AInvil·호스트·Unity 버전, 최소 재현 절차, 예상 동작과 실제 결과를 적어 주세요. 개인 경로와 프로젝트 정보는 제거하세요. [플러그인 명세](releases/2.9.1/plugins/ainvil/.codex-plugin/plugin.json)에는 MIT가 표시돼 있으며, 저장소 전체에 적용되는 별도 LICENSE 파일은 없습니다.
