/// Shared by the UI, connection errors and background notifications.
class AppL10n {
  const AppL10n._(this.languageCode);

  final String languageCode;
  static const languages = {
    'zh': '简体中文',
    'en': 'English',
    'ja': '日本語',
    'ko': '한국어',
  };
  static AppL10n i = const AppL10n._('en');

  static void init(String code) {
    final language = code.toLowerCase().split(RegExp('[-_]')).first;
    i = AppL10n._(languages.containsKey(language) ? language : 'en');
  }

  String _t(String zh, String en, String ja, String ko) =>
      switch (languageCode) {
        'zh' => zh,
        'ja' => ja,
        'ko' => ko,
        _ => en,
      };

  // ---- 通用 ----
  String get cancel => _t('取消', 'Cancel', 'キャンセル', '취소');
  String get confirm => _t('确定', 'OK', 'OK', '확인');
  String get add => _t('添加', 'Add', '追加', '추가');
  String get delete => _t('删除', 'Delete', '削除', '삭제');
  String get retry => _t('重试', 'Retry', '再試行', '다시 시도');
  String get allow => _t('允许', 'Allow', '許可', '허용');
  String get deny => _t('拒绝', 'Deny', '拒否', '거부');
  String get gotIt => _t('知道了', 'Got it', 'わかりました', '알겠습니다');

  // ---- 主页 ----
  String get appTitle =>
      _t('DSH-SOLO 遥控器', 'DSH-SOLO Remote', 'DSH-SOLO リモート', 'DSH-SOLO 원격 제어');
  String get connectSettings =>
      _t('连接设置', 'Connection settings', '接続設定', '연결 설정');
  String get deviceTokenLabel => _t(
    '加密配对码（扫码或粘贴）',
    'Encrypted pairing code (scan or paste)',
    '暗号化ペアリングコード（スキャンまたは貼り付け）',
    '암호화 페어링 코드(스캔 또는 붙여넣기)',
  );
  String get scanPair =>
      _t('扫码配对', 'Scan pairing QR', 'QRコードでペアリング', 'QR 코드로 페어링');
  String get saveAndConnect =>
      _t('保存并连接', 'Save & connect', '保存して接続', '저장 후 연결');
  String get qrRecognized => _t(
    '二维码已识别，点击「连接」保存',
    'QR code recognized — tap "Connect" to save',
    'QRコードを読み取りました。「接続」をタップして保存してください',
    'QR 코드를 인식했습니다. ‘연결’을 눌러 저장하세요',
  );
  String get renameSession =>
      _t('重命名会话', 'Rename session', 'セッション名を変更', '세션 이름 변경');
  String get sessionName => _t('会话名称', 'Session name', 'セッション名', '세션 이름');
  String renameFailed(Object e) =>
      _t('重命名失败：$e', 'Rename failed: $e', '名前を変更できませんでした：$e', '이름 변경 실패: $e');
  String renameError(Object e) => _t(
    '重命名异常：$e',
    'Rename error: $e',
    '名前の変更中にエラーが発生しました：$e',
    '이름 변경 중 오류: $e',
  );
  String deleteConfirm(String title) => _t(
    '确定删除「$title」？电脑端会话记录将一并移除。',
    'Delete "$title"? The desktop session will be removed as well.',
    '「$title」を削除しますか？パソコンの会話履歴も削除されます。',
    '‘$title’ 세션을 삭제할까요? PC의 대화 기록도 함께 삭제됩니다.',
  );
  String get deleted => _t('已删除', 'Deleted', '削除しました', '삭제했습니다');
  String deleteFailed(Object e) =>
      _t('删除失败：$e', 'Delete failed: $e', '削除できませんでした：$e', '삭제 실패: $e');
  String deleteError(Object e) =>
      _t('删除异常：$e', 'Delete error: $e', '削除中にエラーが発生しました：$e', '삭제 중 오류: $e');
  String pendingApprovals(int n) => _t(
    '有 $n 项待审批',
    '$n pending approval${n > 1 ? 's' : ''}',
    '承認待ち $n 件',
    '승인 대기 $n건',
  );
  String get tapToReview =>
      _t('点击查看并处理', 'Tap to review', 'タップして確認', '눌러서 검토하기');
  String get newSession => _t('新会话', 'New session', '新規セッション', '새 세션');
  String get desktopUnavailable => _t(
    '暂时无法联系电脑，请检查电脑插件和网络连接',
    'Desktop temporarily unreachable. Check the desktop plugin and network connection.',
    'パソコンに接続できません。パソコン側のアプリとネットワークを確認してください',
    'PC에 연결할 수 없습니다. PC 앱과 네트워크 연결을 확인하세요',
  );
  String get statusCheckingDesktop =>
      _t('正在验证电脑', 'Verifying desktop', 'パソコンを確認中', 'PC 확인 중');
  String get statusDesktopOffline =>
      _t('电脑未连接', 'Desktop offline', 'PC未接続', 'PC 오프라인');
  String get statusOpen => _t('已连接', 'Connected', '接続済み', '연결됨');
  String get statusConnecting => _t('连接中', 'Connecting', '接続中', '연결 중');
  String get statusAuthFailed => _t('鉴权失败', 'Auth failed', '認証失敗', '인증 실패');
  String get statusDisconnected => _t('已断开', 'Disconnected', '切断済み', '연결 끊김');
  String get statusIdle => _t('未连接', 'Offline', '未接続', '연결 안 됨');
  String get connectTitle =>
      _t('连接到你的电脑', 'Connect to your PC', 'パソコンに接続', '내 PC에 연결');
  String get connectHint => _t(
    '请扫描电脑端二维码，或粘贴完整加密配对码',
    'Scan the desktop QR code or paste the complete encrypted pairing code',
    'パソコンのQRコードをスキャンするか、暗号化ペアリングコード全体を貼り付けてください',
    'PC의 QR 코드를 스캔하거나 암호화 페어링 코드 전체를 붙여넣으세요',
  );
  String get connecting => _t('连接中…', 'Connecting…', '接続中…', '연결 중…');
  String get connect => _t('连接', 'Connect', '接続', '연결');
  String authFailedDetail(Object err) => _t(
    '鉴权失败：$err（令牌可能已重置，请重新扫码）',
    'Auth failed: $err (token may have been reset — re-scan the pairing QR)',
    '認証失敗：$err（トークンがリセットされた可能性があります。QRコードを再度スキャンしてください）',
    '인증 실패: $err (토큰이 초기화되었을 수 있습니다. QR 코드를 다시 스캔하세요)',
  );
  String connectFailedDetail(Object err) => _t(
    '连接失败：$err（将自动重试）',
    'Connection failed: $err (will retry automatically)',
    '接続失敗：$err（自動で再試行します）',
    '연결 실패: $err (자동으로 다시 시도합니다)',
  );
  // ---- 网关节点 ----
  String get gatewayLabel => _t('网关节点', 'Gateway', 'ゲートウェイ', '게이트웨이');
  String get gatewayCN => _t('国内节点', 'China node', '中国本土', '중국 본토');
  String get gatewayINTL => _t('国际节点', 'Global node', 'グローバル', '글로벌');
  String get gatewayPair => _t('配对节点', 'Paired node', 'ペアリング先', '페어링한 노드');
  String gatewaySwitchHint(String host) =>
      _t('当前节点：$host', 'Current node: $host', '現在の接続先：$host', '현재 노드: $host');
  String get gatewaySwitched => _t(
    '已切换节点，正在重连…（电脑端插件需连接同一网关）',
    'Node switched, reconnecting… (the desktop plugin must use the same gateway)',
    '接続先を変更しました。再接続中…（パソコンと同じ接続先を選んでください）',
    '노드를 변경했습니다. 다시 연결하는 중… (PC와 같은 노드를 선택하세요)',
  );
  String get pcDirectory => _t('电脑目录', 'PC directories', 'PCのフォルダ', 'PC 폴더');
  String get sessions => _t('会话', 'Sessions', 'セッション', '세션');
  String get noSessions =>
      _t('暂无会话', 'No sessions yet', 'セッションはまだありません', '아직 세션이 없습니다');
  String get noSessionsHint => _t(
    '点击右下角「新会话」向电脑发送第一个任务',
    'Tap "New session" to send your first task',
    '右下の「新規セッション」をタップして最初のタスクを送信しましょう',
    '오른쪽 아래의 ‘새 세션’을 눌러 첫 작업을 보내세요',
  );
  String get fromPhone => _t('手机创建', 'From phone', 'スマホで作成', '휴대폰에서 생성');
  String get fromPc => _t('电脑创建', 'From PC', 'PCで作成', 'PC에서 생성');
  String modelOf(String m) => _t('模型 $m', 'Model $m', 'モデル $m', '모델 $m');
  String get sessionActions =>
      _t('会话操作', 'Session actions', 'セッション操作', '세션 관리');
  String get pcSessionNoDelete => _t(
    '电脑端会话不可删',
    'Desktop-created sessions cannot be deleted',
    'PCで作成したセッションは削除できません',
    'PC에서 만든 세션은 삭제할 수 없습니다',
  );
  String get running => _t('运行中', 'Running', '実行中', '실행 중');
  String get browseDir =>
      _t('浏览此目录', 'Browse this directory', 'このフォルダを開く', '이 폴더 열기');
  String readFailed(Object e) =>
      _t('读取失败：$e', 'Failed to read: $e', '読み込み失敗：$e', '불러오기 실패: $e');
  String get emptyDir => _t('（空目录）', '(empty)', '（空のフォルダ）', '(빈 폴더)');
  String get emptyShort => _t('（空）', '(empty)', '（空）', '(비어 있음)');
  String pendingApprovalBanner(int n) => _t(
    '有 $n 项待审批',
    '$n pending approval${n > 1 ? 's' : ''}',
    '承認待ち $n 件',
    '승인 대기 $n건',
  );

