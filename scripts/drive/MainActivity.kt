// Disposable tester only. Match this package to the scratch app.
package example.driveprobe

import android.net.Uri
import android.os.Bundle
import android.widget.*
import androidx.activity.ComponentActivity
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult
import com.google.android.gms.auth.api.identity.*
import com.google.android.gms.common.api.Scope
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    private val auth by lazy { Identity.getAuthorizationClient(this) }
    private val scope = Scope("https://www.googleapis.com/auth/drive.appdata")
    private val output by lazy { TextView(this).apply { setTextIsSelectable(true) } }
    private val panel by lazy { LinearLayout(this).apply { orientation = LinearLayout.VERTICAL } }
    private var action: ((String) -> String)? = null
    private val resolution = registerForActivityResult(StartIntentSenderForResult()) {
        runCatching {
            if (it.resultCode != RESULT_OK) return@registerForActivityResult finishStep("Authorization canceled")
            authorized(auth.getAuthorizationResultFromIntent(it.data))
        }.onFailure { finishStep() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(ScrollView(this).apply { addView(panel) })
        fun input(label: String) = EditText(this).apply {
            hint = label
            isSingleLine = true
            panel.addView(this)
        }
        val nonce = input("Run nonce")
        val web = input("Web file ID")
        val android = input("Android file ID for cleanup")
        for (op in listOf("Read web", "Create Android", "Read Android", "Delete verified Android file")) {
            panel.addView(Button(this).apply {
                text = op
                setOnClickListener {
                    val run = nonce.text.toString()
                    val id = (if (op == "Read web") web else android).text.toString()
                    authorize { token -> Probe().exchange(token, run, op, id) }
                }
            })
        }
        panel.addView(output)
    }

    private fun finishStep(message: String = "Authorization failed") {
        action = null
        output.text = message
        for (i in 0 until panel.childCount) panel.getChildAt(i).isEnabled = true
    }

    private fun authorize(step: (String) -> String) {
        action = step
        for (i in 0 until panel.childCount) panel.getChildAt(i).isEnabled = false
        val request = AuthorizationRequest.builder()
            .setRequestedScopes(listOf(scope))
            .setOptOutIncludingGrantedScopes(true)
            .build()
        auth.authorize(request).addOnSuccessListener(this) { result ->
            runCatching {
                if (result.hasResolution()) {
                    val sender = requireNotNull(result.pendingIntent).intentSender
                    resolution.launch(IntentSenderRequest.Builder(sender).build())
                } else authorized(result)
            }.onFailure { finishStep() }
        }.addOnFailureListener(this) { finishStep() }
    }

    private fun authorized(result: AuthorizationResult) {
        if (result.grantedScopes != listOf(scope.scopeUri)) return finishStep("Authorization scope mismatch")
        val token = requireNotNull(result.accessToken)
        val step = requireNotNull(action)
        Thread {
            val message = step(token)
            runOnUiThread { finishStep(message) }
        }.start()
    }
}

private class Probe {
    private var stage = "Input validation"
    private var status: Int? = null

    fun exchange(token: String, run: String, op: String, id: String): String =
        runCatching { perform(token, run, op, id) }.getOrElse {
            "$stage failed" + (status?.let { " (HTTP $it)" } ?: "")
        }

    private fun perform(token: String, run: String, op: String, id: String): String {
        require(run.matches(Regex("[0-9a-f]{32}")))
        val writer = if (op == "Read web") "web" else "android"
        val name = "oh-probe-$run-$writer.txt"
        val body = "openhikes-probe-v1:$writer:$run"
        val files = "/drive/v3/files"
        val query = Uri.encode("name = '$name' and trashed = false")
        val fields = "nextPageToken,incompleteSearch,files(id,name)"
        stage = "List"
        val page = JSONObject(call(token, "$files?spaces=appDataFolder&q=$query&fields=$fields").decodeToString())
        check(!page.has("nextPageToken") && !page.optBoolean("incompleteSearch"))
        val items = page.getJSONArray("files")
        val valid = Regex("[a-zA-Z0-9_-]{1,256}")
        if (op == "Create Android") {
            check(items.length() == 0)
            val metadata = """{"name":"$name","parents":["appDataFolder"]}"""
            val data = listOf("--ohprobe", "Content-Type: application/json; charset=UTF-8", "", metadata,
                "--ohprobe", "Content-Type: text/plain", "", body, "--ohprobe--", "").joinToString("\r\n")
            stage = "Upload"
            val response = call(token, "/upload$files?uploadType=multipart&fields=id", "POST", data)
            val created = JSONObject(response.decodeToString()).getString("id")
            stage = "Upload ID validation"
            check(created.matches(valid))
            return "Android file ID: $created"
        }
        check(items.length() == 1)
        val item = items.getJSONObject(0)
        val found = item.getString("id")
        check(found.matches(valid) && item.getString("name") == name)
        stage = "ID comparison"
        check(op == "Read Android" || found == id)
        stage = "Download"
        val bytes = call(token, "$files/$found?alt=media")
        stage = "Content comparison"
        check(bytes.contentEquals(body.encodeToByteArray()))
        if (op == "Read Android") return "Android file ID: $found"
        stage = "Removal"
        if (op == "Delete verified Android file") call(token, "$files/$id", "DELETE")
        return "Succeeded ($op)"
    }

    private fun call(token: String, path: String, method: String = "GET", data: String? = null): ByteArray {
        status = null
        val connection = URL("https://www.googleapis.com$path").openConnection() as HttpsURLConnection
        try {
            with(connection) {
                useCaches = false
                instanceFollowRedirects = false
                connectTimeout = 15000
                readTimeout = 15000
                requestMethod = method
                setRequestProperty("Authorization", "Bearer $token")
                if (data != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "multipart/related; boundary=ohprobe")
                    outputStream.use { it.write(data.encodeToByteArray()) }
                }
                status = responseCode
                check(status == if (method == "DELETE") 204 else 200)
                return if (method == "DELETE") byteArrayOf() else inputStream.use { it.readBytes() }
            }
        } finally {
            connection.disconnect()
        }
    }
}
