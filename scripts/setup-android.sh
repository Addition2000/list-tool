#!/usr/bin/env bash
# 生成/重建安卓工程后执行：图标、权限、OneDrive 授权回调深链接、发布签名配置
# 用法（在 web 目录）：npx cap add android && bash ../scripts/setup-android.sh
set -e
cd "$(dirname "$0")/../web/android"
ICON=../../scripts/icons    # 由 scripts/make-icons.py 生成
R=app/src/main/res
for d in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  mkdir -p $R/mipmap-$d $R/drawable-$d
  cp $ICON/leg_$d.png $R/mipmap-$d/ic_launcher.png
  cp $ICON/leg_$d.png $R/mipmap-$d/ic_launcher_round.png
  cp $ICON/fg_$d.png  $R/mipmap-$d/ic_launcher_foreground.png
  cp $ICON/notify_$d.png $R/drawable-$d/ic_stat_notify.png
done
# 状态栏/导航栏颜色跟随界面的原生插件
cp ../../scripts/android/*.java app/src/main/java/com/qingdan/app/
sed -i 's/#FFFFFF/#F7F7F7/' $R/values/ic_launcher_background.xml
python3 - <<'PY'
p='app/src/main/AndroidManifest.xml'; s=open(p).read()
perms='''    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />'''
if 'USE_EXACT_ALARM' not in s:
    s=s.replace('    <uses-permission android:name="android.permission.INTERNET" />', perms)
if 'requestLegacyExternalStorage' not in s:
    s=s.replace('<application', '<application\n        android:requestLegacyExternalStorage="true"', 1)
# OneDrive 授权完成后浏览器跳回 qingdan://auth
if 'android:scheme="qingdan"' not in s:
    s=s.replace('</activity>', '''    <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="qingdan" android:host="auth" />
            </intent-filter>
        </activity>''', 1)
open(p,'w').write(s)
p='app/build.gradle'; s=open(p).read()
if 'signingConfigs' not in s:
    s=s.replace("    buildTypes {", """    signingConfigs {
        release {
            def props = new Properties()
            def f = rootProject.file('keystore.properties')
            if (f.exists()) {
                props.load(new FileInputStream(f))
                storeFile rootProject.file(props['storeFile'])
                storePassword props['storePassword']
                keyAlias props['keyAlias']
                keyPassword props['keyPassword']
            }
        }
    }
    buildTypes {""",1)
    s=s.replace("""        release {
            minifyEnabled false""","""        release {
            signingConfig signingConfigs.release
            minifyEnabled false""",1)
open(p,'w').write(s)
PY
echo "安卓工程已配置。签名文件 qingdan-release.jks / keystore.properties 请放在 web/android/ 下。"