  // ---- 扫码配对 ----
  String get pairScanTitle =>
      _t('扫码配对', 'Scan pairing QR', 'QRコードでペアリング', 'QR 코드로 페어링');
  String get aimAtQr => _t(
    '对准电脑端配对页上的二维码',
    'Point at the QR code on the desktop pairing page',
    'パソコンのペアリング画面にあるQRコードにカメラを向けてください',
    'PC 페어링 화면의 QR 코드에 카메라를 맞추세요',
  );
  String cameraStartFailed(Object e) => _t(
    '相机启动失败：$e',
    'Camera failed to start: $e',
    'カメラを起動できません：$e',
    '카메라 시작 실패: $e',
  );
  String get cameraPermission => _t(
    '相机权限未授权，请在系统设置中允许「dsh_solo」使用相机后重试',
    'Camera permission denied. Allow "dsh_solo" to use the camera in system settings and retry',
    'システム設定でDSH-SOLOのカメラの使用を許可してから再試行してください',
    '시스템 설정에서 DSH-SOLO의 카메라 사용을 허용하고 다시 시도하세요',
  );
  String get notPairingQr => _t(
    '不是配对二维码，请扫描电脑端配对页的二维码',
    'Not a pairing QR — scan the one on the desktop pairing page',
    'ペアリング用のQRコードではありません。パソコンのペアリング画面のコードをスキャンしてください',
    '페어링용 QR 코드가 아닙니다. PC 페어링 화면의 QR 코드를 스캔하세요',
  );
  String get cameraError => _t('相机异常', 'Camera error', 'カメラエラー', '카메라 오류');

