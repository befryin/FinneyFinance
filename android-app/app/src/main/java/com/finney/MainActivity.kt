package com.finney

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.JavascriptInterface
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.google.android.material.button.MaterialButton
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import android.widget.TextView
import com.google.android.material.floatingactionbutton.FloatingActionButton

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var swipeRefreshLayout: SwipeRefreshLayout
    private lateinit var pageProgressBar: ProgressBar
    private lateinit var errorLayout: LinearLayout
    private lateinit var retryButton: MaterialButton
    private lateinit var settingsButton: MaterialButton
    private lateinit var lockOverlay: LinearLayout
    private lateinit var unlockButton: MaterialButton
    private lateinit var fabSettings: FloatingActionButton
    private lateinit var errorDetails: TextView

    private var serverUrl: String = ""
    private var useBiometric: Boolean = false
    private var isAuthenticatedOfSession: Boolean = false
    private var isPromptShowing: Boolean = false
    private var webViewScrollY: Int = 0

    class WebAppInterface(private val activity: MainActivity) {
        @JavascriptInterface
        fun onScroll(scrollY: Int) {
            activity.runOnUiThread {
                val delta = scrollY - activity.webViewScrollY
                activity.webViewScrollY = scrollY
                // Only toggle FAB if we're not showing lock screen or error layout
                if (activity.lockOverlay.visibility != View.VISIBLE && 
                    activity.errorLayout.visibility != View.VISIBLE) {
                    if (delta > 10) {
                        activity.fabSettings.hide()
                    } else if (delta < -10 || scrollY == 0) {
                        activity.fabSettings.show()
                    }
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Load saved server URL
        val sharedPref = getSharedPreferences("finney_prefs", Context.MODE_PRIVATE)
        val savedUrl = sharedPref.getString("server_url", null)
        if (savedUrl == null) {
            startActivity(Intent(this, SetupActivity::class.java))
            finish()
            return
        }
        serverUrl = savedUrl

        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        swipeRefreshLayout = findViewById(R.id.swipeRefreshLayout)
        pageProgressBar = findViewById(R.id.pageProgressBar)
        errorLayout = findViewById(R.id.errorLayout)
        retryButton = findViewById(R.id.retryButton)
        settingsButton = findViewById(R.id.settingsButton)
        lockOverlay = findViewById(R.id.lockOverlay)
        unlockButton = findViewById(R.id.unlockButton)
        fabSettings = findViewById(R.id.fabSettings)
        errorDetails = findViewById(R.id.errorDetails)

        // Check if biometric authentication is available and enabled
        val biometricManager = BiometricManager.from(this)
        val canAuth = biometricManager.canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        )
        val isBiometricAvailable = canAuth == BiometricManager.BIOMETRIC_SUCCESS || canAuth == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED
        
        useBiometric = sharedPref.getBoolean("use_biometric", true) && isBiometricAvailable

        unlockButton.setOnClickListener {
            showBiometricPrompt()
        }

        // Configure settings FAB click
        fabSettings.setOnClickListener {
            val intent = Intent(this, SetupActivity::class.java)
            intent.putExtra("edit_mode", true)
            startActivity(intent)
        }

        // Configure WebView and persist HttpOnly session cookies reliably across restarts
        CookieManager.getInstance().setAcceptCookie(true)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.databaseEnabled = true
        webView.settings.useWideViewPort = true
        webView.settings.loadWithOverviewMode = true
        webView.addJavascriptInterface(WebAppInterface(this), "AndroidInterface")
        
        webView.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                pageProgressBar.visibility = View.VISIBLE
                errorLayout.visibility = View.GONE
                webView.visibility = View.VISIBLE
                webViewScrollY = 0
                // Show settings FAB when starting to load normally
                if (!useBiometric || isAuthenticatedOfSession) {
                    fabSettings.visibility = View.VISIBLE
                }
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageProgressBar.visibility = View.GONE
                swipeRefreshLayout.isRefreshing = false
                
                // Inject scroll listener using capture phase to catch scroll events on any element (including nested divs)
                view?.evaluateJavascript(
                    """
                    (function() {
                        window.addEventListener('scroll', function(e) {
                            var target = e.target;
                            if (target && target.scrollTop !== undefined) {
                                if (window.AndroidInterface && window.AndroidInterface.onScroll) {
                                    window.AndroidInterface.onScroll(target.scrollTop);
                                }
                            }
                        }, true);
                    })();
                    """.trimIndent(),
                    null
                )
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                // Show error layout only for main frame requests
                if (request?.isForMainFrame == true) {
                    showErrorView(error?.description?.toString())
                }
            }

            @Deprecated("Deprecated in Java")
            override fun onReceivedError(
                view: WebView?,
                errorCode: Int,
                description: String?,
                failingUrl: String?
            ) {
                super.onReceivedError(view, errorCode, description, failingUrl)
                showErrorView(description ?: "Error Code: $errorCode")
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                if (newProgress < 100) {
                    pageProgressBar.visibility = View.VISIBLE
                } else {
                    pageProgressBar.visibility = View.GONE
                }
            }
        }

        // Configure SwipeRefreshLayout
        swipeRefreshLayout.setOnRefreshListener {
            webView.reload()
        }
        swipeRefreshLayout.setColorSchemeResources(R.color.accent, R.color.primary)
        swipeRefreshLayout.setOnChildScrollUpCallback { _, _ ->
            webViewScrollY > 0 || webView.canScrollVertically(-1)
        }

        // Configure Action Buttons
        retryButton.setOnClickListener {
            errorLayout.visibility = View.GONE
            webView.visibility = View.VISIBLE
            webView.loadUrl(serverUrl)
        }

        settingsButton.setOnClickListener {
            // Open settings in edit mode
            val intent = Intent(this, SetupActivity::class.java)
            intent.putExtra("edit_mode", true)
            startActivity(intent)
        }

        // Load the server URL
        webView.loadUrl(serverUrl)
    }

    private fun showErrorView(details: String? = null) {
        webView.visibility = View.GONE
        errorLayout.visibility = View.VISIBLE
        swipeRefreshLayout.isRefreshing = false
        pageProgressBar.visibility = View.GONE
        fabSettings.visibility = View.GONE // Hide settings FAB when error screen is shown
        if (!details.isNullOrEmpty()) {
            errorDetails.text = "Details: $details"
            errorDetails.visibility = View.VISIBLE
        } else {
            errorDetails.visibility = View.GONE
        }
    }

    override fun onStart() {
        super.onStart()
        if (useBiometric && !isAuthenticatedOfSession) {
            showLockOverlay()
            showBiometricPrompt()
        } else {
            fabSettings.visibility = View.VISIBLE
        }
    }

    override fun onResume() {
        super.onResume()
        val sharedPref = getSharedPreferences("finney_prefs", Context.MODE_PRIVATE)
        val savedUrl = sharedPref.getString("server_url", null)
        
        // Refresh biometric preferences in case they were updated in SetupActivity
        val biometricManager = BiometricManager.from(this)
        val canAuth = biometricManager.canAuthenticate(
            BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        )
        val isBiometricAvailable = canAuth == BiometricManager.BIOMETRIC_SUCCESS || canAuth == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED
        useBiometric = sharedPref.getBoolean("use_biometric", true) && isBiometricAvailable

        if (savedUrl != null && savedUrl != serverUrl) {
            serverUrl = savedUrl
            errorLayout.visibility = View.GONE
            webView.visibility = View.VISIBLE
            webView.loadUrl(serverUrl)
        }

        // Ensure FAB visibility state is correct on resume
        if (useBiometric && !isAuthenticatedOfSession) {
            fabSettings.visibility = View.GONE
        } else if (errorLayout.visibility == View.VISIBLE) {
            fabSettings.visibility = View.GONE
        } else {
            fabSettings.visibility = View.VISIBLE
        }
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onStop() {
        super.onStop()
        CookieManager.getInstance().flush()
        if (useBiometric) {
            isAuthenticatedOfSession = false
        }
    }

    private fun showLockOverlay() {
        lockOverlay.visibility = View.VISIBLE
        // Disable swipe refresh when locked
        swipeRefreshLayout.isEnabled = false
        fabSettings.visibility = View.GONE
    }

    private fun hideLockOverlay() {
        lockOverlay.visibility = View.GONE
        swipeRefreshLayout.isEnabled = true
        fabSettings.visibility = View.VISIBLE
    }

    private fun showBiometricPrompt() {
        if (isPromptShowing) return
        isPromptShowing = true

        val executor = ContextCompat.getMainExecutor(this)
        val biometricPrompt = BiometricPrompt(this, executor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    super.onAuthenticationError(errorCode, errString)
                    isPromptShowing = false
                    showLockOverlay()
                    if (errorCode != BiometricPrompt.ERROR_USER_CANCELED && 
                        errorCode != BiometricPrompt.ERROR_NEGATIVE_BUTTON) {
                        Toast.makeText(this@MainActivity, errString, Toast.LENGTH_SHORT).show()
                    }
                }

                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    super.onAuthenticationSucceeded(result)
                    isPromptShowing = false
                    isAuthenticatedOfSession = true
                    hideLockOverlay()
                }

                override fun onAuthenticationFailed() {
                    super.onAuthenticationFailed()
                }
            })

        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Unlock Finney")
            .setSubtitle("Authenticate to access your portfolio")
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
            .build()

        try {
            biometricPrompt.authenticate(promptInfo)
        } catch (e: Exception) {
            e.printStackTrace()
            isPromptShowing = false
            showLockOverlay() // Fail closed on unexpected biometric errors
            Toast.makeText(this@MainActivity, "Authentication unavailable. Tap Unlock to retry.", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onBackPressed() {
        if (useBiometric && !isAuthenticatedOfSession) {
            return
        }
        if (errorLayout.visibility != View.VISIBLE && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
