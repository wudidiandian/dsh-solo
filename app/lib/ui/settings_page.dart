import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../l10n/app_l10n.dart';
import '../l10n/language_preference.dart';
import '../relay/relay_client.dart';
import '../state/app_state.dart';
import '../state/notification_service.dart';

String _connectionLabel(AppState state) {
  if (state.isDesktopConnected) return AppL10n.i.statusOpen;
  return switch (state.relayStatus) {
    RelayStatus.open when state.checkingDesktop =>
      AppL10n.i.statusCheckingDesktop,
    RelayStatus.open => AppL10n.i.statusDesktopOffline,
    RelayStatus.connecting => AppL10n.i.statusConnecting,
    RelayStatus.fatal => AppL10n.i.statusAuthFailed,
    RelayStatus.closed => AppL10n.i.statusDisconnected,
    RelayStatus.idle => AppL10n.i.statusIdle,
  };
}

class SettingsPage extends StatefulWidget {
  const SettingsPage({
    super.key,
    required this.state,
    required this.onConfigureConnection,
  });
  final AppState state;
  final Future<void> Function() onConfigureConnection;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  late final Future<PackageInfo?> _package;
  bool? _notifyEnabled;
  @override
  void initState() {
    super.initState();
    _package = PackageInfo.fromPlatform()
        .then<PackageInfo?>((info) => info)
        .catchError((_) => null);
    unawaited(_loadNotifyStatus());
  }

  Future<void> _loadNotifyStatus() async {
    final enabled = await NotificationService.instance.notificationsEnabled();
    if (mounted) setState(() => _notifyEnabled = enabled);
  }

  /// 开启：请求系统权限；被永久拒绝则跳系统设置。关闭：只能去系统设置操作。
  Future<void> _setNotify(bool value) async {
    final svc = NotificationService.instance;
    if (value) {
      final granted = await svc.requestPermission();
      if (!granted) await svc.openSystemSettings();
    } else {
      await svc.openSystemSettings();
    }
    await _loadNotifyStatus();
  }