  // ---- 会话页 ----
  String sessionTitle(String? sid) => sid == null
      ? _t('新会话', 'New session', '新規セッション', '새 세션')
      : _t('会话 $sid', 'Session $sid', 'セッション $sid', '세션 $sid');
  String get gapBanner => _t(
    '部分历史事件已丢失（超出缓冲）',
    'Some history events were lost (buffer overflow)',
    'バッファの上限を超えたため、一部の履歴が失われました',
    '버퍼 한도를 초과하여 일부 기록이 누락되었습니다',
  );
  String get firstTaskHint => _t(
    '输入第一个任务开始',
    'Type your first task to begin',
    '最初のタスクを入力してください',
    '첫 작업을 입력하세요',
  );
  String get noNewEvents =>
      _t('暂无新事件', 'No new events yet', '新しいイベントはありません', '새 이벤트가 없습니다');
  String get addAttachment =>
      _t('添加附件', 'Add attachment', '添付ファイルを追加', '첨부 파일 추가');
  String get cameraOption => _t(
    '拍照（压缩后 ≤10MB）',
    'Camera (compressed ≤10MB)',
    '写真を撮る（圧縮後10MB以下）',
    '사진 촬영(압축 후 10MB 이하)',
  );
  String get galleryTitle => _t(
    '从相册选择（压缩后 ≤10MB）',
    'Photo gallery (compressed ≤10MB)',
    '写真を選択（圧縮後10MB以下）',
    '앨범에서 선택(압축 후 10MB 이하)',
  );
  String get selectProject =>
      _t('选择项目', 'Select project', 'プロジェクトを選択', '프로젝트 선택');
  String get selectProjectHint => _t(
    '在电脑端已有项目下创建新会话，原会话保留',
    'Create a new session in a desktop project. Existing sessions are kept.',
    'PCの既存プロジェクトで新しいセッションを開始します。元のセッションは残ります',
    'PC의 기존 프로젝트에 새 세션을 만듭니다. 원래 세션은 유지됩니다',
  );
  String get noProjects => _t(
    '暂无可用项目，请先在电脑端添加工作区',
    'No projects available. Add a workspace on the desktop first.',
    'プロジェクトがありません。先にPCでワークスペースを追加してください',
    '사용 가능한 프로젝트가 없습니다. 먼저 PC에서 작업 공간을 추가하세요',
  );
  String get projectsLoadFailed => _t(
    '无法获取项目，请确认电脑插件已更新并保持在线',
    'Cannot load projects. Update the desktop plugin and keep it online.',
    'プロジェクトを取得できません。PC側のソフトが最新でオンラインか確認してください',
    '프로젝트를 불러올 수 없습니다. PC 앱이 최신 버전이고 온라인인지 확인하세요',
  );
  String get projectSelected => _t(
    '项目已选择，发送消息后创建新会话',
    'Project selected. Send a message to create the new session.',
    'プロジェクトを選択しました。メッセージを送信するとセッションが作成されます',
    '프로젝트를 선택했습니다. 메시지를 보내면 새 세션이 생성됩니다',
  );
  String get pcFile => _t('电脑文件', 'PC file', 'PCのファイル', 'PC 파일');
  String get pcFileSubtitle => _t(
    '从电脑工作区目录选择，不占手机流量',
    'Pick from the PC workspace — no phone bandwidth used',
    'PCの作業フォルダから選択します。スマホのデータ通信量は消費しません',
    'PC 작업 공간에서 선택합니다. 휴대폰 데이터를 사용하지 않습니다',
  );
  String get linkTitle =>
      _t('在线文档链接', 'Online doc link', 'オンライン文書のリンク', '온라인 문서 링크');
  String get linkSubtitle => _t(
    '粘贴 URL，由电脑端抓取',
    'Paste a URL — fetched by the desktop agent',
    'URLを貼り付けるとPCが取得します',
    'URL을 붙여넣으면 PC에서 가져옵니다',
  );
  String get taskHint => _t(
    '给电脑上的 AI 下任务…',
    'Give the PC AI a task…',
    'PCのAIにタスクを依頼…',
    'PC의 AI에 작업 요청…',
  );
  String get send => _t('发送', 'Send', '送信', '보내기');
  String get invalidUrl => _t(
    '请输入 http(s):// 开头的链接',
    'Enter a link starting with http(s)://',
    'http:// または https:// で始まるリンクを入力してください',
    'http:// 또는 https://로 시작하는 링크를 입력하세요',
  );
  String uploadFailed(Object e) =>
      _t('上传失败：$e', 'Upload failed: $e', 'アップロード失敗：$e', '업로드 실패: $e');
  String sendFailed(Object e) =>
      _t('发送失败：$e', 'Send failed: $e', '送信失敗：$e', '전송 실패: $e');
  String get unknownError => _t('未知错误', 'unknown error', '不明なエラー', '알 수 없는 오류');
  String sendError(Object e) =>
      _t('发送异常：$e', 'Send error: $e', '送信中のエラー：$e', '전송 중 오류: $e');
  String approveOk(bool approved) => approved
      ? _t('已允许', 'Allowed', '許可しました', '허용됨')
      : _t('已拒绝', 'Denied', '拒否しました', '거부됨');
  String approveFailed(Object e) =>
      _t('响应失败：$e', 'Respond failed: $e', '応答できませんでした：$e', '응답 실패: $e');
  String approveError(Object e) =>
      _t('响应异常：$e', 'Respond error: $e', '応答中のエラー：$e', '응답 중 오류: $e');
  String get allowedShort => _t('已允许', 'Allowed', '許可しました', '허용됨');
  String get denied => _t('已拒绝', 'Denied', '拒否しました', '거부됨');
  String callingTool(String name) =>
      _t('调用工具 $name', 'Call tool $name', 'ツールを呼び出し：$name', '도구 호출: $name');
  String get toolFailed =>
      _t('工具执行失败', 'Tool failed', 'ツールの実行に失敗しました', '도구 실행 실패');
  String get toolResult => _t('工具返回', 'Tool result', 'ツールの結果', '도구 결과');
  String turnEnded(String reason) => _t(
    '回合结束（$reason）',
    'Turn ended ($reason)',
    'ターン終了（$reason）',
    '턴 종료($reason)',
  );
  String turnEndWith(String reason, String msg) => _t(
    '回合结束（$reason：$msg）',
    'Turn ended ($reason: $msg)',
    'ターン終了（$reason：$msg）',
    '턴 종료($reason: $msg)',
  );
  String execTool(String detail) => _t(
    '执行工具 $detail',
    'Run tool $detail',
    'ツールを実行：$detail',
    '도구 실행: $detail',
  );
  String get toolDone =>
      _t('工具执行完成', 'Tool finished', 'ツールの実行が完了しました', '도구 실행 완료');
  String pendingApprovalCard(String toolName) => _t(
    '待审批：[$toolName]',
    'Approval needed: [$toolName]',
    '承認待ち：[$toolName]',
    '승인 필요: [$toolName]',
  );
  String get taskDone => _t('任务完成', 'Task completed', 'タスク完了', '작업 완료');
  String taskFailed(String? error) => (error == null || error.isEmpty)
      ? _t('任务失败', 'Task failed', 'タスク失敗', '작업 실패')
      : _t(
          '任务失败：$error',
          'Task failed: $error',
          'タスク失敗：$error',
          '작업 실패: $error',
        );
  String get thinking => _t('正在思考…', 'Thinking…', '考え中…', '생각 중…');
  String get sendingPrompt => _t('发送中…', 'Sending…', '送信中…', '전송 중…');
  String get promptUnconfirmed => _t(
    '未收到发送确认。请先查看会话，避免重复发送。',
    'Delivery unconfirmed. Check the conversation before resending.',
    '送信を確認できません。再送前に会話を確認してください。',
    '전송을 확인하지 못했습니다. 다시 보내기 전에 대화를 확인하세요.',
  );
  String get pickModel => _t('选择模型', 'Pick model', 'モデルを選択', '모델 선택');
  String get followDesktopDefault =>
      _t('跟随电脑端默认', 'Follow desktop default', 'PCの既定値を使用', 'PC 기본값 사용');
  String get noModelsHint => _t(
    '快照中没有模型列表（电脑端未连接或宿主模型目录未就绪）',
    'No models in the snapshot (desktop offline, or model catalog not ready)',
    'モデル一覧を取得できません。PCがオフラインか、一覧の準備中です',
    '모델 목록이 없습니다. PC가 오프라인이거나 목록을 준비 중입니다',
  );
  String get modelNewSessionOnly => _t(
    '当前电脑端不支持切换已有会话的模型，选择仅对新建会话生效',
    'This desktop cannot switch models of existing sessions; the choice applies to new sessions only',
    'このPCでは既存セッションのモデルを変更できません。選択は新規セッションにのみ適用されます',
    '이 PC에서는 기존 세션의 모델을 바꿀 수 없습니다. 새 세션에만 적용됩니다',
  );
  String get stopTask => _t('停止任务', 'Stop task', 'タスクを停止', '작업 중지');
  String get taskStopped => _t('任务已停止', 'Task stopped', 'タスク停止', '작업 중지됨');
  String get notifyPromptTitle =>
      _t('开启通知提醒', 'Enable notification alerts', '通知を有効にしますか？', '알림을 켤까요?');
  String get notifyPromptBody => _t(
    '退到后台时，任务完成、需要审批或任务被停止会通过系统通知提醒你，点击通知可直达对应会话。',
    'When the app is in the background, system notifications alert you to completed tasks, pending approvals or stopped tasks. Tap a notification to open its session.',
    'アプリがバックグラウンドのときも、タスクの完了や停止、承認依頼を通知します。通知をタップすると該当のセッションが開きます。',
    '앱이 백그라운드에 있어도 작업 완료, 승인 요청, 작업 중지를 알려 드립니다. 알림을 누르면 해당 세션이 열립니다.',
  );
  String get enableNotifications => _t('开启通知', 'Enable', '有効にする', '켜기');
  String get notNow => _t('暂不', 'Not now', '後で', '나중에');
  String get notificationReminders =>
      _t('通知提醒', 'Notification alerts', '通知', '알림');
  String get notificationsOn => _t('已开启', 'Enabled', '有効', '켜짐');
  String get notificationsOff => _t(
    '未开启；开启后 App 在后台也能收到任务提醒',
    'Disabled; enable to receive task alerts while the app is in the background',
    'オフです。有効にするとバックグラウンドでも通知を受け取れます',
    '꺼져 있습니다. 켜면 백그라운드에서도 작업 알림을 받습니다',
  );
  String get workstations => _t('工作站', 'Workstations', 'ワークステーション', '워크스테이션');
  String get workstation => _t('工作站', 'Workstation', 'ワークステーション', '워크스테이션');
  String get addWorkstation =>
      _t('添加工作站', 'Add workstation', 'ワークステーションを追加', '워크스테이션 추가');
  String get manageWorkstations =>
      _t('管理工作站', 'Manage workstations', 'ワークステーションを管理', '워크스테이션 관리');
  String get noStations => _t(
    '暂无已保存的工作站',
    'No saved workstations',
    '保存されたワークステーションはありません',
    '저장된 워크스테이션이 없습니다',
  );
  String get deleteStationConfirm => _t(
    '删除该工作站的配对？删除后需重新扫码才能再次连接这台电脑。',
    'Delete this workstation pairing? You must re-scan the QR to connect this computer again.',
    'このワークステーションとのペアリングを削除しますか？再接続にはQRコードのスキャンが必要です。',
    '이 워크스테이션의 페어링을 삭제할까요? 다시 연결하려면 QR 코드를 다시 스캔해야 합니다.',
  );
  String get close => _t('关闭', 'Close', '閉じる', '닫기');
  String get save => _t('保存', 'Save', '保存', '저장');
  String get pickPcFile =>
      _t('选择电脑文件', 'Pick a PC file', 'PCのファイルを選択', 'PC 파일 선택');
  String get noDirTreeHint => _t(
    '快照中没有目录树（电脑端未连接？）',
    'No directory tree in the snapshot (desktop connected?)',
    'フォルダ一覧がありません。PCの接続を確認してください',
    '폴더 목록이 없습니다. PC 연결을 확인하세요',
  );
  String get sendFailedToast => _t('发送失败', 'Send failed', '送信失敗', '전송 실패');

