package com.urikedem.runthetown;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.health.connect.HealthConnectException;
import android.health.connect.HealthConnectManager;
import android.health.connect.InsertRecordsResponse;
import android.health.connect.datatypes.DistanceRecord;
import android.health.connect.datatypes.ExerciseRoute;
import android.health.connect.datatypes.ExerciseSessionRecord;
import android.health.connect.datatypes.ExerciseSessionType;
import android.health.connect.datatypes.Metadata;
import android.health.connect.datatypes.Record;
import android.health.connect.datatypes.units.Length;
import android.os.Build;
import android.os.OutcomeReceiver;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * A saved run becomes an exercise in Health Connect, Android's shared store of health data
 * (the Android twin of ios/App/App/Plugins/HealthPlugin.swift, with the same name and
 * methods, so the app does not know which phone it is on):
 *   available()             is Health Connect on this phone? -> { available }
 *   status()                what the runner has allowed, with nothing asked -> { granted, route }
 *   requestAuthorization()  asks the runner's leave -> { granted, route }
 *   openSettings()          opens Health Connect, where the runner can allow RunTheTown after
 *                           all; answers when the runner is back -> { granted, route }
 *   saveRun({ start, end, distance, elapsed, route: [[lat, lon, secondsSinceStart], …], name })
 *                           -> { saved } (and refused: true when the runner did not allow it);
 *                           the first run saved brings up Health Connect's own question
 *
 * Health Connect is part of Android itself from Android 14 (API 34); this plugin uses that
 * built-in interface and no library, so on an older Android it answers "not available" and
 * the app shows no switch for it. Nothing is read: the app asks for leave to WRITE an
 * exercise, its distance and its route, and for nothing else. The data stays on the phone,
 * in Health Connect; RunTheTown's server never sees that it was written.
 */
@CapacitorPlugin(
    name = "Health",
    permissions = {
        @Permission(alias = "write", strings = { "android.permission.health.WRITE_EXERCISE", "android.permission.health.WRITE_DISTANCE" }),
        @Permission(alias = "route", strings = { "android.permission.health.WRITE_EXERCISE_ROUTE" })
    }
)
public class HealthPlugin extends Plugin {
    private static final String TAG = "RTT/Health";
    private static final String EXERCISE = "android.permission.health.WRITE_EXERCISE";
    private static final String DISTANCE = "android.permission.health.WRITE_DISTANCE";
    private static final String ROUTE = "android.permission.health.WRITE_EXERCISE_ROUTE";

    private boolean there() {
        return Build.VERSION.SDK_INT >= 34 && getContext().getSystemService(HealthConnectManager.class) != null;
    }

