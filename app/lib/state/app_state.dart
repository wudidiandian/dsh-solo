/// 全局应用状态：连接状态、快照数据、会话事件流、待审批。
///
/// 与 AgentCore（packages/agent/src/core.ts）的下行数据一一对应：
/// - agent.snapshot → 模型列表 + 会话列表 + 目录树（秒开数据源）
/// - session.event  → 按 seqId 去重后追加进对应会话的事件流
/// - sync.catchup   → 断线补发的事件（gap 时提示以最新快照为准）
import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';

import '../config/host_kind.dart';
import '../l10n/app_l10n.dart';
import '../protocol/envelope.dart';
import '../relay/relay_client.dart';
import 'change_entry.dart';
import 'notification_service.dart';
import 'session_cache.dart';

/// 快照里的会话条目（防御性解析，字段缺失不崩溃）
class SessionEntry {
  final String id;
  final String? title;
  final String? model;
  final String? updatedAt;

  /// 旧插件以删除权限标识手机创建的会话。桥接会话可单独提供来源。
  final bool deletable;
  final String? origin;
  final String? desktop;
  final int? desktopRevision;

  const SessionEntry({
    required this.id,
    this.title,
    this.model,
    this.updatedAt,
    this.deletable = false,
    this.origin,
    this.desktop,
    this.desktopRevision,
  });

  factory SessionEntry.from(Object? j) {
    if (j is Map) {
      final m = Map<String, dynamic>.from(j);
      final id = (m['id'] ?? m['sessionId'] ?? '').toString();
      return SessionEntry(
        id: id,
        title: m['title']?.toString(),
        model: (m['model'] ?? m['modelId'])?.toString(),
        updatedAt: m['updatedAt']?.toString(),
        deletable: m['deletable'] == true,
        origin: m['origin']?.toString(),
        desktop: m['desktop']?.toString(),
        desktopRevision: (m['desktopRevision'] as num?)?.toInt(),
      );
    }
    return SessionEntry(id: j.toString());
  }

  String get displayTitle => (title == null || title!.isEmpty) ? id : title!;
  bool get fromPhone => origin == null ? deletable : origin == 'phone';
}

class ProjectEntry {
  const ProjectEntry({required this.id, required this.title});
  final String id;
  final String title;
}

/// 待审批条目
class ApprovalItem {
  ApprovalItem({
    required this.approvalId,
    required this.sessionId,
    required this.toolName,
    this.summary,
  });

  final String approvalId;
  final String sessionId;
  final String toolName;
  final String? summary;
  bool resolved = false;
}

/// 待发送 prompt 的附件（发送时随 session.prompt 携带给 agent）
class PendingAttachment {
  PendingAttachment({
    required this.kind,
    required this.name,
    this.path,
    this.url,
    this.size,
    this.mime,
    this.progress,
  });

  /// upload=电脑已接收（路径或临时图片标识） / file=电脑已有文件 / url=在线文档链接
  final String kind;
  final String name;
  final String? path;
  final String? url;
  final int? size;
  final String? mime;

  /// 上传进度 0..1（kind=upload 且上传中有效；null = 非上传中）
  double? progress;

  /// 转成 session.prompt.attachments 的 JSON（null 字段省略）
  Map<String, dynamic> toJson() => {
    'kind': kind,
    'name': name,
    if (path != null) 'path': path,
    if (url != null) 'url': url,
    if (size != null) 'size': size,
    if (mime != null) 'mime': mime,
  };
}

/// 快照目录树节点（防御性解析，字段缺失不崩溃）
class DirNode {
  const DirNode({
    required this.name,
    required this.path,
    required this.type,
    this.children = const [],
  });

  final String name;
  final String path;
  final String type; // 'dir' | 'file'
  final List<DirNode> children;

  bool get isDir => type == 'dir';

  static DirNode? from(Object? j) {
    if (j is! Map) return null;
    final m = Map<String, dynamic>.from(j);
    final name = (m['name'] ?? '').toString();
    if (name.isEmpty) return null;
    final rawChildren = (m['children'] as List?) ?? const [];
    return DirNode(
      name: name,
      path: (m['path'] ?? '').toString(),
      type: (m['type'] ?? 'file').toString(),
      children: rawChildren.map(DirNode.from).whereType<DirNode>().toList(),
    );
  }
}

/// 全局状态（ChangeNotifier + ListenableBuilder，零第三方依赖）
class AppState extends ChangeNotifier {
  RelayClient? client;

  RelayStatus relayStatus = RelayStatus.idle;
  String? relayError;
  String? relayUrl;
  String? deviceToken;

  bool agentOnline = false;
  bool checkingDesktop = false;
  String? desktopError;
  Timer? _desktopTimer;
  Future<void>? _desktopCheck;
  int _connectionEpoch = 0;

  /// A relay handshake alone does not prove that the paired desktop is online.
  bool get isDesktopConnected => relayStatus == RelayStatus.open && agentOnline;

  Future<void> _checkDesktop(RelayClient c) {
    if (!identical(client, c) || !c.isOpen) return Future.value();
    return _desktopCheck ??= _probeDesktop(c, _connectionEpoch);
  }

