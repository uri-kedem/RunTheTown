package com.urikedem.runthetown;

import android.Manifest;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * What only the Android app needs of its shell (js/native.js, the last section, is the other side):
 *   insets()            the room the system bars take, in CSS pixels; also sent as the event
 *                       "insets" whenever it changes. Android 16 draws the app under its bars,
 *                       and the web view tells the page of the top one only.
 *   (no method)         the page is kept clear of the keyboard: see load().
 *   event "rationale"   the app was opened from Health Connect's own screen, by its link to
 *                       why the app asks for health data: the page then shows its Terms & policy.
 *   bars({dark, color, footDark, footColor})
 *                       dark icons in the status bar (over a bright screen), or white, and the same
 *                       for the gesture bar at the foot; and, before Android 15, the colour of
 *                       those bars (the page's own ground at its top and at its foot).
 *   askNotifications()  Android 13+: asks, once, for leave to show the "Run in progress" notice.
 */
@CapacitorPlugin(
    name = "Shell",
    permissions = { @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class ShellPlugin extends Plugin {
    private JSObject last = null;

    // Health Connect's "privacy policy" link opens the app with this action (the manifest's
    // ViewPermissionUsageActivity leads here).
    private void tellIfRationale(Intent intent) {
        if (intent != null && "android.intent.action.VIEW_PERMISSION_USAGE".equals(intent.getAction())) notifyListeners("rationale", new JSObject(), true);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        tellIfRationale(intent);
    }

    @Override
    public void load() {
        tellIfRationale(getActivity().getIntent());
        View root = getActivity().getWindow().getDecorView();
        final View content = getActivity().findViewById(android.R.id.content);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            // The keyboard: Android 16 no longer makes room for it by itself, and it lay over
            // whatever was in the lower part of the page (the distance box, seen Dec 12, 2026).
            // So the page ends where the keyboard begins, as it does in a browser.
            int keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            if (content != null && content.getPaddingBottom() != keyboard) content.setPadding(0, 0, 0, keyboard);
            last = measure(insets);
            notifyListeners("insets", last, true);
            return ViewCompat.onApplyWindowInsets(v, insets); // the views below are told as always
        });
    }

    private JSObject measure(WindowInsetsCompat insets) {
        Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
        float density = getContext().getResources().getDisplayMetrics().density;
        JSObject o = new JSObject();
        o.put("top", Math.round(bars.top / density));
        // With the keyboard up the page already ends above it: there is no bar under the page then.
        boolean keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom > 0;
        o.put("bottom", keyboard ? 0 : Math.round(bars.bottom / density));
        o.put("keyboard", keyboard);
        o.put("left", Math.round(bars.left / density));
        o.put("right", Math.round(bars.right / density));
        return o;
    }

    @PluginMethod
    public void insets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            WindowInsetsCompat now = ViewCompat.getRootWindowInsets(getActivity().getWindow().getDecorView());
            if (now != null) last = measure(now);
            call.resolve(last != null ? last : new JSObject());
        });
    }

    @PluginMethod
    public void bars(PluginCall call) {
        final boolean dark = Boolean.TRUE.equals(call.getBoolean("dark", false));
        final String ground = call.getString("color");
        // The foot of the screen can stand on another ground than its top (a white sheet under
        // the night map): its icons and its colour are given apart, and follow the top's when
        // they are not.
        final boolean footDark = Boolean.TRUE.equals(call.getBoolean("footDark", dark));
        final String footGround = call.getString("footColor", ground);
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setAppearanceLightStatusBars(dark);
            bars.setAppearanceLightNavigationBars(footDark);
            // Before Android 15 the page does not run under the system bars: they are strips of
            // their own, and Android's default for them is a grey on which the clock is hard to
            // read (seen on Android 13, Dec 13, 2026). They take the colour of the page's own
            // ground, which the page sends with the icons. From Android 15 the page lies under
            // transparent bars and this has no effect.
            if (Build.VERSION.SDK_INT < 35 && ground != null) {
                try {
                    window.setStatusBarColor(Color.parseColor(ground));
                    window.setNavigationBarColor(Color.parseColor(footGround != null ? footGround : ground));
                } catch (IllegalArgumentException e) { /* not a colour: the bars stay as they are */ }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void askNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            answer(call, true);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsAnswered");
    }

    @PermissionCallback
    private void notificationsAnswered(PluginCall call) {
        answer(call, getPermissionState("notifications") == PermissionState.GRANTED);
    }

    private void answer(PluginCall call, boolean granted) {
        JSObject o = new JSObject();
        o.put("granted", granted);
        call.resolve(o);
    }
}
