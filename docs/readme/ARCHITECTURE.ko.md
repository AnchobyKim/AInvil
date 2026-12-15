# 모델 주도 아키텍처

[한국어 README](../../README.ko.md) · [English](ARCHITECTURE.md) · [스킬 카탈로그](SKILL_CATALOG.md) · [Unity 도구](UNITY_TOOLS.md) · [전략 분석](STRATEGY_ANALYSIS.ko.md)

AInvil은 **Codex용 게임 개발 하네스**입니다. 사용자와 소통하고 모델을 실행하는 쪽은 Codex 같은 호스트입니다. AInvil은 모델이 참고할 전문 지식, 범위가 정해진 도구, 작업 결과를 확인할 계약을 제공합니다. 해결 방법은 모델이 고를 수 있지만, 권한을 스스로 얻거나 사용자가 확정한 설계를 바꾸거나 관찰하지 않은 동작을 통과로 판정할 수는 없습니다.

## 기본 제품과 선택형 프로필

```mermaid
flowchart TB
  H["Codex / 승인된 호스트: 모델과 사용자"]
  subgraph BASE["기본 배포의 설정"]
    SK["전문 스킬 9개"]
    P["ainvil-platform MCP"]
    C["CLI 및 프로젝트 작업공간"]
    W["유한 공개 상태 Worker"]
    B["Unity Bridge MCP · stdio"]
    U["프로젝트 로컬 Unity Editor · HTTP"]
    P -->|"automation / context"| C
    P -->|"strategy search"| W
    B <-->|"loopback RPC"| U
  end
  subgraph OPT["선택형 / 명시적으로 연결"]
    T["Task Contract / Plan Validator"]
    K["선택 문맥 + Ledger"]
    A["사전 지정 호스트 어댑터"]
    R["결과 근거 / 검토 / 재계획"]
    T <--> K
    T --> A --> R
    R -->|"남은 작업"| T
  end
  H --- SK
  H <-->|"stdio"| P
  H <-->|"stdio"| B
  H -.->|"명시적 프로필·호스트 연결"| T
  style BASE fill:none,stroke:#4F8F72,stroke-width:2px
  style OPT fill:none,stroke:#9672AE,stroke-width:2px,stroke-dasharray:5 4
```

화살표는 설정된 인터페이스입니다. 호스트가 스킬을 실제로 읽거나 서버에 연결해야 사용할 수 있습니다. 두 기본 MCP 등록만으로 선택형 런타임이 실행되는 것은 아닙니다. Unity 전용 호스트는 승인된 복제본, 실행·빌드 함수, 화면 관찰 수단을 직접 연결합니다. 모델 네이티브 호출이나 모든 Unity 도구의 자동 실행을 의미하지 않습니다.

| 구성 | 2.9.1의 역할 |
| --- | --- |
| Codex / 모델 호스트 | 사용자 요청을 해석하고 호스트·사용자가 허용한 도구를 선택합니다. 기본 패키지에는 자체 모델 제공자 런타임이 없습니다. |
| 스킬과 참조 | 기획, 조율, Unity 구현, 검증을 위한 진입 스킬 9개를 둡니다. 작업에 필요한 자료를 선택하지만 필수 계약은 생략하지 않습니다. |
| `ainvil_automation` | 지정 프로젝트·작업공간에서 등록된 CLI 작업을 수행합니다. 작업 큐, 의미 기록 큐, 제작 그래프·파이프라인, 복구와 제한된 검증 등을 지원합니다. 다른 모델을 자동으로 실행하지 않습니다. 독립 검토 작업을 명시적으로 선택하면 별도로 구성하고 승인한 검토 호스트를 사용할 수 있습니다. 목표 플레이테스트와 통합 검증 경로는 해당 범위와 `executeValidation: true`가 필요할 수 있습니다. 작업에 따라 데이터를 기록합니다. |
| `ainvil_context` | 프로젝트의 소스 인덱스와 의미 기록 큐를 갱신하고 오래된 의미를 제외한 문맥을 검색합니다. 작업공간 기록이 변경될 수 있습니다. 모델 주도 경로의 전문 지식 패킷 원장과 별개입니다. |
| `ainvil_strategy_search` | 프로젝트 경로나 Unity 없이 유한한 공개 상태 그래프를 계산합니다. 지정 Worker와 의존 지문을 확인하며 계산 범위가 제한됩니다. [전략 분석 문서](STRATEGY_ANALYSIS.ko.md)를 참고하세요. |
| `unity-bridge` | Node stdio 서버가 도구 55개를 선언하고 실제 Editor 작업은 프로젝트에 설치한 Bridge로 전달합니다. 호스트→Node는 줄바꿈 JSON-RPC 또는 `Content-Length`, Node→Editor는 로컬 HTTP입니다. 쓰기 전 실제 프로젝트·씬·구현 리비전을 확인합니다. |

출처: [기본 플러그인 설정](../../releases/2.9.1/plugins/ainvil/.mcp.json), [플랫폼 서버](../../releases/2.9.1/plugins/ainvil/mcp-server/platform-server.mjs), [Unity 서버](../../releases/2.9.1/plugins/ainvil/mcp-server/server.mjs). 연결 방법은 [설치 안내](INSTALL.ko.md)를 참고하세요. 패키지 설치나 도구 목록 확인은 실제 Editor 연결, 플레이, 권한을 입증하지 않습니다.

## 범위가 제한된 모델 주도 작업

