import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dsh_solo/l10n/app_l10n.dart';
import 'package:dsh_solo/protocol/envelope.dart';
import 'package:dsh_solo/relay/relay_client.dart';
import 'package:dsh_solo/state/app_state.dart';
import 'package:dsh_solo/ui/session_page.dart';
import 'package:dsh_solo/ui/home_page.dart';
import 'package:dsh_solo/config/app_config.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class ProjectState extends AppState {
  bool occupied = false;
  final actions = <String>[];
  String? queueStatus;
  @override
  Future<dynamic> desktopAction(String action, {String? id, String? text, String? operationId}) async {
    actions.add(action);
    if (action == 'session.queue') {
      expect(id, 'original');
      expect(text, sent.length == 1 ? '接着写' : '下一条');
      expect(operationId, isNotEmpty);
      return {'sessionId': id, 'queued': true};
    }
    if (action == 'session.archived') return [{'id':'original', 'title':'手机测试'}];
    return {'desktop':queueStatus};
  }
  @override
  Future<String> forkSession(String sessionId) async => 'fork-session';
  final sent = <Map<String, String?>>[];
  @override
  Future<List<ProjectEntry>> listProjects() async => [const ProjectEntry(id: 'demo-id', title: 'Demo project')];
  @override
  Future<Envelope> fetchHistory(String sessionId, {int? sinceSeqId}) async =>
    makeEnvelope(MsgType.rpcResponse, {'ok': true, 'result': {'events': []}});
  @override
  Future<Envelope> sendPrompt(String text, {String? sessionId, String? modelId, String? projectId, bool useGlobalModel = true}) async {
    sent.add({'sessionId': sessionId, 'projectId': projectId});
    if (occupied && sessionId == 'original') {
      return makeEnvelope(MsgType.rpcResponse, {'ok': false, 'errorCode': 'CODEX_THREAD_BUSY'});
    }
    return makeEnvelope(MsgType.rpcResponse, {'ok': true, 'result': {'sessionId': sessionId ?? 'new-session'}});
  }
}