    private boolean has(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void available(PluginCall call) {
        JSObject o = new JSObject();
        o.put("available", there());
        call.resolve(o);
    }

    @PluginMethod
    public void status(PluginCall call) {
        leave(call);
    }

    @PluginMethod
    public void requestAuthorization(PluginCall call) {
        if (!there()) { leave(call); return; }
        if (has(EXERCISE) && has(DISTANCE) && has(ROUTE)) { leave(call); return; }
        requestPermissionForAliases(new String[] { "write", "route" }, call, "asked");
    }

    // After a refusal or two Android no longer shows Health Connect's question: the request
    // comes back refused at once. The way forward is Health Connect itself. Android lets an
    // app open only its front page (the app's own page there, and the list of apps, are kept
    // for Android), so that is opened: the runner taps "App permissions", then RunTheTown.
    // The answer is read when the runner comes back to the app (Health Connect opens as a task
    // of its own, so "a result" would arrive at once, before anything was chosen).
    private PluginCall waiting;

    @PluginMethod
    public void openSettings(PluginCall call) {
        if (!there()) { leave(call); return; }
        try {
            waiting = call;
            getActivity().startActivity(new Intent("android.health.connect.action.HEALTH_HOME_SETTINGS"));
        } catch (Exception e) {
            waiting = null;
            Log.w(TAG, "Health Connect could not be opened: " + e);
            leave(call);
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (waiting == null) return;
        PluginCall call = waiting;
        waiting = null;
        leave(call);
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        if ("saveRun".equals(call.getMethodName())) save(call);
        else leave(call);
    }

    // A run that was not saved because the runner did not allow it: said apart from a failure,
    // so that the app's switch can go off.
    private void refused(PluginCall call) {
        JSObject o = new JSObject();
        o.put("saved", false);
        o.put("refused", true);
        call.resolve(o);
    }

    // What the runner allowed: the exercise with its distance, and (separately) its route.
    private void leave(PluginCall call) {
        JSObject o = new JSObject();
        boolean granted = there() && has(EXERCISE) && has(DISTANCE);
        o.put("granted", granted);
        o.put("route", granted && has(ROUTE));
        call.resolve(o);
    }

    @PluginMethod
    public void saveRun(PluginCall call) {
        if (!there()) { saved(call, false); return; }
        // The first run saved brings up Health Connect's own question, as on the iPhone.
        if (!has(EXERCISE) || !has(DISTANCE)) { requestPermissionForAliases(new String[] { "write", "route" }, call, "asked"); return; }
        save(call);
    }

    private void save(PluginCall call) {
        if (Build.VERSION.SDK_INT < 34) { saved(call, false); return; }
        if (!has(EXERCISE) || !has(DISTANCE)) { refused(call); return; }
        try {
            Writer.write(this, call, has(ROUTE));
        } catch (Exception e) {
            Log.w(TAG, "the run could not be written: " + e);
            saved(call, false);
        }
    }

    void saved(PluginCall call, boolean ok) {
        JSObject o = new JSObject();
        o.put("saved", ok);
        call.resolve(o);
    }

    /** Everything that names a Health Connect class, kept apart so an older Android never loads it. */
    @RequiresApi(34)
    private static final class Writer {
        static void write(final HealthPlugin plugin, final PluginCall call, boolean withRoute) throws Exception {
            String startText = call.getString("start");
            if (startText == null) throw new IllegalArgumentException("start missing");
            final Instant start = Instant.parse(startText);
            double elapsedMs = call.getDouble("elapsed", 0.0);
            double distance = Math.max(0, call.getDouble("distance", 0.0));
            String endText = call.getString("end");
            Instant end = endText != null ? Instant.parse(endText) : start.plusMillis((long) Math.max(1000, elapsedMs));

            // The route's points are timed in seconds since the start. A paused run's clock
            // (elapsed) stops while the points' time goes on, so the exercise is made to end
            // no earlier than its last point: Health Connect takes no point outside it.
            JSArray route = call.getArray("route");
            List<double[]> points = new ArrayList<>();
            long lastSecond = 0;
            if (route != null) {
                for (int i = 0; i < route.length(); i++) {
                    org.json.JSONArray p = route.optJSONArray(i);
                    if (p == null || p.length() < 2) continue;
                    double lat = p.optDouble(0), lon = p.optDouble(1), sec = Math.max(0, p.optDouble(2, 0));
                    if (Double.isNaN(lat) || Double.isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
                    points.add(new double[] { lat, lon, sec });
                    lastSecond = Math.max(lastSecond, (long) Math.ceil(sec));
                }
            }
            if (!end.isAfter(start)) end = start.plusSeconds(1);
            if (end.isBefore(start.plusSeconds(lastSecond))) end = start.plusSeconds(lastSecond);

            // The same run handed over twice (a retry) is one exercise: Health Connect keeps one
            // record per id of ours, and the id is the run's start.
            String id = "runthetown-" + start.toEpochMilli();
            ExerciseSessionRecord.Builder session = new ExerciseSessionRecord.Builder(
                new Metadata.Builder().setClientRecordId(id + "-run").setRecordingMethod(Metadata.RECORDING_METHOD_ACTIVELY_RECORDED).build(),
                start, end, ExerciseSessionType.EXERCISE_SESSION_TYPE_RUNNING);
            String name = call.getString("name");
            if (name != null && !name.isEmpty()) session.setTitle(name);
            if (withRoute && points.size() > 1) {
                List<ExerciseRoute.Location> way = new ArrayList<>();
                Instant before = null;
                for (double[] p : points) {
                    Instant at = start.plusMillis((long) (p[2] * 1000));
                    if (at.isAfter(end)) at = end;
                    if (before != null && !at.isAfter(before)) continue; // each point later than the one before
                    way.add(new ExerciseRoute.Location.Builder(at, p[0], p[1]).build());
                    before = at;
                }
                if (way.size() > 1) session.setRoute(new ExerciseRoute(way));
            }
            List<Record> records = new ArrayList<>();
            records.add(session.build());
            if (distance > 0) {
                records.add(new DistanceRecord.Builder(
                    new Metadata.Builder().setClientRecordId(id + "-distance").setRecordingMethod(Metadata.RECORDING_METHOD_ACTIVELY_RECORDED).build(),
                    start, end, Length.fromMeters(distance)).build());
            }
            HealthConnectManager manager = plugin.getContext().getSystemService(HealthConnectManager.class);
            manager.insertRecords(records, ContextCompat.getMainExecutor(plugin.getContext()), new OutcomeReceiver<InsertRecordsResponse, HealthConnectException>() {
                @Override
                public void onResult(InsertRecordsResponse response) {
                    StringBuilder ids = new StringBuilder();
                    for (Record r : response.getRecords()) ids.append(r.getClass().getSimpleName()).append(' ').append(r.getMetadata().getId()).append("; ");
                    Log.i(TAG, "written to Health Connect: " + ids);
                    plugin.saved(call, true);
                }

                @Override
                public void onError(@NonNull HealthConnectException e) {
                    Log.w(TAG, "Health Connect refused the run (" + e.getErrorCode() + "): " + e.getMessage());
                    plugin.saved(call, false);
                }
            });
        }
    }
}
