<h1 align="center"><img src="docs/readme/overview.svg" alt="AInvil" width="1080"></h1>

<p align="center"><strong>규칙을 설계하고, 선택을 검산하고, Unity에서 확인하세요.</strong></p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1">2.9.1 다운로드</a> ·
  <a href="#빠른-시작">빠른 시작</a> ·
  <a href="docs/readme/INSTALL.ko.md">설치 안내</a>
</p>

AInvil은 게임 규칙을 검토하고, 전략을 비교하고, Unity에서 실제로 무슨 일이 일어났는지 확인하는 Codex용 도구입니다. 에디터가 필요한 작업에서만 Unity를 연결하세요.

## 실제 사례

### 예보를 보면 최선의 행동이 달라질까?

AInvil을 켠 Codex에서 아래 요청을 복사해 보세요.

```text
파일을 수정하지 말고 AInvil 전략 분석 도구를 사용해 주세요.
건조한 날과 비 오는 날의 확률은 각각 절반입니다.
플레이어는 정확한 예보를 본 뒤 열거나 덮습니다. 건조한 날에는 열어야,
비 오는 날에는 덮어야 이깁니다. 선택하면 게임은 끝납니다.
항상 열기와 예보에 따라 선택하기의 정확한 승률을 비교하고,
항상 열기가 실패하는 경우 하나를 보여 주세요.
도구 호출 결과인지 직접 계산한 결과인지 구분해 주세요.
```

**2.9.1 실제 계산 결과: 항상 열기 1/2, 예보에 따라 선택하기 1/1.** 비가 오면 항상 열기는 실패합니다. 공개 전략 분석 도구에서 Unity를 실행하지 않고 상태 5개의 예제로 재현한 결과입니다. [같은 예제 실행하기](docs/readme/FIRST_RUN.ko.md#unity-없이-전략-탐색-시험하기).

## 빠른 시작

1. **받기:** [AInvil-2.9.1.zip](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-2.9.1.zip)을 받습니다. [SHA-256 확인](docs/readme/INSTALL.ko.md#1-배포-파일-받고-확인하기) 후 새 폴더에 풀고 아래 명령을 실행하세요. `"version":"2.9.1"`이 표시되어야 합니다.

   ```powershell
   node .\plugins\ainvil\cli\ainvil-cli.mjs --version
   ```

2. **Codex에서 켜기:** 신뢰하는 시험용 저장소에서 [압축을 푼 플러그인을 로컬 마켓에 등록](docs/readme/INSTALL.ko.md#2-codex에서-플러그인-켜기)합니다. 데스크톱 앱을 재시작하고 해당 로컬 마켓의 **ainvil**을 선택합니다. 새 채팅에서 **2.9.1**과 **스킬 9개**를 확인하세요.
3. **필요할 때 Unity 연결:** 새 프로젝트 또는 복제본의 `Packages` 폴더에 내장 Bridge를 넣습니다. 컴파일 뒤 **Tools → Codex Unity Bridge → Start Server**를 선택합니다. 수정에 앞서 프로젝트 경로, 현재 씬, 컴파일 상태를 읽어 달라고 하세요. [패키지 경로와 연결 확인 방법 →](docs/readme/INSTALL.ko.md#3-unity-프로젝트-복제본-연결하기)

검증 환경은 **Windows x64 / Node.js v24.15.0**입니다. 최신 버전은 [2.9.1 릴리스](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1)와 [버전별 소스](releases/2.9.1)에 있습니다. 저장소 루트의 `plugins/ainvil`과 `UnityPackage`는 구버전 참고 자료입니다.

## 이렇게 써 보세요

| 작업 | 준비할 입력 또는 요청 | 받을 수 있는 결과 |
|---|---|---|
| **기획 검토** | 기획서 초안이나 게임 규칙. 어느 선택이 항상 유리한지 물어보세요. | 판단에 쓴 가정, 찾은 반례 또는 플레이테스트 제안. Unity 에디터 없이 가능. |
| **전략·밸런스 분석** | 상태, 행동, 확률, 플레이어가 볼 수 있는 정보. | 전략별 승률과 발견한 실패 경로. 정확 계산은 지원되는 유한 상태 모델에서 가능. |
| **Unity 제작** | 연결된 씬 복제본과 “점수는 그대로 두고 스위치에 쿨다운을 추가해 줘” 같은 요청. | 승인된 수정과 저장·재열기·값 재확인 결과. Bridge 연결과 쓰기 승인 필요. |
| **입력·화면 검토** | 재현 가능한 클릭, 실제 화면 캡처 또는 플레이 거리에서 볼 소품. | 입력·UI·게임 상태를 나눠 본 진단이나 실제 화면에 근거한 개선안. 실시간 입력 검증 범위는 프로젝트에 따라 다름. |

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

**실제 Unity 읽기 검증.** 설치된 2.9.1 Bridge로 격리된 **Unity 6000.6.8f1** 프로젝트와 컴파일 상태를 조회해 **오류 0건**을 확인했습니다. 씬을 수정하거나 새로 컴파일하거나 플레이한 시험은 아닙니다. [읽기 전용 연결 확인 방법](docs/readme/INSTALL.ko.md#3-unity-프로젝트-복제본-연결하기).

[2.9.1 상세 검증 및 지원 한계](docs/readme/VERIFICATION.ko.md) · [이전 Dungeon Recovery 사례](docs/ainvil/CASE_STUDY_DUNGEON_RECOVERY.md)

## 문서

[설치 및 무결성 확인](docs/readme/INSTALL.ko.md) · [첫 실행과 문제 해결](docs/readme/FIRST_RUN.ko.md) · [릴리스 노트](https://github.com/AnchobyKim/AInvil/releases/tag/v2.9.1) · [이전 검증 기록](docs/ainvil/VALIDATION.md)

문제를 제보할 때 AInvil·호스트·Unity 버전, 최소 재현 절차, 예상 동작과 실제 결과를 적어 주세요. 개인 경로와 프로젝트 정보는 제거하세요. [플러그인 명세](releases/2.9.1/plugins/ainvil/.codex-plugin/plugin.json)에는 MIT가 표시돼 있으며, 저장소 전체에 적용되는 별도 LICENSE 파일은 없습니다.