  /// 握手成功后向插件注册设备身份，领取设备专属密钥（幂等；旧插件返回
  /// unknown action 时静默跳过，下次握手重试）。
  Future<void> _registerDevice(RelayClient c) async {
    final id = deviceId;
    if (id == null || id.isEmpty || deviceRegistered) return;
    try {
      final resp = await c.rpc(CmdAction.deviceRegister, {
        'deviceId': id,
        'name': '',
      });
      if (!identical(client, c) || deviceId != id) return;
      final p = resp.payloadMap;
      final result = p['result'];
      final key = p['ok'] == true && result is Map
          ? result['deviceKey']?.toString()
          : null;
      if (key != null && key.isNotEmpty && result['deviceId'] == id) {
        c.useDeviceKey(key);
        deviceRegistered = true;
        onDeviceKeyReceived?.call(key);
      }
    } catch (_) {
      /* 注册失败不影响主链路；下次握手重试 */
    }
  }

  Future<void> _probeDesktop(RelayClient c, int epoch) async {
    checkingDesktop = true;
    notifyListeners();
    try {
      // Supported by existing plugin versions; no relay/server upgrade required.
      final response = await c.rpc(
        'device.token.get',
        {},
        timeout: const Duration(seconds: 5),
      );
      if (!identical(client, c) || epoch != _connectionEpoch || !c.isOpen)
        return;
      final result = response.payloadMap['result'];
      final verified =
          response.payloadMap['ok'] == true &&
          result is Map &&
          result['token'] == c.deviceToken;
      final wasOnline = agentOnline;
      agentOnline = verified;
      desktopError = verified ? null : AppL10n.i.desktopUnavailable;
      if (verified && !wasOnline) onReconnected();
    } catch (_) {
      if (!identical(client, c) || epoch != _connectionEpoch) return;
      agentOnline = false;
      desktopError = AppL10n.i.desktopUnavailable;
    } finally {
      if (identical(client, c) && epoch == _connectionEpoch) {
        checkingDesktop = false;
        _desktopCheck = null;
        notifyListeners();
      }
    }
  }

  Future<void> _ensureDesktop(RelayClient c) async {
    await c.ensureOpen();
    if (!identical(client, c)) throw StateError(AppL10n.i.desktopUnavailable);
    if (!isDesktopConnected) await _checkDesktop(c);
    if (!identical(client, c) || !isDesktopConnected) {
      throw StateError(AppL10n.i.desktopUnavailable);
    }
  }

  /// 快照数据
  List<Map<String, dynamic>> models = [];
  List<SessionEntry> sessions = [];
  List<DirNode> dirTree = [];

  /// 宿主版本与能力表（agent.snapshot 携带；旧版插件无此字段时保持空）
  String? hostVersion;
  HostKind? hostKind;
  void Function(HostKind?)? onHostKindChanged;
  Map<String, dynamic> hostCapabilities = {};

  /// 能力是否被宿主明确关闭（仅显式 false 才降级；缺省/未知键保持原有行为，
  /// 保证对旧版插件向后兼容）
  bool capabilityOff(String key) => hostCapabilities[key] == false;

  /// 本手机在当前工作站上的设备身份（连接前由 UI 注入；null = 不做设备注册）
  String? deviceId;

  /// 是否已领取设备专属密钥（true 时当前 encryptionKey 即设备密钥）
  bool deviceRegistered = false;

  /// 领取到设备专属密钥后的持久化回调（UI 层注入，state 保持无 IO 依赖）
  void Function(String deviceKey)? onDeviceKeyReceived;

  /// App 是否退到后台（UI 层生命周期监听注入；后台时才弹系统通知）
  bool appInBackground = false;

  /// 后台系统通知：仅新鲜事件（30s 内，避免重连补发旧事件刷屏）且插件标记了推送级别
  void _maybeNotify(Envelope env) {
    if (!appInBackground) return;
    final level = env.pushLevel;
    if (level == null || level == 'none') return;
    final ts = env.ts;
    if (ts == null ||
        DateTime.now().millisecondsSinceEpoch - ts > 30000) {
      return;
    }
    final summary = env.pushSummary;
    if (summary == null || summary.isEmpty) return;
    NotificationService.instance.show(
      title: AppL10n.i.appTitle,
      body: summary,
      sessionId: env.sessionId,
      high: level == 'high',
    );
  }

  /// 手机端选中的模型 id（session.prompt 的 modelId；null = 用宿主默认模型）
  String? selectedModelId;

  /// 模型选择变化的持久化回调（UI 层注入，state 保持无 IO 依赖）
  void Function(String?)? onSelectedModelChanged;

  /// 切换选中模型（选择器 UI + 发送 prompt 时使用）
  void setSelectedModel(String? id) {
    final next = (id == null || id.isEmpty) ? null : id;
    if (selectedModelId == next) return;
    selectedModelId = next;
    onSelectedModelChanged?.call(next);
    notifyListeners();
  }

  // -------------------------------------------------------------------------
  // 附件（2026-10-28）：+ 菜单（拍照/相册/电脑文件/链接）与上传
  // -------------------------------------------------------------------------

