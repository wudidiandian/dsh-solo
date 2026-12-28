# DSH-SOLO

[English](README.md) · [简体中文](README_ZH.md) · [한국어](README_KO.md) · **日本語**

[![GitHub Release](https://img.shields.io/github/v/release/wudidiandian/dsh-solo)](https://github.com/wudidiandian/dsh-solo/releases) [![npm](https://img.shields.io/npm/v/dsh-solo-agent)](https://www.npmjs.com/package/dsh-solo-agent) [![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

スマートフォンからパソコンの **Codex、Antigravity CLI、DeepSeek Harness** を操作できます。外出先でプロジェクトを選んで作業を依頼し、返信を確認できます。ツールの実行とモデルの認証はパソコン側で行います。

**v0.1.11** · [Windows x64 ワークステーション](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/DSH-SOLO-Windows-x64.exe) · [Android APK](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/dsh-solo.apk) · [iOS TestFlight](https://testflight.apple.com/join/fjtvUWkU) · [リリースノート](docs/releases/v0.1.11.md)

**0.1.11 の新機能** · Android アプリとワークステーションを両方更新してください。画像入力に対応したモデルを選び、Codex のチャットで **＋** をタップして撮影するか、画像を選択します。1 回に最大 3 枚（各 10 MiB まで）送信でき、テキストは省略できます。**設定 → 言語** でシステム設定に従うか、日本語、簡体字中国語、英語、韓国語を選べます。

<a href="docs/videos/guide-0.1.11-ja.mp4"><img src="docs/screenshots/v0.1.11/ja-guide.png" alt="54 秒の操作ガイドを見る" width="900"></a>

[▶ 54 秒の操作ガイドを見る](docs/videos/guide-0.1.11-ja.mp4) · [MP4 をダウンロード](https://raw.githubusercontent.com/wudidiandian/dsh-solo/main/docs/videos/guide-0.1.11-ja.mp4)

バージョン 0.1.11 の画面とサンプルのプロジェクト・会話を使用しています。図の QR コードはこのリポジトリを開きます。ペアリングにはご自身のパソコンのコードを使ってください。

## 接続方法を選ぶ

| アプリ | スマートフォンでできること |
| --- | --- |
| Codex | 共有したプロジェクトの会話を開き、パソコンとスマートフォンで交互に同じ会話を続けられます。 |
| Antigravity CLI | CLI の会話を作成してタスクを実行し、後から続きを送れます。**Antigravity デスクトップアプリとスマートフォンの会話履歴は、どちらの方向にも同期されません。** 同じフォルダを選ぶとプロジェクトのファイルを共有できます。 |
| DeepSeek Harness | デスクトップの履歴、添付ファイル、モデル切り替えにはプラグインを使います。プラグイン不要の独立モードでは、ワークステーションで作成した ACP の会話だけが表示されます。 |

## 中国本土から Codex を操作する

中国本土のモバイル回線や Wi-Fi からは、中国本土の中継ノードを経由して自分のパソコンに接続できます。中継サーバーは暗号化されたメッセージを転送します。パソコン側で Codex にログインし、モデルを利用できる状態にしておいてください。

1. Windows 10/11 x64 で Codex を開き、返信が届くことを確認します。Node.js を同梱した `DSH-SOLO-Windows-x64.exe` を起動します。
2. 共有するフォルダを選びます。中国本土では **国内节点**、それ以外の地域では初期設定の **国际节点** を選び、**启动并生成二维码** をクリックします。
3. Android アプリでワークステーションを追加し、**パソコンと同じノード**を選んで QR コードを読み取ります。複数の接続先は画面上部のアイコンで切り替えられます。
4. スマートフォンでの処理が終わると、同じ会話をパソコンで続けられます。パソコンで開いている会話にスマートフォンから送信するには、**允许写入项目** と **允许交给电脑续聊** を有効にし、権限を確認して再度ペアリングします。以降は毎回確認せずにテキストをパソコンへ引き渡せます。

> 引き渡したタスクはパソコン側の会話の権限で実行され、共有フォルダの外にアクセスできる場合があります。承認や停止はパソコンで行ってください。接続を切っても送信待ちのメッセージは取り消されません。

<details>
<summary>Windows 版と接続先ごとの QR コードを表示</summary>

<img src="docs/screenshots/v0.1.11/workstation.png" alt="Windows で Codex と Antigravity CLI に別々のプロジェクトを共有" width="900">

</details>

### Codex にスクリーンショットを送る

新規セッションで **＋ → プロジェクトを選択** をタップします。もう一度 **＋** を押して撮影するか写真を選び、ファイル名が表示されたら質問と一緒に送信します。

<img src="docs/screenshots/v0.1.11/ja-project.png" alt="共有プロジェクトを選択" width="31%"> <img src="docs/screenshots/v0.1.11/ja-photo.png" alt="スクリーンショットを添えて質問" width="31%"> <img src="docs/screenshots/v0.1.11/ja-chat.png" alt="同じ Codex の会話で続ける" width="31%">

<details>
<summary>ペアリング、接続先の切り替え、言語設定</summary>

<img src="docs/screenshots/v0.1.11/ja-pair.png" alt="ゲートウェイを選んでスキャン" width="31%"> <img src="docs/screenshots/v0.1.11/ja-hosts.png" alt="Codex、Antigravity CLI、DeepSeek Harness の切り替え" width="31%"> <img src="docs/screenshots/v0.1.11/ja-language.png" alt="アプリの表示言語を選択" width="31%">

</details>

## Antigravity と DeepSeek

- Antigravity は `agy` をインストールしてログインし、プロジェクトへの書き込みを許可します。CLI の履歴はワークステーションの **打开 CLI 会话** から確認できます。
- DeepSeek Harness の「プラグイン → プラグインを追加」で `dsh-solo-agent` を入力します。インストール後にアプリを完全に終了して再起動し、スマートフォンのペアリング画面で QR コードを読み取ります。[オフライン版](https://github.com/wudidiandian/dsh-solo/releases/download/v0.1.11/dsh-solo-agent-0.1.11.tgz)を使う場合は展開して `package.json` があるフォルダを指定します。
- 独立モードではプラグインを無効にして Harness を再起動し、ワークステーションの DeepSeek Harness タブでフォルダを追加し、書き込みを許可します。プラグインの動作中は別の QR コードを発行できません。

<details>
<summary>DeepSeek Harness プラグインの導入とペアリング画面の例</summary>

<img src="docs/screenshots/v0.1.11/ja-install.png" alt="DeepSeek Harness プラグインの導入とペアリング画面の例" width="900">

</details>

<details>
<summary>DeepSeek Harness の独立モードを表示</summary>

<img src="docs/screenshots/v0.1.11/harness.png" alt="独自の ACP 履歴を使う独立モード" width="830">

</details>

## 端末管理とトラブルシューティング

共有中はパソコンのスリープを防ぎ、ワークステーションを起動したままにしてください。接続できない場合は両端のノードを確認します。フォルダ、権限、ノードを変更した場合は最新の QR コードで再度ペアリングします。接続しても返信がない場合はパソコンのアカウントとモデル設定を確認してください。

メッセージやタスクの内容はエンドツーエンドで暗号化されます。中継サーバーには接続元 IP、通信時刻、データ量などのメタデータが見えます。QR コードは公開しないでください。プラグインでは端末ごとに、独立モードでは現在のグループ単位でペアリングを解除できます。アプリ終了後のオフラインプッシュ通知は未対応です。

## 対応環境と開発

iPhone では先に TestFlight をインストールしてから招待リンクを開いてください。外部ベータへの機能追加は Android より遅れる場合があります。macOS は[ソースからビルド](experiments/desktop-bridge/README.md)できます。Xcode と Node.js 20 以上を用意し、依存関係と中継先を設定してから `node experiments/desktop-bridge/build-desktop.mjs` を実行してください。

[設定とビルド](docs/RELEASING.md) · [セルフホスト](deploy/SELF_HOST.md) · [暗号化](docs/E2EE.md) · [ロードマップ](README.md#roadmap) · [不具合の報告](https://github.com/wudidiandian/dsh-solo/issues) · [MIT ライセンス](LICENSE)
