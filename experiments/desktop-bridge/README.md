# 用 DSH-SOLO 手机端连接 Codex、Antigravity CLI 和 DeepSeek Harness

这是独立运行的本地实验，沿用 DSH-SOLO 的手机 App、加密配对和中转。需要 Node.js 20+ 和项目的开发依赖。每个宿主运行一个桥接进程，在手机上各添加一个工作站。原有 DeepSeek Harness 工作站可以保留。

## Windows 桌面工作站

双击已安装的 `DSH-SOLO.exe`。如果已运行命令行桥接，先停止相同配置的旧进程，避免重复连接。

1. 查看 Codex 和 Antigravity CLI 的登录状态。需要登录时点「登录」，在官方浏览器页面完成授权。若 Google 返回授权码，在对应卡片粘贴后提交。不要在工作站中输入密码。
2. 勾选需要共享的目录，也可添加本地文件夹。每个客户端独立选择节点。Codex 默认只读，Antigravity CLI 需要明确允许写入。启动成功后记住目录和节点，重新打开窗口需再次确认写入。
3. 点「启动已选工作站」或单独启动。用手机「添加工作站」分别扫描二维码。二维码等同配对凭证，不要截图分享。预览版 App 在收到加密快照后显示对应图标。旧桥接程序需要重启到新版，DeepSeek Harness 可选择原插件或独立接入。
4. 保持窗口运行，可最小化。停止共享不会撤销配对。要作废当前配置的手机授权，请在停止前点击「撤销本组全部配对」。更改节点、权限或共享范围会切换到独立的配对组。