  /// 单文件上传上限：10MB（与 relay --max-upload / agent MAX_UPLOAD_SIZE 对齐；
  /// App 端限制只是友好提前报错，真正的硬限制在服务端）
  static const int maxUploadBytes = 10 << 20;

  /// 每条消息附件数上限（agent 侧 MAX_ATTACHMENTS_PER_PROMPT 同步为 3）
  static const int maxAttachmentsPerMessage = 3;

  /// 上传分块大小：256KB（base64 后 ~349KB，远小于 relay 4MB 读限制）
  static const int uploadChunkSize = 256 * 1024;

  /// 当前待发送的附件（会话页附件 chips 展示；发送成功后清空）
  final List<PendingAttachment> pendingAttachments = [];

  /// 待发送附件数（不含上传中失败的临时项）是否已满
  bool get attachmentsFull =>
      pendingAttachments.length >= maxAttachmentsPerMessage;

  /// 添加附件（电脑文件 / 链接；上传的走 uploadBytes）
  void addAttachment(PendingAttachment att) {
    if (pendingAttachments.length >= maxAttachmentsPerMessage) {
      throw Exception(AppL10n.i.maxAttachments(maxAttachmentsPerMessage));
    }
    pendingAttachments.add(att);
    notifyListeners();
  }

  void removeAttachment(PendingAttachment att) {
    pendingAttachments.remove(att);
    notifyListeners();
  }