  // —— 附件 ——
  String get attachmentPhoto => _t(
    '拍照（压缩后 ≤10MB）',
    'Camera (compressed ≤10MB)',
    '写真を撮る（圧縮後10MB以下）',
    '사진 촬영(압축 후 10MB 이하)',
  );
  String get attachmentGallery => _t(
    '从相册选择（压缩后 ≤10MB）',
    'Photo library (compressed ≤10MB)',
    '写真を選択（圧縮後10MB以下）',
    '앨범에서 선택(압축 후 10MB 이하)',
  );
  String get attachmentGalleryTitle =>
      _t('从相册选择', 'Photo gallery', '写真を選択', '앨범에서 선택');
  String get attachmentPcFile => _t('电脑文件', 'PC file', 'PCのファイル', 'PC 파일');
  String get attachmentPcHint => _t(
    '从电脑工作区目录选择，不占手机流量',
    'Pick from the PC workspace — no phone bandwidth',
    'PCの作業フォルダから選択します。スマホのデータ通信量は消費しません',
    'PC 작업 공간에서 선택합니다. 휴대폰 데이터를 사용하지 않습니다',
  );
  String get attachmentLink =>
      _t('在线文档链接', 'Online doc link', 'オンライン文書のリンク', '온라인 문서 링크');
  String get attachmentLinkHint => _t(
    '粘贴 URL，由电脑端抓取',
    'Paste a URL — fetched by the desktop',
    'URLを貼り付けるとPCが取得します',
    'URL을 붙여넣으면 PC에서 가져옵니다',
  );
  String get uploadFailedToastUnused =>
      _t('上传失败', 'Upload failed', 'アップロード失敗', '업로드 실패'); // 保留占位
  String uploadRejected(Object e) =>
      _t('上传被拒绝：$e', 'Upload rejected: $e', 'アップロードが拒否されました：$e', '업로드 거부됨: $e');
  String maxAttachments(int n) => _t(
    '每条消息最多 $n 个附件',
    'Max $n attachments per message',
    '添付できるのは1通につき $n 件までです',
    '메시지당 최대 $n개까지 첨부할 수 있습니다',
  );
  String fileTooLarge(double mb) => _t(
    '文件 ${mb.toStringAsFixed(1)}MB 超过 10MB 上限',
    'File (${mb.toStringAsFixed(1)}MB) exceeds the 10MB limit',
    'ファイル（${mb.toStringAsFixed(1)}MB）が上限の10MBを超えています',
    '파일 크기(${mb.toStringAsFixed(1)}MB)가 10MB 제한을 초과합니다',
  );
  String get attachmentStillUploading => _t(
    '附件还在上传中',
    'Attachments are still uploading',
    '添付ファイルをアップロード中です',
    '첨부 파일을 업로드하는 중입니다',
  );
  String get linkDialogTitle =>
      _t('在线文档链接', 'Online doc link', 'オンライン文書のリンク', '온라인 문서 링크');
  String get linkHint => _t(
    'https://…（网页 / 文档链接）',
    'https://… (web / doc link)',
    'https://…（ウェブページ・文書のリンク）',
    'https://… (웹페이지 또는 문서 링크)',
  );
  String get pickPcFileTitle =>
      _t('选择电脑文件', 'Pick a PC file', 'PCのファイルを選択', 'PC 파일 선택');
  String get noDirTreeShort => _t(
    '快照中没有目录树（电脑端未连接？）',
    'No directory tree in the snapshot (desktop offline?)',
    'フォルダ一覧がありません。PCの接続を確認してください',
    '폴더 목록이 없습니다. PC 연결을 확인하세요',
  );
  String get linkPlaceholder => _t(
    'https://…（网页 / 文档链接）',
    'https://… (web / doc link)',
    'https://…（ウェブページ・文書のリンク）',
    'https://… (웹페이지 또는 문서 링크)',
  );

  // —— AppState 异常（无 BuildContext 也能用）——
  String get relayNotConnected => _t(
    'relay 未连接',
    'relay not connected',
    '中継サーバーに接続していません',
    '중계 서버에 연결되지 않았습니다',
  );

  // ---- 事件渲染（会话页 _buildBubbles 用）----
  String toolCall(String name) =>
      _t('调用工具 $name', 'Call tool $name', 'ツールを呼び出し：$name', '도구 호출: $name');
  String toolStarted(String detail) => _t(
    '执行工具 $detail',
    'Run tool $detail',
    'ツールを実行：$detail',
    '도구 실행: $detail',
  );
  String get toolCompletedLabel =>
      _t('工具执行完成', 'Tool finished', 'ツールの実行が完了しました', '도구 실행 완료');

