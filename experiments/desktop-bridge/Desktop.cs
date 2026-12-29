using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;

class Desktop {
    static string Root;
    static string Digest(Stream stream) {
        using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "").ToLowerInvariant();
    }
    [Conditional("FOLDER_RUNTIME")]
    static void StartupStage(string stage) {
        try {
            var file = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "startup.log");
            File.AppendAllText(file, DateTimeOffset.Now.ToString("O") + " " +
                Process.GetCurrentProcess().Id + " " + stage + Environment.NewLine, Utf8);
        } catch (IOException) {} catch (UnauthorizedAccessException) {}
    }
    // The file list and SHA-256 digests always come from the compiled assembly.
    static void PrepareResources() {
        var asm = Assembly.GetExecutingAssembly();
        string manifest;
        using (var reader = new StreamReader(asm.GetManifestResourceStream("resources.txt"))) manifest = reader.ReadToEnd();
#if FOLDER_RUNTIME
        Root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime");
        foreach (var entry in manifest.Split('\n')) {
            var parts = entry.Split(' ');
            using (var file = File.OpenRead(Path.Combine(Root, parts[1]))) {
                if (Digest(file) != parts[0])
                    throw new InvalidDataException("运行文件校验失败，请重新解压完整软件包。 " + parts[1]);
            }
        }
#else
        string version;
        using (var stream = new MemoryStream(Utf8.GetBytes(manifest))) {
            version = Digest(stream).Substring(0, 24);
        }
        string profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var bases = new List<string>();
#if LOCAL_RUNTIME
        // Private developer build only. Never resolve scripts relative to a download.
        bases.Add(LocalRuntime.BasePath);
#endif
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (!String.IsNullOrEmpty(local)) bases.Add(Path.Combine(local, "DSH-SOLO"));
        if (!String.IsNullOrEmpty(profile)) bases.Add(Path.Combine(profile, ".dsh-solo"));
        var failures = new List<string>();
        foreach (string folder in bases) {
            string path = Path.Combine(folder, "Runtime", version);
            try {
                ExtractResources(asm, manifest, path);
                Root = path;
                return;
            } catch (UnauthorizedAccessException) {
                failures.Add(path);
            }
        }
        throw new UnauthorizedAccessException("无法写入工作站运行目录。请在文件资源管理器中直接双击程序，或检查以下目录的写入权限。\n" + String.Join("\n", failures));
#endif
    }
    static void ExtractResources(Assembly asm, string manifest, string path) {
        Directory.CreateDirectory(path);
        foreach (var entry in manifest.Split('\n')) {
            var parts = entry.Split(' ');
            var name = parts[1];
            bool packed = name == "node.exe.gz";
            string target = Path.Combine(path, packed ? "node.exe" : name);
            if (File.Exists(target)) {
                using (var file = File.OpenRead(target)) if (Digest(file) == parts[0]) continue;
            }
            var temp = Path.Combine(path, Path.GetRandomFileName());
            try {
                using (var resource = asm.GetManifestResourceStream(name))
                using (var content = packed ? (Stream)new GZipStream(resource, CompressionMode.Decompress) : resource)
                using (var dest = new FileStream(temp, FileMode.CreateNew, FileAccess.ReadWrite)) {
                    content.CopyTo(dest);
                    dest.Position = 0;
                    if (Digest(dest) != parts[0]) throw new InvalidDataException(name);
                }
                if (File.Exists(target)) File.Replace(temp,target,null);
                else File.Move(temp,target);
            } finally { if (File.Exists(temp)) File.Delete(temp); }
        }
    }
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly string engine;
    readonly bool google, deep;
    object harness;
    readonly Process worker = new Process();
    readonly FrameworkElement card;
    readonly StackPanel folders;
    readonly Button start;
    readonly TextBlock status;
    readonly CheckBox write;
    readonly ComboBox node;
    string link;
    string agentView;
    readonly System.Windows.Threading.DispatcherTimer monitor = new System.Windows.Threading.DispatcherTimer();
    bool busy, active, closed, ready, updatingSelection;
    bool scanFailed, initFailed;
    int discovered;

    static FrameworkElement Load(string name) {
        return (FrameworkElement)XamlReader.Parse(File.ReadAllText(Path.Combine(Root, name + ".xaml"), Utf8));
    }
    T Get<T>(string name) where T: FrameworkElement { return (T)card.FindName(name); }
    void Show(string name, bool visible) {
        Get<FrameworkElement>(name).Visibility = visible ? Visibility.Visible : Visibility.Collapsed;
    }
    void Mode(string mode, string message) {
        status.Text = message;
        active = mode == "running";
        busy = active || mode == "login" || mode == "wait";
        ready = mode != "dead";
        Get<Button>("Login").IsEnabled = Get<Button>("Refresh").IsEnabled = ready && !busy;
        Get<StackPanel>("Options").IsEnabled = ready && !busy;
        start.IsEnabled = ready && (busy || !initFailed);
        start.Content = active ? "停止共享" : busy ? "取消" : "启动并生成二维码";
        start.Background = new SolidColorBrush(active ? Color.FromRgb(177,57,57) : Color.FromRgb(53,89,204));
        Show("Auth", mode == "login");
        if (mode != "login") {
            link = null;
            Get<PasswordBox>("Code").Clear();
        }
        if (!active) {
            Get<Image>("Qr").Source = null;
            Show("Pair", false);
            Show("Empty", mode != "login");
        }
    }
    string[] Selected() {
        return folders.Children.OfType<CheckBox>().Where(c => c.IsChecked == true).Select(c => (string)c.Tag).ToArray();
    }
    void Count() {
        if (updatingSelection) return;
        int total = folders.Children.Count;
        int selected = folders.Children.OfType<CheckBox>().Count(c => c.IsChecked == true);
        Get<TextBlock>("Count").Text = "共享项目 · 已选 " + selected + "/" + total;
        var toggle = Get<Button>("ToggleAll");
        toggle.IsEnabled = total > 0;
        toggle.Content = total > 0 && selected == total ? "取消全选" : "全选";
    }
    void ToggleAll() {
        var items = folders.Children.OfType<CheckBox>();
        bool select = items.Any(c => c.IsChecked != true);
        updatingSelection = true;
        try {
            foreach (var item in items) item.IsChecked = select;
        } finally {
            updatingSelection = false;
            Count();
        }
    }
    void Add(string path, bool selected) {
        foreach (var c in folders.Children.OfType<CheckBox>()) {
            if (String.Equals((string)c.Tag, path, StringComparison.OrdinalIgnoreCase)) {
                if (selected) c.IsChecked = true;
                return;
            }
        }
        var item = new CheckBox {
            Tag = path, ToolTip = path, IsChecked = selected,
            Content = new TextBlock {Text = path, TextTrimming = TextTrimming.CharacterEllipsis, FontSize = 13},
            VerticalContentAlignment = VerticalAlignment.Center, Margin = new Thickness(3,4,3,4)
        };
        item.Checked += delegate { Count(); };
        item.Unchecked += delegate { Count(); };
        folders.Children.Add(item);
        Count();
    }
    void Send(object command) {
        try {
            var bytes = Utf8.GetBytes(json.Serialize(command) + "\n");
            worker.StandardInput.BaseStream.Write(bytes, 0, bytes.Length);
            worker.StandardInput.BaseStream.Flush();
        } catch { Mode("dead", "工作站进程已退出，请重新打开软件"); }
    }
    bool CheckWindow() {
        bool running = false;
        harness = null;
        foreach (var name in deep ? new[] { "DeepSeek Harness" } : google ? new[] { "Antigravity" } : new[] { "Codex", "ChatGPT" }) {
            foreach (var p in Process.GetProcessesByName(name)) {
                using (p) {
                    try {
                        if (p.MainWindowHandle == IntPtr.Zero) continue;
                        if (name == "ChatGPT" && p.MainModule.FileName.IndexOf(@"\OpenAI.Codex_", StringComparison.OrdinalIgnoreCase) < 0) continue;
                        if (deep) harness = new { pid = p.Id, exe = p.MainModule.FileName };
                        running = true;
                    } catch (Exception) { /* closed during enumeration or inaccessible */ }
                }
            }
        }
        Get<TextBlock>("Detail").Text = running ? "桌面窗口已打开" : "未检测到桌面窗口";
        return running;
    }
    void Begin(bool batch) {
        if (!ready || busy || initFailed) return;
        string[] paths = Selected();
        if (paths.Length == 0) {
            if (!batch) status.Text = "请先选择一个或多个项目";
            return;
        }
        if (deep && !CheckWindow()) {
            status.Text = "请先打开 DeepSeek Harness 桌面版，再刷新";
            return;
        }
        if ((google || deep) && write.IsChecked != true) {
            status.Text = "工作站可编辑文件，请先确认写入权限";
            return;
        }
        if (!CheckWindow()) {
            var hint = google ? "Antigravity CLI 可独立运行，聊天记录仅在 CLI 中可见。" : "Codex 可通过后台服务运行。";
            if (MessageBox.Show("未检测到桌面窗口。" + hint + " 仍要启动共享吗？",
                google ? "Antigravity" : "Codex", MessageBoxButton.YesNo, MessageBoxImage.Question,
                MessageBoxResult.No) != MessageBoxResult.Yes) return;
        }
        Mode("wait", deep ? "正在检查 Harness 和手机端插件…" : google ? "正在检查 CLI、账号和模型…" : "正在检查 Codex 和项目…");
        Send(new { action = "start", paths, harness, write = write.IsChecked == true, domestic = node.SelectedIndex == 1,
            queue = !deep && !google && write.IsChecked == true && Get<CheckBox>("Queue").IsChecked == true });
    }
    void Scan() {
        if (!google && !deep) {
            scanFailed = true;
            discovered = 0;
        }
        Mode("wait", "正在检测本机客户端…");
        CheckWindow();
        Send(new { action = "scan", harness });
    }
    void Open() {
        if (link == null) return;
        try { Process.Start(new ProcessStartInfo(link) {UseShellExecute = true}); }
        catch { status.Text = "请检查默认浏览器后重试"; }
    }
    void Receive(string line) {
        if (closed) return;
        try {
            var data = json.Deserialize<Dictionary<string,object>>(line);
            string kind = (string)data["type"];
            switch (kind) {
                case "list":
                    initFailed = data.ContainsKey("initialized") && !(bool)data["initialized"];
                    scanFailed = data.ContainsKey("projectScanOk") && !(bool)data["projectScanOk"];
                    discovered = data.ContainsKey("discoveredCount") ? Convert.ToInt32(data["discoveredCount"]) : 0;
                    agentView = data.ContainsKey("agentView") ? data["agentView"] as string : null;
                    Show("AgentView", google && agentView != null);
                    folders.Children.Clear();
                    var selected = new HashSet<string>(((System.Collections.ArrayList)data["selected"]).Cast<string>(), StringComparer.OrdinalIgnoreCase);
                    foreach (string p in (System.Collections.ArrayList)data["folders"]) Add(p, selected.Contains(p));
                    Count();
                    node.SelectedIndex = (bool)data["domestic"] ? 1 : 0;
                    Mode("idle", (string)data["message"]);
                    status.Foreground = scanFailed ? Brushes.Firebrick : Brushes.DarkSlateBlue;
                    break;
                case "idle": case "running": case "login":
                    Mode(kind, (string)data["message"]);
                    if (kind == "login") {
                        Get<Button>("Open").IsEnabled = false;
                        Show("Google", false);
                    }
                    if (kind == "running") {
                        bool online = (bool)data["online"];
                        status.Foreground = online ? Brushes.SeaGreen : Brushes.SlateGray;
                        if (!online) {
                            Get<Image>("Qr").Source = null;
                            Show("Pair", false);
                            Show("Empty", true);
                        }
                    }
                    else status.Foreground = Brushes.DarkSlateBlue;
                    break;
                case "url":
                    var url = new Uri((string)data["link"]);
                    if (url.Scheme != "https" || !url.IsDefaultPort || url.UserInfo.Length != 0 ||
                        url.Host != (google ? "accounts.google.com" : "auth.openai.com")) return;
                    link = url.AbsoluteUri;
                    Get<Button>("Open").IsEnabled = true;
                    Show("Google", google);
                    if (google) Open(); // Codex starts the system browser itself.
                    break;
                case "qr":
                    if (!active) return;
                    using (var buffer = new MemoryStream(Convert.FromBase64String((string)data["png"]))) {
                        var img = new BitmapImage();
                        img.BeginInit();
                        img.CacheOption = BitmapCacheOption.OnLoad;
                        img.StreamSource = buffer;
                        img.EndInit();
                        Get<Image>("Qr").Source = img;
                    }
                    Show("Empty", false);
                    Show("Pair", true);
                    break;
            }
        } catch {
            Mode("idle", "工作站响应异常，请刷新");
            Send(new {action = "stop"});
        }
    }
    Desktop(Panel panel, string name) {
        engine = name;
        deep = name == "deepseek-harness";
        google = name == "antigravity";
        card = Load("Card");
        panel.Children.Add(card);
        folders = Get<StackPanel>("Folders");
        start = Get<Button>("Start");
        write = Get<CheckBox>("Write");
        status = Get<TextBlock>("Status");
        node = Get<ComboBox>("Node");
        Get<TextBlock>("Brand").Text = deep ? "DeepSeek Harness" : google ? "Antigravity" : "Codex";
        Get<TextBlock>("Scope").Text = deep ? "独立 ACP 会话，仅显示此工作站创建的记录。请在 Harness 配置模型。使用插件时请直接扫插件二维码。" : google ? "手机共享 CLI 会话，与 Antigravity 桌面 App 历史独立。" : "手机每轮结束自动释放。允许写入后可归档手机创建的会话。";
        if (deep) Show("Login", false);
        if (!google && !deep) {
            var queue = Get<CheckBox>("Queue");
            queue.Visibility = Visibility.Visible;
            queue.IsEnabled = false;
            write.Checked += delegate { queue.IsEnabled = true; };
            write.Unchecked += delegate { queue.IsChecked = false; queue.IsEnabled = false; };
            queue.Checked += delegate {
                if (MessageBox.Show("已配对手机将自动向所选项目中由电脑占用的会话发送文字任务。任务沿用电脑会话的工具和文件权限，可能超出共享目录。审批和停止操作由电脑处理，关闭共享也不会撤回已提交的任务。\n\n仅对可信设备开启。此模式需要单独配对，是否继续？",
                    "允许交给电脑续聊", MessageBoxButton.YesNo, MessageBoxImage.Warning,
                    MessageBoxResult.No) != MessageBoxResult.Yes) queue.IsChecked = false;
            };
        }
        CheckWindow();
        monitor.Interval = TimeSpan.FromSeconds(4);
        monitor.Tick += delegate { CheckWindow(); };
        monitor.Start();
        Get<Button>("AgentView").Click += delegate {
            if (!google || agentView == null || !Path.IsPathRooted(agentView) ||
                !String.Equals(Path.GetFileName(agentView), "agy.exe", StringComparison.OrdinalIgnoreCase)) return;
            try {
                Process.Start(new ProcessStartInfo(agentView, "agentview") {
                    UseShellExecute = true, WorkingDirectory = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
                });
            } catch { status.Text = "无法打开 Agent View，请刷新后重试"; }
        };
        Get<Image>("Logo").Source = new BitmapImage(new Uri(Path.Combine(Root, (deep ? "deepseek" : engine) + ".png")));
        write.Content = deep ? "同意 Harness 写入项目（必选）" : google ? "同意 CLI 写入项目（必选）" : "允许写入项目（默认只读）";
        Get<Button>("Refresh").Click += delegate { Scan(); };
        Get<Button>("Login").Click += delegate {
            Mode("wait", "正在请求授权…");
            Send(new {action = "login"});
        };
        Get<Button>("ToggleAll").Click += delegate { ToggleAll(); };
        Get<Button>("Add").Click += delegate {
            using (var picker = new System.Windows.Forms.FolderBrowserDialog()) {
                picker.Description = "选择手机可访问的本地项目";
                if (picker.ShowDialog() == System.Windows.Forms.DialogResult.OK) Add(picker.SelectedPath, true);
            }
        };
        Get<Button>("Open").Click += delegate { Open(); };
        Get<Button>("Submit").Click += delegate {
            var box = Get<PasswordBox>("Code");
            if (box.Password.Length > 0) Send(new {action = "code", code = box.Password});
            box.Clear();
        };
        Get<Button>("Reset").Click += delegate {
            if (MessageBox.Show("撤销当前工作站的全部手机授权？需要重新扫码。", "重置配对", MessageBoxButton.YesNo,
                MessageBoxImage.Warning, MessageBoxResult.No) == MessageBoxResult.Yes) Send(new {action = "reset"});
        };
        start.Click += delegate {
            if (busy) {
                Mode("wait", "正在停止…");
                Send(new {action = "stop"});
            } else Begin(false);
        };
        var nodeExe = Path.Combine(Root, "node.exe");
        worker.StartInfo = new ProcessStartInfo(nodeExe, "control.cjs " + engine) {
            WorkingDirectory = Root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
            StandardOutputEncoding = Utf8
        };
        worker.OutputDataReceived += (s,e) => {
            if (e.Data != null) card.Dispatcher.BeginInvoke(new Action(() => Receive(e.Data)));
        };
        worker.ErrorDataReceived += delegate { };
        worker.EnableRaisingEvents = true;
        worker.Exited += delegate {
            card.Dispatcher.BeginInvoke(new Action(() => Mode("dead", "工作站进程已退出，请重新打开软件")));
        };
        try {
            worker.Start();
            worker.BeginOutputReadLine();
            worker.BeginErrorReadLine();
            Scan();
        } catch { Mode("dead", "无法启动 Node.js，请检查本机安装"); }
    }
    void Close() {
        closed = true;
        monitor.Stop();
        try { worker.StandardInput.Close(); } catch {}
        worker.Dispose();
    }
    [STAThread] public static int Main(string[] args) {
        bool first;
        bool check = args.Length > 0 && args[0] == "--check";
        StartupStage(check ? "self-check" : "start");
        using (var mutex = new Mutex(true, @"Local\DSH-SOLO-Desktop" + (check ? "-check" : ""), out first)) {
            if (!first) {
                StartupStage("already-running");
                if (args.Length == 0) MessageBox.Show("工作站窗口已打开，请从任务栏切换。");
                return 1;
            }
            var cards = new List<Desktop>();
            try {
                PrepareResources();
                StartupStage("resources-verified");
                var window = (Window)Load("Desktop");
                window.Icon = new BitmapImage(new Uri(Path.Combine(Root, "Workstation.png")));
                window.MaxHeight = SystemParameters.WorkArea.Height;
                var panel = (Panel)window.FindName("Panels");
                cards.Add(new Desktop(panel, "codex"));
                cards.Add(new Desktop(panel, "antigravity"));
                cards.Add(new Desktop((Panel)window.FindName("HarnessPanel"), "deepseek-harness"));
                ((Button)window.FindName("StartAll")).Click += delegate { foreach (var card in cards) card.Begin(true); };
                if (check) {
                    window.Measure(new Size(988,820));
                    window.Arrange(new Rect(0,0,988,820));
                    var frame = new System.Windows.Threading.DispatcherFrame();
                    var timer = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(200) };
                    var watch = Stopwatch.StartNew();
                    timer.Tick += delegate {
                        if (watch.Elapsed.TotalSeconds > 50 || cards.All(c => !c.busy)) frame.Continue = false;
                    };
                    timer.Start();
                    System.Windows.Threading.Dispatcher.PushFrame(frame);
                    timer.Stop();
                    foreach (var c in cards) Console.WriteLine(c.engine + " loggedIn=" + c.status.Text.StartsWith("已登录") + " projects=" + c.folders.Children.Count + " window=" + c.CheckWindow() + " agentView=" + (c.agentView != null));
                    var codex = cards[0];
                    Console.WriteLine("codex scanOk=" + !codex.scanFailed + " discovered=" + codex.discovered + " selected=" + codex.Selected().Length);
                    return cards.All(c => c.ready && !c.busy && !c.scanFailed) ? 0 : 2;
                }
                window.ContentRendered += delegate { StartupStage("window-ready"); };
                window.ShowDialog();
                StartupStage("window-closed");
                return 0;
            } catch (Exception e) {
                StartupStage("failed " + e.GetType().Name + " " + e.HResult.ToString("X8"));
                if (args.Length == 0) MessageBox.Show(e.Message, "DSH-SOLO");
                else Console.WriteLine(e.ToString());
                return 3;
            } finally { foreach (var card in cards) card.Close(); }
        }
    }
}
