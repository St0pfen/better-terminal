package de.st0pfen.betterterminal

import android.graphics.Color
import android.os.Bundle

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // No enableEdgeToEdge(): with adjustResize in the manifest the system resizes
    // the WebView when the soft keyboard opens, so the terminal key bar stays above it.
    super.onCreate(savedInstanceState)
    window.statusBarColor = Color.parseColor("#161b22")
    window.navigationBarColor = Color.parseColor("#161b22")
  }
}