  String get rename => _t('重命名', 'Rename', '名前を変更', '이름 변경');
  String get deleteSessionTitle =>
      _t('删除会话', 'Delete session', 'セッションを削除', '세션 삭제');
  String get cameraStartFailedShort =>
      _t('相机启动失败', 'Camera failed to start', 'カメラを起動できません', '카메라를 시작할 수 없습니다');
  String cameraErrorDetail(Object code) =>
      _t('相机异常：$code', 'Camera error: $code', 'カメラエラー：$code', '카메라 오류: $code');
  String get chunkUploadFailed =>
      _t('分块上传失败', 'Chunk upload failed', '分割アップロード失敗', '분할 업로드 실패');
  String get uploadNoPath => _t(
    '上传未返回文件路径',
    'Upload returned no file path',
    'アップロード先のパスが返されませんでした',
    '업로드한 파일의 경로를 받지 못했습니다',
  );
  String get emptyEvent =>
      _t('(空事件)', '(unknown event)', '（不明なイベント）', '(알 수 없는 이벤트)');

  // —— 目录浏览 ——
  String loadFailed(Object e) =>
      _t('读取失败：$e', 'Failed to read: $e', '読み込み失敗：$e', '불러오기 실패: $e');

  // —— Diff 查看器 ——
  String get changesTitle => _t('文件变更', 'File changes', 'ファイルの変更', '파일 변경 사항');
  String get noChanges => _t(
    '本会话还没有文件变更',
    'No file changes in this session',
    'このセッションにファイルの変更はありません',
    '이 세션에는 파일 변경 사항이 없습니다',
  );
  String get newFileTag => _t('新建', 'New', '新規', '새 파일');
  String get modifiedTag => _t('修改', 'Modified', '変更', '수정');
  String get diagnosticsCopied => _t(
    '已复制诊断信息，不含令牌、服务器地址或聊天内容',
    'Diagnostics copied without tokens, server addresses or chat content',
    'トークン、サーバーアドレス、会話を含まない診断情報をコピーしました',
    '토큰, 서버 주소, 대화 내용을 제외한 진단 정보를 복사했습니다',
  );

