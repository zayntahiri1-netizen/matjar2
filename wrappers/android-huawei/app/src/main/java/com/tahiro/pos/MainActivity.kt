package com.tahiro.pos

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature

/**
 * Tahiro POS — offline-first WebView shell.
 *
 * Deliberately contains **no Google Play Services** dependency, so it runs on
 * Huawei devices from 2019 (EMUI 9/10/11, HarmonyOS 2/3/4) as well as any Android 7+.
 * The Next.js PWA inside keeps its own encrypted local snapshot + outbox, so the shop
 * keeps selling with no signal; this shell only adds native capabilities:
 * thermal/system printing, sharing, hardware barcode scanners, camera permission,
 * file pickers (CSV import / backup restore) and downloads (CSV export / backup).
 */
class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private val appUrl get() = BuildConfig.TAHIRO_URL
    /** links on any other host (WhatsApp, the public storefront, maps…) open outside the app */
    private val appHost: String by lazy { Uri.parse(appUrl).host ?: "" }

    /** Android 16 no longer sends KEYCODE_BACK to apps that target it: back goes through this callback. */
    private val backInsideWeb = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            if (web.canGoBack()) web.goBack()
            else { isEnabled = false; onBackPressedDispatcher.onBackPressed() }
        }
    }

    private val pickFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val data = r.data
        val uri = if (r.resultCode == Activity.RESULT_OK && data != null) {
            if (data.clipData != null) Array(data.clipData!!.itemCount) { data.clipData!!.getItemAt(it).uri }
            else data.data?.let { arrayOf(it) }
        } else null
        filePathCallback?.onReceiveValue(uri ?: arrayOf())
        filePathCallback = null
    }

    /** the page's camera request (barcode scanner, invoice photo) waiting for Android's own camera permission */
    private var pendingCamera: PermissionRequest? = null
    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val request = pendingCamera
        pendingCamera = null
        if (request != null) { if (granted) request.grant(request.resources) else request.deny() }
        if (!granted) toast("Camera permission denied")
    }

    /** The WebView may only use the camera once Android itself has granted it to the app (asked at runtime). */
    private fun answerPermission(request: PermissionRequest) {
        if (request.origin?.host != appHost) { request.deny(); return }
        val wantsCamera = request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
        val hasCamera = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        if (wantsCamera && !hasCamera) {
            pendingCamera?.deny()
            pendingCamera = request
            askCamera.launch(Manifest.permission.CAMERA)
        } else request.grant(request.resources)
    }

    /** activity-level toast (the one in Bridge is only visible inside Bridge) */
    private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setTheme(R.style.Theme_Tahiro)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)

        // targetSdk 36 always draws edge-to-edge: keep the page clear of the status bar, notch and keyboard
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = FrameLayout(this).apply { setBackgroundColor(Color.parseColor("#060f1d")) }
        web = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#060f1d"))
            layoutParams = FrameLayout.LayoutParams(-1, -1)
        }
        root.addView(web)
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, backInsideWeb)

        val s: WebSettings = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true            // localStorage = the offline snapshot + outbox
        s.databaseEnabled = true
        s.allowFileAccess = true
        s.allowContentAccess = true
        s.javaScriptCanOpenWindowsAutomatically = true
        s.setSupportZoom(false)
        s.builtInZoomControls = false
        s.displayZoomControls = false
        s.useWideViewPort = true
        s.loadWithOverviewMode = true
        s.cacheMode = WebSettings.LOAD_DEFAULT
        s.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        s.userAgentString = s.userAgentString + " TahiroApp/1.0 (android)"
        s.mediaPlaybackRequiresUserGesture = false
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(s, true)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
            @Suppress("DEPRECATION") WebSettingsCompat.setForceDark(s, WebSettingsCompat.FORCE_DARK_AUTO)
        }

        // Service workers must be on for the PWA offline cache
        // (ServiceWorkerClientCompat is abstract and the cache settings class is ServiceWorkerWebSettingsCompat —
        //  the previous calls did not compile)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE)) {
            ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(object : ServiceWorkerClientCompat() {
                override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = null
            })
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_CACHE_MODE)) {
            ServiceWorkerControllerCompat.getInstance().serviceWorkerWebSettings.cacheMode = WebSettings.LOAD_DEFAULT
        }

        CookieManager.getInstance().apply { setAcceptCookie(true); setAcceptThirdPartyCookies(web, true) }
        web.addJavascriptInterface(Bridge(), "TahiroAndroid")

        web.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) = runOnUiThread { answerPermission(request) }
            override fun onShowFileChooser(v: WebView?, cb: ValueCallback<Array<Uri>>?, params: FileChooserParams?): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = cb
                val intent = params?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply { type = "*/*" }
                pickFile.launch(Intent.createChooser(intent, "Tahiro"))
                return true
            }
        }

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                return if (u.scheme in listOf("tel", "sms", "mailto", "whatsapp", "intent")) {
                    startActivity(Intent(Intent.ACTION_VIEW, u)); true
                } else if (u.scheme == "https" && u.host != appHost) {
                    startActivity(Intent(Intent.ACTION_VIEW, u)); true
                } else false
            }
        }

        keepScreenOn(true)
        web.loadUrl(appUrl)
        registerScannerIntents()
    }

    /** Forward hardware scanner broadcasts into the web app as `tahiro:barcode` events. */
    private var scannerReceiver: BroadcastReceiver? = null
    private fun registerScannerIntents() {
        val extras = listOf("scannerdata", "barcode_string", "SCAN_BARCODE1", "data_string", "EXTRA_SCAN_DATA", "scan_result")
        val filter = IntentFilter().apply {
            addAction("com.android.server.scannerservice.broadcast")
            addAction("android.intent.ACTION_DECODE_DATA")
            addAction("com.honeywell.decode.intent.action.DECODE")
            addAction("nlscan.action.SCANNER_RESULT")
            addAction("com.seuic.scanner.intent.ACTION_DECODE")
        }
        scannerReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                val code = intent?.let { i ->
                    extras.firstNotNullOfOrNull { i.getStringExtra(it) }
                        ?: i.getByteArrayExtra("barcode")?.let { String(it).trim() }
                } ?: return
                dispatchBarcode(code)
            }
        }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(scannerReceiver, filter, Context.RECEIVER_EXPORTED)
        else registerReceiver(scannerReceiver, filter)
    }

    private fun dispatchBarcode(code: String) {
        val safe = code.replace("\\", "\\\\").replace("'", "\\'")
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('tahiro:barcode',{detail:{code:'$safe'}}));", null)
    }

    inner class Bridge {
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
        @JavascriptInterface fun platform(): String =
            if (Build.MANUFACTURER.lowercase().contains("huawei") || Build.BRAND.lowercase().contains("honor")) "huawei" else "android"
        @JavascriptInterface fun deviceId(): String = Build.SERIAL ?: "unknown"
        @JavascriptInterface fun isOnline(): Boolean = online()
        @JavascriptInterface fun toast(message: String) = runOnUiThread { Toast.makeText(this@MainActivity, message, Toast.LENGTH_SHORT).show() }

        @JavascriptInterface
        fun keepAwake(on: Boolean) = runOnUiThread { keepScreenOn(on) }

        /** System print dialog → works with USB/Bluetooth/network thermal printers (no GMS). */
        @JavascriptInterface
        fun print(html: String?) = runOnUiThread {
            val adapter = web.createPrintDocumentAdapter("Tahiro-${System.currentTimeMillis()}")
            val pm = getSystemService(Context.PRINT_SERVICE) as PrintManager
            val narrow = html?.contains("receipt-58") == true
            val width = if (narrow) "58mm" else "80mm"
            // MediaSize takes thousandths of an inch (Int): 58 mm = 2283, 80 mm = 3150, roll length 297 mm = 11693
            pm.print(
                "Tahiro receipt $width", adapter,
                PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize("TAHIRO_$width", "Receipt $width", if (narrow) 2283 else 3150, 11693))
                    .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME)
                    .setResolution(PrintAttributes.Resolution("thermal", "Thermal 203dpi", 203, 203))
                    .build()
            )
        }

        @JavascriptInterface
        fun share(text: String, title: String?) {
            val i = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, title ?: "Tahiro POS")
                putExtra(Intent.EXTRA_TEXT, text)
            }
            startActivity(Intent.createChooser(i, title ?: "Tahiro POS"))
        }

        /** Trigger a scan on devices with a built-in imager (sends the result back as an event). */
        @JavascriptInterface
        fun scan() {
            runOnUiThread {
                try {
                    startActivity(Intent("com.android.action.SCANNER_SERVICE"))
                } catch (_: Exception) {
                    toast("Press the physical scan button")
                }
            }
        }
    }

    private fun keepScreenOn(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun online(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val n = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(n) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    override fun onResume() {
        super.onResume()
        backInsideWeb.isEnabled = true // re-armed when the app comes back after leaving with "back"
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        // HID scanners end their stream with ENTER; forward it so the web app can react
        if (keyCode == KeyEvent.KEYCODE_ENTER) {
            web.evaluateJavascript(
                "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));", null
            )
        }
        return super.onKeyDown(keyCode, event)
    }

    // non-null since compileSdk 35 / androidx.activity 1.9 (a nullable override no longer compiles)
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.let { web.loadUrl(it.toString()) }
    }

    override fun onDestroy() {
        scannerReceiver?.let { runCatching { unregisterReceiver(it) } }
        web.destroy()
        super.onDestroy()
    }
}
