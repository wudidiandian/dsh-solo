# DSH-SOLO

**English** · [简体中文](README_ZH.md) · [한국어](README_KO.md) · [日本語](README_JA.md)

[![GitHub Release](https://img.shields.io/github/v/release/wudidiandian/dsh-solo)](https://github.com/wudidiandian/dsh-solo/releases) [![npm](https://img.shields.io/npm/v/dsh-solo-agent)](https://www.npmjs.com/package/dsh-solo-agent) [![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Control **Codex, Antigravity CLI and DeepSeek Harness** on your computer from your phone. Pick a project, start a task and read the reply on the go. The computer runs the tools and keeps the model credentials.

**v0.1.11** · [Windows x64 workstation](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/DSH-SOLO-Windows-x64.exe) · [Android APK](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/dsh-solo.apk) · [iOS TestFlight](https://testflight.apple.com/join/fjtvUWkU) · [Release notes](docs/releases/v0.1.11.md)

**New in 0.1.11** · Update the Android app and workstation together. In a Codex chat, tap **+** to take a photo or pick an image. Send up to three images (10 MiB each), with or without text, using a model that accepts images. Under **Settings → Language**, follow the system or choose English, Simplified Chinese, Japanese or Korean.

<a href="docs/videos/guide-0.1.11-en.mp4"><img src="docs/screenshots/v0.1.11/en-guide.png" alt="Watch the 54-second guide" width="900"></a>

[▶ Watch the 54-second guide](docs/videos/guide-0.1.11-en.mp4) · [Download MP4](https://raw.githubusercontent.com/wudidiandian/dsh-solo/main/docs/videos/guide-0.1.11-en.mp4)

The walkthrough uses the 0.1.11 interface with sample projects and messages. The QR codes link to this repository. To pair, scan the code on your own computer.

## Choose a connection

| Host | What you can do from your phone |
| --- | --- |
| **Codex** | Open local chats in shared projects and continue the same thread on either device. Write access and desktop handoff are separate opt-ins. |
| **Antigravity CLI** | Start and continue CLI sessions from your phone. **The Antigravity desktop app and phone do not sync chat histories in either direction.** Sharing a folder only shares the project files. |
| **DeepSeek Harness** | Use the [desktop plugin](#deepseek-harness-plugin) for desktop history, attachments and model switching, or the workstation’s independent ACP sessions without installing a plugin. |

## Use Codex from a phone in mainland China

The **Mainland China** relay lets a phone on a domestic network reach your paired computer. Your computer still needs a working Codex sign-in and access to the model service. The relay carries encrypted messages and does not provide model access.

1. On Windows 10/11 x64, open Codex and verify that a local chat works. Download and run `DSH-SOLO-Windows-x64.exe`. The workstation includes Node.js. Keep the computer awake.
2. Select the folders you want to share. Choose **国内节点** (Mainland China) or **国际节点** (International, the default). Choose **启动并生成二维码** to start sharing.
3. In the Android app, choose **Add workstation**, select the **same relay**, and scan the QR code. You can pair several hosts. Use the host icon to switch.
4. Start a chat in a shared project. After the turn finishes, continue in Codex on the computer. To hand messages back to an open desktop chat, enable **允许写入项目** and **允许交给电脑续聊** on the workstation, then pair that configuration. The phone can now hand off text without asking on every message.

> Handed-off tasks inherit the desktop chat’s permissions, which can extend beyond shared folders. Approve or stop them on the computer. Disconnecting does not cancel queued work. Only pair trusted phones. Changing permissions, folders or relay requires pairing the new configuration.

<details>
<summary>View the Windows workstation and separate QR codes</summary>

<img src="docs/screenshots/v0.1.11/workstation.png" alt="Codex and Antigravity CLI sharing different folders in the Windows workstation" width="900">

</details>

### Send a screenshot to Codex

In a new session, tap **+ → Select project**. Tap **+** again to take a photo or pick one from your gallery. Once the filename appears, send it with a question.

<img src="docs/screenshots/v0.1.11/en-project.png" alt="Select a shared project" width="31%"> <img src="docs/screenshots/v0.1.11/en-photo.png" alt="Attach a screenshot and ask a question" width="31%"> <img src="docs/screenshots/v0.1.11/en-chat.png" alt="Continue the same Codex chat" width="31%">

<details>
<summary>Pairing, workstations and language settings</summary>

<img src="docs/screenshots/v0.1.11/en-pair.png" alt="Select a gateway and scan" width="31%"> <img src="docs/screenshots/v0.1.11/en-hosts.png" alt="Switch between Codex, Antigravity CLI and DeepSeek Harness" width="31%"> <img src="docs/screenshots/v0.1.11/en-language.png" alt="Select the app language" width="31%">

</details>

For Antigravity, install and sign in to `agy` and confirm project writes. For standalone DeepSeek, open Harness, disable the DSH-SOLO plugin, restart Harness, then use the DeepSeek tab. The workstation checks for conflicts before showing a QR code and during sharing. It only lists its own ACP chats.

**macOS** is available as a [source build](experiments/desktop-bridge/README.md). On a Mac with Xcode and Node.js 20+, install the repository dependencies, configure both relays and run `node experiments/desktop-bridge/build-desktop.mjs`. No prebuilt Mac app is included. Install Apple TestFlight before joining the iOS beta. Its available build may lag Android.

<details>
<summary>View the independent DeepSeek Harness workstation</summary>

<img src="docs/screenshots/v0.1.11/harness.png" alt="Harness in standalone mode with its own ACP history" width="830">

</details>

## DeepSeek Harness plugin

The steps and screenshots below cover the plugin. Skip this section if you only use the standalone workstation. The plugin includes relay settings and can run without the workstation.

### 1. Install the desktop plugin (recommended)

In the **official DeepSeek Harness desktop app**, open **Plugins → Add plugin**, enter the package name below and select **Install**:

```text
dsh-solo-agent
```

Select **Enable now**. If **Phone pairing** does not appear in the sidebar, fully quit the desktop app through its application menu and reopen it; closing the window may only hide it to the tray.

Without a version suffix, installation uses npm's `latest` stable tag. For the exact 0.1.11 build, use the [plugin archive](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/dsh-solo-agent-0.1.11.tgz). If the package cannot be found, switch to the **official npm registry** while mirrors catch up. Existing installations need an update or reinstall as prompted by the host; pairing data in your home directory's `.dsh-solo` can normally be retained.

<details>
<summary>DeepSeek Harness plugin setup and sample Phone pairing panel</summary>

<img src="docs/screenshots/v0.1.11/en-install.png" alt="DeepSeek Harness plugin setup and sample Phone pairing panel" width="900">

</details>

### 2. Download the mobile app

- **[Download the latest Android APK](https://github.com/wudidiandian/dsh-solo/releases/latest/download/dsh-solo.apk)**
- [All releases, version notes and plugin packages](https://github.com/wudidiandian/dsh-solo/releases)

Install `dsh-solo.apk` on your Android phone. Check release notes for compatible versions. Packages are available directly from this project repository’s Releases.

**iPhone users:** The iOS app is in external TestFlight testing. [Join the iOS beta](https://testflight.apple.com/join/fjtvUWkU). Install the free TestFlight app from the App Store first, then open the invitation link to install the beta. It is not yet a public App Store release; feedback is welcome through GitHub Issues.

### 3. Pair your phone

1. Select **Phone pairing** in the desktop sidebar or plugin detail page.
2. Tap **Scan to pair** in the phone app, scan the embedded QR code and connect. The address and token are filled automatically.
3. For manual pairing, reveal the complete encrypted pairing code on the desktop and paste it into the app. The official app already contains the official relay address.

Keep DeepSeek Harness and the plugin running, with both devices online. Do not share pairing credentials. Android is available as a release APK; iOS is currently available for testing through TestFlight.

### 4. Start a session in a desktop project

Before sending the first task, select **+ → Select project** and choose a registered desktop project. The new session is created there; existing sessions stay in place. The project list requests names and IDs without scanning project files.

The home screen gear opens **Device connection, Language, Notification alerts, Help, Privacy and permissions, and About DSH-SOLO**. View the installed version, open-source licenses and project links, or copy a connection report without tokens or chat content.

### 5. Manage multiple computers (workstations)

- Tap the computer icon at the top right to switch workstations. After pairing, the icon identifies the connected host. Each workstation has its own sessions, models and folders.
- **Add workstation**: pick it in the menu, then scan another computer's pairing QR (or paste its pairing code); saving stores it.
- **Manage workstations**: rename or delete a pairing; a deleted computer must be re-scanned to connect again.
- Re-scanning the **same computer** never adds a duplicate: the existing pairing is updated and switched to.

### 6. Device management and per-device revocation

- The desktop **Phone pairing** panel (or the fallback browser page) lists paired phones with name and last-seen time.
- **Revoke** disconnects that phone immediately and blocks reconnection until it re-scans the current QR; all of its workstation pairings on that computer stop working.
- **Reset token** clears every device and rotates the master key: all phones must re-scan.
- Legacy apps do not register a device identity, so they are not listed and cannot be revoked individually; upgrade to the latest app.
- The QR **refreshes automatically** on key rotation (both panel and browser page poll); always scan the code currently shown.

### 7. Background notifications and stopping tasks

- On first desktop connection the app asks whether to enable notifications: **Enable** grants the system permission; **Not now** never nags again, and you can enable later under **Settings → Notification alerts** (a permanently denied permission jumps to system settings).
- While the app is in the background, completed tasks, pending approvals and stopped tasks raise system notifications; tapping opens the session. No push after the process is killed (offline push is on the roadmap).
- While a session is running, the send button turns into a red **Stop**: tapping interrupts the current desktop turn and the session shows "Task stopped".
- Sessions created or renamed on the desktop keep their titles in the app's session list automatically.

<img src="docs/screenshots/v0.1.11/en-running.png" alt="Running task with the red Stop button" width="35%"> <img src="docs/screenshots/v0.1.11/en-settings.png" alt="Settings with language and notification controls" width="35%">

### Alternative: install a plugin archive

For offline installation or a specific archive, download `dsh-solo-agent-<version>.tgz` from [Releases](https://github.com/wudidiandian/dsh-solo/releases).

1. Extract it into a folder you intend to keep. Some tools require extracting the intermediate `.tar` as well.
2. Find the **`package` directory containing `package.json`**, such as `D:/DSH-SOLO/plugin/package`.
3. In the **official DeepSeek Harness desktop app → Plugins → Add plugin**, enter that directory's absolute path, install and enable it.

Select the directory rather than a JavaScript file or an unextracted archive. Keep the directory in place after installation. Uninstall an existing plugin with the same name first and restart as prompted.

Discovery in the third-party `dsh-market` requires separate catalog inclusion; npm publication or a public GitHub repository does not automatically list the plugin.

## Plugin features

- View sessions and live replies; events resynchronize after reconnects. Sessions created or renamed on the desktop keep their titles on the phone.
- Create tasks, pick models, rename and delete sessions; stop a running desktop turn from the phone.
- Allow or deny remote approvals and answer model questions on the phone.
- Upload images and files, create sessions under desktop projects, send document links.
- Read Markdown replies and code diffs.
- Multiple workstations: pair one phone with several computers and switch between them; re-scanning the same computer updates the existing pairing.
- Device management: the desktop pairing page lists paired phones and can revoke a single device; a revoked phone must re-scan the QR.
- Background system notifications for completed tasks, pending approvals and stopped tasks; tapping opens the session (while the app process is alive).

## FAQ

**Plugin not found or an old version at install time?** China npm mirrors lag: switch the install source to the official npm registry, or use the plugin archive from this release. The third-party dsh-market refreshes versions daily; only description changes need a catalog PR.

**No "Phone pairing" entry in the desktop sidebar?** Closing the window may hide it to the tray: fully quit via App → Exit and reopen, and confirm the plugin switch is enabled.

**"Encryption authentication failed" when scanning?** You scanned a stale QR: the master key rotates on new-device registration and resets, and the pairing page QR refreshes automatically — scan the code currently shown. Revoked phones must re-scan; after a token reset every phone re-pairs.

**"Connected" but the session list is empty or tools missing?** A relay connection is not a desktop connection: make sure the computer is awake and the desktop app plus plugin are running; the status chip distinguishes relay-connected / desktop-online / auth-failed.

**No background notifications?** Check the system permission: Settings → Notification alerts → enable (a permanent denial jumps to system settings). Android 12 and below allow by default; no push after the process is killed is a current limitation.

**Why is the APK 70+ MB?** The release package bundles native libraries for arm64 / arm32 / x86_64; installation extracts only your device's architecture. arm64-only preview builds are about 26 MB.

**Do I need to re-pair after upgrading?** 0.1.10 → 0.1.11 usually not (pairing data is retained), except revoked phones; 0.1.4 → 0.1.5+ requires updating all three components and re-scanning (E2EE is incompatible with old clients).

## Current security and privacy

```
┌────────────┐  WSS·cipher  ┌─────────────┐  WSS·cipher  ┌──────────────────┐
│ Phone app  │ ──────────▶ │    Relay     │ ──────────▶ │ Desktop plugin   │
│  Flutter   │ ◀────────── │  Go·self-host│ ◀────────── │ (inside DSH)     │
└────────────┘             └─────────────┘             └──────────────────┘
       ▲                                                    ▲
       └────────── E2EE: X25519 + AES-256-GCM ──────────────┘
              Keys live only at the endpoints; the relay sees
              ciphertext and traffic metadata only
```

Version 0.1.5 implements **phone-to-plugin end-to-end encryption**. An independent QR pairing secret authenticates an ephemeral X25519 exchange. Each phone gets a separate session using AES-256-GCM with integrity and ordered-message replay checks. Conversations, tool results, project lists, approvals and attachment contents are encrypted at the endpoints. Since 0.1.7 each registered phone receives a **device-specific key** and the master pairing key rotates: the desktop can revoke a single phone, invalidating both its old device key and any old QR code it holds; the pairing page QR refreshes automatically on rotation.

The relay forwards ciphertext without pairing secrets or decryption keys. Connection IPs, routing tokens, timing and traffic sizes remain visible. Reconnection history is re-encrypted by the desktop; continue using WSS for public deployments. App pairing credentials use platform secure storage; local session caches do not yet have application-level encryption at rest.

Legacy QR codes and routing tokens alone cannot pair the new clients. Protect complete QR codes and pairing codes; resetting them requires every phone to pair again. The desktop and its configured model services still process task content. Functional and device testing have been completed; the protocol has not undergone an independent security audit. See [design and testing notes](docs/E2EE.md).

## Build and self-host

Requirements: Node.js 22, Go 1.22+, Flutter 3.47.7 / Dart 3.13.5 and JDK 17 for Android. Public source builds default to localhost and contain no official server address.

```sh
npm ci
npm run configure
npm run build
npm run bundle --workspace=dsh-solo-agent
npm test
npm run test:go
```

- [Configuration and releases](docs/RELEASING.md)
- [Desktop installation and marketplace distribution](docs/PLUGIN_INSTALLATION.md)
- [Self-hosting](deploy/SELF_HOST.md)
- [Relay monitoring and deployment handoff](deploy/MONITORING.md)
- [Protocol](packages/protocol/src/index.ts)
- [Contributing](CONTRIBUTING.md)

Run the local relay with `npm run relay`. Override the plugin's `relayUrl` for your deployment and scan its QR code on the phone. Both clients pair using the same device token. Use WSS for public deployments.

## Roadmap

- [x] Windows workstation, Codex handoff, Antigravity CLI and standalone Harness sessions.

Completed and planned capabilities are listed below. Priorities may change based on feedback and development progress; see release notes for available functionality.

- [x] **End-to-end encryption**: encrypted conversations, tools, projects, approvals and attachments between the phone and plugin, secure credential storage and replay protection.
- [x] **Encryption key management**: device-specific keys, paired-device list with per-device revocation, key rotation and automatic QR refresh.
- [x] **Multiple workstations**: pair one phone with several computers and switch between them; re-scanning the same computer updates the existing pairing.
- [x] **System notifications**: background alerts for completed tasks, pending approvals and stopped tasks, opening the session on tap.
- [ ] **Offline push**: notifications after the app process is killed; requires FCM or vendor push channels, not implemented yet.
- [x] **Stop tasks from the phone**: interrupt the running desktop turn from a session.
- [ ] **iOS app**: external TestFlight testing, further improvements and preparation for a public release.
- [ ] **HarmonyOS app**: platform adaptation, HAP builds and device testing.
- [ ] **Voice input**: turn speech into task text for sending instructions from a phone.

Share feature requests and use cases through [Issues](https://github.com/wudidiandian/dsh-solo/issues).

## Repository

`experiments/desktop-bridge` contains the Windows and macOS workstation clients and host adapters.

`packages/agent`: desktop plugin; `packages/protocol`: protocol; `app`: Flutter client; `server`: Go relay; `deploy`: deployment templates.

## License

[MIT](LICENSE)