  String get help => _t('使用帮助', 'Help', '使い方', '도움말');
  String get installAndPair =>
      _t('安装与配对', 'Install and pair', 'インストールとペアリング', '설치 및 페어링');
  String get pairInstructions => _t(
    '在电脑上打开 DSH-SOLO 工作站，选择共享项目并生成二维码。使用 DeepSeek Harness 时也可直接打开 dsh-solo-agent 插件的「手机配对」页面。在手机「设备连接」中选择与电脑相同的节点，扫码或粘贴完整加密配对码。使用期间保持电脑端运行。',
    'Open the DSH-SOLO workstation on your computer, choose projects to share and generate a QR code. For DeepSeek Harness you can also use Phone pairing in the dsh-solo-agent plugin. Under Device connection, choose the same gateway as your computer and scan the QR code or paste the full encrypted pairing code. Keep the desktop software running.',
    'PCでDSH-SOLOを開き、共有するプロジェクトを選んでQRコードを表示します。DeepSeek Harnessではdsh-solo-agentのペアリング画面も使えます。スマホの「デバイス接続」でPCと同じゲートウェイを選び、QRコードをスキャンするか暗号化ペアリングコード全体を貼り付けます。使用中はPC側のアプリを起動したままにしてください。',
    'PC에서 DSH-SOLO를 열고 공유할 프로젝트를 선택해 QR 코드를 표시하세요. DeepSeek Harness에서는 dsh-solo-agent의 페어링 화면도 사용할 수 있습니다. 휴대폰의 ‘기기 연결’에서 PC와 같은 게이트웨이를 선택하고 QR 코드를 스캔하거나 암호화 페어링 코드 전체를 붙여넣으세요. 사용하는 동안 PC 앱을 계속 실행하세요.',
  );
  String get projectsAndSessions =>
      _t('项目与会话', 'Projects and sessions', 'プロジェクトとセッション', '프로젝트와 세션');
  String get projectInstructions => _t(
    '新会话点击“＋ → 选择项目”，发送第一条消息后会在所选电脑项目中创建会话。在已有会话中选择项目会开始新会话，原会话保留。',
    'For a new session, select + → Select project. The first message creates the session in that desktop project. Selecting a project in an existing session starts a new session and keeps the original.',
    '「＋」から「プロジェクトを選択」を選びます。最初のメッセージを送ると、PCの選択したプロジェクトにセッションが作成されます。既存のセッションでプロジェクトを選ぶと、新しいセッションが始まり、元の会話も残ります。',
    '‘＋ → 프로젝트 선택’을 누르세요. 첫 메시지를 보내면 선택한 PC 프로젝트에 세션이 생성됩니다. 기존 세션에서 프로젝트를 선택하면 원래 세션은 유지되고 새 세션이 시작됩니다.',
  );
  String get connectionProblems => _t(
    '无法连接或工具不可用',
    'Connection or tool problems',
    '接続やツールの問題',
    '연결 또는 도구 문제',
  );
  String get troubleshoot => _t(
    '核对加密配对码，确认电脑插件在线；连上转发服务器并不代表已连上电脑。更新插件后完全退出并重启桌面版。工具跟随电脑端默认 Agent 预设；旧版创建的缺工具会话可另建一条会话测试。',
    'Check the device token and desktop plugin. A relay connection alone does not confirm the desktop is online. Fully quit and restart the desktop after updating the plugin. Tools follow its default Agent preset; test a new session if an older session has missing tools.',
    'ペアリングコードとPC側の接続を確認してください。中継サーバーへの接続だけではPCがオンラインかどうかは分かりません。プラグインの更新後はPCアプリを完全に終了して再起動します。ツールはPCの既定のエージェント設定に従います。古い会話でツールが使えない場合は新しいセッションでお試しください。',
    '페어링 코드와 PC의 연결 상태를 확인하세요. 중계 서버에 연결되어도 PC는 오프라인일 수 있습니다. 플러그인을 업데이트한 후 PC 앱을 완전히 종료하고 다시 시작하세요. 도구는 PC의 기본 에이전트 설정을 따릅니다. 이전 세션에서 도구가 보이지 않으면 새 세션에서 시도하세요.',
  );
  String get reportIssue =>
      _t('反馈问题', 'Reporting a problem', '問題を報告する', '문제 신고');
  String get reportInstructions => _t(
    '记录复现步骤、发生时间、App 与插件版本及错误提示，向提供安装包的维护者反馈。诊断信息仅在点击下方按钮时复制，不会自动发送。请勿分享配对令牌、二维码或未经检查的聊天截图。',
    'Report reproduction steps, time, app/plugin versions and the error to the maintainer who provided the app. The button below only copies diagnostics; nothing is sent automatically. Do not share pairing tokens, QR codes or unchecked chat screenshots.',
    '再現手順、発生時刻、アプリとプラグインのバージョン、エラーを配布元にお知らせください。下のボタンは診断情報をコピーするだけで、自動送信はしません。ペアリング用トークン、QRコード、内容を確認していない会話のスクリーンショットは共有しないでください。',
    '재현 절차, 발생 시각, 앱과 플러그인 버전, 오류 내용을 배포 담당자에게 알려 주세요. 아래 버튼은 진단 정보만 복사하며 자동으로 전송하지 않습니다. 페어링 토큰, QR 코드, 내용을 확인하지 않은 대화 스크린샷은 공유하지 마세요.',
  );
  String get copyDiagnostics =>
      _t('复制连接诊断', 'Copy connection diagnostics', '接続の診断情報をコピー', '연결 진단 정보 복사');
  String get privacy =>
      _t('隐私与权限', 'Privacy and permissions', 'プライバシーと権限', '개인정보 및 권한');
  String get dataFlow =>
      _t('数据经过哪里', 'Where data travels', 'データの経路', '데이터 전송 경로');
  String get dataFlowInfo => _t(
    '手机与电脑端建立端到端加密连接。中转服务可见连接 IP、连接令牌、时间与密文大小，但不持有解密密钥。会话、任务、审批及附件内容以密文转发；重连历史从电脑端重新加密后获取。任务内容仍由电脑端及其配置的模型服务处理。',
    'The app establishes an end-to-end encrypted connection to the desktop. The relay sees connection IPs, routing tokens, timing and ciphertext sizes, but has no decryption keys. Conversations, tasks, approvals and attachments are forwarded as ciphertext; reconnection history is re-encrypted by the desktop. The desktop and its configured model services still process task content.',
    'スマホとPCの間はエンドツーエンドで暗号化されます。中継サーバーは接続元IP、ルーティング用トークン、通信時刻、暗号文のサイズを確認できますが、復号鍵は持ちません。会話、タスク、承認、添付ファイルは暗号化して転送し、再接続時の履歴もPCで再暗号化します。タスクの内容はPCと設定されたモデルサービスで処理されます。',
    '휴대폰과 PC 간 연결은 종단 간 암호화됩니다. 중계 서버는 접속 IP, 라우팅 토큰, 통신 시각과 암호문 크기를 볼 수 있지만 복호화 키는 보유하지 않습니다. 대화, 작업, 승인 및 첨부 파일은 암호화되어 전송되며 재연결 시 기록은 PC에서 다시 암호화합니다. 작업 내용은 PC와 설정된 모델 서비스에서 처리합니다.',
  );
  String get projectPrivacy => _t(
    '项目选择与附件',
    'Projects and attachments',
    'プロジェクトの選択と添付ファイル',
    '프로젝트 선택 및 첨부 파일',
  );
  String get projectPrivacyInfo => _t(
    '选择项目只请求电脑已有项目的名称和标识，不扫描或上传整个项目文件夹。手机选择照片或拍照发送时，所选图片会经过中转服务传到电脑；工具结果或回复中出现的文件内容也可能经过中转。',
    'Project selection requests registered project names and IDs without scanning or uploading entire project folders. Photos selected or taken for sending travel through the relay to the desktop. File content included in tool results or replies may also pass through the relay.',
    'プロジェクトを選ぶ際は、登録済みの名前とIDだけを取得します。フォルダ全体のスキャンやアップロードは行いません。送信する写真は中継サーバー経由でPCに届きます。ツールの結果や返信に含まれるファイルの内容も中継される場合があります。',
    '프로젝트를 선택할 때 등록된 이름과 ID만 요청하며 폴더 전체를 스캔하거나 업로드하지 않습니다. 보내기 위해 선택하거나 촬영한 사진은 중계 서버를 거쳐 PC로 전송됩니다. 도구 결과나 답변에 포함된 파일 내용도 중계될 수 있습니다.',
  );
  String get localStorage =>
      _t('传输与本机保存', 'Transport and local storage', '通信と端末への保存', '전송 및 기기 저장');
  String get storageInfo => _t(
    '扫码或完整加密配对码用于验证电脑身份，旧二维码与单独连接令牌不能建立加密连接。配对凭据使用系统安全存储，本地仍会保存部分会话缓存；端到端加密不等于本机会话缓存加密。公网仍应使用 WSS。请勿分享配对二维码或配对码，重置后所有手机需重新配对。',
    'Scan the QR code or paste the complete encrypted pairing code to verify the desktop. Legacy QR codes and routing tokens alone cannot establish an encrypted connection. Pairing credentials use platform secure storage; some session history remains cached locally without application-level encryption. Continue using WSS for public deployments. Keep pairing credentials private; resetting them requires every phone to pair again.',
    'QRコードまたは暗号化ペアリングコード全体でPCを確認します。旧QRコードや接続トークンだけでは暗号化接続できません。認証情報はシステムの安全な領域に保存しますが、一部の会話履歴はアプリで暗号化せずに端末にキャッシュします。公開ネットワークではWSSをお使いください。ペアリング情報を他人に教えないでください。リセット後はすべてのスマホで再ペアリングが必要です。',
    'QR 코드 또는 암호화 페어링 코드 전체로 PC를 확인합니다. 이전 QR 코드나 연결 토큰만으로는 암호화 연결을 할 수 없습니다. 페어링 정보는 시스템 보안 저장소에 보관하지만 일부 대화 기록은 앱에서 별도로 암호화하지 않고 기기에 캐시합니다. 공개 네트워크에서는 WSS를 사용하세요. 페어링 정보를 공유하지 마세요. 초기화하면 모든 휴대폰을 다시 페어링해야 합니다.',
  );
  String get cameraAndPhotos =>
      _t('相机与照片', 'Camera and photos', 'カメラと写真', '카메라 및 사진');
  String get cameraInfo => _t(
    '扫码配对与拍照使用相机；选择照片通过系统选择器获取你选中的图片。相关操作由你主动触发，可在系统的应用权限设置中管理。普通文字会话不需要使用相机。',
    'QR pairing and taking photos use the camera. Photo selection uses the system picker to access your selected images. You initiate these actions and can manage permissions in system app settings. Text conversations do not need camera access.',
    'QRコードの読み取りと撮影にカメラを使います。写真はシステムの選択画面で選んだ画像だけを取得します。これらはユーザーの操作で開始し、権限はシステム設定で管理できます。テキストの会話にカメラは不要です。',
    'QR 코드 스캔과 사진 촬영에 카메라를 사용합니다. 사진은 시스템 선택기에서 직접 선택한 이미지만 가져옵니다. 해당 기능은 사용자가 실행하며 권한은 시스템 설정에서 관리할 수 있습니다. 텍스트 대화에는 카메라가 필요하지 않습니다.',
  );
  String get browserFailed => _t(
    '无法打开浏览器，可复制页面上的地址访问',
    'Could not open a browser. Copy the address shown on this page instead.',
    'ブラウザを開けません。表示されたアドレスをコピーして開いてください',
    '브라우저를 열 수 없습니다. 화면의 주소를 복사해 접속하세요',
  );
  String get openLink => _t('打开链接', 'Open link', 'リンクを開く', '링크 열기');
  String get about =>
      _t('关于 DSH-SOLO', 'About DSH-SOLO', 'DSH-SOLOについて', 'DSH-SOLO 정보');
  String get appSummary => _t(
    '通过手机远程使用电脑上的 Codex、Antigravity CLI 和 DeepSeek Harness。',
    'Control Codex, Antigravity CLI and DeepSeek Harness on your computer from your phone.',
    'スマホからPCのCodex、Antigravity CLI、DeepSeek Harnessを操作できます。',
    '휴대폰에서 PC의 Codex, Antigravity CLI, DeepSeek Harness를 원격으로 사용하세요.',
  );
  String get sourceCode => _t(
    '项目源码（GitHub）',
    'Project source (GitHub)',
    'ソースコード（GitHub）',
    '프로젝트 소스 코드(GitHub)',
  );
  String get author => _t('作者', 'Author', '作者', '개발자');
  String get appVersion => _t('App 版本', 'App version', 'アプリのバージョン', '앱 버전');
  String get versionUnavailable => _t(
    '版本信息暂不可用',
    'Version unavailable',
    'バージョン情報を取得できません',
    '버전 정보를 확인할 수 없습니다',
  );
  String get desktopPlugin =>
      _t('电脑端插件', 'Desktop plugin', 'PC用プラグイン', 'PC 플러그인');
  String get updates => _t('获取更新', 'Getting updates', 'アップデート方法', '업데이트 방법');
  String get updateInfo => _t(
    'App 更新请从维护者提供的发布渠道获取。目前不提供应用内自动更新。电脑端插件请通过 DeepSeek Harness 插件管理器更新。',
    'Get app updates from the maintainer’s release channel. In-app automatic updates are not available. Update the desktop plugin through the DeepSeek Harness plugin manager.',
    'アプリは配布元から更新してください。アプリ内の自動更新には対応していません。PC用プラグインはDeepSeek Harnessのプラグイン管理画面で更新してください。',
    '앱 업데이트는 배포 채널에서 받으세요. 앱 내 자동 업데이트는 지원하지 않습니다. PC 플러그인은 DeepSeek Harness 플러그인 관리자에서 업데이트하세요.',
  );
  String get license =>
      _t('开源许可', 'Open-source license', 'オープンソースライセンス', '오픈 소스 라이선스');
  String get licenseInfo => _t(
    'DSH-SOLO 使用 MIT 许可证。第三方组件的许可证可在下方查看。',
    'DSH-SOLO is licensed under MIT. View third-party component licenses below.',
    'DSH-SOLOはMITライセンスで配布されています。外部ライブラリのライセンスは以下で確認できます。',
    'DSH-SOLO는 MIT 라이선스를 사용합니다. 아래에서 타사 구성 요소의 라이선스를 확인할 수 있습니다.',
  );
  String get licenses =>
      _t('开源软件许可', 'Open-source licenses', '使用ライブラリのライセンス', '오픈 소스 소프트웨어 라이선스');
  String get settings => _t('设置', 'Settings', '設定', '설정');
  String get connectionSupport =>
      _t('连接与支持', 'Connection and support', '接続とサポート', '연결 및 지원');
  String get deviceConnection =>
      _t('设备连接', 'Device connection', 'デバイス接続', '기기 연결');
  String get appInfo => _t('应用信息', 'App information', 'アプリ情報', '앱 정보');
  String get submissionFailed =>
      _t('提交失败：', 'Submission failed: ', '送信失敗：', '제출 실패: ');