1. **요청 책임자가 작업 계약을 만듭니다.** 프로젝트·인스턴스, 소스 리비전, 목표, 필요시 구현 지문, 확정 요구사항과 인수 기준, 담당자, 변경 허용·보호 경로, 도구와 권한, 필요한 증거 및 작업 예산을 묶습니다. [`model-led.mjs`](../../releases/2.9.1/plugins/ainvil/core/model-led.mjs)의 계약 생성과 검증이 기준입니다.
2. **모델이 계획을 제안합니다.** 검증기는 계약 지문, 파일·도구·권한 범위, 인수 기준, 선행 작업, 병렬 편집 충돌을 검사합니다. 계획 전용 모드의 `PlanValidated`는 실행이 없었다는 `NotRun` 상태와 함께 반환됩니다.
3. **해당하는 지식만 준비합니다.** [`phase3-context.mjs`](../../releases/2.9.1/plugins/ainvil/core/phase3-context.mjs)는 작업 단계, 명시한 범위, 필수 전문 의무에 따라 지문이 고정된 자료를 선택하고 문맥 원장과 패킷을 만듭니다. 누락되거나 변경된 필수 자료는 보류하고, 예산에 맞지 않는 필수 자료는 분할·전달을 확인하거나 보류합니다. 선택 자료는 시간·크기에 따라 생략될 수 있습니다. [`phase4-session.mjs`](../../releases/2.9.1/plugins/ainvil/core/phase4-session.mjs)의 전달 영수증은 모델이 읽고 이해했는지나 실제 토큰을 증명하지 않습니다.
4. **권한 확인, 실행, 검증을 분리합니다.** [호스트 어댑터](../../releases/2.9.1/plugins/ainvil/core/phase3-host.mjs)는 요청과 응답을 연결합니다. Core는 승인된 콜백만 사용하며 외부 효과 전 작업과 범위를 기록합니다. 적용 응답은 별도 증거와 일치해야 하고, 실행 여부가 불확실하면 자동 재실행하지 않습니다. 일반 Core의 오프라인 경로 자체는 실환경 실행이나 릴리스를 승인하지 않습니다.
5. **관찰 결과에 따라 다시 계획합니다.** 남은 작업은 예산과 범위 안에서 바꿀 수 있습니다. 이미 검증한 단계와 필수 판정 기준은 유지합니다. 이전 빌드나 화면, 확인되지 않은 콜백은 통과 근거가 아닙니다. 작업에 따라 사용자 승인, 독립 검토, 릴리스 판단은 별도로 필요합니다.

### 기본 MCP에 자동 등록되지 않는 프로필

| 선택형 프로필 | 가능한 범위와 조건 |
| --- | --- |
| [기획 문서 전용](../../releases/2.9.1/plugins/ainvil/core/product-design.mjs) | 별도의 `--model-led-design` 프로필에서 기본 도구 목록 대신 `ainvil_design_session`을 제공합니다. 공개 브리프 원문을 지문으로 묶고 정해진 분석을 실행하며, 검토 우선 흐름에서는 첫 제안이 충분하면 수정 없이 끝낼 수 있습니다. 운영자 중계이며 프로젝트 쓰기·플레이 검증은 하지 않습니다. |
| [Unity 검토·플레이테스트](../../releases/2.9.1/plugins/ainvil/core/product-unity.mjs) | `ainvil_unity_ui_review`, `ainvil_unity_playtest`는 호스트를 명시적으로 연결해야 합니다. 후자는 조사·화면 관찰·입력·복구성 수정 중 허용한 범위만 사용합니다. 제한된 소스 조사, 새 화면, 입력, 단일 파일 수정과 검증 빌드는 승인된 콜백에 달려 있습니다. 범용 Unity 제작 런타임이 기본 연결되는 구조는 아닙니다. |
| [플레이테스트 검증](../../releases/2.9.1/plugins/ainvil/core/playtest-harness.mjs) | 지정한 관찰과 상태 전이를 비교하고 수정 전후 근거를 기록할 수 있습니다. [워크플로 검증](../../releases/2.9.1/plugins/ainvil/core/workflow-policy.mjs)과 [독립 검토](../../releases/2.9.1/plugins/ainvil/core/independent-review.mjs)는 실행 응답과 구분하며 작업별로 필요한 확인이 다릅니다. |

## 근거가 확인하는 범위

| 확인한 것 | 의미 | 별도 확인이 필요한 것 |
| --- | --- | --- |
| 패키지 해시와 도구 목록 | 확인한 파일이 명세와 일치하고 서버가 도구를 선언함 | 의도한 프로세스·Editor·씬이 응답했는지 |
| 파일 변경, 씬 저장과 다시 읽기 | 지정한 파일과 속성이 저장돼 읽히는지 | 컴파일, 실행 반응 또는 실제 플레이 품질 |
| 컴파일·빌드 영수증 | 기록한 설정과 소스에서의 빌드 결과 | 플레이 시 입력 소비와 동작 |
| 입력 요청·UI 콜백 | 지정 경로로 요청을 전달하거나 핸들러를 호출했는지 | 플레이어 장치·포커스·레이캐스트·게임 상태 변화·복원 |
| 소스와 연결된 화면·상태 관찰 | 지정 실행 경로와 환경에서 관찰한 결과 | 범용 입력, 독립 검토, 릴리스 승인 |

최종 활성 2.9.1의 Unity 확인 범위는 특정 시험 프로젝트의 읽기 연결입니다. 이전 격리 시험의 쓰기·빌드·입력은 해당 당시 호스트의 근거로 남습니다. 네이티브 모델 연결, 일반 프로젝트의 자동 재개, 통계적 성능 향상은 입증하지 않았습니다. [검증 범위](VERIFICATION.ko.md)를 참고하세요.

