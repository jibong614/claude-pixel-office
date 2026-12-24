# Claude Pixel Office

Claude Code 세션을 미니어처 픽셀 사무실로 보여 주는 Windows 프로그램(WPF + WebView2, .NET 8).
세션 = 직원, 작업 폴더 = 팀 구역, 서브에이전트 = 인턴. 지금 하는 일은 자세·모니터·말풍선으로 표시.
다른 AI 도구(Claude 데스크톱·Cursor·Windsurf·Antigravity 는 MCP, ChatGPT 등은 창에 붙여넣기)도 직원으로 보인다.
사용법·구조는 [README.md](README.md), 휴대폰 연결은 [docs/MOBILE.md](docs/MOBILE.md).

## 이어서 작업할 때 (사람·AI 모두)
- 개발하는 PC 에는 개인 개발 기록 `docs/HANDOFF.md`(공개 안 함)가 있다. 있으면 **먼저 읽는다** — 지금 상태·사용자 결정·함정·시험 방법.
- 작업을 마치면 그 0절 "작업 내역"에 날짜·버전·한 일·남은 일을 한 줄 더하고, 바뀐 사실은 주제별 절에 고쳐 넣는다. 인수인계 문서를 따로 새로 만들지 않는다.

## 어디에 무엇이
- 사무실 화면·설정·휴대폰 화면은 모두 `wwwroot/office.js`(캔버스·패널·설정 `SETTINGS` 배열) + `office.css`. C# ↔ 화면은 화면이 `{cmd}`, C# 이 `{type}`
- 바탕화면 위젯·미니바·산책 모드는 `WidgetWindow.cs`, 트레이에서 바로 여는 설정 창은 `SettingsWindow.cs`
- MCP 서버(`HookServer` 의 `/mcp` 와 `ClaudeOffice.exe --mcp`)·AI 도구 연결은 `Mcp/`
- `app.json` 의 저장 이름(`WidgetWindow`·`PetWindow`·`MiniBarWindow` 등 `JsonPropertyName`)은 바꾸지 않는다 — 바꾸면 사용자의 창 위치가 사라진다

## 버전
- 버전은 `src/ClaudeOffice/ClaudeOffice.csproj` 의 `<Version>` 하나가 원본이다(창 제목 `… v1.9.49`, exe 파일 버전, 앱 안 업데이트 비교).
  셋째 자리는 두 자리로 쓴다(1.9.99 다음은 2.0.00).
- 올릴 때 [docs/CHANGELOG.md](docs/CHANGELOG.md) 맨 위에 그 버전에서 바뀐 것을 적는다.
- 휴대폰 화면은 앱과 따로 배포되므로 `wwwroot/office.js` 의 `PAGE_VERSION` 에도 같은 버전을 적는다(다르면 빌드가 멈춘다). 설정 맨 위에 보인다.
- 같은 파일의 업데이트 뉴스(`UPDATE_NEWS`) 맨 위에도 그 버전의 소식을 쉬운 말로 한국어·영어 한 건 적는다(없으면 빌드가 멈추고, 날짜가 CHANGELOG 와 다르면 시험이 실패한다).

## 작업 규칙
- 화면을 바꿨으면 빌드 후 `tools/capture.ps1` 로 캡처해 **직접 눈으로 확인**한다(견본 `--demo` + 실제 세션 둘 다).
  캡처 두 장을 시간차로 찍어 비교하면 "상태가 안 바뀌는" 류의 버그가 잡힌다.
- **시험 창은 작업 중인 화면에 띄우지 않는다**: capture.ps1·pagetest.ps1 은 앱을 `--offscreen`(화면 밖·포커스 없음·작업표시줄 없음)으로 띄운다.
  ✕ 는 숨기기라서 시험 앱은 `ClaudeOffice.exe --exit`(같은 `CLAUDEOFFICE_DATA_DIR`)로 끝낸다.
- 시험은 임시 데이터 폴더(`CLAUDEOFFICE_DATA_DIR`)로 한다 — 평소 쓰는 화면 설정·휴대폰 연결 열쇠를 건드리지 않게.
  자동 실행 시험은 `CLAUDEOFFICE_RUN_KEY` 로 시험용 레지스트리 키에 — 실제 시작 프로그램 목록은 건드리지 않는다.