  String get permissionRequired =>
      _t('等待权限审批', 'Permission approval required', '権限の承認待ち', '권한 승인 필요');
  String get answerNeeded =>
      _t('等待你的回答', 'Your answer is needed', '回答をお待ちしています', '답변이 필요합니다');
  String get operationDetails =>
      _t('查看操作详情', 'Operation details', '操作の詳細を表示', '작업 세부 정보 보기');
  String get permissionScope => _t(
    '仅决定本次操作，不会修改电脑的全局权限。',
    'This decides this operation only, not global computer permissions.',
    '今回の操作にのみ適用されます。PC全体の権限は変更されません。',
    '이번 작업에만 적용됩니다. PC의 전체 권한 설정은 변경되지 않습니다.',
  );
  String get allowOnce => _t('允许一次', 'Allow once', '今回のみ許可', '한 번만 허용');
  String get customAnswer => _t(
    '补充或输入你的回答',
    'Your own answer or additional details',
    '回答や補足を入力',
    '답변이나 추가 내용 입력',
  );
  String get skip => _t('跳过', 'Skip', 'スキップ', '건너뛰기');
  String get submitAnswers => _t('提交回答', 'Submit answers', '回答を送信', '답변 제출');

  String get encrypted =>
      _t('端到端加密', 'End-to-end encrypted', 'エンドツーエンド暗号化', '종단 간 암호화');
  String get hiddenSaveFailed => _t(
    '无法保存隐藏列表',
    'Could not save the hidden list',
    '非表示リストを保存できませんでした',
    '숨김 목록을 저장하지 못했습니다',
  );
  String get archiveTitle => _t(
    '在 Codex 中归档？',
    'Archive in Codex?',
    'Codexでアーカイブしますか？',
    'Codex에서 보관할까요?',
  );
  String archiveConfirm(String title) => _t(
    '「$title」会在电脑上归档，关联的子代理会话也可能一起归档。可从「已归档」恢复此会话。',
    'This moves “$title” and may also archive its agent subthreads on the computer. You can restore the chat from Archived.',
    'PCで「$title」をアーカイブします。関連するサブエージェントの会話もアーカイブされる場合があります。「アーカイブ済み」から復元できます。',
    'PC에서 ‘$title’ 대화를 보관합니다. 연결된 하위 에이전트 대화도 함께 보관될 수 있습니다. ‘보관함’에서 복원할 수 있습니다.',
  );
  String get archive => _t('归档', 'Archive', 'アーカイブ', '보관');
  String get archiveDone => _t(
    '已在 Codex 归档',
    'Archived in Codex',
    'Codexでアーカイブしました',
    'Codex에서 보관했습니다',
  );
  String get noArchived => _t(
    '共享项目中没有已归档的手机会话',
    'No archived mobile chats in shared projects',
    '共有プロジェクトにアーカイブ済みのスマホの会話はありません',
    '공유 프로젝트에 보관된 휴대폰 대화가 없습니다',
  );
  String get archivedChats =>
      _t('已归档的手机会话', 'Archived mobile chats', 'アーカイブ済みのスマホの会話', '보관된 휴대폰 대화');
  String get restore => _t('恢复', 'Restore', '復元', '복원');
  String get restoreDone =>
      _t('已恢复到 Codex', 'Restored in Codex', 'Codexに復元しました', 'Codex에서 복원했습니다');
  String get archived => _t('已归档', 'Archived', 'アーカイブ済み', '보관함');
  String get backToChats => _t('返回会话', 'Back to chats', '会話に戻る', '대화로 돌아가기');
  String hiddenCount(int count) =>
      _t('已隐藏（$count）', 'Hidden ($count)', '非表示（$count）', '숨김($count)');
  String get queued => _t('已排队', 'Queued', '待機中', '대기 중');
  String get checkDesktop => _t('待电脑确认', 'Check desktop', 'PCで確認', 'PC 확인 필요');
  String get archiveCodex =>
      _t('在 Codex 归档', 'Archive in Codex', 'Codexでアーカイブ', 'Codex에서 보관');
  String get unhide => _t('取消隐藏', 'Unhide', '再表示', '숨김 해제');
  String get hideOnPhone =>
      _t('仅在此手机隐藏', 'Hide on this phone', 'このスマホでのみ非表示', '이 휴대폰에서만 숨기기');

