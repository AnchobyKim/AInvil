# AInvil 2.9.1 설치 안내

[AInvil로 돌아가기](../../README.ko.md) · [English](INSTALL.md) · [첫 실행과 문제 해결](FIRST_RUN.ko.md)

설치에는 릴리스 ZIP을 사용하세요. Git 작업 트리에서 LF가 CRLF로 변환되면 참조 파일의 고정 지문이 달라질 수 있습니다. 압축을 푼 플러그인의 줄바꿈을 일괄 변환하지 마세요.

## 1. 배포 파일 받고 확인하기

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

## 2. Codex에서 플러그인 켜기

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

데스크톱 앱을 완전히 종료한 뒤 다시 실행합니다. 플러그인 디렉터리에서 로컬 **ainvil-local** 마켓을 선택해 **ainvil**을 설치하거나 활성화하세요. 시험용 저장소에서 새 Codex 채팅을 시작해 **2.9.1**과 [스킬 9개](../../README.ko.md#이렇게-써-보세요)가 보이는지 확인합니다. 구버전의 스킬 4개만 보이면 캐시를 건드리기 전에 선택된 마켓과 플러그인 경로부터 확인하세요.

플러그인에 등록된 MCP 서버는 두 개입니다. **`ainvil-platform`**은 플랫폼 도구 3개를, **`unity-bridge`**는 Editor 도구 정의 55개를 노출합니다. 플러그인이 목록에 보이는 것만으로 실제 연결을 확인할 수는 없습니다. Unity를 실행하지 않고 먼저 [공개 상태 전략 분석 예제](FIRST_RUN.ko.md#unity-없이-전략-탐색-시험하기)를 시도해 보세요.

## 3. Unity 프로젝트 복제본 연결하기

1. 압축을 푼 패키지의 `plugins/ainvil/unity-package/Packages`에 있는 `com.codex.unity-bridge` 폴더를 **신규 또는 복제 Unity 프로젝트**의 `Packages` 아래에 복사합니다. 패키지 파일의 위치는 `Packages/com.codex.unity-bridge/package.json`입니다. [별도 Bridge ZIP](https://github.com/AnchobyKim/AInvil/releases/download/v2.9.1/AInvil-Bridge-2.9.1.zip)은 동일 구현을 담고 있으므로 둘 중 하나만 사용하세요. 프로젝트에 기존 Bridge가 있다면 버전과 호환 조건을 확인하기 전에는 교체하지 마세요.
2. 컴파일이 끝나면 대상 Editor의 **Tools → Codex Unity Bridge → Start Server**를 선택합니다. 기본 주소는 `http://127.0.0.1:17777/rpc`입니다. 그 포트는 대상 Editor 하나만 사용하도록 합니다.
3. **수정 없이** `unity_get_status`와 `unity_compile_status`를 조회해 달라고 요청합니다. 응답의 프로젝트 경로, 씬, 컴파일 상태가 맞는지 확인하세요. 다른 프로젝트 또는 Bridge에서 응답했다면 쓰기 작업을 허용하지 마세요. 마치면 **Stop Server**를 사용합니다.

Unity Bridge **0.7.0** 패키지에 명시된 최소 버전은 **Unity 2021.3**이며, 활성 Bridge의 실제 읽기 연동은 **Unity 6000.6.8f1**에서 검증했습니다. 이전 전용 입력 시험은 **Input System 1.20.1** 구성으로 수행했으며 모든 입력 방식을 검증한 것은 아닙니다. Editor에 직접 상태를 조회하거나 전송, 포트, 버전 문제를 확인하려면 [호환성 및 문제 해결 안내](FIRST_RUN.ko.md#unity-호환성과-연결-확인)를 참고하세요.
