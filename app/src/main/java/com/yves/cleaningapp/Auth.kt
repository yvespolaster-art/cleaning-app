package com.yves.cleaningapp

import android.app.Activity
import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CreatePasswordRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetPasswordOption
import androidx.credentials.PasswordCredential
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseAuthWeakPasswordException
import com.google.firebase.auth.UserProfileChangeRequest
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
            throw ApiFout(Taal.s(R.string.fout_google_geannuleerd))
        } catch (e: NoCredentialException) {
            throw ApiFout(Taal.s(R.string.fout_geen_google_account))
        }
        val cred = resultaat.credential
        if (cred !is CustomCredential || cred.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            throw ApiFout(Taal.s(R.string.fout_onverwacht_login))
        }
        val google = GoogleIdTokenCredential.createFrom(cred.data)
        val firebaseCred = GoogleAuthProvider.getCredential(google.idToken, null)
        FirebaseAuth.getInstance().signInWithCredential(firebaseCred).await()
    }

    /** Vertaalt Firebase-fouten naar duidelijke zinnen in de taal van de app. */
    private suspend fun <T> metFouten(blok: suspend () -> T): T = try {
        blok()
    } catch (e: FirebaseAuthWeakPasswordException) {
        throw ApiFout(Taal.s(R.string.fout_ww_zwak))
    } catch (e: FirebaseAuthUserCollisionException) {
        throw ApiFout(Taal.s(R.string.fout_account_bestaat))
    } catch (e: FirebaseAuthInvalidUserException) {
        throw ApiFout(Taal.s(R.string.fout_geen_account))
    } catch (e: FirebaseAuthInvalidCredentialsException) {
        throw ApiFout(Taal.s(R.string.fout_login_klopt_niet))
    } catch (e: FirebaseNetworkException) {
        throw ApiFout(Taal.s(R.string.fout_geen_internet))
    }

    /** Nieuw account met e-mail en wachtwoord; stuurt een bevestigingsmail. */
    suspend fun registreer(email: String, wachtwoord: String, voornaam: String, naam: String) = metFouten {
        val res = FirebaseAuth.getInstance().createUserWithEmailAndPassword(email.trim(), wachtwoord).await()
        val gebruiker = res.user ?: throw ApiFout(Taal.s(R.string.fout_registreren))
        gebruiker.updateProfile(
            UserProfileChangeRequest.Builder().setDisplayName("${voornaam.trim()} ${naam.trim()}".trim()).build(),
        ).await()
        gebruiker.sendEmailVerification().await()
    }

    suspend fun loginMetWachtwoord(email: String, wachtwoord: String) = metFouten {
        FirebaseAuth.getInstance().signInWithEmailAndPassword(email.trim(), wachtwoord).await()
        Unit
    }

    /** Is het e-mailadres bevestigd? (vraagt de laatste stand op bij Firebase) */
    suspend fun isBevestigd(): Boolean {
        val g = FirebaseAuth.getInstance().currentUser ?: return false
        g.reload().await()
        return FirebaseAuth.getInstance().currentUser?.isEmailVerified == true
    }

    suspend fun stuurBevestigingOpnieuw() {
        FirebaseAuth.getInstance().currentUser?.sendEmailVerification()?.await()
    }

    suspend fun wachtwoordVergeten(email: String) = metFouten {
        FirebaseAuth.getInstance().sendPasswordResetEmail(email.trim()).await()
        Unit
    }

    /** Bewaart e-mail en wachtwoord veilig in de wachtwoordmanager van de gsm. */
    suspend fun onthoud(activity: Activity, email: String, wachtwoord: String) {
        try {
            CredentialManager.create(activity).createCredential(activity, CreatePasswordRequest(email.trim(), wachtwoord))
        } catch (_: Exception) {
            // gebruiker weigerde opslaan of geen wachtwoordmanager: geen probleem
        }
    }

    /** Haalt een opgeslagen login op (de gsm vraagt om bevestiging). */
    suspend fun opgeslagenLogin(activity: Activity): Pair<String, String>? = try {
        val res = CredentialManager.create(activity).getCredential(
            activity, GetCredentialRequest.Builder().addCredentialOption(GetPasswordOption()).build(),
        )
        (res.credential as? PasswordCredential)?.let { it.id to it.password }
    } catch (_: Exception) {
        null
    }

    /** Een geldig (vers) inlogbewijs voor de Google Sheet. */
    suspend fun idToken(): String {
        val gebruiker = FirebaseAuth.getInstance().currentUser
            ?: throw ApiFout(Taal.s(R.string.fout_niet_ingelogd), "NIET_INGELOGD")
        return gebruiker.getIdToken(false).await().token
            ?: throw ApiFout(Taal.s(R.string.fout_niet_ingelogd), "NIET_INGELOGD")
    }

    suspend fun uitloggen(context: Context) {
        FirebaseAuth.getInstance().signOut()
        try {
            CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
        } catch (_: Exception) {
        }
    }
}