  String get stopWaitingTitle =>
      _t('停止等待？', 'Stop waiting?', '待機を終了しますか？', '대기를 중지할까요?');
  String get stopWaitingInfo => _t(
    '停止等待不会撤回电脑队列中的消息。请先在 Codex 核对，重复发送可能让任务执行两次。',
    'This cannot cancel a queued message. Check Codex first. Sending again could run the same task twice.',
    '待機を終了してもPCで待機中のメッセージは取り消されません。先にCodexを確認してください。再送するとタスクが二重に実行される可能性があります。',
    '대기를 중지해도 PC에서 대기 중인 메시지는 취소되지 않습니다. 먼저 Codex를 확인하세요. 다시 보내면 작업이 두 번 실행될 수 있습니다.',
  );
  String get checked => _t('已核对', 'I checked', '確認しました', '확인했습니다');
  String get historyFailed => _t(
    '历史同步失败，点击重试',
    'History sync failed. Tap to retry.',
    '履歴の同期に失敗しました。タップして再試行',
    '기록 동기화 실패. 눌러서 다시 시도하세요',
  );
  String get codexBusy => _t(
    '其他应用正占用这条 Codex 会话',
    'Codex chat open elsewhere',
    '別のアプリでこのCodexの会話が開かれています',
    '다른 앱에서 이 Codex 대화를 사용 중입니다',
  );
  String get handoffHint => _t(
    '要在原会话中继续，可在工作站勾选「允许写入项目」和「允许交给电脑续聊」并重新配对。也可以等待电脑释放会话或创建分支。',
    'To keep this chat, enable writing and desktop handoff in the workstation and pair again. You can also wait for Codex to release it or create a branch.',
    '同じ会話を続けるには、ワークステーションでプロジェクトへの書き込みとPCへの引き継ぎを許可し、再度ペアリングします。PCが会話を解放するのを待つか、分岐を作成することもできます。',
    '원래 대화를 이어가려면 워크스테이션에서 프로젝트 쓰기와 PC로 대화 넘기기를 허용한 후 다시 페어링하세요. PC에서 대화가 종료될 때까지 기다리거나 분기를 만들 수도 있습니다.',
  );
  String get branchHint => _t(
    '请在另一端关闭这条会话后重试。也可以创建独立分支，保留已有对话和未发送的草稿。',
    'Close the chat in the other app, then retry. A branch copies the conversation and keeps your draft unsent.',
    '別のアプリで会話を閉じて再試行してください。分岐を作ると会話がコピーされ、未送信の下書きも残ります。',
    '다른 앱에서 대화를 닫고 다시 시도하세요. 분기를 만들면 기존 대화가 복사되고 보내지 않은 초안도 유지됩니다.',
  );
  String get createBranch => _t('创建分支', 'Create branch', '分岐を作成', '분기 만들기');
  String get loadEarlier =>
      _t('加载更早消息', 'Load earlier messages', '以前のメッセージを読み込む', '이전 메시지 불러오기');
  String get latest => _t('回到最新', 'Latest', '最新に戻る', '최신으로');
  String get queuedInfo => _t(
    '已排队，将使用电脑端 Codex 权限',
    'Queued · uses desktop permissions',
    '待機中・PCのCodexの権限で実行します',
    '대기 중 · PC의 Codex 권한으로 실행됩니다',
  );
  String get desktopRunning => _t(
    '电脑执行中，请在电脑端审批或停止',
    'Running on desktop · approve or stop there',
    'PCで実行中です。承認や停止はPCで行ってください',
    'PC에서 실행 중입니다. PC에서 승인하거나 중지하세요',
  );
  String get deliveryUnknown => _t(
    '尚未确认接收，请查看电脑端队列，避免重复发送',
    'Delivery unconfirmed. Check the desktop queue before resending.',
    '受信未確認です。再送前にPCのキューを確認してください',
    '수신이 확인되지 않았습니다. 다시 보내기 전에 PC 대기열을 확인하세요',
  );
  String get stopWaiting => _t('停止等待', 'Stop waiting', '待機を終了', '대기 중지');
  String steps(int count) =>
      _t('执行步骤（$count）', 'Steps ($count)', '実行手順（$count）', '실행 단계($count)');
  String get stepsFailed =>
      _t('部分步骤失败', 'Some steps failed', '一部の手順が失敗しました', '일부 단계 실패');
  String get expandReply =>
      _t('继续展开这条回复', 'Continue this reply', '返信の続きを読む', '답변 더 보기');
  String get saveConnectionError => _t(
    '无法安全保存连接设置，请重试',
    'Unable to save connection settings securely. Please retry.',
    '接続設定を安全に保存できませんでした。再試行してください',
    '연결 설정을 안전하게 저장하지 못했습니다. 다시 시도하세요',
  );
  String get channelDescription => _t(
    '任务完成与审批提醒',
    'Task and approval alerts',
    'タスク完了と承認依頼の通知',
    '작업 완료 및 승인 요청 알림',
  );
  String get rescan => _t(
    '请重新扫描电脑端二维码，或粘贴完整加密配对码',
    'Scan the desktop QR again or paste the complete encrypted pairing code.',
    'PCのQRコードを再度スキャンするか、暗号化ペアリングコード全体を貼り付けてください',
    'PC의 QR 코드를 다시 스캔하거나 암호화 페어링 코드 전체를 붙여넣으세요',
  );
  String get upgradeRelay => _t(
    '中转服务需要升级才能使用端到端加密',
    'Update the relay to use end-to-end encryption.',
    'エンドツーエンド暗号化には中継サーバーの更新が必要です',
    '종단 간 암호화를 사용하려면 중계 서버를 업데이트하세요',
  );
  String get pairFailed => _t(
    '加密配对验证失败，请重新扫码',
    'Encryption authentication failed. Scan the QR code again.',
    '暗号化ペアリングの認証に失敗しました。再度スキャンしてください',
    '암호화 페어링 인증에 실패했습니다. QR 코드를 다시 스캔하세요',
  );
  String get revoked => _t(
    '此设备已被电脑端撤销，请重新扫码配对',
    'The computer revoked this device. Scan the QR code to pair again.',
    'PCでこの端末の登録が解除されました。QRコードを再度スキャンしてください',
    'PC에서 이 기기의 연결 권한을 취소했습니다. QR 코드를 다시 스캔하여 페어링하세요',
  );
  String get language => _t('语言', 'Language', '言語', '언어');
  String get noImageUpload => _t(
    '当前工作站不支持图片。使用 Codex 时，请更新电脑上的 DSH-SOLO 工作站。',
    'This workstation does not support images. For Codex, update the DSH-SOLO workstation on your computer.',
    'この接続先では画像を送信できません。Codexの場合はPCのDSH-SOLOを更新してください。',
    '이 워크스테이션은 이미지를 지원하지 않습니다. Codex를 사용한다면 PC의 DSH-SOLO를 업데이트하세요.',
  );
  String get imageQueueUnavailable => _t(
    '当前工作站无法把图片交给电脑续聊。请先在电脑端关闭这条会话后重试。',
    'Image handoff is unavailable. Close this chat on the computer and retry.',
    '画像を引き継げません。PCでこの会話を閉じてから再試行してください。',
    '이미지를 전달할 수 없습니다. PC에서 이 대화를 닫고 다시 시도하세요.',
  );
  String get systemLanguage =>
      _t('跟随系统', 'System default', 'システム設定に合わせる', '시스템 설정 따르기');
  String get languageSaveFailed => _t(
    '无法保存语言设置，请重试',
    'Could not save the language. Try again.',
    '言語を保存できませんでした。再試行してください',
    '언어 설정을 저장하지 못했습니다. 다시 시도하세요',
  );
}
