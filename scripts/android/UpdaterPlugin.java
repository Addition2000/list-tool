package com.qingdan.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** 应用内更新：下载 APK（带进度），然后调起系统安装界面。 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    private volatile boolean cancelled = false;

    @PluginMethod
    public void download(PluginCall call) {
        final String url = call.getString("url");
        final String name = call.getString("name", "update.apk");
        if (url == null) { call.reject("缺少下载地址"); return; }
        cancelled = false;
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                File out = new File(dir, name.replaceAll("[^A-Za-z0-9._-]", "_"));
                File part = new File(dir, out.getName() + ".part");

                String u = url;
                for (int i = 0; i < 6; i++) { // 手动跟随跳转（GitHub 会跳到下载服务器）
                    conn = (HttpURLConnection) new URL(u).openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(20000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "ListTool-Updater");
                    int code = conn.getResponseCode();
                    if (code >= 300 && code < 400) { u = new URL(new URL(u), conn.getHeaderField("Location")).toString(); conn.disconnect(); continue; }
                    if (code != 200) throw new Exception("下载失败（HTTP " + code + "）");
                    break;
                }
                long total = conn.getContentLengthLong();
                long loaded = 0, lastEmit = 0;
                try (InputStream in = conn.getInputStream(); FileOutputStream fo = new FileOutputStream(part)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (cancelled) throw new Exception("已取消");
                        fo.write(buf, 0, n);
                        loaded += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit > 150) {
                            lastEmit = now;
                            JSObject p = new JSObject();
                            p.put("loaded", loaded); p.put("total", total);
                            notifyListeners("progress", p);
                        }
                    }
                }
                if (total > 0 && loaded != total) throw new Exception("下载不完整，请重试");
                if (!part.renameTo(out)) throw new Exception("保存安装包失败");
                JSObject r = new JSObject();
                r.put("path", out.getAbsolutePath());
                r.put("size", loaded);
                call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "下载失败" : e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void cancel(PluginCall call) { cancelled = true; call.resolve(); }

    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        if (path == null) { call.reject("缺少安装包"); return; }
        File f = new File(path);
        if (!f.exists()) { call.reject("安装包不存在，请重新下载"); return; }
        // Android 8+ 需要“安装未知应用”权限，没有时先带用户去开启
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(s);
            JSObject r = new JSObject(); r.put("needPermission", true);
            call.resolve(r);
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        JSObject r = new JSObject(); r.put("started", true);
        call.resolve(r);
    }
}
