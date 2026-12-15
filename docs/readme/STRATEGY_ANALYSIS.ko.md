# 전략 분석

[한국어 README](../../README.ko.md) · [English](STRATEGY_ANALYSIS.md) · [아키텍처](ARCHITECTURE.ko.md) · [첫 실행](FIRST_RUN.ko.md#unity-없이-전략-탐색-시험하기)

AInvil의 전략 도구는 **공개 상태로 모델링한 게임 규칙**을 계산합니다. 한 가지 행동 순서로 모든 경우에 이길 수 있는지, 정보를 보고 행동을 바꾸면 어떤 이점이 있는지, 고정 전략이 어느 경로에서 실패하는지 확인할 수 있습니다. 정확 계산도 입력으로 정의한 게임 모델에만 해당합니다. Unity 실행이나 실제 플레이 감각을 대신 검증하지 않습니다.

## 상태 5개 예제: 예보에 맞춰 행동을 바꿀까?

예보를 확인하면 건조 또는 비가 각각 ½의 확률로 나옵니다. 건조하면 열기, 비가 오면 덮기가 성공합니다. 행동 비용과 중간 보상은 0입니다. 성공은 1점, 실패는 0점을 줍니다.

```mermaid
flowchart LR
  S["예보 확인"]
  D["건조 (½)"]
  W["비 (½)"]
  Win["성공 · 보상 1"]
  Lose["실패 · 보상 0"]
  S --> D
  S --> W
  D -->|"열기"| Win
  D -->|"덮기"| Lose
  W -->|"열기"| Lose
  W -->|"덮기"| Win
  classDef good fill:#18704D,color:#fff,stroke:#18704D
  classDef bad fill:#9B4136,color:#fff,stroke:#9B4136
  class Win good
  class Lose bad
```

| 행동 규칙 | 정확 승률 | 기대 순보상 | 실패 경로 한 가지 |
| --- | ---: | ---: | --- |
| 관찰 후 항상 열기 | ½ | ½ | 비 → 열기 → 실패 |
| 관찰 후 항상 덮기 | ½ | ½ | 건조 → 덮기 → 실패 |
| 건조하면 열고, 비가 오면 덮기 | 1 | 1 | 이 그래프에서는 없음 |

두 고정 행동열과 적응형 정책을 **2.9.1 배포본 플랫폼 서버의 stdio 경로**에서 검증했습니다. Codex·Unity는 실행하지 않았습니다. 세 정책 모두 기대 비용 0과 기대 행동 수 2가 나왔습니다. 실패 경로는 발생 가능한 사례 한 가지이지, 실패 전체를 표본화한 결과나 플레이테스트 결과가 아닙니다.

## 공개 MCP 분석 모드

| 모드 | 그래프 외에 필요한 값 | 의미 |
| --- | --- | --- |
| `adaptive` | 없음 | 현재 공개 정보에 따라 행동을 골라 승률을 최대화합니다. |
| `fixed-policy` | `policy`: 모든 의사결정 상태의 상태/행동 쌍 | 사전에 지정한 상태별 정책을 평가합니다. 새 정책을 탐색하지 않습니다. |
| `fixed-sequence` | `sequence`: 순서대로 나열한 행동 ID | 상태를 무시하고 깊이별로 정해진 행동을 평가합니다. 행동 불가나 누락은 정상 패배로 집계하지 않습니다. |
| `compare` | `sequence` | 같은 그래프에서 고정 행동열과 승률 최적 적응형 정책을 계산합니다. 하나의 선언된 시나리오이며 시드 모집단 비교가 아닙니다. |
| `enumerate` | `length`: 1~16 | 해당 길이의 행동열을 실행 한도 안에서 탐색합니다. 조기 종료 뒤 실행되지 않는 접미부도 다른 행동열로 세며, 별개 정책의 수는 아닙니다. |

### 정확 계산과 목적 함수

[`strategy-search.mjs`](../../releases/2.9.1/plugins/ainvil/core/strategy-search.mjs)는 상태를 제한된 깊이까지 탐색하고, 동일 상태·깊이의 계산을 다시 쓰도록 저장합니다. 로컬 기대 보상 목적에서는 누적 순보상도 상태 구분에 반영합니다. [정확 계산 모듈](../../releases/2.9.1/plugins/ainvil/core/exact-balance.mjs)은 정수 가중치로 확률을 만들고 분수로 합산합니다. 목표 값이 같을 때는 첫 행동이 선택되므로, 보상이 더 큰 쪽을 자동으로 우선하지 않습니다.

**공개 MCP는 적응형 정책의 승률을 최대화**합니다. 선택 정책의 기대 순보상(중간 보상 − 비용 + 종료 보상), 기대 비용·행동 수를 분수로 반환하지만, 기대 보상 최적화는 별도 목적 함수입니다. 이 목적은 **신뢰된 로컬 JavaScript 모듈**에서 선택할 수 있으며 공개 MCP 입력 필드는 아닙니다.

`EXACT`는 선언된 모델의 계산이 완료됐다는 뜻입니다. 한도에 닿으면 `INCONCLUSIVE`, 잘못된 모델이나 고정 행동은 `INVALID`로 구분합니다. MCP 입력, Worker 지문, 시간 제한, 취소는 분석 결과와 별도로 실패할 수 있습니다. 중단된 탐색에서 이기는 전략을 발견하지 못했다고 그 전략이 없다고 판단할 수 없습니다.

## 공개 입력과 실행 한도

[플랫폼 스키마](../../releases/2.9.1/plugins/ainvil/mcp-server/platform-server.mjs)의 입력은 `adapterId`, `adapterHash`, `mode`, `publicState`, `budget`입니다. 등록된 `public-graph-v1`과 설치한 도구 스키마의 지문을 사용합니다. 플랫폼이 [Worker](../../releases/2.9.1/plugins/ainvil/core/public-graph-worker.mjs) 지문을 검사하고 Worker가 계산 의존 모듈 5개를 묶은 지문을 검사합니다. 임의 코드·파일 경로·동적 import를 받지 않습니다.

- **공개 그래프:** `information: "fully-public"`, 시작점은 의사결정 상태입니다. 선언 상태 최대 64개, 서로 다른 행동 ID 8개, 행동당 결과 16개, 전체 간선 256개입니다. 결과의 양의 정수 가중치를 합으로 나눠 확률을 만듭니다. 도착 상태·비용·보상이 같은 결과는 가중치를 합쳐 제출합니다.
- **계산 예산:** 여섯 필드는 모두 필요하며 양의 정수입니다. 시행당 상태·깊이 조합 최대 512개, 탐색 간선 4,096개, 계산 연산 150,000개, 깊이 16입니다. 묶음당 시행 256회, Worker 시작을 포함한 전체 시간은 5,000ms까지입니다. 그래프에 선언한 상태 수와 실제 펼쳐서 계산한 상태 수는 다릅니다.
- **실행 한계:** 입력 JSON 32KiB, Worker 결과 128KiB, 서버의 동시 전략 Worker 최대 2개입니다. 시간 제한과 취소는 Worker를 중단할 수 있습니다. V8 힙·스택 제한은 OS 프로세스 메모리 총량을 의미하지 않습니다.
- **정보 가정:** 상태에 이름을 붙였다고 플레이어가 실제로 그 정보를 본 것은 아닙니다. 행동 시점에 볼 수 있는 상태와 합법 행동만 사용하세요. 미래 주사위, 게임 내부 난수나 숨은 적 상태에 접근하는 정책은 실제 가능한 플레이로 볼 수 없습니다. 일반적인 부분 관측 게임 최적화는 이 인터페이스의 지원 범위가 아닙니다.

### 예제 그래프 입력

`compare` 모드의 `publicState`에 사용합니다. 항상 덮는 정책과 비교하려면 `sequence`의 두 번째 값만 `cover`로 바꿉니다.

```json
{
  "information": "fully-public",
  "start": "forecast",
  "states": [
    {"id":"forecast","actions":[{"id":"observe","outcomes":[{"to":"dry","weight":1,"cost":0,"reward":0},{"to":"wet","weight":1,"cost":0,"reward":0}]}]},
    {"id":"dry","actions":[{"id":"open","outcomes":[{"to":"success","weight":1,"cost":0,"reward":0}]},{"id":"cover","outcomes":[{"to":"failure","weight":1,"cost":0,"reward":0}]}]},
    {"id":"wet","actions":[{"id":"open","outcomes":[{"to":"failure","weight":1,"cost":0,"reward":0}]},{"id":"cover","outcomes":[{"to":"success","weight":1,"cost":0,"reward":0}]}]},
    {"id":"success","win":true,"reward":1},
    {"id":"failure","win":false,"reward":0}
  ],
  "sequence": ["observe", "open"]
}
```

예제에 충분한 예산:
```json
{ "maxStates": 64, "maxEdges": 256, "maxOperations": 4096,
  "maxDepth": 4, "maxTrials": 8, "wallMs": 5000 }
```

오프라인 실행에도 [체크섬을 확인한 릴리스 ZIP](INSTALL.ko.md)을 권장합니다. Git 작업 트리에서 줄바꿈을 바꾸면 같은 내용처럼 보여도 지문이 달라집니다. Windows에서 LF가 CRLF로 변환된 체크아웃은 `StrategyAdapterMismatch`였고, 같은 버전의 ZIP 원본 바이트에서는 정상 동작했습니다. 오류가 나면 배포본과 실제 로딩한 경로를 확인하세요. 지문 자체를 재설정하는 방식으로 해결하지 않습니다.

## 실제 기획에서 쓰는 법

먼저 “예보가 승률을 바꾸는지, 점수만 바꾸는지”처럼 구체적인 질문을 정합니다. 지금 승인된 규칙에서 합법 행동, 종료 조건, 공개 정보, 사건 가중치를 옮깁니다. 계산으로 찾은 반례를 실제 게임이나 결정론적 엔진에서 대표 사례로 재현합니다. 규칙 모델의 계산 결과, 실제 엔진과의 일치, 사람이 플레이하며 느낀 품질은 각각 기록하세요.

