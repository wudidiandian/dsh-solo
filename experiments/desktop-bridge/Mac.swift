import SwiftUI
import Combine
import AppKit

@main
struct Workstations: App {
    @NSApplicationDelegateAdaptor(Delegate.self) var delegate
    var body: some Scene {
        WindowGroup("DSH-SOLO · 工作站 · 0.1.11") {
            Dashboard().frame(minWidth: 830, minHeight: 530)
        }.commands { CommandGroup(replacing: .newItem) {} }
    }
}

final class Delegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

final class Station: ObservableObject, Identifiable {
    let id: String
    let name: String
    var deep: Bool { id == "deepseek-harness" }
    var google: Bool { id == "antigravity" }
    @Published var folders: [String] = []
    @Published var selected = Set<String>()
    @Published var write = false
    @Published var queue = false
    @Published var domestic = false
    @Published var status = "正在检测客户端…"
    @Published var mode = "wait"
    @Published var qr: NSImage?
    @Published var loginURL: URL?
    @Published var code = ""
    @Published var agentView: String?
    @Published var running = false
    var busy: Bool { mode != "idle" }
    private let worker = Process()
    private let input = Pipe()
    private let output = Pipe()
    private var buffer = Data()
    private var closed = false
    private let resources = Bundle.main.resourceURL!

    init(_ id: String, _ name: String) {
        self.id = id
        self.name = name
    }

    private var app: NSRunningApplication? {
        NSWorkspace.shared.runningApplications.first { app in
            let title = app.bundleURL?.deletingPathExtension().lastPathComponent
            return !app.isTerminated && (deep ? app.executableURL?.lastPathComponent == "DeepSeek Harness" :
              (google ? title == "Antigravity" : title == "Codex" || app.bundleIdentifier == "com.openai.codex"))
        }
    }
    func checkWindow() { running = app != nil }

