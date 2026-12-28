import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dsh_solo/config/secure_keys.dart';
import 'package:dsh_solo/l10n/app_l10n.dart';
import 'package:dsh_solo/l10n/language_preference.dart';
import 'package:dsh_solo/main.dart';
import 'package:dsh_solo/protocol/envelope.dart';
import 'package:dsh_solo/relay/relay_client.dart';
import 'package:dsh_solo/state/app_state.dart';
import 'package:dsh_solo/ui/home_page.dart';
import 'package:dsh_solo/ui/interaction_card.dart';

void main() {
  test('selects a supported system language and uses English as fallback', () {
    expect(
      LanguagePreference.resolve('system', const [
        Locale('fr'),
        Locale('ko', 'KR'),
      ]),
      'ko',
    );
    expect(
      LanguagePreference.resolve('system', const [Locale('zh', 'TW')]),
      'zh',
    );
    expect(LanguagePreference.resolve('system', const [Locale('de')]), 'en');
    expect(LanguagePreference.resolve('ja', const [Locale('ko')]), 'ja');
  });

  for (final row in const [
    ['zh', '连接到你的电脑', '国际节点', '设置', '语言', '使用帮助', '安装与配对'],
    [
      'en',
      'Connect to your PC',
      'Global node',
      'Settings',
      'Language',
      'Help',
      'Install and pair',
    ],
    ['ja', 'パソコンに接続', 'グローバル', '設定', '言語', '使い方', 'インストールとペアリング'],
    ['ko', '내 PC에 연결', '글로벌', '설정', '언어', '도움말', '설치 및 페어링'],
  ]) {
    testWidgets('localized pairing, settings and help in ${row[0]}', (
      tester,
    ) async {
      final platform = tester.binding.platformDispatcher;
      platform.localesTestValue = [Locale(row[0])];
      addTearDown(platform.clearLocalesTestValue);
      FlutterSecureStorage.setMockInitialValues({});
      await LanguagePreference.instance.load();
      await tester.binding.setSurfaceSize(const Size(360, 760));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(DshSoloApp(state: AppState()));
      await tester.pumpAndSettle();
      expect(find.text(row[1]), findsOneWidget);
      expect(find.text(row[2]), findsOneWidget);
      expect(
        Localizations.localeOf(tester.element(find.byType(HomePage)))
            .languageCode,
        row[0],
      );
      await tester.tap(find.byIcon(Icons.settings));
      await tester.pumpAndSettle();
      expect(find.text(row[3]), findsOneWidget);
      expect(find.text(row[4]), findsOneWidget);
      await tester.tap(find.text(row[5]));
      await tester.pumpAndSettle();
      expect(find.text(row[6]), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  for (final row in const [
    ['ja', '新規セッション', 'PCの既定値を使用', '今回のみ許可', '拒否'],
    ['ko', '새 세션', 'PC 기본값 사용', '한 번만 허용', '거부'],
  ]) {
    testWidgets('chat and approval actions in ${row[0]}', (tester) async {
      FlutterSecureStorage.setMockInitialValues({
        languageStorageKey: row.first,
      });
      await LanguagePreference.instance.load();
      await tester.binding.setSurfaceSize(const Size(360, 760));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final state = AppState();
      state.applyEnvelope(
        makeEnvelope(MsgType.agentSnapshot, {
          'models': [
            {'id': 'model1'},
          ],
          'sessions': [],
          'timestamp': 1,
        }),
      );
      state.relayStatus = RelayStatus.open;
      state.agentOnline = true;
      await tester.pumpWidget(DshSoloApp(state: state));
      await tester.pumpAndSettle();
      await tester.tap(find.text(row[1]));
      await tester.pumpAndSettle();
      expect(find.text(row[2]), findsOneWidget);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: InteractionCard(
              request: const {
                'id': 'a',
                'type': 'approval',
                'toolName': 'shell',
              },
              onRespond: (response) async {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text(row[3]), findsOneWidget);
      expect(find.text(row[4]), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets(
    'manual override persists, follows system again and keeps draft pairing code',
    (tester) async {
      final platform = tester.binding.platformDispatcher;
      platform.localesTestValue = const [Locale('zh')];
      addTearDown(platform.clearLocalesTestValue);
      FlutterSecureStorage.setMockInitialValues({
        languageStorageKey: 'invalid',
      });
      final preference = LanguagePreference.instance;
      await preference.load();
      expect(preference.choice, 'system');
      await tester.pumpWidget(DshSoloApp(state: AppState()));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'draft');
      await tester.tap(find.byIcon(Icons.settings));
      await tester.pumpAndSettle();
      await tester.tap(find.text('语言'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('日本語'));
      await tester.pumpAndSettle();
      expect(find.text('設定'), findsOneWidget);
      await preference.load();
      platform.localesTestValue = const [Locale('ko')];
      await tester.pumpAndSettle();
      expect(AppL10n.i.languageCode, 'ja');
      await tester.tap(find.text('言語'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('システム設定に合わせる'));
      await tester.pumpAndSettle();
      expect(find.text('설정'), findsOneWidget);
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();
      expect(find.text('내 PC에 연결'), findsOneWidget);
      expect(
        tester.widget<TextField>(find.byType(TextField)).controller!.text,
        'draft',
      );
      platform.localesTestValue = const [Locale('en')];
      await tester.pumpAndSettle();
      expect(find.text('Connect to your PC'), findsOneWidget);
      expect(
        await const FlutterSecureStorage().read(key: languageStorageKey),
        isNull,
      );
    },
  );
}
