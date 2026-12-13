package com.urikedem.runthetown;

import android.os.CancellationSignal;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * "Continue with Google" in the Android app, with the same name and shape as the iPhone's
 * plugin (ios/App/App/Plugins/SignInPlugin.swift), so the app's button does not know which
 * phone it is on:
 *   google({clientId}) the phone's own Google sheet -> { idToken }
 * It rejects with the code "cancelled" when the runner closes the sheet, "failed" for
 * anything else (a phone with no Google account is offered to add one by Google itself).
 *
 * `clientId` is the WEBSITE's client id. Android asks Google for a note written for the
 * server ("serverClientId"), and RunTheTown's server already takes a note written for the
 * website's id (server/accounts.js). What says that this app may ask is not in the code: it
 * is an "Android" client in the same Google Cloud project, made of the app's id and the
 * fingerprint of the key the app is signed with (server/README.md, "Accounts"). A build
 * signed with a key Google has not been told of is turned away, and Google words that as
 * if the runner had closed the sheet; so every refusal is written to the log in full, and
 * onError below tells the two apart.
 */
@CapacitorPlugin(name = "SignIn")
public class SignInPlugin extends Plugin {
    private static final String TAG = "RTT/SignIn";

    @PluginMethod
    public void google(final PluginCall call) {
        String clientId = call.getString("clientId", "");
        if (clientId == null || !clientId.endsWith(".apps.googleusercontent.com")) {
            call.reject("no Google client id");
            return;
        }
        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(clientId).build();
        GetCredentialRequest request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
        // The activity, not the app: Google's sheet is shown over it.
        CredentialManager.create(getContext()).getCredentialAsync(
            getActivity(),
            request,
            new CancellationSignal(),
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    if (credential instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                        try {
                            JSObject answer = new JSObject();
                            answer.put("idToken", GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken());
                            call.resolve(answer);
                            return;
                        } catch (Exception e) {
                            Log.w(TAG, "Google's answer could not be read: " + e);
                        }
                    } else {
                        Log.w(TAG, "Google answered with something else: " + credential.getType());
                    }
                    call.reject("Google did not finish the sign-in", "failed");
                }

                @Override
                public void onError(@NonNull GetCredentialException e) {
                    Log.w(TAG, e.getClass().getSimpleName() + " (" + e.getType() + "): " + e.getMessage());
                    // Google files more than one thing under "cancelled by the user". A runner who
                    // closed the sheet: "[16] Cancelled by user." An app whose signing key Google's
                    // console has not been told of: "[16] Account reauth failed." (seen Dec 12,
                    // 2026, before the Android client existed: the button then did nothing at all).
                    // Only the first is a cancel; the rest must be said to the runner as a failure.
                    String said = String.valueOf(e.getMessage());
                    boolean closed = e instanceof GetCredentialCancellationException && said.toLowerCase().contains("cancelled by") && !said.toLowerCase().contains("reauth");
                    if (closed) call.reject("cancelled", "cancelled");
                    else call.reject("Google did not finish the sign-in", "failed", e);
                }
            }
        );
    }
}