  Future<void> _pickLanguage() async {
    final language = LanguagePreference.instance;
    final choices = {
      LanguagePreference.system: AppL10n.i.systemLanguage,
      ...AppL10n.languages,
    };
    final selected = await showDialog<String>(
      context: context,
      builder: (ctx) => SimpleDialog(
        title: Text(AppL10n.i.language),
        children: [
          for (final entry in choices.entries)
            ListTile(
              title: Text(entry.value),
              selected: entry.key == language.choice,
              trailing: entry.key == language.choice
                  ? const Icon(Icons.check)
                  : null,
              onTap: () => Navigator.pop(ctx, entry.key),
            ),
        ],
      ),
    );
    if (selected == null || selected == language.choice || !mounted) return;
    try {
      await language.select(selected);
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(AppL10n.i.languageSaveFailed)));
      }
    }
  }

  void _open(String Function() title, List<Widget> Function() content) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ListenableBuilder(
          listenable: LanguagePreference.instance,
          builder: (_, _) => Scaffold(
            appBar: AppBar(title: Text(title())),
            body: ListView(
              padding: const EdgeInsets.all(20),
              children: content(),
            ),
          ),
        ),
      ),
    );
  }

  Widget _section(String title, String text) => Padding(
    padding: const EdgeInsets.only(bottom: 24),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 8),
        SelectableText(text),
      ],
    ),
  );

  Future<void> _copyDiagnostics() async {
    final info = await _package;
    // Keep this an explicit allowlist. Never copy token, URL, errors, paths or messages.
    final text = [
      'DSH-SOLO',
      'App: ${info?.version ?? "unknown"} (${info?.buildNumber ?? "unknown"})',
      'Platform: ${kIsWeb ? "web" : defaultTargetPlatform.name}',
      'Build: ${kReleaseMode
          ? "release"
          : kProfileMode
          ? "profile"
          : "debug"}',
      'Relay: ${widget.state.relayStatus.name}',
      'Desktop: ${widget.state.isDesktopConnected ? "online" : "unconfirmed"}',
    ].join('\n');
    await Clipboard.setData(ClipboardData(text: text));
    if (mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(AppL10n.i.diagnosticsCopied)));
    }
  }

  void _help() => _open(
    () => AppL10n.i.help,
    () => [
      _section(AppL10n.i.installAndPair, AppL10n.i.pairInstructions),
      _section(AppL10n.i.projectsAndSessions, AppL10n.i.projectInstructions),
      _section(AppL10n.i.connectionProblems, AppL10n.i.troubleshoot),
      _section(AppL10n.i.reportIssue, AppL10n.i.reportInstructions),
      FilledButton.icon(
        onPressed: _copyDiagnostics,
        icon: const Icon(Icons.copy_outlined),
        label: Text(AppL10n.i.copyDiagnostics),
      ),
    ],
  );

  void _privacy() => _open(
    () => AppL10n.i.privacy,
    () => [
      _section(AppL10n.i.dataFlow, AppL10n.i.dataFlowInfo),
      _section(AppL10n.i.projectPrivacy, AppL10n.i.projectPrivacyInfo),
      _section(AppL10n.i.localStorage, AppL10n.i.storageInfo),
      _section(AppL10n.i.cameraAndPhotos, AppL10n.i.cameraInfo),
    ],
  );

  Future<void> _openGitHub(String address) async {
    try {
      if (await launchUrl(
        Uri.parse(address),
        mode: LaunchMode.externalApplication,
      ))
        return;
    } catch (_) {
      // The visible address can still be selected and copied if opening fails.
    }
    if (mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(AppL10n.i.browserFailed)));
    }
  }

  Widget _gitHubLink(String label, String value, String address) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(label),
      subtitle: SelectableText(value),
      trailing: IconButton(
        icon: const Icon(Icons.open_in_new),
        tooltip: AppL10n.i.openLink,
        onPressed: () => _openGitHub(address),
      ),
      onTap: () => _openGitHub(address),
    ),
  );

  void _about() => _open(
    () => AppL10n.i.about,
    () => [
      _section('DSH-SOLO', AppL10n.i.appSummary),
      _gitHubLink(
        AppL10n.i.sourceCode,
        'https://github.com/wudidiandian/dsh-solo',
        'https://github.com/wudidiandian/dsh-solo',
      ),
      _gitHubLink(
        AppL10n.i.author,
        'wudidiandian',
        'https://github.com/wudidiandian',
      ),
      FutureBuilder<PackageInfo?>(
        future: _package,
        builder: (context, snapshot) => _section(
          AppL10n.i.appVersion,
          snapshot.data == null
              ? AppL10n.i.versionUnavailable
              : '${snapshot.data!.version} (${snapshot.data!.buildNumber})',
        ),
      ),
      _section(AppL10n.i.desktopPlugin, 'dsh-solo-agent'),
      _section(AppL10n.i.updates, AppL10n.i.updateInfo),
      _section(AppL10n.i.license, AppL10n.i.licenseInfo),
      OutlinedButton(
        onPressed: () =>
            showLicensePage(context: context, applicationName: 'DSH-SOLO'),
        child: Text(AppL10n.i.licenses),
      ),
    ],
  );

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([widget.state, LanguagePreference.instance]),
    builder: (context, _) => Scaffold(
      appBar: AppBar(title: Text(AppL10n.i.settings)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text(
            AppL10n.i.connectionSupport,
            style: Theme.of(context).textTheme.labelLarge,
          ),
          const SizedBox(height: 8),
          Card(
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.devices_outlined),
                  title: Text(AppL10n.i.deviceConnection),
                  subtitle: Text(_connectionLabel(widget.state)),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: widget.onConfigureConnection,
                ),
                const Divider(height: 1, indent: 56),
                ListTile(
                  leading: const Icon(Icons.language),
                  title: Text(AppL10n.i.language),
                  subtitle: Text(
                    AppL10n.languages[LanguagePreference.instance.choice] ??
                        AppL10n.i.systemLanguage,
                  ),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: _pickLanguage,
                ),
                const Divider(height: 1, indent: 56),
                SwitchListTile(
                  secondary: const Icon(Icons.notifications_outlined),
                  title: Text(AppL10n.i.notificationReminders),
                  subtitle: Text(
                    _notifyEnabled == true
                        ? AppL10n.i.notificationsOn
                        : AppL10n.i.notificationsOff,
                  ),
                  value: _notifyEnabled ?? false,
                  onChanged: kIsWeb ? null : _setNotify,
                ),
                const Divider(height: 1, indent: 56),
                ListTile(
                  leading: const Icon(Icons.help_outline),
                  title: Text(AppL10n.i.help),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: _help,
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Text(
            AppL10n.i.appInfo,
            style: Theme.of(context).textTheme.labelLarge,
          ),
          const SizedBox(height: 8),
          Card(
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.privacy_tip_outlined),
                  title: Text(AppL10n.i.privacy),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: _privacy,
                ),
                const Divider(height: 1, indent: 56),
                ListTile(
                  leading: const Icon(Icons.info_outline),
                  title: Text(AppL10n.i.about),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: _about,
                ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}
