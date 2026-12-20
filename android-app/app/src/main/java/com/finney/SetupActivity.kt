package com.finney

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.ProgressBar
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import com.google.android.material.button.MaterialButton
import com.google.android.material.textfield.TextInputEditText
import kotlinx.coroutines.*
import java.net.HttpURLConnection
import java.net.URL
import androidx.biometric.BiometricManager

class SetupActivity : AppCompatActivity() {

    private lateinit var ipEditText: TextInputEditText
    private lateinit var portEditText: TextInputEditText
    private lateinit var sslSwitch: SwitchCompat
    private lateinit var connectButton: MaterialButton
    private lateinit var progressBar: ProgressBar
    private lateinit var biometricLayout: View
    private lateinit var biometricSwitch: SwitchCompat
    private lateinit var backButton: MaterialButton

    private val activityScope = CoroutineScope(Dispatchers.Main + Job())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val isEditMode = intent.getBooleanExtra("edit_mode", false)
        val sharedPref = getSharedPreferences("finney_prefs", Context.MODE_PRIVATE)

        // Check if server URL is already saved (only if not in edit mode)
        if (!isEditMode) {
            val savedUrl = sharedPref.getString("server_url", null)
            if (savedUrl != null) {
                startActivity(Intent(this, MainActivity::class.java))
                finish()
                return
            }
        }

        setContentView(R.layout.activity_setup)

        ipEditText = findViewById(R.id.ipEditText)
        portEditText = findViewById(R.id.portEditText)
        sslSwitch = findViewById(R.id.sslSwitch)
        connectButton = findViewById(R.id.connectButton)
        progressBar = findViewById(R.id.progressBar)
        biometricLayout = findViewById(R.id.biometricLayout)
        biometricSwitch = findViewById(R.id.biometricSwitch)
        backButton = findViewById(R.id.backButton)

        // Configure back button for edit mode
        if (isEditMode) {
            backButton.visibility = View.VISIBLE
            backButton.setOnClickListener {
                finish()
            }
        } else {
            backButton.visibility = View.GONE
        }