  /// 上传字节流（拍照/相册）：file.offer → 逐块 file.chunk（每块等 ack，
  /// 速率与 relay 字节桶对齐）→ 完成后返回电脑落盘路径。
  /// 上传中在 pendingAttachments 里展示进度条，失败自动移除。
  Future<String> uploadBytes(
    Uint8List bytes, {
    required String name,
    String? mime,
  }) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    // 断线重连窗口内不直接报错：等待自动重连（最多 8s）再上传
    await _ensureDesktop(c);
    if (capabilityOff('fileUpload')) throw StateError(AppL10n.i.noImageUpload);
    if (bytes.length > maxUploadBytes) {
      throw Exception(AppL10n.i.fileTooLarge(bytes.length / (1 << 20)));
    }
    if (attachmentsFull) {
      throw Exception(AppL10n.i.maxAttachments(maxAttachmentsPerMessage));
    }
    final chunks = (bytes.length + uploadChunkSize - 1) ~/ uploadChunkSize;
    final transferId = newId();
    final placeholder = PendingAttachment(
      kind: 'upload',
      name: name,
      size: bytes.length,
      mime: mime,
      progress: 0,
    );
    pendingAttachments.add(placeholder);
    notifyListeners();
    try {
      final offer = await c.rpc(CmdAction.fileOffer, {
        'transferId': transferId,
        'name': name,
        'size': bytes.length,
        if (mime != null) 'mime': mime,
        'chunks': chunks,
      }, timeout: const Duration(seconds: 30));
      if (offer.payloadMap['ok'] != true) {
        throw Exception(
          offer.payloadMap['error']?.toString() ?? AppL10n.i.uploadRejected(''),
        );
      }
      String path = '';
      // 上传节流：对齐 relay 字节令牌桶（upload-rate 默认 1MB/s，超速硬断连）。
      // "每块等 ack" 的自然节奏在低 RTT 网络（如 <256ms）下会超过 1MB/s——
      // 4MB burst 耗尽即被 relay 断开（表现为上传中途 "relay not connected"）。
      // 按 0.8MB/s 预节流（base64 膨胀 ~4/3 已计入），任何网络下不触达上限。
      // Encrypted packets add a second Base64 layer around the original chunk JSON.
      final uploadWireChunk = c.encryptionKey == null
          ? uploadChunkSize * 4 ~/ 3
          : (uploadChunkSize * 16 ~/ 9) + 2048;
      const uploadRateBps = 800 * 1024;
      final startMs = DateTime.now().millisecondsSinceEpoch;
      for (var i = 0; i < chunks; i++) {
        final dueMs = startMs + (i * uploadWireChunk * 1000 ~/ uploadRateBps);
        final wait = dueMs - DateTime.now().millisecondsSinceEpoch;
        if (wait > 0) await Future.delayed(Duration(milliseconds: wait));
        final start = i * uploadChunkSize;
        final end = (start + uploadChunkSize) < bytes.length
            ? (start + uploadChunkSize)
            : bytes.length;
        final resp = await c.rpc(CmdAction.fileChunk, {
          'transferId': transferId,
          'index': i,
          'data': base64Encode(bytes.sublist(start, end)),
        }, timeout: const Duration(seconds: 60));
        if (resp.payloadMap['ok'] != true) {
          throw Exception(
            resp.payloadMap['error']?.toString() ?? AppL10n.i.chunkUploadFailed,
          );
        }
        final result = resp.payloadMap['result'];
        path = (result is Map ? result['path'] : null)?.toString() ?? path;
        placeholder.progress = (i + 1) / chunks;
        notifyListeners();
      }
      if (path.isEmpty) throw Exception(AppL10n.i.uploadNoPath);
      // 换成带路径的最终条目（进度态 → 就绪态）
      final idx = pendingAttachments.indexOf(placeholder);
      if (idx < 0 || !identical(c, client)) throw StateError(AppL10n.i.desktopUnavailable);
      pendingAttachments[idx] = PendingAttachment(
        kind: 'upload',
        name: name,
        path: path,
        size: bytes.length,
        mime: mime,
      );
      return path;
    } catch (e) {
      pendingAttachments.remove(placeholder);
      rethrow;
    } finally {
      notifyListeners();
    }
  }

  /// 每个会话的事件流
  final Map<String, List<Envelope>> _events = {};

  /// 每个会话已收到的最大 seqId（断线续传锚点）
  final Map<String, int> lastSeq = {};

  /// 存在事件缺口（环形缓冲已淘汰）的会话
  final Set<String> gapSessions = {};

  /// 正在跑回合的会话（turn/start 置位、turn/end 复位；仅实时事件维护，
  /// App 重启后不保留——重新连上后由后续事件自然校正）
  final Set<String> _busySessions = {};

  /// 会话是否正在运行回合（列表徽标 + 会话页等待指示）
  bool isBusy(String sessionId) => _busySessions.contains(sessionId);

  /// 逐字流缓冲（2026-10-28）：session.stream 的 text-delta 增量按会话累积。
  /// 瞬时帧不进 _events（不入历史），durable 的 assistant/message 到达或回合
  /// 结束时清空，由完整消息接管渲染。
  final Map<String, StringBuffer> _streaming = {};

  /// 会话当前流式增量文本（空 = 没有进行中的流式回复）
  String streamingTextOf(String sessionId) =>
      _streaming[sessionId]?.toString() ?? '';

  /// 会话内 Agent 的文件变更（Diff 查看器数据源，从事件流即时提取）
  final Map<String, List<ChangeEntry>> _changeCache = {};

  List<ChangeEntry> changesOf(String sessionId) => _changeCache.putIfAbsent(
    sessionId,
    () => extractChanges(eventsOf(sessionId)),
  );

  void _invalidateChanges(String sessionId) => _changeCache.remove(sessionId);

  /// 待审批（approvalId → item）
  final Map<String, ApprovalItem> approvals = {};

  final Map<String, Map<String, dynamic>> interactions = {};

  /// 待审批数量（横幅展示用）
  int get pendingApprovalCount =>
      approvals.values.where((a) => !a.resolved).length;

  List<Envelope> eventsOf(String sessionId) => _events[sessionId] ?? const [];

  /// 处理 relay 下行的业务报文
  void applyEnvelope(Envelope env) {
    switch (env.type) {
      case MsgType.rpcResponse:
        if (env.payloadMap['ok'] == false &&
            env.payloadMap['error'] == 'agent offline') {
          agentOnline = false;
          desktopError = AppL10n.i.desktopUnavailable;
        }
        break;
      case MsgType.agentSnapshot:
        final p = env.payloadMap;
        hostVersion = p['hostVersion']?.toString();
        if (client?.isEndToEndEncrypted == true) {
          final kind = HostKind.fromSnapshot(p);
          if (kind != hostKind) {
            hostKind = kind;
            onHostKindChanged?.call(kind);
          }
        }
        hostCapabilities = p['capabilities'] is Map
            ? Map<String, dynamic>.from(p['capabilities'] as Map)
            : {};
        interactions.clear();
        if (p['pendingInteractions'] is List) {
          for (final raw in p['pendingInteractions'] as List) {
            if (raw is Map &&
                raw['id'] is String &&
                raw['sessionId'] is String &&
                (raw['type'] == 'approval' || raw['type'] == 'question')) {
              interactions[raw['id']] = Map<String, dynamic>.from(raw);
            }
          }
        }
        models = ((p['models'] as List?) ?? [])
            .map(
              (e) => e is Map
                  ? Map<String, dynamic>.from(e)
                  : <String, dynamic>{'id': e.toString()},
            )
            .toList();
        final list = ((p['sessions'] as List?) ?? [])
            .map(SessionEntry.from)
            .toList();
        // 从新到旧排序（新会话置顶；旧版 agent 快照未排序，此处兜底）
        list.sort(
          (a, b) => (double.tryParse(b.updatedAt ?? '') ?? 0).compareTo(
            double.tryParse(a.updatedAt ?? '') ?? 0,
          ),
        );
        sessions = list;
        final liveIds = list.map((s) => s.id).toSet();
        _busySessions.removeWhere((id) => !liveIds.contains(id));
        for (final raw in (p['sessions'] as List? ?? const [])) {
          if (raw is! Map || raw['running'] is! bool) continue;
          final id = (raw['id'] ?? raw['sessionId'] ?? '').toString();
          if (raw['running'] == true) {
            _busySessions.add(id);
          } else {
            _busySessions.remove(id);
          }
        }
        dirTree = ((p['dirTree'] as List?) ?? [])
            .map(DirNode.from)
            .whereType<DirNode>()
            .toList();
        break;

      case MsgType.sessionEvent:
        _applySessionEvent(env);
        _maybeNotify(env);
        break;

      case MsgType.sessionStream:
        // 逐字流：瞬时增量，只更新缓冲不进历史（2026-10-28）
        final sid = env.sessionId ?? '';
        if (sid.isEmpty) break;
        final kind = env.payloadMap['kind']?.toString() ?? '';
        if (kind == 'text-delta') {
          _busySessions.add(sid);
          _streaming
              .putIfAbsent(sid, () => StringBuffer())
              .write(env.payloadMap['text']?.toString() ?? '');
        } else if (kind == 'end') {
          // Keep the provisional reply until its durable replacement arrives.
        }
        // reasoning-delta 暂不展示（等待态已有“正在思考…”）
        break;

      case MsgType.syncCatchup:
        final p = env.payloadMap;
        final sid = (p['sessionId'] ?? env.sessionId ?? '').toString();
        if (p['gap'] == true) gapSessions.add(sid);
        for (final raw in (p['events'] as List? ?? [])) {
          if (raw is Map) {
            final event = Envelope.fromJson(Map<String, dynamic>.from(raw));
            if (event.type == MsgType.sessionEvent) {
              // A catch-up page should trigger one UI refresh, not up to 200.
              _applySessionEvent(event);
              _maybeNotify(event);
            } else {
              applyEnvelope(event);
            }
          }
        }
        break;
      default:
        return;
    }
    notifyListeners();
  }

  void _applySessionEvent(Envelope env) {
    final sid = env.sessionId ?? '';
    if (sid.isEmpty) return;
    final seq = env.seqId ?? 0;
    final list = _events.putIfAbsent(sid, () => <Envelope>[]);
    final epoch = env.payloadMap['historyEpoch'];
    if (epoch == 'host-v1' &&
        list.any((e) => e.payloadMap['historyEpoch'] != epoch)) {
      list.removeWhere((e) => e.payloadMap['historyEpoch'] != epoch);
      lastSeq[sid] = 0;
    } else if (epoch != 'host-v1' &&
        list.any((e) => e.payloadMap['historyEpoch'] == 'host-v1')) {
      return;
    }
    // A late record can fill a real hole; max observed ID is not a completeness cursor.
    if (list.any((e) => e.seqId == seq)) return;
    final late = seq < (lastSeq[sid] ?? 0);
    if (seq > (lastSeq[sid] ?? 0)) lastSeq[sid] = seq;
    list.add(env);
    if (late) list.sort((a, b) => (a.seqId ?? 0).compareTo(b.seqId ?? 0));
    if (env.payloadMap['kind'] == 'tool/call' ||
        env.payloadMap['kind'] == 'tool/result') {
      _invalidateChanges(sid);
    }

    if (env.payloadMap['kind'] == 'approval_request') {
      final id = (env.payloadMap['approvalId'] ?? env.payloadMap['id'] ?? '')
          .toString();
      if (id.isNotEmpty && approvals[id] == null) {
        approvals[id] = ApprovalItem(
          approvalId: id,
          sessionId: sid,
          toolName: env.payloadMap['toolName']?.toString() ?? '',
          summary: env.payloadMap['summary']?.toString(),
        );
      }
    }
    // 审批已决（agent 侧回传的 resolved 事件，可选）
    final kind = env.payloadMap['kind'];
    // 回合运行状态：turn/start → 运行中；turn/end → 结束
    if (!late && (kind == 'turn/start' || kind == 'turn.started')) {
      _streaming.remove(sid);
      _busySessions.add(sid);
    } else if (!late &&
        (kind == 'turn/end' ||
            kind == 'turn.completed' ||
            kind == 'turn.failed')) {
      _busySessions.remove(sid);
      // A delayed durable message must replace provisional text atomically.
    }
    // durable 完整消息落定：流式缓冲让位给 Markdown 气泡（防重复显示）
    if (kind == 'assistant/message' &&
        (!late ||
            !list.any(
              (e) =>
                  (e.seqId ?? 0) > seq &&
                  const [
                    'turn/start',
                    'turn.started',
                  ].contains(e.payloadMap['kind']),
            ))) {
      _streaming.remove(sid);
    }
    if (kind == 'approval_resolved' || kind == 'approval.completed') {
      final id = (env.payloadMap['approvalId'] ?? env.payloadMap['id'] ?? '')
          .toString();
      approvals[id]?.resolved = true;
    }
  }

  /// 连接 relay：创建客户端并接管回调
  void connect(RelayClient newClient) {
    final previous = client;
    final changedDevice =
        relayUrl != null &&
        (relayUrl != newClient.url ||
            deviceToken != newClient.deviceToken ||
            previous?.encryptionKey != newClient.encryptionKey);
    client =
        newClient; // Invalidate old callbacks before stopping their socket.
    previous?.stop();
    _connectionEpoch++;
    _desktopTimer?.cancel();
    _desktopCheck = null;
    agentOnline = false;
    checkingDesktop = false;
    desktopError = null;
    relayStatus = RelayStatus.idle;
    hostKind = null;
    hostCapabilities = {};
    hostVersion = null;
    relayError = null;
    if (changedDevice) {
      models = [];
      sessions = [];
      dirTree = [];
      selectedModelId = null;
      _events.clear();
      _changeCache.clear();
      lastSeq.clear();
      gapSessions.clear();
      _busySessions.clear();
      _streaming.clear();
      approvals.clear();
      interactions.clear();
      pendingAttachments.clear();
    }
    relayUrl = newClient.url;
    deviceToken = newClient.deviceToken;
    newClient.onStatus = (s, detail) {
      if (!identical(client, newClient)) return;
      relayStatus = s;
      relayError = detail;
      if (s != RelayStatus.open) {
        hostKind = null;
        _connectionEpoch++;
        agentOnline = false;
        desktopError = null;
        checkingDesktop = false;
        _desktopCheck = null;
        _desktopTimer?.cancel();
      }
      notifyListeners();
    };
    newClient.onHandshakeOk = () {
      if (!identical(client, newClient)) return;
      // Encrypted ready is sent by the paired workstation, after mutual key
      // confirmation. A plaintext relay hello still requires the token probe.
      if (newClient.isEndToEndEncrypted) {
        agentOnline = true;
        desktopError = null;
        onReconnected();
        notifyListeners();
      } else {
        unawaited(_checkDesktop(newClient));
      }
      unawaited(_registerDevice(newClient));
      _desktopTimer?.cancel();
      _desktopTimer = Timer.periodic(const Duration(seconds: 10), (_) {
        unawaited(_checkDesktop(newClient));
      });
    };
    newClient.onEnvelope = (env) {
      if (identical(client, newClient)) applyEnvelope(env);
    };
    newClient.start();
    notifyListeners();
  }

  @override
  void dispose() {
    final previous = client;
    client = null;
    _connectionEpoch++;
    _desktopTimer?.cancel();
    previous?.stop();
    super.dispose();
  }

  /// 每次握手成功后，对所有已知会话按 lastSeqId 请求差量补发
  void onReconnected() {
    for (final e in lastSeq.entries) {
      if (e.value <= 0) continue;
      final events = eventsOf(e.key);
      // A max sequence ID alone may conceal holes or a partial cached page.
      final complete = events.isNotEmpty &&
          events.first.payloadMap['historyEpoch'] == 'host-v1' &&
          events.first.payloadMap['seq'] == 0 &&
          events.last.seqId == e.value &&
          events.last.payloadMap['kind'] == 'turn/end' &&
          events.first.seqId == e.value - events.length + 1;
      client?.requestSync(e.key, e.value, contiguous: complete);
    }
  }

  Future<void>? _resumeTask;

  /// App 回到前台：验证链路是否仍活着，死了就立即重建，然后补发差量事件。
  /// iOS 切后台约 30s 后进程被冻结、WebSocket 必断；Android 锁屏/切网也可能
  /// 留下"看似在线实际已死"的半开连接，故统一用一次轻量 RPC 探测。
  Future<void> onAppResumed() {
    appInBackground = false;
    notifyListeners();
    return _resumeTask ??= _resume().whenComplete(() => _resumeTask = null);
  }

  Future<void> _resume() async {
    final c = client;
    // fatal = 鉴权失败，需要重新扫码，自动重连无意义
    if (c == null || c.status == RelayStatus.fatal) return;
    final epoch = _connectionEpoch;
    if (!c.isOpen) {
      c.reconnectNow();
    } else {
      try {
        final wasOnline = agentOnline;
        await _checkDesktop(c);
        if (!identical(client, c) || epoch != _connectionEpoch) return;
        if (agentOnline) {
          // The probe already syncs when it transitions offline -> online.
          if (wasOnline) onReconnected();
          return;
        }
        c.reconnectNow();
      } catch (_) {
        if (!identical(client, c) || epoch != _connectionEpoch) return;
        c.reconnectNow();
      }
    }
    try {
      await c.ensureOpen(timeout: const Duration(seconds: 12));
    } catch (_) {
      return;
    }
    if (!identical(client, c) || !c.isOpen) return;
    // onHandshakeOk performs the check and catch-up on a new connection.
    if (!agentOnline) await _checkDesktop(c);
  }

  /// 发送 prompt（sessionId 为空则由 agent 新建会话；modelId 缺省用
  /// selectedModelId，再缺省由 agent 侧回落宿主默认模型）。
  /// 待发送附件（pendingAttachments）随消息携带，发送成功后清空。
  Future<List<ProjectEntry>> listProjects() async {
    final c = client;
    if (c == null) throw StateError(AppL10n.i.desktopUnavailable);
    await _ensureDesktop(c);
    final response = await c.rpc('project.list', {});
    if (response.payloadMap['ok'] != true) {
      throw StateError(
        response.payloadMap['error']?.toString() ??
            AppL10n.i.projectsLoadFailed,
      );
    }
    final result = response.payloadMap['result'];
    if (result is! List) throw StateError(AppL10n.i.projectsLoadFailed);
    return result
        .whereType<Map>()
        .where((p) => p['id'] is String && (p['id'] as String).isNotEmpty)
        .map(
          (p) => ProjectEntry(
            id: p['id'] as String,
            title: (p['title'] ?? p['id']).toString(),
          ),
        )
        .toList();
  }

  Future<dynamic> desktopAction(String action, {String? id, String? text, String? operationId}) async {
    final c = client;
    final capability = switch (action) {
      'session.sync' => action,
      'session.queue' || 'session.dismiss_wait' => 'session.queue',
      _ => 'session.archive',
    };
    if (c == null || hostCapabilities[capability] != true) {
      throw StateError(AppL10n.i.desktopUnavailable);
    }
    await _ensureDesktop(c);
    final queued = action == 'session.queue'
        ? List.of(pendingAttachments)
        : <PendingAttachment>[];
    if (queued.isNotEmpty && hostCapabilities['imageQueue'] != true) {
      throw StateError(AppL10n.i.imageQueueUnavailable);
    }
    if (queued.any((a) => a.progress != null)) {
      throw StateError(AppL10n.i.attachmentStillUploading);
    }
    final response = await c.rpc(action, {
      'sessionId': ?id,
      'prompt': ?text,
      'operationId': ?operationId,
      if (queued.isNotEmpty) 'attachments': [for (final a in queued) a.toJson()],
    }, sessionId: id);
    if (!identical(c, client)) throw StateError(AppL10n.i.desktopUnavailable);
    final p = response.payloadMap;
    if (p['ok'] != true) throw StateError(p['error'] ?? AppL10n.i.unknownError);
    final result = p['result'];
    if (queued.isNotEmpty && result is Map && result['queued'] == true && result['sessionId'] == id) {
      pendingAttachments.removeWhere(queued.contains);
      notifyListeners();
    }
    return p['result'];
  }

  Future<String> forkSession(String sessionId) async {
    final c = client;
    if (c == null || hostCapabilities['session.fork'] != true) {
      throw StateError('Session fork unavailable');
    }
    await _ensureDesktop(c);
    final reply = await c.rpc('session.fork', {'sessionId': sessionId},
        sessionId: sessionId);
    final payload = reply.payloadMap;
    final result = payload['result'];
    final id = result is Map ? result['sessionId'] : null;
    if (!identical(c, client) || payload['ok'] != true ||
        id is! String || id.isEmpty || id == sessionId) {
      throw StateError(payload['error'] ?? 'Session fork failed');
    }
    return id;
  }

  Future<Envelope> sendPrompt(
    String text, {
    String? sessionId,
    String? modelId,
    String? projectId,
    bool useGlobalModel = true,
  }) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    if (pendingAttachments.any((a) => a.progress != null)) {
      throw StateError(AppL10n.i.attachmentStillUploading);
    }
    // 全局选择只作为新会话默认；已有会话的模型由显式切换决定，不随消息隐式改
    final mid = modelId ?? (useGlobalModel ? selectedModelId : null);
    final sent = List.of(pendingAttachments);
    final atts = [for (final a in sent) a.toJson()];
    return c
        .rpc(CmdAction.sessionPrompt, {
          if (sessionId != null) 'sessionId': sessionId,
          if (sessionId != null && hostCapabilities['inlineQueue'] == true &&
              hostCapabilities['session.queue'] == true &&
              (atts.isEmpty || hostCapabilities['imageQueue'] == true))
            'handoffId': newId(),
          if (projectId != null) 'projectId': projectId,
          if (mid != null && mid.isNotEmpty) 'modelId': mid,
          'prompt': text,
          if (atts.isNotEmpty) 'attachments': atts,
          if (atts.isNotEmpty && hostKind == HostKind.codex) 'supportsImageQueue': true,
        }, sessionId: sessionId)
        .then((resp) {
          if (!identical(c, client)) throw StateError(AppL10n.i.desktopUnavailable);
          if (resp.payloadMap['ok'] == true) pendingAttachments.removeWhere(sent.contains);
          notifyListeners();
          return resp;
        });
  }

  /// Fetch session history from the agent (memory buffer / on-disk jsonl).
  /// With [sinceSeqId] only events newer than it are returned (incremental sync).
  Future<Envelope> fetchHistory(String sessionId, {int? sinceSeqId}) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    return c.rpc(CmdAction.sessionHistory, {
      'sessionId': sessionId,
      if (sinceSeqId != null) 'sinceSeqId': sinceSeqId,
    }, sessionId: sessionId);
  }

  /// Paged history always comes from the desktop, independently of live high-water IDs.
  Future<Envelope> fetchHistoryPage(
    String sessionId, {
    int? beforeSeqId,
  }) async {
    final c = client;
    // Preserve the existing fake/offline adapter contract used by local views.
    if (c == null) return fetchHistory(sessionId);
    await _ensureDesktop(c);
    return c.rpc(CmdAction.sessionHistory, {
      'sessionId': sessionId,
      'limit': 200,
      if (beforeSeqId != null) 'beforeSeqId': beforeSeqId,
    }, sessionId: sessionId);
  }

  /// Render cached events immediately (fast open), replacing the in-memory
  /// list for this session. Live events newer than the cache keep flowing in.
  void applyCached(String sessionId, List<Envelope> events) {
    _mergeHistory(sessionId, events);
    notifyListeners();
  }

  void reconcileDesktopTail(String sid, List<Envelope> page, Envelope? oldTail) {
    final list = _events[sid];
    if (list == null || oldTail == null || !identical(list.lastOrNull, oldTail) ||
        page.isEmpty || page.last.payloadMap['historyEpoch'] != 'host-v1' ||
        page.last.seqId == null || oldTail.seqId != page.last.seqId! + 1 ||
        oldTail.payloadMap['kind'] != 'turn/end') return;
    final data = oldTail.payloadMap['data'];
    final reason = data is Map ? data['reason'] : null;
    if (reason is Map && reason['kind'] == 'aborted') list.removeLast();
  }

  void _mergeHistory(String sessionId, List<Envelope> incoming) {
    final all = [...eventsOf(sessionId), ...incoming];
    final canonical = all.any((e) => e.payloadMap['historyEpoch'] == 'host-v1');
    final bySeq = <int, Envelope>{};
    for (final e in all) {
      if (canonical && e.payloadMap['historyEpoch'] != 'host-v1') continue;
      if ((e.seqId ?? 0) > 0) bySeq[e.seqId!] = e;
    }
    final keys = bySeq.keys.toList()..sort();
    _events[sessionId] = [for (final key in keys) bySeq[key]!];
    lastSeq[sessionId] = keys.isEmpty ? 0 : keys.last;
    _invalidateChanges(sessionId);
  }

  /// Merge newly fetched history events into the session's event list
  /// (incremental sync).
  ///
  /// Base = cached events (already rendered into memory on fast open, or
  /// loaded from the local cache as a fallback) + fetched events, deduped by
  /// seqId (fetched wins) and sorted ascending. The merged list is persisted
  /// to the local cache with the new lastSeqId so the next open is instant.
  Future<void> applyHistory(String sessionId, List<Envelope> history) async {
    _mergeHistory(sessionId, history);
    final merged = eventsOf(sessionId);
    final maxSeq = lastSeq[sessionId] ?? 0;
    notifyListeners();
    // Persist merged raw events (payload objects embed seqId) for next fast open
    try {
      await saveSessionCache(sessionId, maxSeq, [
        for (final e in merged) e.payloadMap,
      ]);
    } catch (_) {
      // Cache persistence is best-effort only
    }
  }

  /// 审批响应：允许 / 拒绝
  Future<Envelope> respondApproval(ApprovalItem item, bool approved) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    final resp = await c.rpc(CmdAction.approvalRespond, {
      'approvalId': item.approvalId,
      'approved': approved,
    }, sessionId: item.sessionId);
    if (resp.payloadMap['ok'] != true) {
      throw StateError(
        resp.payloadMap['error']?.toString() ?? 'Approval failed',
      );
    }
    item.resolved = true;
    notifyListeners();
    return resp;
  }

  Future<void> respondInteraction(
    Map<String, dynamic> request,
    Map<String, Object?> response,
  ) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    final result = await c.rpc(CmdAction.interactionRespond, {
      'requestId': request['id'],
      'response': response,
    }, sessionId: request['sessionId'] as String);
    if (result.payloadMap['ok'] != true) {
      throw StateError(
        result.payloadMap['error']?.toString() ?? 'Interaction failed',
      );
    }
    interactions.remove(request['id']);
    notifyListeners();
  }

  /// 远程列目录
  Future<Envelope> listDir(String path) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    return c.rpc(CmdAction.fsListDir, {'path': path});
  }

  /// 重命名会话（写宿主 session/title 事件，App 端同步本地标题）
  Future<Envelope> renameSession(String sessionId, String title) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    final resp = await c.rpc(CmdAction.sessionRename, {
      'sessionId': sessionId,
      'title': title,
    });
    if (resp.payloadMap['ok'] == true) {
      final i = sessions.indexWhere((s) => s.id == sessionId);
      if (i >= 0) {
        final old = sessions[i];
        sessions[i] = SessionEntry(
          id: old.id,
          title: title,
          model: old.model,
          updatedAt: old.updatedAt,
          deletable: old.deletable,
          origin: old.origin,
          desktop: old.desktop,
        );
        notifyListeners();
      }
    }
    return resp;
  }

  /// 删除会话（dispose 宿主 agent；仅支持手机端本次运行创建的会话）
  Future<Envelope> deleteSession(String sessionId) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    final resp = await c.rpc(CmdAction.sessionDelete, {'sessionId': sessionId});
    if (resp.payloadMap['ok'] == true) {
      sessions.removeWhere((s) => s.id == sessionId);
      _events.remove(sessionId);
      _invalidateChanges(sessionId);
      _streaming.remove(sessionId);
      lastSeq.remove(sessionId);
      _busySessions.remove(sessionId);
      approvals.removeWhere((_, a) => a.sessionId == sessionId);
      interactions.removeWhere((_, a) => a['sessionId'] == sessionId);
      notifyListeners();
    }
    return resp;
  }

  /// 中断会话当前回合（宿主 agent.cancel；运行标记由后续 turn/end 事件清除）
  Future<Envelope> interruptSession(String sessionId) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    return c.rpc(CmdAction.sessionInterrupt, {'sessionId': sessionId});
  }

  /// 会话内切换模型（宿主 sessionController.selectModel，与桌面端同路径）
  Future<Envelope> setSessionModel(String sessionId, String modelId) async {
    final c = client;
    if (c == null) throw StateError('relay not connected');
    await _ensureDesktop(c);
    return c.rpc(CmdAction.sessionSetModel, {
      'sessionId': sessionId,
      'modelId': modelId,
    });
  }

  /// 清空某会话的事件缺口标记
  void clearGap(String sessionId) {
    gapSessions.remove(sessionId);
    notifyListeners();
  }
}
