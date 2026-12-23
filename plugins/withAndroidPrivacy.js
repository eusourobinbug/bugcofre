// Config plugin: bloqueia backup na nuvem e transferência entre aparelhos no Android.
// `android.allowBackup: false` cobre o Auto Backup, mas a partir do Android 12 a
// transferência dispositivo-a-dispositivo é controlada por `dataExtractionRules`.
// Aqui excluímos todos os domínios nos dois casos.
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, AndroidConfig } = require('expo/config-plugins');

const DOMAINS = [
  'root',
  'file',
  'database',
  'sharedpref',
  'external',
  'device_root',
  'device_file',
  'device_database',
  'device_sharedpref',
];

const excludes = (indent) =>
  DOMAINS.map((d) => `${indent}<exclude domain="${d}" path="." />`).join('\n');

const FULL_BACKUP_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Gerado por plugins/withAndroidPrivacy.js: nada do AfterHours entra em backup. -->
<full-backup-content>
${excludes('  ')}
</full-backup-content>
`;

const DATA_EXTRACTION_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Gerado por plugins/withAndroidPrivacy.js: sem backup na nuvem nem transferência entre aparelhos. -->
<data-extraction-rules>
  <cloud-backup>
${excludes('    ')}
  </cloud-backup>
  <device-transfer>
${excludes('    ')}
  </device-transfer>
</data-extraction-rules>
`;

const withPrivacyManifest = (config) =>
  withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    app.$['android:allowBackup'] = 'false';
    app.$['android:fullBackupContent'] = '@xml/afterhours_backup_rules';
    app.$['android:dataExtractionRules'] = '@xml/afterhours_data_extraction_rules';

    // O manifesto do expo-screen-capture declara READ_MEDIA_IMAGES só para o Android 13
    // (min/maxSdkVersion=33) e o merger mantém esse limite. Sem isso, no Android 14+ o
    // detector automático só enxergaria as fotos liberadas uma a uma.
    const manifest = cfg.modResults.manifest;
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] ?? 'http://schemas.android.com/tools';
    const perms = (manifest['uses-permission'] = manifest['uses-permission'] ?? []);
    // O mesmo vale para READ_MEDIA_VIDEO (análise de vídeos).
    for (const name of ['android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO']) {
      let perm = perms.find((p) => p.$['android:name'] === name);
      if (!perm) {
        perm = { $: { 'android:name': name } };
        perms.push(perm);
      }
      perm.$['tools:remove'] = 'android:maxSdkVersion,android:minSdkVersion';
    }
    return cfg;
  });

const withPrivacyXml = (config) =>
  withDangerousMod(config, [
    'android',
    async (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'afterhours_backup_rules.xml'), FULL_BACKUP_XML);
      fs.writeFileSync(path.join(dir, 'afterhours_data_extraction_rules.xml'), DATA_EXTRACTION_XML);
      return cfg;
    },
  ]);

module.exports = function withAndroidPrivacy(config) {
  return withPrivacyXml(withPrivacyManifest(config));
};
