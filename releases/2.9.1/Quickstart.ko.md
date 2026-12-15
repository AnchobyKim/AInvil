# AInvil 2.9.1 · 휴대형 기본 제품 시작 안내

이 후보는 RC2에서 사용한 RC1 Rev2를 바탕으로 정리한 Windows용 휴대형 제품입니다. 정식 인증, 활성 설치, 전역 플러그인 등록, 배포 승인이 아닙니다. 작업별 승인과 증거 확인을 유지합니다.

## 지원 범위

기본 제품은 CLI와 일반 플랫폼 MCP 3종(ainvil_automation, ainvil_context, ainvil_strategy_search)을 포함합니다. 별도 Bridge는 승인된 프로젝트와 호환 설정에 한해 사용합니다. 실험 Runtime 자료와 개발자용 파일은 기본 폴더에 덮어쓰지 않습니다. 일반 프로젝트의 자동 재개나 자율 제작을 보장하지 않습니다. 설치 리허설용 이름에 남은 rc1 표식은 기존과의 호환용이며 제품 버전이 아닙니다. 제품 버전은 내부 AInvil-basic.manifest.json, 플러그인 manifest, CLI 및 플랫폼 MCP에서 대조하세요.

## 준비

- 검증 기준 Windows x64 / Node.js v24.15.0. 분리된 설치 리허설에는 Python 3.12 사용. 외부 서비스, 계정, 전역 MCP 등록이 필요하지 않습니다.
- ZIP과 분리된 설치 도구 portable.py를 신뢰 가능한 검토본에서 받고 각각 외부 SHA256SUMS.txt와 비교합니다. SHA-256은 무결성 확인용이지 서명이나 배포 인증이 아닙니다.
- 전용 빈 실험 폴더를 만들고 그 안에 내용이 AInvil-RC1-Rehearsal인 UTF-8 텍스트 .ainvil-rc1-lab을 둡니다. 기존 활성 설치 폴더나 사용자 프로젝트, 캐시 안에서는 실행하지 않습니다. 진행 중인 프로세스나 다른 작성자가 없어야 합니다.
- 타깃은 방금 만든 폴더 바로 아래의 전용 절대 경로입니다. 설치 스크립트와 ZIP은 타깃 바깥에 둡니다. 아래 값은 변수 자리 표시자입니다.

~~~powershell
python .\portable.py install $zip $cleanTarget --sha256 $approvedZipHash
python .\portable.py verify $cleanTarget
python .\portable.py upgrade $zip $separateRC3Target --sha256 $approvedZipHash
python .\portable.py verify $separateRC3Target
python .\portable.py rollback $separateRC3Target
~~~

install은 비어 있거나 없는 경로만, upgrade는 검증된 AInvil 2.8.0-rc.3 설치 ZIP의 파일 638개(한글 파일명은 CP949로 복원)가 모두 일치하는 독립 복제본만 허용합니다. 추가 파일·링크·불일치가 있으면 원본을 건드리지 않고 중단합니다. 새 패키지를 별도의 .rc1-stage 형제 디렉터리에서 검증하고 이전 트리를 .rc3-backup에 보관합니다. 이전 빈 디렉터리는 .rc1-empty로 남을 수 있습니다. 전환 중단 시 자동 재실행하지 마세요. 기존 타깃과 각 슬롯 내용을 확인하고, 이전본 백업이 유효하고 타깃이 없거나 현재 후보의 동결 명세가 확인될 때만 rollback을 사용하세요. .rc1-retired에는 이번 후보의 트리가 그대로 보관됩니다. 전환은 폴더별 이름 변경이므로 전체 과정이 단일 원자적 연산은 아닙니다. 이전 실행 기록·사용자 데이터·플러그인 캐시를 삭제하거나 혼합하지 않습니다. 활성 설치 프로그램이 아니라 격리형 포터블 도구입니다.

## 격리 제품 확인

