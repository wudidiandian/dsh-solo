# DSH-SOLO

[English](README.md) · [简体中文](README_ZH.md) · **한국어** · [日本語](README_JA.md)

[![GitHub Release](https://img.shields.io/github/v/release/wudidiandian/dsh-solo)](https://github.com/wudidiandian/dsh-solo/releases) [![npm](https://img.shields.io/npm/v/dsh-solo-agent)](https://www.npmjs.com/package/dsh-solo-agent) [![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

휴대폰에서 컴퓨터의 **Codex, Antigravity CLI, DeepSeek Harness**를 사용하세요. 프로젝트를 고르고 작업을 보내면 컴퓨터가 실행하고 휴대폰에서 답변을 확인할 수 있습니다.

**v0.1.11** · [Windows x64 워크스테이션](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/DSH-SOLO-Windows-x64.exe) · [Android APK](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/dsh-solo.apk) · [iOS TestFlight](https://testflight.apple.com/join/fjtvUWkU) · [릴리스 노트](docs/releases/v0.1.11.md)

**0.1.11의 새로운 기능** · Android 앱과 워크스테이션을 함께 업데이트하세요. 이미지 입력을 지원하는 모델을 선택하고 Codex 대화에서 **＋** 를 눌러 사진을 찍거나 이미지를 선택하세요. 한 번에 최대 3장(각 10 MiB 이하)을 보낼 수 있으며 텍스트는 선택 사항입니다. **설정 → 언어** 에서 시스템 설정을 따르거나 한국어, 중국어 간체, 영어, 일본어를 선택할 수 있습니다.

<a href="docs/videos/guide-0.1.11-ko.mp4"><img src="docs/screenshots/v0.1.11/ko-guide.png" alt="54초 사용 가이드 보기" width="900"></a>

[▶ 54초 사용 가이드 보기](docs/videos/guide-0.1.11-ko.mp4) · [MP4 다운로드](https://raw.githubusercontent.com/wudidiandian/dsh-solo/main/docs/videos/guide-0.1.11-ko.mp4)

0.1.11 화면과 예시 프로젝트 및 대화를 사용했습니다. 그림의 QR 코드는 이 저장소를 엽니다. 페어링할 때는 내 컴퓨터에 표시된 코드를 스캔하세요.

## 연결 방식 선택

| 프로그램 | 지원 범위 |
| --- | --- |
| Codex | 공유한 프로젝트의 대화 내역을 열고 컴퓨터와 휴대폰에서 번갈아 이어갈 수 있습니다. |
| Antigravity CLI | 휴대폰에서 CLI 대화를 만들고 작업을 실행하고 이어갈 수 있습니다. **Antigravity 데스크톱 앱과 휴대폰의 대화 내역은 양방향 모두 동기화되지 않습니다.** 같은 폴더를 선택하면 프로젝트 파일만 공유됩니다. |
| DeepSeek Harness | 기존 플러그인은 데스크톱 대화, 첨부 파일, 모델 전환을 지원합니다. 플러그인 없이 워크스테이션을 쓰면 여기서 만든 ACP 대화만 표시됩니다. |

## 중국 본토에서 휴대폰으로 Codex 사용하기

중국 본토의 모바일 데이터나 Wi-Fi를 쓸 때는 중국 본토 중계 노드를 통해 컴퓨터에 연결할 수 있습니다. 중계 서버는 암호화된 메시지를 전달합니다. 컴퓨터에서 Codex 로그인이 되어 있어야 하며 모델을 정상적으로 사용할 수 있어야 합니다.

1. Windows 10/11 x64에서 Codex로 메시지를 보내 응답을 확인합니다. `DSH-SOLO-Windows-x64.exe`를 실행합니다. Node.js가 포함되어 있습니다.
2. 공유할 폴더를 선택합니다. 중국 본토에서는 **国内节点**, 그 외 지역에서는 기본값인 **国际节点**을 선택합니다. **启动并生成二维码**를 누릅니다.
3. Android 앱에서 워크스테이션 추가를 누르고 **컴퓨터와 같은 노드**를 선택한 뒤 QR 코드를 스캔합니다. 여러 대를 등록한 경우 상단 아이콘으로 전환합니다.
4. 휴대폰에서 작업이 끝나면 컴퓨터에서 같은 대화를 이어갈 수 있습니다. 컴퓨터에서 열어 둔 대화를 휴대폰으로 이어가려면 **允许写入项目**와 **允许交给电脑续聊**를 모두 선택하고 권한을 확인한 뒤 다시 페어링합니다. 이후 텍스트는 매번 확인하지 않고 컴퓨터로 전달됩니다.

> 컴퓨터에 전달된 작업은 해당 대화의 권한을 사용하므로 공유 폴더 밖에도 접근할 수 있습니다. 승인과 중지는 컴퓨터에서 처리하세요. 연결을 끊어도 대기열에 들어간 메시지는 취소되지 않습니다.

<details>
<summary>Windows 워크스테이션과 프로그램별 QR 코드 보기</summary>

<img src="docs/screenshots/v0.1.11/workstation.png" alt="Windows에서 Codex와 Antigravity CLI에 서로 다른 프로젝트 공유" width="900">

</details>

### Codex에 스크린샷 보내기

새 세션에서 **＋ → 프로젝트 선택** 을 누르세요. 다시 **＋** 를 눌러 사진을 찍거나 앨범에서 선택한 뒤 파일명이 표시되면 질문과 함께 보내세요.

<img src="docs/screenshots/v0.1.11/ko-project.png" alt="공유 프로젝트 선택" width="31%"> <img src="docs/screenshots/v0.1.11/ko-photo.png" alt="스크린샷을 첨부해 질문하기" width="31%"> <img src="docs/screenshots/v0.1.11/ko-chat.png" alt="같은 Codex 대화에서 이어가기" width="31%">

<details>
<summary>페어링, 워크스테이션 전환 및 언어 설정</summary>

<img src="docs/screenshots/v0.1.11/ko-pair.png" alt="게이트웨이를 선택하고 스캔" width="31%"> <img src="docs/screenshots/v0.1.11/ko-hosts.png" alt="Codex, Antigravity CLI, DeepSeek Harness 전환" width="31%"> <img src="docs/screenshots/v0.1.11/ko-language.png" alt="앱 언어 선택" width="31%">

</details>

## Antigravity와 DeepSeek

- Antigravity는 `agy`를 설치하고 로그인한 다음 쓰기 권한을 허용합니다. CLI 기록은 워크스테이션의 **打开 CLI 会话**에서 확인할 수 있습니다.
- DeepSeek Harness에서 **플러그인 → 플러그인 추가**를 열고 `dsh-solo-agent`를 입력합니다. 설치 후 앱을 완전히 종료했다가 다시 열고 휴대폰 페어링 화면에서 코드를 스캔합니다. [오프라인 플러그인](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/dsh-solo-agent-0.1.11.tgz)은 압축을 풀고 `package.json`이 들어 있는 폴더를 선택합니다.
- 독립 모드에서는 플러그인을 끄고 Harness를 재시작한 뒤 워크스테이션에서 DeepSeek Harness 탭을 엽니다. 프로젝트를 추가하고 쓰기 권한을 확인합니다. 플러그인이 실행 중이면 별도 QR 코드를 만들 수 없습니다.

<details>
<summary>DeepSeek Harness 플러그인 설치와 페어링 화면 예시</summary>

<img src="docs/screenshots/v0.1.11/ko-install.png" alt="DeepSeek Harness 플러그인 설치와 페어링 화면 예시" width="900">

</details>

<details>
<summary>DeepSeek Harness 독립 모드 보기</summary>

<img src="docs/screenshots/v0.1.11/harness.png" alt="별도 ACP 기록을 사용하는 독립 모드" width="830">

</details>

## 기기 관리와 문제 해결

컴퓨터가 절전 모드로 들어가지 않도록 하고 공유 창을 열어 두세요. 연결이 안 되면 양쪽 노드가 같은지 확인합니다. 폴더, 권한 또는 노드를 바꿨다면 최신 QR 코드로 다시 연결합니다. 연결에 성공해도 모델이 응답하지 않으면 컴퓨터의 계정과 모델 설정을 확인합니다.

메시지와 작업 내용은 종단 간 암호화됩니다. 중계 서버에는 접속 IP, 전송 시각, 데이터 크기 등 메타데이터가 보입니다. QR 코드를 공유하지 마세요. 플러그인에서 기기별로 권한을 취소할 수 있고, 독립 워크스테이션에서는 현재 그룹의 모든 페어링을 취소할 수 있습니다. 앱이 종료된 뒤에는 오프라인 푸시를 지원하지 않습니다.

## 플랫폼과 개발

iPhone에서는 먼저 TestFlight를 설치한 뒤 초대 링크를 여세요. 외부 베타의 기능은 Android보다 늦게 제공될 수 있습니다. macOS는 [소스 빌드](experiments/desktop-bridge/README.md)를 지원합니다. Xcode와 Node.js 20 이상이 설치된 Mac에서 의존성과 중계 설정을 준비하고 `node experiments/desktop-bridge/build-desktop.mjs`를 실행하세요.

[설정과 빌드](docs/RELEASING.md) · [직접 호스팅](deploy/SELF_HOST.md) · [암호화](docs/E2EE.md) · [개발 계획](README.md#roadmap) · [문제 신고](https://github.com/wudidiandian/dsh-solo/issues) · [MIT 라이선스](LICENSE)
