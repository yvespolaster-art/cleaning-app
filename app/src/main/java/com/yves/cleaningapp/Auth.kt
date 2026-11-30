package com.yves.cleaningapp

import android.app.Activity
import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.tasks.await

/** Inloggen met een Google-account via Firebase Authentication. */
object Auth {

    val ingelogd: Boolean get() = FirebaseAuth.getInstance().currentUser != null
    val email: String get() = FirebaseAuth.getInstance().currentUser?.email ?: ""
    val naam: String get() = FirebaseAuth.getInstance().currentUser?.displayName ?: ""

    /** Toont de Google-accountkiezer en logt in bij Firebase. */
    suspend fun loginMetGoogle(activity: Activity) {
        val optie = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(activity.getString(R.string.default_web_client_id))
            .setAutoSelectEnabled(false)
            .build()
        val verzoek = GetCredentialRequest.Builder().addCredentialOption(optie).build()
        val resultaat = try {
            CredentialManager.create(activity).getCredential(activity, verzoek)
        } catch (e: GetCredentialCancellationException) {
            throw ApiFout("Inloggen geannuleerd")
        } catch (e: NoCredentialException) {
            throw ApiFout("Geen Google-account gevonden op deze gsm. Voeg er een toe via Instellingen → Accounts.")
        }
        val cred = resultaat.credential
        if (cred !is CustomCredential || cred.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            throw ApiFout("Onverwacht type login")
        }
        val google = GoogleIdTokenCredential.createFrom(cred.data)
        val firebaseCred = GoogleAuthProvider.getCredential(google.idToken, null)
        FirebaseAuth.getInstance().signInWithCredential(firebaseCred).await()
    }

    /** Een geldig (vers) inlogbewijs voor de Google Sheet. */
    suspend fun idToken(): String {
        val gebruiker = FirebaseAuth.getInstance().currentUser
            ?: throw ApiFout("Je bent niet ingelogd.", "NIET_INGELOGD")
        return gebruiker.getIdToken(false).await().token
            ?: throw ApiFout("Je bent niet ingelogd.", "NIET_INGELOGD")
    }

    suspend fun uitloggen(context: Context) {
        FirebaseAuth.getInstance().signOut()
        try {
            CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
        } catch (_: Exception) {
        }
    }
}