~~~powershell
Push-Location (Join-Path $cleanTarget 'plugins\ainvil')
node .\cli\ainvil-cli.mjs --version
node .\cli\ainvil-cli.mjs help
node .\cli\ainvil-cli.mjs deployment-check --reference $trustedPluginDir --require-match
Pop-Location
~~~

$trustedPluginDir는 별도로 검증한 동일 후보의 plugins\ainvil 절대 경로입니다. deployment-check는 비교 범위만 점검합니다. 전체 확인은 반드시 portable.py verify를 사용합니다. release/rc-baseline/doctor 같은 기존 명령은 사용자 작업공간을 전제로 하며 활성 설치 인증이나 상태 변경을 승인하지 않습니다. 개발 회귀·특수 프로젝트용 명령에는 별도 개발 자료와 전용 환경이 필요합니다. 기존 사례의 탐색 경로나 시험 명령을 현재 실행 지시로 해석하지 마세요.

## 서비스와 권한

- plugins/ainvil/.mcp.json만 사용합니다. 기준 cwd는 플러그인 루트입니다. 루트의 구형 MCP 설정과 전역 설치기는 제외했습니다. 다른 설치본과 동일 키의 MCP 서버를 병합하지 마세요. 격리된 프로세스·구성별로 실행하고 초기화 응답, 실제 실행 경로 및 해시를 대조합니다.
- ainvil-platform: node ./mcp-server/platform-server.mjs (표준 입출력). 전략 분석은 등록된 공개 그래프 계약과 예산에 한정합니다. 비공개 상태의 미래 최적화 도구가 아닙니다.
- Unity Bridge: node ./mcp-server/server.mjs (표준 입출력). 별도 승인된 신규 프로젝트에만 unity-package/Packages/com.codex.unity-bridge를 프로젝트 Packages 아래 설치합니다. 기존 프로젝트의 Packages나 사용자 설정을 변경하지 않습니다. 기본 주소는 루프백 17777이므로 충돌 시 고유 포트를 확보하고 프로젝트의 리스너와 일치하는 UNITY_BRIDGE_URL을 해당 클라이언트 프로세스에만 명시합니다. 다른 프로세스가 포트를 소유할 때 절대 연결하지 않습니다. 프로젝트·인스턴스가 맞는지 읽기부터 확인하고 승인된 범위에서만 변경합니다. OS 보안·앱 승인 창은 사용자가 직접 처리합니다.
- 기본 제품에 동봉한 Bridge 소스는 실행 지문에 필요합니다. 동봉 자체는 프로젝트 설치가 아닙니다. 별도 Bridge ZIP은 동일 버전(0.7.0)의 소스와 MCP 서버를 재현한 부분 집합입니다. 0.7.0 문자열만으로 다른 가지의 호환성을 판단할 수 없습니다. package.json에 표시된 Unity 최소 버전은 실환경 인증 범위가 아닙니다.
- 선택형 문서 기획 서버는 별도 프로세스의 node ./mcp-server/platform-server.mjs --model-led-design 입니다. 기본 등록에 합치지 않습니다. 제품 내 opt-in 코드의 존재는 모델 연결, 승인, 실제 입력 검증 또는 Unity 편집 성공을 뜻하지 않습니다. 프로젝트별 호스트, 관찰 모듈, 연결된 승인과 신선한 실행 증거가 필요합니다. 실험 Runtime의 자동 재개, 미확정 효과 재실행은 허용하지 않습니다.
- 공식 Relay에 대한 과거 절대경로 예제·실행기는 이 패키지에서 제외했습니다. 기본 제품이 전역 Relay 설정을 변경하지 않습니다. 네이티브 모델 연동, 자동 하위 에이전트, 범용 포인터·모든 UI, 미확정 효과의 범용 복구, 완전 자율 제작, 실제 토큰 절감·통계적 품질 우위는 보증하지 않습니다.