    func launch() {
        if worker.isRunning || closed { return }
        do {
            let path = try String(contentsOf: resources.appendingPathComponent("node-path.txt"), encoding: .utf8)
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let node = URL(fileURLWithPath:path)
            worker.executableURL = node
            worker.arguments = [resources.appendingPathComponent("control.cjs").path, id]
            worker.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
            var env = ProcessInfo.processInfo.environment
            let home = NSHomeDirectory()
            env["PATH"] = [node.deletingLastPathComponent().path,"/opt/homebrew/bin","/usr/local/bin",
                           home+"/.local/bin",home+"/.agy/bin",env["PATH"] ?? "/usr/bin:/bin"].joined(separator:":")
            worker.environment = env
            worker.standardInput = input
            worker.standardOutput = output
            worker.standardError = FileHandle.nullDevice
            output.fileHandleForReading.readabilityHandler = { [weak self] handle in
                let bytes = handle.availableData
                if bytes.isEmpty { handle.readabilityHandler = nil; return }
                DispatchQueue.main.async { [weak self] in self?.consume(bytes) }
            }
            worker.terminationHandler = { [weak self] _ in
                DispatchQueue.main.async { [weak self] in self?.failed() }
            }
            try worker.run()
            scan()
        } catch { failed() }
    }
    func close() {
        closed = true
        output.fileHandleForReading.readabilityHandler = nil
        try? input.fileHandleForWriting.close()
        qr = nil
    }
    private func failed() {
        guard !closed else { return }
        mode = "dead"
        qr = nil
        status = "工作站进程已退出，请检查 Node.js 并重启"
    }
    private func consume(_ bytes: Data) {
        if closed { return }
        buffer.append(bytes)
        while let end = buffer.firstIndex(of: 10) {
            let line = Data(buffer[..<end])
            buffer.removeSubrange(...end)
            guard let msg = (try? JSONSerialization.jsonObject(with: line)) as? [String:Any],
                  let type = msg["type"] as? String else { continue }
            switch type {
            case "list":
                folders = msg["folders"] as? [String] ?? []
                selected = Set(msg["selected"] as? [String] ?? [])
                domestic = msg["domestic"] as? Bool ?? false
                agentView = msg["agentView"] as? String
                mode = "idle"
            case "idle", "login", "running":
                mode = type
                if msg["online"] as? Bool != true { qr = nil }
                if type != "login" { loginURL = nil; code = "" }
            case "url":
                if let s = msg["link"] as? String, let url = URL(string:s), url.scheme == "https",
                   url.host == (google ? "accounts.google.com" : "auth.openai.com"),
                   url.user == nil, url.password == nil, url.port == nil {
                    loginURL = url
                    if google { NSWorkspace.shared.open(url) }
                }
            case "qr":
                if mode == "running", let s = msg["png"] as? String, let data = Data(base64Encoded:s) {
                    qr = NSImage(data:data)
                }
            default: break
            }
            if let message = msg["message"] as? String { status = message }
        }
    }
    func send(_ action: String) {
        var message: [String:Any] = ["action":action]
        if action == "start" || action == "scan" {
            if deep, let target = app, let exe = target.executableURL {
                message["harness"] = ["pid":Int(target.processIdentifier),"exe":exe.path] as [String:Any]
            }
            message["paths"] = folders.filter { selected.contains($0) }
            message["domestic"] = domestic
            message["write"] = write
            message["queue"] = queue && write && id == "codex"
        }
        if action == "code" { message["code"] = code; code = "" }
        else if action != "reset" { mode = "wait"; qr = nil; status = "正在处理…" }
        do {
            var bytes = try JSONSerialization.data(withJSONObject: message)
            bytes.append(10)
            try input.fileHandleForWriting.write(contentsOf: bytes)
        } catch { failed() }
    }
    func scan() { checkWindow(); send("scan") }
    func begin() {
        if busy || selected.isEmpty { return }
        checkWindow()
        if deep && !running { status = "请先打开 DeepSeek Harness 并刷新"; return }
        if id != "codex" && !write { status = "请先确认写入权限"; return }
        if !running && !confirm("没有检测到桌面应用，仍要通过命令行客户端共享吗？") { return }
        send("start")
    }
    func add() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = true
        if panel.runModal() == .OK {
            for url in panel.urls {
                let path = url.resolvingSymlinksInPath().path
                if !folders.contains(path) { folders.append(path) }
                selected.insert(path)
            }
        }
    }
    func openAgentView() {
        guard google, let path = agentView, path.hasPrefix("/"), URL(fileURLWithPath:path).lastPathComponent == "agy" else { return }
        let task = Process()
        task.executableURL = URL(fileURLWithPath:path)
        task.arguments = ["agentview"]
        do { try task.run() } catch { status = "无法打开 Agent View" }
    }
}

func confirm(_ message: String) -> Bool {
    let dialog = NSAlert()
    dialog.messageText = message
    dialog.addButton(withTitle:"取消")
    dialog.addButton(withTitle:"继续")
    return dialog.runModal() == .alertSecondButtonReturn
}

struct Dashboard: View {
    @State private var cards = [Station("codex","Codex"), Station("antigravity","Antigravity"),
                                Station("deepseek-harness","DeepSeek Harness")]
    @State private var deep = false
    var body: some View {
        VStack(spacing:16) {
            HStack {
                Text("DSH-SOLO").font(.title.bold())
                Spacer()
                Picker("",selection:$deep) {
                    Text("Codex / Antigravity").tag(false)
                    Text("DeepSeek Harness").tag(true)
                }.pickerStyle(.segmented).frame(width:320)
                Spacer()
                Button("启动已选工作站") { cards.forEach { $0.begin() } }.buttonStyle(.borderedProminent)
            }
            ScrollView {
                HStack(alignment:.top, spacing:16) {
                    ForEach(cards.filter { $0.deep == deep }) { card in StationCard(s:card) }
                }.padding(2)
            }
            Text("手机添加工作站时选择相同节点。更改项目、权限或节点需要重新配对。关闭窗口会停止共享。")
                .font(.caption).foregroundStyle(.secondary)
        }.padding(20).frame(idealWidth:970,idealHeight:820)
        .onAppear { cards.forEach { $0.launch() } }
        .onDisappear { cards.forEach { $0.close() } }
        .onReceive(Timer.publish(every:4,on:.main,in:.common).autoconnect()) { _ in cards.forEach { $0.checkWindow() } }
    }
}

