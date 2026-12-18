# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# SuperMind: свои плагины Capacitor и классы, которые система создаёт по имени из манифеста
-keep class app.twomind.mindmap.** { *; }
# номера строк в отчётах о сбоях Play Console
-keepattributes SourceFile,LineNumberTable

# Capacitor находит разрешения плагина по аннотации @CapacitorPlugin (getAnnotation) и хранит её
# в полях PluginHandle. R8 считал, что у интерфейса аннотации нет экземпляров, и выбрасывал эти поля:
# getPluginAnnotation() всегда null → checkPermissions() отдавал undefined, а requestPermissions()
# ронял приложение (NPE в handleLegacyPermission) — уведомления, микрофон, календарь, файлы.
# Ядро Capacitor небольшое — оставляем его как есть; тест: tests/androidProguard.test.ts
-keep class com.getcapacitor.** { *; }
-keep @interface com.getcapacitor.annotation.** { *; }
-keep @interface com.getcapacitor.NativePlugin { *; }
-keepattributes RuntimeVisibleAnnotations,RuntimeVisibleParameterAnnotations,AnnotationDefault
