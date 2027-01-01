package com.yves.cleaningapp

import android.content.ContentProvider
import android.content.ContentValues
import android.net.Uri
import com.google.firebase.auth.FirebaseAuth

/** Zet de app op de testomgeving van de laptop (pakketten-werk/test-omgeving) in plaats van op Google. */
class ProefProvider : ContentProvider() {
    override fun onCreate(): Boolean {
        val c = context!!
        val auth = FirebaseAuth.getInstance()
        auth.useEmulator("127.0.0.1", 9199)
        val prefs = Prefs(c)
        prefs.url = "http://127.0.0.1:5055/script"
        prefs.toegang = "Actief"
        prefs.meldingenAan = false
        if (auth.currentUser == null) auth.signInWithEmailAndPassword(BuildConfig.PROEF_WIE + "@voorbeeld.test", BuildConfig.PROEF_WW)
        return true
    }
    override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?) = null
    override fun getType(u: Uri): String? = null
    override fun insert(u: Uri, v: ContentValues?): Uri? = null
    override fun delete(u: Uri, s: String?, a: Array<String>?) = 0
    override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
}