void main() {
  setUpAll(() => AppL10n.init('zh'));
  test('Codex 仅清除旧缓存的误停止尾项，保留同时到达的新消息', () async {
    FlutterSecureStorage.setMockInitialValues({});
    final state = ProjectState();
    Envelope event(int seq, String kind) => makeEnvelope(MsgType.sessionEvent,
      {'historyEpoch':'host-v1','kind':kind,'data':{'reason':{'kind':'aborted'}}},
      {'seqId':seq,'sessionId':'chat'});
    final start = event(1,'turn/start');
    final stop = event(2,'turn/end');
    await state.applyHistory('chat',[start,stop]);
    state.reconcileDesktopTail('chat',[start],stop);
    await state.applyHistory('chat',[start]);
    expect(state.eventsOf('chat'),[start]);
    final reply = event(2,'assistant/message');
    await state.applyHistory('chat',[reply]);
    state.reconcileDesktopTail('chat',[start],stop);
    expect(state.eventsOf('chat'),[start,reply]);
  });

  testWidgets('已授权续聊直接排队，排队和审批期间不能重复发送', (tester) async {
    final state = ProjectState()
      ..relayStatus = RelayStatus.open
      ..agentOnline = true
      ..occupied = true
      ..hostCapabilities = {'session.fork': true, 'session.queue':true, 'session.sync':true};
    await tester.pumpWidget(MaterialApp(home: SessionPage(state: state, sessionId: 'original')));
    await tester.enterText(find.byType(TextField).first, '接着写');
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
    expect(state.actions, ['session.queue']);
    expect(find.textContaining('已排队'), findsOneWidget);
    state.queueStatus='running';
    await tester.pump(const Duration(seconds: 2));
    await tester.pump();
    expect(find.textContaining('请在电脑端审批'), findsOneWidget);
    expect(find.byIcon(Icons.stop), findsNothing);
    state.queueStatus=null;
    await tester.pump(const Duration(seconds: 2));
    await tester.pump();
    expect(find.textContaining('请在电脑端审批'), findsNothing);
    expect(state.sent, hasLength(1));
    expect(state.actions.where((a)=>a=='session.queue'), hasLength(1));
    await tester.enterText(find.byType(TextField).first, '下一条');
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
    expect(state.actions.where((a)=>a=='session.queue'), hasLength(2));
  });

  testWidgets('隐藏只作用于本机，归档和恢复需要单独操作', (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    final state = ProjectState()
      ..relayStatus = RelayStatus.open
      ..agentOnline = true
      ..sessions = [const SessionEntry(id:'original', title:'手机测试', origin:'phone')]
      ..hostCapabilities = {'session.delete':false, 'session.archive':true};
    await tester.pumpWidget(MaterialApp(home: HomePage(state: state, initialConfig:
      AppConfig(relayUrl:'', deviceToken:'', stationId:'test'))));
    await tester.pumpAndSettle();
    Future<void> tap(Finder finder) async {
      await tester.tap(finder.first);
      await tester.pumpAndSettle();
    }
    await tap(find.byTooltip(AppL10n.i.sessionActions));
    expect(find.text(AppL10n.i.pcSessionNoDelete), findsNothing);
    await tap(find.text('仅在此手机隐藏'));
    expect(find.text('手机测试'), findsNothing);
    await tap(find.text('已隐藏（1）'));
    await tap(find.byTooltip(AppL10n.i.sessionActions));
    await tap(find.text('取消隐藏'));
    expect(state.actions, isEmpty);
    await tap(find.byTooltip(AppL10n.i.sessionActions));
    await tap(find.text('在 Codex 归档'));
    await tap(find.text('归档'));
    await tap(find.text('已归档'));
    await tap(find.text('恢复'));
    expect(state.actions, ['session.archive','session.archived','session.unarchive']);
  });
  testWidgets('占用时保留草稿，用户确认分支后需手动发送', (tester) async {
    final state = ProjectState()
      ..relayStatus = RelayStatus.open
      ..agentOnline = true
      ..occupied = true
      ..hostCapabilities = {'session.fork': true};
    await tester.pumpWidget(MaterialApp(home: SessionPage(state: state, sessionId: 'original')));
    await tester.enterText(find.byType(TextField).first, '未发送的草稿');
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(find.text('未发送的草稿'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    await tester.tap(find.text('创建分支'));
    await tester.pumpAndSettle();
    expect(state.sent, hasLength(2));
    expect(find.text('未发送的草稿'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    expect(state.sent.last['sessionId'], 'fork-session');
  });
  testWidgets('project menu selects metadata, creates a new session and preserves existing sessions', (tester) async {
    final state = ProjectState()..relayStatus = RelayStatus.open..agentOnline = true;
    state.sessions = [const SessionEntry(id: 'original')];
    await tester.pumpWidget(MaterialApp(home: SessionPage(state: state, sessionId: 'original')));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.add_circle_outline));
    await tester.pumpAndSettle();
    expect(find.text('电脑文件'), findsNothing);
    await tester.tap(find.text('选择项目'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Demo project'));
    await tester.pumpAndSettle();
    expect(state.sent, isEmpty);
    expect(state.pendingAttachments, isEmpty);
    await tester.enterText(find.byType(TextField).first, 'test task');
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    expect(state.sent.single, {'sessionId': null, 'projectId': 'demo-id'});
    expect(state.sessions.single.id, 'original');
    await tester.enterText(find.byType(TextField).first, 'follow up');
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    expect(state.sent.last, {'sessionId': 'new-session', 'projectId': null});
  });

  testWidgets('a new conversation asks for a project and cancellation keeps the draft', (tester) async {
    final state = ProjectState()..relayStatus = RelayStatus.open..agentOnline = true;
    await tester.pumpWidget(MaterialApp(home: SessionPage(state: state)));
    await tester.enterText(find.byType(TextField).first, 'unsent draft');
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    expect(find.text('选择项目'), findsOneWidget);
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(state.sent, isEmpty);
    expect(find.text('unsent draft'), findsOneWidget);
  });
}
