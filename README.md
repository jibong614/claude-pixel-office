<div align="center">

<img src="src/ClaudeOffice/wwwroot/icons/icon-192.png" width="96" height="96" alt="Claude Pixel Office">

# 🧑‍💻 Claude Pixel Office

**한국어** · [English](README.en.md)

[![Release](https://img.shields.io/github/v/release/jibong614/claude-pixel-office?color=7c3aed&label=Release)](https://github.com/jibong614/claude-pixel-office/releases)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-0078d4)](https://github.com/jibong614/claude-pixel-office)
[![.NET](https://img.shields.io/badge/.NET-8.0-512bd4)](https://dotnet.microsoft.com/download/dotnet/8.0)
[![Tests](https://img.shields.io/badge/Tests-277%20Passed-brightgreen)](tests/ClaudeOffice.Tests)
[![License](https://img.shields.io/github/license/jibong614/claude-pixel-office?color=green)](LICENSE)

**Claude Code뿐만 아니라 Google Antigravity, Cursor, Windsurf, ChatGPT 등 다양한 AI 코딩 어시스턴트가 지금 무엇을 하는지, 내 승인을 기다리는지 — 레트로 픽셀 사무실로 한눈에 모니터링하고 직접 지시하는 Windows 데스크탑 동반자입니다.**  
*멀티 AI 자동 출근 & 원클릭 창 포커스/지시 전달, 경량 HTTP MCP 서버, 턴테이블 절차적 Lo-Fi & YouTube 인기 코딩음악, 귀여운 고양이 키우기, 바탕화면 미니위젯, 모바일 원격 제어까지 지원합니다.*

[🚀 빠른 시작](#-빠른-시작) · [✨ 주요 기능](#-주요-기능) · [📸 스크린샷](#-스크린샷) · [🎮 조작법](#-단축키-및-화면-조작) · [📱 휴대폰 원격 제어](#-휴대폰-원격-제어-선택) · [📖 FAQ](#-자주-묻는-질문-faq)

<br/>

![사무실이 움직이는 모습](docs/screenshots/demo.gif)

🎮 **설치 없이 브라우저로 미리 보기**: **[https://jibong614.github.io/claude-pixel-office/?demo](https://jibong614.github.io/claude-pixel-office/?demo)**

</div>

> [!NOTE]
> 본 프로그램은 Anthropic과 공식적인 제휴가 없는 커뮤니티 오픈소스 도구입니다. Claude Code가 로컬에 기록하는 세션 대화 로그를 읽기 전용으로 안전하게 파싱합니다.

---

## 📸 스크린샷

### 💻 메인 화면
| 🧑‍💻 픽셀 오피스 모드 | 💼 비즈니스 대시보드 모드 |
| :---: | :---: |
| <img src="docs/screenshots/basic_office.png" width="460" alt="픽셀 오피스 모드"> | <img src="docs/screenshots/office_mode.png" width="460" alt="비즈니스 대시보드 모드"> |
| *세션별 픽셀 캐릭터, 책상, 인턴, 자율 행동 시각화* | *도트 없는 단일 다크톤(`#0d0f17`) 카드 그리드 전문 업무 뷰* |

### 📋 결재함 & 여러 직원에게 지시
| 📋 결재함 | 📢 여러 직원에게 지시 |
| :---: | :---: |
| <img src="docs/screenshots/inbox.png" width="460" alt="결재함"> | <img src="docs/screenshots/broadcast.png" width="460" alt="여러 직원에게 지시"> |
| *승인 요청, 물어본 것, 마친 일을 한곳에서 보고 바로 답하기* | *고른 직원들에게 같은 지시 — 언제 전달되는지 미리 보여 줌* |

### 🎵 힐링 코딩 BGM 플레이어 (내장 5곡 ⇄ YouTube 10곡)
| 🎹 내장 Lo-Fi 5곡 & 4대 악기 실시간 스택 믹서 | 📺 YouTube 인기 코딩음악 10곡 & 재생 목록 |
| :---: | :---: |
| <img src="docs/screenshots/bgm_internal.png" width="460" alt="내장 Lo-Fi 5곡 믹서"> | <img src="docs/screenshots/bgm_youtube.png" width="460" alt="YouTube 코딩음악 플레이어"> |
| *재즈 칠합·신스웨이브·보사노바·앰비언트·16비트 아케이드 4분 명곡 5선 + 4대 악기 실시간 온오프* | *조회수 높은 코딩음악 10곡 + ✓ 체크로 순차 재생 포함/제외 + 오른쪽 아래 플레이어 바* |

### 🛋️ 오피스 라이프 & 팀 현황판
| 🛋️ 가구 & 고양이 3단계 입양 상점 | 📋 팀 현황판 (누가 무슨 일을 하는지) |
| :---: | :---: |
| <img src="docs/screenshots/shop_storage.png" width="460" alt="인테리어 가구 & 고양이 상점"> | <img src="docs/screenshots/kanban_board.png" width="460" alt="팀 현황판"> |
| *11종 테마 배경(벚꽃·포레스트·석양 등), LP 턴테이블 기본 지급, 🐱 3단계 성장 고양이 & 10종 헤어스타일 커스텀* | *모든 직원의 맡은 일·지금 하는 일·진행 단계를 내 차례 / 일하는 중 / 쉬는 중으로* |

### 🏆 도전 과제 & 디테일
| 🏆 40종 도전 과제 도감 (코인 보상) | 🔍 직원 상세 서랍 패널 |
| :---: | :---: |
| <img src="docs/screenshots/achievements.png" width="460" alt="도전 과제 & 업적 시스템"> | <img src="docs/screenshots/panel.png" width="460" alt="직원 상세 패널"> |
| *달성하면 코인을 받고, 직원은 함께한 일만큼 승진* | *지금 하는 일, 지시, 마지막 답과 걸린 시간, 이번 지시에서 고친 파일* |

### 🪟 바탕화면 미니위젯 · 미니바 · 산책 모드
| 🪟 바탕화면 미니위젯 (크게·보통·작게) | 🏝️ 초슬림 미니바 | 🐾 산책 모드 |
| :---: | :---: | :---: |
| <img src="docs/screenshots/widget.png" width="300" alt="바탕화면 미니위젯"> | <img src="docs/screenshots/minibar.png" width="300" alt="초슬림 미니바"> | <img src="docs/screenshots/walk.png" width="300" alt="바닥 산책 모드"> |
| *모니터 위 식빵 굽기/배 깔고 마우스 잡는 🐱 대표 고양이 동반* | *화면에 떠 있는 44px 막대 — 세션 고르기·콘솔 점프·비상정지·위젯 복귀* | *미니미 뒤를 졸졸 따르는 대표 고양이 & 쪼그려 앉아 쓰다듬기 (하트 방울)* |

### 📱 휴대폰 원격 모니터링 & 승인
| 📱 모바일 실시간 사무실 | 🔍 승인 전 Git Diff 사전 검토 |
| :---: | :---: |
| <img src="docs/screenshots/mobile.png" width="240" alt="휴대폰 사무실"> | <img src="docs/screenshots/mobile-approve.png" width="240" alt="모바일 승인 및 Git Diff"> |
| *앱 설치 없이 QR 한 번으로 LTE/5G 어디서나 모니터링* | *수정될 코드 diff 확인 후 승인, 🎙️ 음성 지시, 🛑 긴급 중단* |

---

## ✨ 주요 기능

### 1. 🧑‍💻 직관적인 멀티 AI 세션 시각화 & 비즈니스 모드
- **멀티 AI 플랫폼 통합 (Claude Code, Antigravity, Cursor, Windsurf, ChatGPT)**: 여러 터미널과 AI 도구를 번갈아 확인할 필요 없이 가상 오피스 책상에 독립 캐릭터로 시각화합니다.
- **외부 AI 창 자동 포커스 & 직접 지시 전달**: 가상 사무실에서 특정 AI 직원에게 지시를 보내면 대상 AI 작업 창을 즉시 포커스하고 클립보드 복사 + `Ctrl+V` + `Enter`로 프롬프트를 자동 전달합니다.
- **내장 MCP 서버**: Claude 데스크톱·Cursor·Windsurf·Antigravity 같은 MCP 지원 도구가 작업 상태를 사무실에 보고하고, 사무실·휴대폰에서 보낸 지시를 받아 갑니다. 설정에서 버튼 하나로 연결합니다([연결 안내](#-claude-code--멀티-ai-연결-안내)).
- **실시간 작업 상태 말풍선**: 읽기(`Read`), 검색(`Grep/Glob`), 코드 작성(`Edit/Write`), 명령 실행(`Bash/PowerShell`), 웹 탐색 등 실제 동작을 친근한 한글 말풍선으로 표현합니다.
- **결재함 & 대화방**: 승인을 기다리는 직원은 빨간색, 일을 마친 직원은 노란색으로 보이고 📋 결재함에 모입니다. 답 끝에 "고칠까요?"처럼 물어본 것은 따로 모아 보여 주고, 그 자리에서 승인하거나 답할 수 있습니다. 대화방에서는 주고받은 대화를 메신저처럼 보고 바로 지시합니다.
- **진짜 끝났을 때만 "마침"**: 뒤에서 돌려 놓은 명령이나 인턴이 남아 있으면 끝날 때까지 기다렸다가 알립니다.
- **걸린 시간과 고친 파일**: 지시 하나에 얼마나 걸렸는지, 어떤 파일을 몇 줄 고쳤는지 직원 상세와 결재함에 나옵니다.
- **여러 직원에게 지시**: 직원이나 팀을 골라 같은 지시를 한 번에 보냅니다. 직원마다 언제 전달되는지, 실제로 전해졌는지 보여 줍니다.
- **자주 쓰는 지시**: ⭐에 저장해 한 번에 보냅니다. 최근 한 달 동안 3번 이상 친 짧은 지시는 저절로 목록에 나타납니다.
- **모든 대화에서 찾기 & 일 넘기기**: 사무실에 없는 지난 대화까지 지시와 답변을 찾아 앞뒤 대화를 펼쳐 봅니다. 한 직원이 하던 일은 받은 지시와 마지막 답변을 묶어 다른 직원에게 넘길 수 있습니다.
- **새 직원 부르기**: 폴더를 고르고 첫 지시를 쓰면 새 창에서 Claude Code를 엽니다. 하던 일을 새 Claude에게 넘길 수도 있습니다.
- **예약 지시**: 지시를 쓰고 ⏰를 누르면 정한 시각에 보냅니다(24시간 안, PC와 앱이 켜져 있을 때). 못 보냈으면 까닭을 알려 줍니다. 휴대폰에서도 걸고 취소할 수 있습니다.
- **진행 막대 & 휴게실·회의실**: 책상 위 막대가 파악 → 작업 → 보고로 채워집니다. Claude가 할 일 목록을 세우면 그 실제 단계가 나옵니다. 쉬는 직원은 휴게실로, 인턴과 일하는 직원은 회의실로 걸어갑니다.
- **근무 일지 & 연말 결산**: 오늘 일한 시간, 지시 횟수, 토큰과 공식 가격으로 셈한 API 환산 비용, 직원들이 일한 저장소에 남긴 커밋을 보고, 한 해의 기록을 돌아봅니다.
- **모던 클린 대시보드**: 픽셀 그래픽 대신 카드 그리드로 대화 상태와 터미널 점프를 한눈에 관리하는 비즈니스 모드(단일 다크톤 `#0d0f17`)를 지원합니다(⚙️ 설정 → 🏢 화면 & 테마 → 화면 동작 모드).

### 2. 🎵 힐링 코딩 BGM 플레이어 (내장 5곡 ⇄ YouTube 코딩음악)
- **5개 장르 극적 분리 & 4분 다단계 서사 전개**:
  - `[ 1 ] Midnight Coffee ☕` (72 BPM / 04:00): 재즈 칠합 (로즈 건반 + 비브라토 리드 + 더블베이스 + 바이닐 크랙클 & 스윙 붐뱁 드럼)
  - `[ 2 ] City Neon Drive 🌆` (116 BPM / 04:00): 80s 신스웨이브 (쏘우투스 브라스 + 16분 롤링 베이스 + 4-on-the-floor 킥 & 게이티드 스네어)
  - `[ 3 ] Sunny Bossa 🌿` (122 BPM / 04:01): 어쿠스틱 보사노바 (나일론 기타 스트럼 + 마림바/플루트 + 워킹 베이스 + 우든 림샷 & 마라카스)
  - `[ 4 ] Deep Orbit 🌌` (50 BPM / 04:00): 스페이스 앰비언트 (웜 스페이스 드론 + 크리스털 성간 차임 + 40Hz 서브 펄스 & 공간감 클릭)
  - `[ 5 ] Pixel Arcade 🕹️` (138 BPM / 04:00): 16비트 레트로 오락기 (칩튠 아르페지오 + 7.2Hz 비브라토 영웅 리드 + 슬랩 베이스)
- **4대 악기 실시간 스택 믹서**: 코드(화음), 멜로디(리드), 베이스(저음), 드럼(비트) 악기별 실시간 온/오프 토글.
- **YouTube 인기 코딩음악 10곡**: 조회수 높은 코딩 BGM 10곡 중에서 골라 듣고, `[ 내장 ⇄ YouTube ]` 원클릭으로 전환합니다.
- **수직 플레이리스트 & `✓` 체크 제어**: 곡별 `✓` 체크 버튼으로 다음 곡 순차 재생 포함/제외 제어 및 즉시 점프 지원.
- **오른쪽 아래 플레이어 바**: 음량·재생 목록을 바로 다루고 작게 접을 수 있습니다. 휴대폰 화면에서도 재생됩니다.

### 3. 🛋️ 오피스 라이프, 고양이 육성 & 팀 현황판
- **🪙 11종 테마 배경 & 인테리어 상점**: 🌸 벚꽃, 🌿 포레스트, 🌅 노을 바다, 📚 심야 도서관 등 11종 테마 배경과 LP 턴테이블 기본 지급, 마약 빈백, 아케이드 캐비닛 등 다양한 소품을 자유롭게 배치하고 기본 테마로 언제든 복귀할 수 있습니다.
- **🎨 10종 여성 헤어스타일 & 룩 커스터마이징**: 긴 생머리, 웨이브, 히피펌, 반묶음, 리본 헤어, 양갈래, 땋은머리, C컬 등 다채로운 헤어스타일을 주사위(🎲)로 손쉽게 전환할 수 있습니다.
- **🐱 고양이 3단계 성장 & 모니터 착석**: 아깽이 ➔ 캣초딩 ➔ 성묘로 성장하며, 책상과 모니터 위를 자유롭게 오가고 쓰다듬을 때 골골송과 함께 애정 어린 말풍선을 띄웁니다.
- **📋 팀 현황판**: 벽의 화이트보드를 누르면(단축키 K) 모든 직원을 내 차례 / 일하는 중 / 쉬는 중으로 나눠, 맡긴 일과 지금 하는 일, 진행 단계를 보여 줍니다.
- **🏆 40종 도전 과제 & 업적 도감**: 달성하면 코인을 받고, 직원은 지금까지 함께한 일만큼 승진합니다.
- **☕ 24시간 실시간 조명**: PC 시각과 동기화되어 낮/노을/야간/심야 스포트라이트 조명이 자연스럽게 전환됩니다.

### 4. 🪟 바탕화면 미니위젯 & 다이내믹 아일랜드
- **항상 위에 떠 있는 미니위젯**: IDE나 브라우저를 전체화면으로 사용해도 화면 구석에서 대표 직원의 상태를 살필 수 있습니다.
- **3단계 크기 조절 (크게 360px · 보통 300px · 작게 260px)**: ⚙️ 설정 → 🪟 바탕화면 위젯 → 위젯 크기. 폭을 줄여도 글자와 버튼이 알맞게 줄어듭니다.
- **초슬림 다이내믹 아일랜드 (미니바)**: 화면 상단에 44px 막대로 떠 있어 시야를 가리지 않으며, 마우스 호버 시 콘솔 점프, 비상정지, 위젯 복귀(`🪟` / `💼`) 버튼이 펼쳐집니다.
- **🐾 시메지(Shimeji) 와이드 산책 모드 & 🐱⭐ 대표 고양이 동반**:
  - 직원이 책상을 벗어나 화면 밑단을 자유롭게 산책합니다 (손 흔들기 👋, 생각에 잠기기 💡, 콧노래 🎵, 커피 마시기, 바닥에 앉아 쉬기, 기지개, 점프 등 10대 모션 및 13.5px/s 차분한 보행).
  - **랜덤 이동 & 행동 연속**: 벽과 벽만 단순 왕복하지 않고 화면 중간에서 1.8~4.2초간 멈춰 서서 다채로운 행동을 하거나 다른 행동으로 연속 전환(35% 확률)되는 자연스러운 힐링 산책.
  - **대표 고양이 지정**: 상점에서 원하는 고양이 카드의 `☆ 대표 지정` 버튼을 누르거나 설정에서 대표 고양이를 선택하면 미니위젯 모니터 위와 바닥 산책 모드에 항상 함께 동반합니다.
  - **모니터 위 대표 고양이**: 모니터 위에서 식빵 굽기, 배 깔고 모니터 내려다보기, 마우스 커서 따라 앞발 잡기 사냥 인터랙션, 그루밍, 골골송 반응!
  - **산책 모드 쓰다듬기 (`pet_cat`)**: 미니미 곁을 따르던 고양이가 발치로 다가오면 미니미가 가던 길을 멈추고 쪼그려 앉아 **고양이를 부드럽게 쓰다듬어주는 사랑스러운 모션**과 분홍빛 하트 방울(`💕`)이 피어오릅니다 (바닥 고양이 직접 클릭 시에도 즉시 쓰다듬기 발동).
- **💡 70종 개발자 밈 이스터에그**: 위젯의 💡 버튼을 누르거나 정해 둔 주기마다 캐릭터 머리 위 생각 말풍선에 개발 유머가 떠오릅니다.

### 5. 📱 휴대폰 원격 제어 — 외출 중에도 안전한 개발 지속
- **무설치 간편 연결**: PC에서 QR 코드 한 번만 스캔하면 모바일 브라우저로 즉시 연결됩니다 (로그인 불필요).
- **📱 모바일 화면 회전 최적화**: 스마트폰을 가로에서 세로로 돌려도 UI 축소 왜곡 없이 또렷하고 최적화된 뷰포트를 유지합니다.
- **🔍 승인 전 Git Diff 사전 검토**: 파일 수정 도구 요청 시, 변경될 코드 diff(`+N`, `-N`)를 모바일 아코디언으로 직접 확인하고 안전하게 [승인]할 수 있습니다.
- **🎙️ 음성 프롬프트 지시 (Voice-to-Prompt)**: 이동 중 마이크 버튼을 누르고 말하면 글자로 바뀌어 입력칸에 들어가고, [보내기]로 Claude에게 전달합니다.
- **연속 대화 이어가기**: 일이 끝난 직원에게 모바일로 새 지시를 보내면 쉬던 세션이 깨어나 같은 맥락에서 이어서 작업합니다.
- **❓ 객관식 질문 원터치 답변 & 🛑 긴급 작업 중단**: 질문 선택지를 터치해 바로 답하고, 작업이 엉뚱하게 흘러가면 🛑로 실행 중인 명령을 끊고 다음 도구 실행을 막습니다.
- **🔒 종단간 암호화 (AES-256-GCM)**: 무료 중계 서버를 거치지만 브라우저 로컬 키로 암호화되므로 서버나 제3자가 내용을 절대 열람할 수 없습니다.

### 6. ⚙️ 가볍고 견고한 네이티브 Windows 앱
- **트레이 단독 투명 설정창**: 작업표시줄 트레이 메뉴 우클릭 시 메인 대시보드 로딩 없이 820×680 단독 투명 모달만 가볍게 팝업됩니다.
- **가벼운 상주**: 대화 기록은 새로 늘어난 부분만 읽고, 창을 숨겨 두면 사무실을 그리지 않습니다.
- **277개 자동화 단위 테스트 전원 통과**: xUnit 으로 대화 기록 해석, 말풍선 문구, 오늘 통계, 위젯 배치, MCP, AI 플랫폼 연동, 업데이트 확인을 검사합니다.

---

## 🚀 빠른 시작

### 1. 설치하여 바로 실행 (권장)
셋 중 편한 방법 하나를 고르세요.
- **원클릭 설치기**: [ClaudePixelOffice-Setup.bat](https://jibong614.github.io/claude-pixel-office/ClaudePixelOffice-Setup.bat)을 받아 실행하면 `%LOCALAPPDATA%\ClaudePixelOffice` 에 설치하고 바탕화면·시작 메뉴 바로가기를 만듭니다(관리자 권한 필요 없음).
- **PowerShell 한 줄**: `irm https://jibong614.github.io/claude-pixel-office/install.ps1 | iex`
- **포터블 ZIP**: [Releases](https://github.com/jibong614/claude-pixel-office/releases)에서 최신 `ClaudePixelOffice-v*-win-x64.zip`을 받아 압축을 풀고 `ClaudeOffice.exe`를 실행합니다.

설치한 다음에는
1. 처음 실행하면 Claude Code와 **저절로 연결**됩니다(끄려면 ⚙️ 설정 → ⚡ AI & MCP 연동 → Claude Code 연결).
2. 평소처럼 터미널에서 Claude Code로 대화를 시작하면 사무실 책상에 직원이 나타납니다!
3. *(선택)* 휴대폰으로 보려면: 트레이 우클릭 ⚙️ 설정 → 📱 휴대폰 원격 → **[켜기] → [QR 보기]** 스캔.

> [!TIP]
> - **요구사항**: Windows 10/11, [WebView2 런타임](https://developer.microsoft.com/microsoft-edge/webview2/) (Windows 11은 기본 내장, .NET 별도 설치 불필요).
> - 미서명 바이너리로 인해 Windows SmartScreen 경고가 뜰 경우 **추가 정보 ➔ 실행**을 클릭하세요.
> - 새 버전 출시 시 앱 내에서 원클릭으로 간편하게 자동 업데이트됩니다.

### 2. 소스 코드에서 빌드
[.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)가 필요합니다.
```powershell
git clone https://github.com/jibong614/claude-pixel-office.git
cd claude-pixel-office
dotnet build ClaudeOffice.sln -c Release
src\ClaudeOffice\bin\Release\net8.0-windows\ClaudeOffice.exe
```

---

## 🎮 단축키 및 화면 조작

| 조작 | 기능 |
|:---|:---|
| **직원 클릭 / `1`~`9`** | 오른쪽 상세 서랍 패널 열기 (다시 누르면 닫힘) |
| **직원 더블클릭 / `Alt+1~9` / `J`** | 해당 세션의 콘솔(VS Code, Cursor, 터미널)로 **원클릭 점프** (`J` 는 지금 고른 직원) |
| **`/`** | 직원 빠른 검색 |
| **`I`** / **`C`** | 결재함 열기 / 지금 고른 직원의 대화방 열기 |
| **`F`** | 모든 대화에서 찾기(지난 대화 포함) |
| **`M`** | **바탕화면 미니위젯** 켜기/끄기 |
| **`W`** | 작게 보기(목록) 켜기/끄기 |
| **`R`** | 근무 일지(오늘 통계) |
| **`B`** | 고른 직원들에게 같은 일을 시키는 **여러 직원에게 지시** |
| **`N`** | 야간 당직 & 아침 브리핑 — 자리를 비운 사이 마친 일과 오류로 멈춘 일 |
| **`S` / 🪙 버튼** | 가구 & 고양이 상점 열기 |
| **`A` / 🏆 버튼** | 40종 도전 과제(업적) 도감 확인 |
| **`K` / 📋 화이트보드** | 팀 현황판 열기 — 누가 무슨 일을 하는지, 내 차례는 무엇인지 |
| **🛑 버튼** | 실행 중인 도구 프로세스 즉각 종료 및 **긴급 작업 중단** |
| **트레이 아이콘 우클릭** | **⚙️ 단독 투명 설정창 열기** / 🪟 미니위젯 켜기 / 끝내기 |

> 픽셀 오피스 ↔ 비즈니스 대시보드 전환은 ⚙️ 설정 → 🏢 화면 & 테마 → **화면 동작 모드**에서 합니다.

---

## 🔗 Claude Code & 멀티 AI 연결 안내

### 1. Claude Code 터미널 훅 연동 (권장)
처음 실행하면 로컬 `~/.claude/settings.json`에 아래 이벤트 훅을 저절로 등록합니다(설정에서 연결을 끊으면 다시 넣지 않습니다).

```
~/.claude/settings.json
  ├── PermissionRequest ➔ ✋ 승인 대기 실시간 감지 & 모바일 전달
  ├── Notification      ➔ 입력 및 알림 상태 정확한 수신
  ├── SessionEnd        ➔ 세션 종료 시 직원의 즉각적인 🚪 퇴근 처리
  ├── Stop/SessionStart ➔ 모바일 지시 수신 시 쉬던 세션 깨우기 (asyncRewake)
  └── PreToolUse        ➔ 🛑 비상정지 신호 감지 시 도구 실행 즉각 차단 (종료코드 2)
```

- 모든 통신은 `127.0.0.1` 로컬 루프백에서만 이루어지며, 프로그램이 꺼져 있어도 터미널에 에러를 남기지 않습니다.
- 연결을 끊으면 추가했던 훅 라인만 안전하게 원상 복구됩니다 (백업 파일 자동 생성).

### 2. Claude 데스크톱·Cursor·Windsurf·Antigravity (MCP 연동)
⚙️ 설정 → ⚡ **AI & MCP 연동**에서 쓰는 도구를 연결하면, 그 도구의 MCP 설정 파일에 Claude Pixel Office 를 넣어 줍니다(끊을 때도 같은 곳). 연결한 도구는 사무실에 직원으로 출근합니다.

| 도구 | 연결 방식 | 설정 파일 |
|:---|:---|:---|
| Claude 데스크톱 | `ClaudeOffice.exe --mcp` | `%APPDATA%\Claude\claude_desktop_config.json` |
| Cursor | `ClaudeOffice.exe --mcp` | `~/.cursor/mcp.json` |
| Windsurf | `ClaudeOffice.exe --mcp` | `~/.codeium/windsurf/mcp_config.json` |
| Google Antigravity | 주소 `http://127.0.0.1:47821/mcp` | `~/.gemini/config/mcp_config.json` |
| ChatGPT·DeepSeek 등 | MCP 없이, 지시를 그 프로그램 창에 붙여넣어 전달 | — |

- 손으로 넣으려면 아래 둘 중 그 도구가 받는 모양을 씁니다. Claude Office 가 켜져 있어야 동작합니다.
  ```json
  { "mcpServers": { "claude-pixel-office": { "command": "C:\\...\\ClaudeOffice.exe", "args": ["--mcp"] } } }
  ```
  ```json
  { "mcpServers": { "claude-pixel-office": { "url": "http://127.0.0.1:47821/mcp" } } }
  ```
- **제공 도구**:
  - `office_report_status`: 작업 상태 및 진척률을 픽셀 오피스에 실시간 보고
  - `office_check_instruction`: 오피스 또는 모바일에서 보낸 사용자 지시 확인
  - `office_get_status`: 현재 사무실 직원 및 환경 상태 조회

---

## 📱 휴대폰 원격 제어 (선택)

트레이 메뉴 ⚙️ 설정 → 📱 휴대폰 원격 → **[켜기] → [QR 보기]**로 바로 연결할 수 있습니다.

- **안전한 종단간 암호화 (E2EE)**: Google Firebase 무료 계층을 통해 전달되지만, 화면 요약 데이터는 기기 로컬에서 생성된 키(QR 코드의 `#` 해시 뒤에 존재하여 서버로 전송되지 않음)로 **AES-256-GCM** 암호화됩니다.
- **자동 자리 비움 감지**: PC 입력이 3분(설정에서 바꿈) 없거나 화면을 잠그면(`Win+L`), 또는 휴대폰 화면을 열어 둔 채 PC를 30초 넘게 안 쓰면 저절로 자리 비움이 되어 승인과 지시가 휴대폰으로 옵니다. 마우스·키보드를 움직이면 PC로 돌아옵니다.
- **원격 작업 관리**: 외출 중에도 코드 Diff 확인, 승인/거절, 음성 지시, 긴급 중단을 자유롭게 수행할 수 있습니다.
- 자세한 내용은 **[docs/MOBILE.md](docs/MOBILE.md)**를 참고하세요.

---

## 🛠️ 프로젝트 구조 & 기술 스택

```
src/ClaudeOffice/
  ├── Monitoring/     세션 기록 차분 감시(TranscriptWatcher), 도구 카탈로그, 스냅샷 빌더
  ├── Hooks/          로컬 루프백 훅 서버(HookServer), settings.json 안전 연동
  ├── Cloud/          모바일 요약 암호화 및 무료 중계(Firebase) 연동
  ├── Remote/         모바일 지시/승인/비상정지 중계 허브(RemoteHub)
  ├── Mcp/            내장 MCP 서버(McpServer), AI 플랫폼 연결(AiPlatformManager), Claude 데스크톱 연결 안내 창
  ├── WidgetWindow.cs 항상 위 투명 바탕화면 미니위젯 · 미니바 · 산책 모드
  ├── SettingsWindow.cs 트레이 전용 820×680 단독 투명 설정 윈도우
  ├── MainWindow.xaml 메인 WebView2 호스트 및 트레이 아이콘 관리
  └── wwwroot/        순수 HTML5 Canvas 픽셀 엔진 (office.js, office.css) · 휴대폰 페이지 · 소개 페이지 · 설치기
tests/ClaudeOffice.Tests/ 277개 자동화 단위 테스트 (기록 해석, 말풍선, 통계, 위젯 배치, MCP, 보안)
```

---

## 📖 자주 묻는 질문 (FAQ)

<details>
<summary><b>Q. 직원이 사무실에 보이지 않아요.</b></summary>
마지막 대화 시각이 표시 기간(기본 12시간)보다 오래된 세션은 자동으로 정리됩니다. 트레이 ⚙️ 설정 → 👥 직원 탭에서 표시 기간을 24시간, 3일, 7일 등으로 늘릴 수 있습니다.
</details>

<details>
<summary><b>Q. ✕ 닫기 버튼을 눌렀는데 프로그램이 종료되지 않아요.</b></summary>
기본적으로 작업표시줄 알림 영역(트레이 아이콘 🧑‍💻)으로 숨겨집니다. 완전히 종료하려면 트레이 아이콘을 우클릭하고 <b>[끝내기]</b>를 누르세요.
</details>

<details>
<summary><b>Q. 승인 대기 상태가 늦게 뜨거나 누락돼요.</b></summary>
Claude Code 연결 훅을 등록하지 않으면 파일 수정 지연 시간으로 승인 대기를 '추정'하게 됩니다. 상단 🔕 버튼이나 ⚙️ 설정 → ⚡ AI & MCP 연동에서 <b>Claude Code 연결</b>을 켜면 바로 정확하게 감지합니다.
</details>

<details>
<summary><b>Q. 무료 중계 서버를 쓰면 다른 사람이 내 코드를 볼 수 있나요?</b></summary>
아닙니다. 서버에는 AES-256-GCM으로 암호화된 바이너리 덩어리만 전달됩니다. 복호화 키는 QR 주소의 <code>#</code> 뒤에만 위치하여 네트워크 요청 헤더나 서버 로그에 전혀 남지 않습니다.
</details>

---

## 📄 라이선스 & 크레딧

- 본 프로젝트는 [MIT License](LICENSE)에 따라 자유롭게 사용, 수정, 배포할 수 있습니다.
- **공식 앱 아이콘**: 오피스 전용 도트 아이콘 (`src/ClaudeOffice/Assets/office_a.ico`, `src/ClaudeOffice/wwwroot/icons/icon-192.png`) — MIT License
- 픽셀 캐릭터 및 오피스 그래픽 에셋은 외부 이미지 없이 순수 자바스크립트 캔버스 코드로 렌더링됩니다.
- QR 코드 생성: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 1.4.4 (MIT License).
- "Claude"는 Anthropic의 상표이며, 본 프로젝트는 Anthropic과 공식적으로 관련이 없습니다.