- 클릭·입력이 필요한 화면(설정 등)은 `tools/pagetest.ps1` 로 JS 단계를 돌려 결과와 캡처를 확인한다(실제 마우스 안 씀).
  주소를 옮긴 다음에는 `@sleep` 단계를 넣는다(페이지 안에서 기다리면 응답이 사라져 멈춤).
- 휴대폰 연결은 `tools/fake-rtdb.py`(가짜 무료 서버, 화면에서 `cloud-setup` 명령으로 연결) + `pagetest.ps1 -Mobile -DataDir` 로 시험한다.
  무료 서버(`CloudConfig.RelayProjectId` — 모두가 함께 쓰는 Firebase 프로젝트, 주소·웹 앱 키는 공개 값)의 규칙은 `mobile/database.rules.json`, 올리기는 `tools/deploy-rules.ps1`(관리자).
  시험으로 무료 서버에 올렸다면 끝낼 때 휴대폰 연결을 꺼서(끄면 올린 요약을 지운다) 남기지 않는다.
- 대화 기록 해석 로직을 바꿨으면 `dotnet run --project tools\watchtest` 로 실제 기록에 대한 결과를 확인한다
  (`-- --phrases 200`: 말풍선 문구 점검, `-- --hooks 30`: 훅 수신 점검).
- 단위 시험은 `dotnet test tests\ClaudeOffice.Tests -c Release "/p:OutputPath=<임시>\bin\" "/p:IntermediateOutputPath=<임시>\obj\"` —
  출력 폴더를 따로 두면 실행 중인 앱이 있어도 파일 잠금(MSB3026) 없이 돈다.
- `~/.claude/settings.json` 같은 **Claude Code 전역 설정은 사용자 확인 없이 바꾸지 않는다**(훅 연동 포함).
  다른 AI 도구의 MCP 설정 파일(`claude_desktop_config.json`·`~/.cursor/mcp.json` 등)도 사용자가 설정에서 연결을 누를 때만 쓴다.
  훅 시험은 `claude -p --settings <임시파일> --no-session-persistence` 나 `watchtest --setup`(복사본 폴더)으로 한다.
  앱으로 훅·휴대폰 지시를 시험할 때는 `CLAUDE_CONFIG_DIR`(임시 설정 폴더)과 `CLAUDEOFFICE_HOOK_PORT`(예: 47899)를 함께 바꿔 실제 앱(47821)·실제 설정과 겹치지 않게 한다.
  시험용 `claude` 의 기록이 실제 `~/.claude/projects` 에 남지 않게 한다(정션으로 잇지 말 것).
  **시험용 `claude` 에 실제 로그인 정보(`~/.claude/.credentials.json`)를 복사해 쓰지 않는다** — 토큰이 갱신되며 원래 파일의 토큰이 무효가 되어 사용자의 Claude Code 로그인이 풀린다.
  Git Bash 가 있는 PC 에서 PowerShell 판 훅을 시험하려면 `CLAUDEOFFICE_HOOK_SHELL=powershell`.
- 훅 명령 글자(`HookSetup` 의 원격 명령)를 바꾸면 이미 연결한 사용자는 앱을 켤 때 `UpgradeRemote` 가 새 명령으로 바꿔 끼운다(같은 포트의 Claude Office 줄만).
  명령이 조금만 달라도 모두 다시 쓰이므로 꼭 필요할 때만 바꾸고, Git Bash 판과 PowerShell 판을 함께 고쳐 둘 다 시험한다.
- 견본 데이터·스크린샷·주석 예시에는 실제 회사·프로젝트·세션 이름을 쓰지 않는다(가상의 이름 acme 등).
- 주석·문서는 한국어. 코드 주석은 "왜"를 적는다.
- 화면 글꼴은 맑은 고딕이라 `\`가 `₩`로 그려진다 — 경로는 `/`로 바꾸거나 고정폭 글꼴(`.mono`)로 표시.
- 한글이 든 `tools/*.ps1` 은 UTF-8 **BOM** 으로 저장한다(Windows PowerShell 5.1 은 BOM 없는 파일을 시스템 코드 페이지로 읽는다).
- 화면 문구는 개발 용어 대신 쉬운 말로(예: 훅 → Claude Code 연결, 자리 비움 원격 → 휴대폰 지시·승인). 손으로 켜고 끄는 버튼보다 저절로 되는 쪽을 먼저 찾는다.
