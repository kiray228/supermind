/** Публикация в Google Play и App Store: разрешения, страницы для магазинов, согласие на отправку данных ИИ */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import './fixtures/appHooks.ts';

const consent = await import('../src/ai/consent.ts');

const read = (p: string) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

describe('Google Play: разрешения', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  test('без USE_EXACT_ALARM (Play даёт его только будильникам и календарям), точные будильники — по разрешению пользователя', () => {
    assert.doesNotMatch(manifest, /android\.permission\.USE_EXACT_ALARM/);
    assert.match(manifest, /android\.permission\.SCHEDULE_EXACT_ALARM/);
  });
  test('будильник без mediaPlayback (Play требует для него декларацию с видео): systemExempted, иначе shortService', () => {
    assert.doesNotMatch(manifest, /mediaPlayback|FOREGROUND_SERVICE_MEDIA_PLAYBACK/);
    assert.match(manifest, /foregroundServiceType="systemExempted\|shortService"/);
    const svc = read('android/app/src/main/java/app/twomind/mindmap/AlarmService.java');
    assert.doesNotMatch(svc, /MEDIA_PLAYBACK/);
    assert.match(svc, /FOREGROUND_SERVICE_TYPE_SHORT_SERVICE/);
    assert.match(svc, /void onTimeout\(int startId, int fgsType\)/);
  });
  test('без разрешения на точные будильники звенит само уведомление: по кругу, звуком будильника', () => {
    const svc = read('android/app/src/main/java/app/twomind/mindmap/AlarmService.java');
    assert.match(svc, /FLAG_INSISTENT/);
    assert.match(svc, /ch\.setSound\(alarmUri\(c\), alarmAttributes\(\)\)/);
    assert.match(read('android/app/src/main/java/app/twomind/mindmap/AlarmReceiver.java'), /AlarmService\.ringByNotification/);
  });
  test('у события на будильнике нет «Готово» — и после «Отложить» тоже', () => {
    const j = (f: string) => read(`android/app/src/main/java/app/twomind/mindmap/${f}.java`);
    assert.match(j('AlarmService'), /static boolean canDone\(Bundle ex\) \{\s+return .*!ex\.getBoolean\("ev"\)/);
    assert.match(j('AlarmService'), /if \(canDone\(ex\)\) b\.addAction/);
    assert.match(j('AlarmActivity'), /canDone\(in\)/);
    assert.match(j('SmAlarmPlugin'), /\.put\("ev", a\.optBoolean\("ev"\)\)/);
    assert.equal(j('AlarmReceiver').match(/"ev"/g)?.length, 4);
  });
  test('разрешили точные будильники — будильники ставятся заново', () => {
    assert.match(manifest, /SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED/);
  });
  test('сборка AAB для Play', () => {
    assert.match(read('package.json'), /"aab":.*bundleRelease/);
  });
});

describe('App Store: iOS-проект', () => {
  const plist = read('ios/App/App/Info.plist');
  test('объяснения разрешений и шифрование для экспорта', () => {
    for (const k of ['NSMicrophoneUsageDescription', 'NSSpeechRecognitionUsageDescription', 'NSPhotoLibraryAddUsageDescription', 'NSAlarmKitUsageDescription', 'ITSAppUsesNonExemptEncryption']) assert.match(plist, new RegExp(`<key>${k}</key>`));
  });
  test('свой плагин распознавания речи и манифест конфиденциальности входят в сборку', () => {
    const pbx = read('ios/App/App.xcodeproj/project.pbxproj');
    for (const f of ['SpeechRecognitionPlugin.swift in Sources', 'MainViewController.swift in Sources', 'PrivacyInfo.xcprivacy in Resources']) assert.ok(pbx.includes(f), f);
    assert.match(read('ios/App/App/Base.lproj/Main.storyboard'), /customClass="MainViewController"/);
    assert.match(read('ios/App/App/MainViewController.swift'), /registerPluginInstance\(SpeechRecognitionPlugin\(\)\)/);
    assert.match(read('ios/App/App/SpeechRecognitionPlugin.swift'), /jsName = "SpeechRecognition"/);
  });
});

describe('страницы для магазинов', () => {
  test('политика конфиденциальности, удаление аккаунта и поддержка — в public (уходят на GitHub Pages)', () => {
    for (const f of ['privacy.html', 'delete-account.html', 'support.html', 'legal.css']) assert.ok(existsSync(new URL('../public/' + f, import.meta.url)), f);
    assert.match(read('public/delete-account.html'), /'\/account', 'DELETE'/);
    assert.match(read('public/privacy.html'), /delete-account\.html/);
  });
});

describe('согласие на отправку данных ИИ', () => {
  test('по умолчанию не дано; включается и выключается в настройках', () => {
    localStorage.removeItem('sm-ai-consent');
    assert.equal(consent.aiConsentGiven('server'), false);
    consent.setAiConsent('server', true);
    assert.equal(consent.aiConsentGiven('server'), true);
    assert.equal(consent.aiConsentGiven('claude'), false, 'на каждого поставщика ИИ — своё согласие');
    consent.setAiConsent('server', false);
    assert.equal(consent.aiConsentGiven('server'), false);
  });
  test('данное согласие — запрос уходит без окна', async () => {
    consent.setAiConsent('claude', true);
    assert.equal(await consent.askAiConsent('claude'), true);
    await consent.requireAiConsent('claude');
    consent.setAiConsent('claude', false);
  });
});

describe('App Store 5.1.1: на iPhone можно без аккаунта', () => {
  test('экран входа предлагает «Продолжить без аккаунта» только в приложении для iPhone', () => {
    const gate = read('src/ui/AuthGate.tsx');
    assert.match(gate, /isIOSApp\(\) && \(/);
    assert.match(gate, /Продолжить без аккаунта/);
    assert.match(gate, /if \(account \|\| skipped\) return null;/);
  });
});
