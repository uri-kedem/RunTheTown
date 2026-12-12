package com.urikedem.runthetown;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The chime through the phone's own audio, so it is heard with the screen locked (the web
 * page's sound is not: Android stops the page's timers and its audio clock in the pocket).
 * The same notes as the iPhone's plugin and the website: "offroute" is two rising notes
 * (740 Hz, then 988 Hz 0.14 s later), anything else one note of 880 Hz; each note swells in
 * 20 ms and dies away in 0.2 s. Played as navigation guidance, so music is lowered under it
 * and not stopped.
 */
@CapacitorPlugin(name = "Chime")
public class ChimePlugin extends Plugin {
    private static final int RATE = 44100;

    @PluginMethod
    public void play(PluginCall call) {
        String name = call.getString("name", "");
        double[][] notes = "offroute".equals(name) ? new double[][] { { 740, 0 }, { 988, 0.14 } } : new double[][] { { 880, 0 } };
        double last = notes[notes.length - 1][1];
        int frames = (int) ((last + 0.30) * RATE);
        short[] pcm = new short[frames];
        for (double[] note : notes) {
            int start = (int) (note[1] * RATE);
            int length = (int) (0.25 * RATE);
            for (int i = 0; i < length && start + i < frames; i++) {
                double t = i / (double) RATE;
                // 0.0001 to 0.5 in 20 ms, then back to 0.0001 by 0.22 s, both as exponential ramps.
                double gain = t < 0.02 ? 0.0001 * Math.pow(5000, t / 0.02) : 0.5 * Math.pow(0.0002, Math.min(1, (t - 0.02) / 0.20));
                double sample = pcm[start + i] + Math.sin(2 * Math.PI * note[0] * t) * gain * Short.MAX_VALUE;
                pcm[start + i] = (short) Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE, sample));
            }
        }
        try {
            final AudioTrack track = new AudioTrack.Builder()
                .setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build())
                .setAudioFormat(new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(RATE)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build())
                .setTransferMode(AudioTrack.MODE_STATIC)
                .setBufferSizeInBytes(frames * 2)
                .build();
            track.write(pcm, 0, frames);
            track.setNotificationMarkerPosition(frames - 1);
            track.setPlaybackPositionUpdateListener(new AudioTrack.OnPlaybackPositionUpdateListener() {
                @Override public void onMarkerReached(AudioTrack t) { t.release(); }
                @Override public void onPeriodicNotification(AudioTrack t) { }
            });
            track.play();
            call.resolve();
        } catch (Exception e) {
            call.reject("the chime could not be played", e);
        }
    }
}
