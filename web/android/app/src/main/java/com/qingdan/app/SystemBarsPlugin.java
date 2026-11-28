package com.qingdan.app;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;

import androidx.annotation.NonNull;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 让状态栏、导航栏的底色跟随网页顶部/底部的颜色。
 * WebView 被 Capacitor 留出了系统栏的边距，边距里露出的是父视图，这里把父视图画成两段颜色。
 */
@CapacitorPlugin(name = "SystemBars")
public class SystemBarsPlugin extends Plugin {

    private final BarsDrawable drawable = new BarsDrawable();

    @PluginMethod
    public void set(PluginCall call) {
        final int top = parse(call.getString("top"), Color.WHITE);
        final int bottom = parse(call.getString("bottom"), top);
        final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        getActivity().runOnUiThread(() -> {
            Window w = getActivity().getWindow();
            View web = getBridge().getWebView();
            drawable.set(web, top, bottom);
            ViewGroup parent = (ViewGroup) web.getParent();
            if (parent != null && parent.getBackground() != drawable) parent.setBackground(drawable);
            w.getDecorView().setBackgroundColor(bottom);
            if (Build.VERSION.SDK_INT < 35) {
                w.setStatusBarColor(top);
                w.setNavigationBarColor(bottom);
            }
            WindowInsetsControllerCompat c = WindowCompat.getInsetsController(w, w.getDecorView());
            c.setAppearanceLightStatusBars(!dark);
            c.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }

    private static int parse(String s, int def) {
        try { return s == null ? def : Color.parseColor(s); } catch (Exception e) { return def; }
    }

    static class BarsDrawable extends Drawable {
        private final Paint paint = new Paint();
        private View web;
        private int top = Color.WHITE, bottom = Color.WHITE;

        void set(View web, int top, int bottom) { this.web = web; this.top = top; this.bottom = bottom; invalidateSelf(); }

        @Override
        public void draw(@NonNull Canvas canvas) {
            int w = getBounds().width(), h = getBounds().height();
            int webTop = web != null ? web.getTop() : 0;
            int webBottom = web != null ? web.getBottom() : h;
            int mid = webTop + (webBottom - webTop) / 2;
            paint.setColor(top);
            canvas.drawRect(0, 0, w, mid, paint);
            paint.setColor(bottom);
            canvas.drawRect(0, mid, w, h, paint);
        }

        @Override public void setAlpha(int alpha) {}
        @Override public void setColorFilter(ColorFilter cf) {}
        @Override public int getOpacity() { return PixelFormat.OPAQUE; }
    }
}
