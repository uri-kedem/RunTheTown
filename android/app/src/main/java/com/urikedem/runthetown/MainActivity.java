package com.urikedem.runthetown;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/** The Android app: Capacitor's activity, with RunTheTown's own plugins added to it. */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ChimePlugin.class);
        registerPlugin(ShellPlugin.class);
        registerPlugin(SignInPlugin.class);
        registerPlugin(HealthPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
