# The web app calls these methods through window.TahiroAndroid — keep them and their names.
-keepclassmembers class com.tahiro.pos.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