        // Check if biometric authentication is available
        val biometricManager = BiometricManager.from(this)
        val canAuth = biometricManager.canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        )
        val isBiometricAvailable = canAuth == BiometricManager.BIOMETRIC_SUCCESS || canAuth == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED

        if (!isBiometricAvailable) {
            biometricLayout.visibility = View.GONE
            biometricSwitch.isChecked = false
        } else {
            biometricLayout.visibility = View.VISIBLE
            biometricSwitch.isChecked = sharedPref.getBoolean("use_biometric", true)
        }

        // Pre-populate settings
        val savedHost = sharedPref.getString("server_host", null)
        val savedPort = sharedPref.getString("server_port", null)
        val savedUseSsl = sharedPref.getBoolean("server_use_ssl", false)

        var host = savedHost
        var port = savedPort
        var useSsl = savedUseSsl

        if (host == null) {
            val savedUrl = sharedPref.getString("server_url", null)
            if (savedUrl != null) {
                try {
                    val url = URL(savedUrl)
                    useSsl = url.protocol == "https"
                    host = url.host
                    port = if (url.port != -1) url.port.toString() else ""
                } catch (e: Exception) {
                    e.printStackTrace()
                }
            }
        }

        if (host != null) {
            ipEditText.setText(host)
            portEditText.setText(port ?: "")
            sslSwitch.isChecked = useSsl
        }

        connectButton.setOnClickListener {
            handleConnect()
        }
    }

    private fun handleConnect() {
        val host = ipEditText.text?.toString()?.trim() ?: ""
        val port = portEditText.text?.toString()?.trim() ?: ""
        val useSsl = sslSwitch.isChecked

        if (host.isEmpty()) {
            ipEditText.error = "Host address is required"
            return
        }

        // Clean host input
        val cleanHost = host.removePrefix("http://").removePrefix("https://").removeSuffix("/")

        // Enforce HTTPS for public internet hosts; permit HTTP only for private LAN / loopback servers
        if (!useSsl && !isPrivateLanOrLocalHost(cleanHost)) {
            showErrorDialog(
                "http://$cleanHost",
                "Cleartext HTTP is only permitted for private LAN or localhost addresses (e.g. 192.168.x.x, 10.x.x.x, 172.16-31.x.x, *.local). Please enable HTTPS (SSL) for public hosts."
            )
            return
        }

        val protocol = if (useSsl) "https" else "http"
        val formattedUrl = if (port.isNotEmpty()) {
            "$protocol://$cleanHost:$port"
        } else {
            "$protocol://$cleanHost"
        }

        setLoading(true)

        val isEditMode = intent.getBooleanExtra("edit_mode", false)
        // Test the connection in a coroutine
        activityScope.launch {
            val (isReachable, errorMessage) = withContext(Dispatchers.IO) {
                testUrlConnection(formattedUrl)
            }

            setLoading(false)

            if (isReachable) {
                // Save settings
                val sharedPref = getSharedPreferences("finney_prefs", Context.MODE_PRIVATE)
                sharedPref.edit()
                    .putString("server_url", formattedUrl)
                    .putString("server_host", cleanHost)
                    .putString("server_port", port)
                    .putBoolean("server_use_ssl", useSsl)
                    .putBoolean("use_biometric", biometricSwitch.isChecked)
                    .apply()

                Toast.makeText(this@SetupActivity, "Connected successfully!", Toast.LENGTH_SHORT).show()
                if (!isEditMode) {
                    startActivity(Intent(this@SetupActivity, MainActivity::class.java))
                }
                finish()
            } else {
                showErrorDialog(formattedUrl, errorMessage)
            }
        }
    }

    private fun isPrivateLanOrLocalHost(host: String): Boolean {
        val lower = host.trim().lowercase()
        if (lower == "localhost" || lower == "127.0.0.1" || lower == "10.0.2.2" ||
            lower.endsWith(".local") || lower.endsWith(".lan") || lower.endsWith(".home") || lower.endsWith(".internal")
        ) {
            return true
        }
        val parts = lower.split(".")
        if (parts.size == 4 && parts.all { it.toIntOrNull() in 0..255 }) {
            val a = parts[0].toInt()
            val b = parts[1].toInt()
            if (a == 10 || a == 127) return true
            if (a == 192 && b == 168) return true
            if (a == 172 && b in 16..31) return true
            if (a == 100 && b in 64..127) return true // Tailscale / CGNAT
        }
        return false
    }

    private fun testUrlConnection(urlString: String): Pair<Boolean, String> {
        var connection: HttpURLConnection? = null
        return try {
            val url = URL(urlString)
            connection = url.openConnection() as HttpURLConnection
            connection.connectTimeout = 3000
            connection.readTimeout = 3000
            connection.requestMethod = "GET"
            
            // Connect and check if response is valid (we accept any code back as a sign of life)
            val responseCode = connection.responseCode
            if (responseCode >= 100) {
                Pair(true, "Success")
            } else {
                Pair(false, "HTTP Response Code: $responseCode")
            }
        } catch (e: Exception) {
            e.printStackTrace()
            Pair(false, e.localizedMessage ?: e.message ?: "Unknown network exception")
        } finally {
            connection?.disconnect()
        }
    }

    private fun setLoading(loading: Boolean) {
        if (loading) {
            progressBar.visibility = View.VISIBLE
            connectButton.isEnabled = false
            ipEditText.isEnabled = false
            portEditText.isEnabled = false
            sslSwitch.isEnabled = false
        } else {
            progressBar.visibility = View.GONE
            connectButton.isEnabled = true
            ipEditText.isEnabled = true
            portEditText.isEnabled = true
            sslSwitch.isEnabled = true
        }
    }

    private fun showErrorDialog(testedUrl: String, errorDetails: String) {
        AlertDialog.Builder(this)
            .setTitle("Connection Failed")
            .setMessage("Could not connect to Finney server at:\n$testedUrl\n\nError details: $errorDetails\n\nPlease check that the server is running, the URL and port are correct, and your device is on the same network.")
            .setPositiveButton("OK", null)
            .show()
    }

    override fun onDestroy() {
        super.onDestroy()
        activityScope.cancel()
    }
}