struct StationCard: View {
    @ObservedObject var s: Station
    var body: some View {
        VStack(alignment:.leading,spacing:12) {
            HStack {
                Image(nsImage:NSImage(named:s.deep ? "deepseek" : s.id) ?? NSImage(size:NSSize(width:36,height:36))).resizable().scaledToFit().frame(width:36,height:36)
                VStack(alignment:.leading) {
                    Text(s.name).font(.title2.bold())
                    Text(s.running ? "桌面应用已打开" : "未检测到桌面应用").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Button("刷新") { s.scan() }.disabled(s.busy)
                if !s.deep { Button("登录") { s.send("login") }.disabled(s.busy) }
            }
            Text(s.status).foregroundColor(s.mode == "running" ? .green : .blue)
            Text(s.deep ? "仅显示本工作站的 ACP 会话。启用手机端插件时请直接扫插件码。" :
                 s.google ? "CLI 会话与桌面应用历史独立。" : "默认只读。允许交接后，电脑占用的会话将自动在电脑端续聊。")
                 .font(.callout).foregroundStyle(.secondary)
            if s.google && s.agentView != nil { Button("打开 CLI 会话") { s.openAgentView() } }
            options.disabled(s.busy)
            Button {
                if s.busy { s.send("stop") } else { s.begin() }
            } label: {
                Text(s.mode == "running" ? "停止共享" : s.busy ? "取消" : "启动并生成二维码").frame(maxWidth:.infinity)
            }.buttonStyle(.borderedProminent).tint(s.mode == "running" ? Color.red : Color.accentColor)
             .controlSize(.large).disabled(s.mode == "dead")
            VStack(spacing:8) {
                if let image = s.qr {
                    Image(nsImage:image).resizable().interpolation(.none).scaledToFit().frame(width:215,height:215)
                    Button("撤销本组全部配对") { if confirm("撤销当前组的所有配对？") { s.send("reset") } }
                } else if s.mode == "login" {
                    if let url = s.loginURL { Link("打开授权页面", destination:url) }
                    if s.google {
                        SecureField("粘贴 Google 授权码",text:$s.code)
                        Button("提交授权码") { s.send("code") }.disabled(s.code.isEmpty)
                    }
                } else {
                    Image(systemName:"qrcode").font(.largeTitle)
                    Text("启动后，用手机 App 扫码配对")
                }
            }.frame(maxWidth:.infinity,minHeight:250).foregroundStyle(.secondary)
        }.padding(18).frame(maxWidth:s.deep ? 550 : .infinity)
        .background(.background,in:RoundedRectangle(cornerRadius:16))
    }

    var options: some View {
        VStack(alignment:.leading,spacing:10) {
            HStack {
                Text("共享项目 · \(s.selected.count)/\(s.folders.count)").bold()
                Spacer()
                Button(s.selected.count == s.folders.count ? "取消全选" : "全选") {
                    s.selected = s.selected.count == s.folders.count ? [] : Set(s.folders)
                }.disabled(s.folders.isEmpty)
                Button("添加文件夹") { s.add() }
            }
            ScrollView {
                LazyVStack(alignment:.leading) {
                    ForEach(s.folders,id:\.self) { path in
                        Toggle(isOn:Binding(get:{ s.selected.contains(path) }, set:{ on in
                            if on { s.selected.insert(path) } else { s.selected.remove(path) }
                        })) { Text(path).lineLimit(1).truncationMode(.middle).help(path) }
                    }
                }.frame(maxWidth:.infinity,alignment:.leading)
            }.frame(height:112)
            HStack {
                Toggle(s.id == "codex" ? "允许写入项目" : "允许写入（必选）",isOn:$s.write)
                    .onChange(of:s.write) { on in if !on { s.queue = false } }
                Spacer()
                Picker("",selection:$s.domestic) {
                    Text("国际节点").tag(false)
                    Text("国内节点").tag(true)
                }.frame(width:130)
            }
            if s.id == "codex" {
                Toggle("允许交给电脑续聊",isOn:Binding(get:{s.queue},set:{ on in
                    s.queue = on && confirm("自动交给电脑的消息将沿用电脑权限，可能超出共享目录。审批和停止在电脑端进行。断开共享无法撤回排队任务。仅对可信手机开启，并重新配对。")
                })).disabled(!s.write)
            }
        }
    }
}
