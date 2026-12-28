import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../config/secure_keys.dart';
import 'app_l10n.dart';

/// One language across workstations. Never change pairing or session state.
class LanguagePreference extends ChangeNotifier {
  static final instance = LanguagePreference();
  static const system = 'system';
  static const _storage = FlutterSecureStorage();

  String _choice = system;
  String get choice => _choice;

  static String resolve(String choice, List<Locale> locales) {
    if (AppL10n.languages.containsKey(choice)) return choice;
    for (final locale in locales) {
      if (AppL10n.languages.containsKey(locale.languageCode)) {
        return locale.languageCode;
      }
    }
    return 'en';
  }

  Future<void> load() async {
    String? saved;
    try {
      saved = await _storage.read(key: languageStorageKey);
    } catch (_) {
      // Storage can be unavailable while the device is locked.
    }
    _choice = saved != null && AppL10n.languages.containsKey(saved)
        ? saved
        : system;
    refresh();
  }

  Future<void> select(String value) async {
    if (value == system) {
      await _storage.delete(key: languageStorageKey);
    } else {
      if (!AppL10n.languages.containsKey(value)) {
        throw ArgumentError.value(value);
      }
      await _storage.write(key: languageStorageKey, value: value);
    }
    _choice = value;
    refresh();
  }

  void refresh([List<Locale>? locales]) {
    AppL10n.init(
      resolve(
        _choice,
        locales ?? WidgetsBinding.instance.platformDispatcher.locales,
      ),
    );
    notifyListeners();
  }
}