开发者请使用 x64 Node.js 20+、.NET Framework 4.x、项目依赖及本地双节点配置。准备好与 Node 版本一致的官方 LICENSE，放在 node.exe 同一目录，或将环境变量 `NODE_DISTRIBUTION_LICENSE` 指向该文件。构建命令为  `node experiments/desktop-bridge/build-desktop.mjs --install` 安装到当前用户的 `%LOCALAPPDATA%\Programs\DSH-SOLO\Desktop`。不带参数则输出到 `.generated/desktop-bridge/DSH-SOLO`，再运行 `node --test experiments/desktop-bridge/desktop.test.mjs` 可做本地双工作站测试。输出目录包含本机节点配置，不要提交或分发。Windows 发布只需 EXE，内嵌 Node.js 和运行资源，首次启动时解包至用户目录。无需单独启动命令行。图标来自 [Lobe Icons](https://github.com/lobehub/lobe-icons)，许可证随图标附带。

### Windows 启动排查

若工作站能打开，Codex 却只显示上次共享的目录，请先检查项目扫描是否成功。在低完整性目录里运行时，Codex 可能无法打开本地项目数据库。可在普通用户环境中按上述构建要求运行 `node experiments/desktop-bridge/build-desktop.mjs --install-preview`，单独安装至 `%LOCALAPPDATA%\Programs\DSH-SOLO\Desktop-Preview`。在该目录运行 `.\DSH-SOLO.exe --check`，确认 `scanOk=True`，并区分本次发现的项目数 `discovered` 和已勾选数 `selected`。新发现的项目默认不勾选。

在构建环境中运行 `node experiments/desktop-bridge/build-desktop.mjs --folder`，可生成本地诊断版 `.generated/DSH-SOLO-Desktop`。请保留整个目录，双击其中的 `DSH-SOLO.exe`。程序会校验同级 `runtime` 子目录内的文件，无需先解压到 AppData。诊断版也包含本地节点配置，请勿提交。

在目录可写时，`startup.log` 记录启动时间、进程号、阶段和异常类型与错误码。双击后检查是否有新的 `start`，`self-check` 仅代表运行了自检。`resources-verified` 表示运行文件通过校验，`window-ready` 表示窗口已经渲染，`already-running` 表示其他实例尚未退出。如果没有新增记录，先查看 Windows 是否有待处理的文件提示，并核对目录是否可写。

## DeepSeek Harness

打开 Harness，在工作站切换到 DeepSeek Harness。继续用原插件时，直接扫描插件的二维码。要独立接入，请先在 Harness 中停用「DSH-SOLO 手机端」并重启 Harness。刷新工作站、添加可信项目、确认写入权限并启动，然后在手机添加一个新工作站。该模式使用安装包自带的 ACP 命令，无需安装插件。停止工作站后可重新启用原插件，原有配对不受影响。

工作站检查桌面进程、当前用户的 desktop 和 acp 配置及本机 8790–8799 的公开状态接口。发现插件已启用或正在响应时拒绝出码。共享期间每三秒复查，冲突时断开独立连接。自定义目录或非标准端口下的其他实例可能无法检测，请不要同时运行。独立模式使用 ACP 配置和模型凭证，桌面 GUI 的自定义模型不一定可用。二维码仅确认中转连接。ACP 不回放桌面历史，因此工作站只显示自己创建的会话，文字记录保存在用户目录 `.dsh-solo/desktop-bridge/deepseek-harness`。停止共享、撤销配对不会删除本地记录。

## macOS 和 iOS 本地预览

需要 macOS 13 或以上、Xcode 和 Node.js 20 或以上。已配置仓库依赖和本地节点的 Mac 可在仓库根目录运行 `node experiments/desktop-bridge/build-desktop.mjs`。也可以在 Windows 运行 `node experiments/desktop-bridge/build-desktop.mjs --mac-kit`，把 `.generated/desktop-bridge/Mac-Preview5` 私下复制到 Mac。在该目录运行 `bash build-mac.command`，生成本机架构的 `DSH-SOLO.app`。保留本机 Node.js，使用本机已安装的 Codex、agy 和 Harness。构建包包含节点配置，不能公开分发。此脚本只做本地临时签名。

iOS 和 Android 共用 Flutter 会话和工作站代码。准备好 Flutter、Xcode 和项目节点配置，运行 `bash experiments/desktop-bridge/build-ios.command` 做本地测试和未签名编译。真机使用 Xcode 打开 `app/ios/Runner.xcworkspace` 选择自己的团队和设备。TestFlight 需要独立的签名归档和上传流程。

## 在手机和电脑之间续聊（0.1.11）

工作站分别显示桌面窗口和命令行客户端的状态。未检测到窗口时，可以先打开对应软件，或确认仅使用 CLI。二维码在中转连接成功后显示，扫码成功不代表模型一定可用。

- **Codex，手机转电脑**。等手机上的任务结束，桥接会自动释放当前会话的写入权限。电脑若仍显示「已在另一个应用中打开」，点「重试」。无需删除会话或断开工作站。
- **Codex，电脑转手机**。选好共享项目，勾选「允许写入项目」和「允许交给电脑续聊」，在电脑确认权限，然后启动并用「添加工作站」扫描该模式专属二维码。等电脑任务结束后在手机发送文字。电脑仍持有会话时，已获授权的手机直接用 [Codex 官方队列](https://learn.chatgpt.com/docs/cli/reference) 提交一次，保留原会话 ID。未开启交接时可选「创建分支」，这会复制上下文到独立会话，草稿需手动发送。
- **权限与审批**。只对可信设备开启。交给电脑的任务沿用原会话的权限，可能超出所选目录。请在电脑审批或停止，断开共享不会撤回已经排队的任务。工作站优先通过本机 App Server 提交。旧版 Codex 明确拒绝队列接口或参数时，纯文字消息会改用 CLI 参数，本机有权查看进程命令行的用户可能看见文字。请勿粘贴密钥。未开启交接时，原有手机直连任务的权限和审批方式保持不变。
- **发送与交接**。手机显示「发送中」时正在等工作站确认。新版工作站确认原会话被占用且已获交接授权时，可在同一次请求内排队。「已排队」表示 Codex 收到了请求，电脑开始执行后才显示运行状态。超时或断线不会自动重发，重试前请先核对原会话。
- **同步**。排队后的前 15 秒，工作站约每 650 毫秒检查最新回合，随后降低频率。变更时推送版本号，手机按需补取历史，并保留每两秒一次的前台检查。独立读取器在电脑生成过程中可能返回中断，工作站用对应回合的本地生命周期记录复核。读取失败时沿用客户端返回值。若一分钟后仍无法确认接收，请在电脑核对队列和会话后再决定是否停止等待。停止等待仅解除手机待确认状态。
- **管理会话**。在会话菜单选择「仅在此手机隐藏」，从「已隐藏」恢复。开启写入后可将共享项目中手机创建的会话归档到 Codex，在「已归档」中恢复。归档可能同时影响子代理会话。更改共享项目或节点后，同一配置档案下的手机创建标记会保留。
- **Antigravity**。在工作站点「打开 CLI 会话」，通过 [Agent View](https://antigravity.google/docs/cli/agent-view/) 查看手机使用的 CLI 会话。手机只列出共享目录下的会话。[Google ACP 会话说明](https://antigravity.google/docs/ide/extensions/acp/#sessions) 中列出了限制，桌面 App 和 IDE 的会话无法通过这个接口列出或续聊。

### Codex 图片消息（0.1.11）

同时更新手机 App 和工作站，选择支持图片输入的模型。在对话框点「+」拍照或从相册选图，等上传完成后即可发送，也可以附上问题。每条最多 3 张，每张不超过 10 MiB，支持 JPEG、PNG、WebP 和 GIF。工作站仅在内存中暂存待发送的图片，上传完成后 30 分钟过期。重启工作站后需要重新选图。发送后，Codex 可能将图片保存在会话历史中。

电脑仍持有会话时，图片交接需要上述续聊权限和支持 `thread/queue/add` 的 Codex。若提示版本不支持，请先在电脑关闭该会话，再从手机重试。图片随消息一起提交，工作站不会把图片作为命令行参数传递。

## 命令行准备

在项目根目录用 PowerShell 执行。两个窗口需要分别设置环境变量。下面使用本地配置中的国际节点，手机也要选择同一节点。

```powershell
New-Item -ItemType Directory -Force -Path .generated/bridge-demo | Out-Null
$env:DSH_BRIDGE_RELAY = (Get-Content -Raw -Encoding utf8 config/distribution.local.json | ConvertFrom-Json).relayUrlIntl
```

也可以将 `DSH_BRIDGE_RELAY` 设为自建中转的完整 WSS 地址。只在本机回环测试时允许 `ws://127.0.0.1`。请先选没有敏感资料的目录，已配对的手机可以读取这些目录下匹配的历史对话。

## Codex

使用 CC Switch 等工具配置自定义提供方时，手机新建会话可选本机 Codex 公布的可见模型，以及当前配置的模型。选择「跟随电脑端默认」会沿用本机配置，不会自动切到目录中的推荐模型。工作站只向本机 Codex 查询，不直接访问供应商的模型接口。列表是候选项，实际可用范围由服务商和账号决定。切换提供方后请停止并重新启动 Codex 共享，刷新手机会话列表后再新建会话。

先登录电脑上的 Codex。Windows 优先找桌面版的原生程序，再检查 PATH 和 npm，也可用 `CODEX_BIN` 指定绝对路径。先看哪些目录和桌面项目匹配，再选择共享范围。

```powershell
node experiments/desktop-bridge/run.mjs projects codex
node experiments/desktop-bridge/run.mjs phone codex .generated/bridge-demo .
```

上例同时共享测试目录和当前项目。可换成其他目录，带空格的路径加双引号。显示 `[desktop]` 时，新会话携带 Codex 项目标识。仅显示 `[folder]` 时会话按工作目录保存，桌面侧不一定有对应的项目分组。若使用老 CLI 不支持项目接口，请优先换用桌面版。

如确认要共享启动时找到的全部本地 Codex 项目，可以改用下面一条。项目列表在启动时固定。

```powershell
node experiments/desktop-bridge/run.mjs phone codex --codex-projects
```

默认使用只读沙箱。需要改文件时请在电脑上明确开启写入，建议先只共享测试目录。

```powershell
node experiments/desktop-bridge/run.mjs phone codex .generated/bridge-demo --write
```

`--write` 要求 Codex 返回 workspace-write、on-request、人工审批和禁用沙箱网络。若实际权限不匹配，桥接会拒绝继续该任务。Windows 需要在 Codex 中配置好沙箱。普通工作区编辑可以直接执行，宿主发来的受支持命令和文件审批会在手机上显示。拒绝会话级目录授权。电脑已登录的模型和自定义提供方沿用原有设置。

桥接使用独立的 [Codex App Server](https://developers.openai.com/codex/app-server/)，按当前用户可见的持久会话加载文本历史。只有与共享根目录完全匹配的工作目录才会列出。归档、临时和子代理会话不在列表内。旧实验版创建的临时会话无法从桌面历史恢复。打开空闲会话后发送消息会继续原线程。不要在两端同时操作同一条对话，独立进程未必能检测到另一个窗口正在运行的任务。手机停止按钮只控制本桥接发起的任务。桌面端列表可能需要刷新。

## Antigravity CLI

使用 [Google 官方 CLI](https://antigravity.google/docs/getting-started/?tab=cli)。可设置 `AGY_BIN` 指向可信的原生程序绝对路径。Windows 依次检查该变量、`%LOCALAPPDATA%\Programs\DSH-SOLO\Antigravity\1.6.4\agy.exe`、PATH 和用户的 agy 安装目录。程序本身不随项目分发。

若登录成功后出现 `session/list RPC error -32603` 且日志显示 `Access is denied`，请检查 `AGY_BIN` 是否指向旧的项目内副本。该副本可能继承 Windows 低完整性标记，无法写入用户目录。启动器不再自动运行项目内的程序。用普通 PowerShell 启动用户目录下安装的官方 CLI 即可。

个人 Google 账号可通过终端登录，授权码仅在自己的终端输入。已在同一配置下登录 CLI 的用户可略过第一行。

```powershell
node experiments/desktop-bridge/run.mjs login antigravity
node experiments/desktop-bridge/run.mjs phone antigravity .generated/bridge-demo --write
```

可在 `--write` 前追加其他可信目录。默认复用 CLI 配置。若需单独的登录和历史目录，在登录和启动前都设置相同的环境变量，例如 `$env:DSH_AGY_PROFILE = Join-Path $env:LOCALAPPDATA 'dsh-solo-agy'`。请勿将账号目录放进被共享的项目。

### 选择 Antigravity 桌面登记的文件夹

先在电脑预览项目。此命令只读当前配置下的 `config/projects/*.json`，不连接中转，不要求登录。

```powershell
node experiments/desktop-bridge/run.mjs projects antigravity
```

确认列表中的目录都可授权给手机后，再运行以下命令。此模式允许写入。多目录项目按文件夹分别列出，跳过远程项目、无本地目录的项目和已删除的路径。手机只收到项目名称和标识。只想分享其中一部分时，改为手动传入目录。

```powershell
node experiments/desktop-bridge/run.mjs phone antigravity --antigravity-projects --write
```

也可在 `--antigravity-projects` 后面追加原来的目录，以保留对应 CLI 会话的可见性。改变共享目录集合后要重新扫码。桥接使用项目的本地工作目录，不导入桌面权限或写入桌面数据库。目录匹配不能保证 CLI 会话出现在桌面应用的侧栏。

### 在电脑上查看手机发起的会话

使用默认配置时，在另一个 PowerShell 窗口运行以下命令，打开 Google CLI 的 [Agent View](https://antigravity.google/docs/cli/agent-view/)。这个本机交互界面使用电脑上的 CLI 权限，可显示共享列表以外的历史。请避免同时在两端向同一会话提交任务。

```powershell
node experiments/desktop-bridge/run.mjs view antigravity
```

新版本 App 单独显示会话来源。桥接只记录手机新建会话的 ID 摘要，不授予删除权限。没有来源记录的 Antigravity 旧会话显示为 CLI。终端区分电脑与中转的断连、手机加密握手和手机请求暂停。手机退到后台也可能暂停请求。

桥接通过 [官方 ACP 接口](https://antigravity.google/docs/ide/extensions/acp/) 调用 `agy acp`，启用终端沙箱和按会话分开的进程。该沙箱允许修改文件，因此手机模式要求显式传入 `--write`。只转发支持单次允许的授权请求，不同意永久授权。首次先选择“跟随电脑端默认”，新建或载入一次 CLI 会话后，若 CLI 返回可选模型，后续新会话即可选择。历史回放仅包含文本，无法恢复每条旧任务的真实结束原因。Antigravity App 和 IDE 的原有对话不在 Google 开放的 CLI 历史范围内。

## 手机验收

1. 用电脑浏览器打开控制台打印的本机地址。Codex 从 8890 开始找空闲端口，Antigravity 从 8900 开始。不要公开二维码。
2. 在手机工作站菜单点“添加工作站”，分别扫码命名。首次从旧临时版升级时需要重新配对。
3. 新建会话，选择项目，发送一条短消息并追问。需要试写入时，在空测试目录要求创建一个文本文件，检查实际落盘目录。
4. 用 Ctrl+C 停止当前桥接，再用完全相同的配置启动。手机重新连接原工作站，检查历史并追问。Codex 桌面端可检查对应项目里的持久会话。
5. 尝试停止一个长任务。如宿主请求单次权限，先核对操作内容。未确认的卡片 90 秒后失效。拒绝、停止或桥接与中转断开时不会自动批准。

配对信息保存在用户主目录下的 `.dsh-solo/desktop-bridge`。宿主、配置目录、共享项目集合、写入权限或中转地址改变后使用独立的配对。恢复旧配置也会恢复其已授权设备，停用前可在对应配对页撤销设备或重置令牌。一次只运行一份相同配置的桥接。

目录选择限制提供给手机的项目和历史。工具能读取哪些文件还取决于宿主、沙箱及已启用的 MCP 等权限。只在可信环境中运行。手机发送的任务会消耗宿主模型额度。当前仅 Codex 工作站支持手机上传图片。Antigravity 和 DeepSeek Harness 的工作站接入仍限文字，原版 DSH 插件的附件功能保持不变。工作站暂不支持永久删除会话或会话中途切换模型。

## 开发验证

```powershell
node experiments/desktop-bridge/run.mjs test
$env:DSH_TEST_CODEX = '1'
node experiments/desktop-bridge/run.mjs test
Remove-Item Env:DSH_TEST_CODEX
```

默认使用模拟宿主及本机加密回环测试。可选测试用真实 Codex 程序、独立的临时配置和本机模拟模型，验证新建项目、历史、重启续聊。单独使用 `check codex .generated/bridge-demo` 或 `check antigravity .generated/bridge-demo` 只创建空会话，后者可能留下 CLI 记录。
