import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dsh_solo/config/host_kind.dart';
import 'package:dsh_solo/l10n/app_l10n.dart';
import 'package:dsh_solo/protocol/envelope.dart';
import 'package:dsh_solo/relay/relay_client.dart';
import 'package:dsh_solo/state/app_state.dart';
import 'package:dsh_solo/ui/session_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _Phone extends RelayClient {
  _Phone() : super(url: 'ws://127.0.0.1', deviceToken: 'test');
  bool busy = false;
  bool rejectQueue = false;
  Completer<Envelope>? pending;
  final prompts = <Map<String, Object?>>[];
  final queue = <Map<String, Object?>>[];
  final bytes = <int>[];

  @override
  Future<void> ensureOpen({
    Duration timeout = const Duration(seconds: 8),
  }) async {}

  @override
  Future<Envelope> rpc(
    String action,
    Map<String, Object?> data, {
    String? sessionId,
    Duration timeout = const Duration(seconds: 20),
  }) async {
    Envelope result(Map<String, Object?> body) =>
        makeEnvelope(MsgType.rpcResponse, body);
    switch (action) {
      case 'file.offer':
        return result({'ok': true});
      case 'file.chunk':
        bytes.addAll(base64Decode(data['data'] as String));
        return result({
          'ok': true,
          'result': {'path': 'image:opaque'},
        });
      case 'session.prompt':
        prompts.add(data);
        if (pending != null) return pending!.future;
        if (busy) {
          return result({'ok': false, 'errorCode': 'CODEX_THREAD_BUSY'});
        }
        return result({
          'ok': true,
          'result': {'sessionId': 'thread'},
        });
      case 'session.queue':
        queue.add(data);
        if (rejectQueue) {
          return result({'ok': false, 'error': 'queue rejected'});
        }
        return result({
          'ok': true,
          'result': {'queued': true, 'sessionId': sessionId},
        });
      default:
        return result({
          'ok': true,
          'result': {'events': []},
        });
    }
  }
}

void main() {
  late AppState state;
  late _Phone phone;
  setUp(() {
    AppL10n.init('zh');
    phone = _Phone();
    state = AppState()
      ..client = phone
      ..relayStatus = RelayStatus.open
      ..agentOnline = true
      ..hostKind = HostKind.codex
      ..hostCapabilities = {
        'fileUpload': true,
        'imageQueue': true,
        'session.queue': true,
      };
  });

  for (final queued in [false, true]) {
    testWidgets('slow prompt shows one pending bubble, queued=$queued', (
      tester,
    ) async {
      phone.pending = Completer<Envelope>();
      state.hostCapabilities['inlineQueue'] = true;
      await tester.pumpWidget(
        MaterialApp(home: SessionPage(state: state, sessionId: 'thread')),
      );
      await tester.pumpAndSettle();
      final field = find.byType(TextField).first;
      await tester.enterText(field, 'hello');
      await tester.tap(find.byIcon(Icons.send));
      await tester.pump();
      expect(find.text('hello'), findsOneWidget);
      expect(find.text(AppL10n.i.sendingPrompt), findsOneWidget);
      expect(tester.widget<TextField>(field).controller!.text, isEmpty);
      await tester.testTextInput.receiveAction(TextInputAction.send);
      expect(phone.prompts.single['handoffId'], isNotEmpty);
      phone.pending!.complete(
        makeEnvelope(MsgType.rpcResponse, {
          'ok': queued,
          if (queued) 'result': {'sessionId': 'thread', 'queued': true},
          if (!queued) 'error': 'rejected',
        }),
      );
      await tester.pumpAndSettle();
      expect(phone.queue, isEmpty);
      expect(find.text(AppL10n.i.sendingPrompt), findsNothing);
      expect(find.text('hello'), findsOneWidget);
      expect(tester.widget<TextField>(field).controller!.text, queued ? '' : 'hello');
      if (queued) expect(find.textContaining('已排队'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    });
  }

  test(
    'upload bytes stay intact and handles survive rejection but not success',
    () async {
      final bytes = Uint8List.fromList([
        255,
        216,
        255,
        ...List.filled(262144, 9),
      ]);
      await state.uploadBytes(bytes, name: 'test.jpg');
      expect(phone.bytes, orderedEquals(bytes));
      phone.busy = true;
      await state.sendPrompt('check', sessionId: 'thread');
      expect(state.pendingAttachments, hasLength(1));
      expect(phone.prompts.single['supportsImageQueue'], true);
      phone.rejectQueue = true;
      await expectLater(
        state.desktopAction(
          'session.queue',
          id: 'thread',
          text: 'check',
          operationId: 'operation1',
        ),
        throwsStateError,
      );
      expect(state.pendingAttachments, hasLength(1));
      phone.busy = false;
      await state.sendPrompt('retry', sessionId: 'thread');
      expect(state.pendingAttachments, isEmpty);
    },
  );

  test('a text-only queue cannot silently discard a photo', () async {
    state.hostCapabilities.remove('imageQueue');
    final photo = PendingAttachment(
      kind: 'upload',
      name: 'photo.png',
      path: 'image:opaque',
    );
    state.addAttachment(photo);
    await expectLater(
      state.desktopAction(
        'session.queue',
        id: 'thread',
        text: 'describe this image',
        operationId: 'operation2',
      ),
      throwsStateError,
    );
    expect(phone.queue, isEmpty);
    expect(state.pendingAttachments.single, same(photo));
  });

  testWidgets(
    'image-only send follows the occupied thread with the same upload',
    (tester) async {
      phone.busy = true;
      state.addAttachment(
        PendingAttachment(
          kind: 'upload',
          name: 'photo.png',
          path: 'image:opaque',
        ),
      );
      await tester.pumpWidget(
        MaterialApp(
          home: SessionPage(state: state, sessionId: 'thread'),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();
      expect(phone.prompts.single['prompt'], '');
      expect(
        phone.queue.single['attachments'],
        phone.prompts.single['attachments'],
      );
      expect(
        (phone.queue.single['attachments'] as List).single['path'],
        'image:opaque',
      );
      expect(state.pendingAttachments, isEmpty);
      expect(find.textContaining('已排队'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    },
  );

  for (final support in [true, false]) {
    testWidgets('Codex attachment menu respects image support $support', (
      tester,
    ) async {
      state.hostCapabilities['fileUpload'] = support;
      await tester.pumpWidget(MaterialApp(home: SessionPage(state: state)));
      await tester.tap(find.byIcon(Icons.add_circle_outline));
      await tester.pumpAndSettle();
      expect(
        find.byIcon(Icons.photo_outlined),
        support ? findsOneWidget : findsNothing,
      );
      expect(
        find.byIcon(Icons.photo_camera_outlined),
        support ? findsOneWidget : findsNothing,
      );
      expect(
        find.text(AppL10n.i.noImageUpload),
        support ? findsNothing : findsOneWidget,
      );
      expect(find.text(AppL10n.i.selectProject), findsOneWidget);
      expect(find.text(AppL10n.i.linkTitle), findsNothing);
    });
  }
}
