package app.cardcomp.overlay

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast

class ConsentActivity : Activity() {
    companion object {
        const val EXTRA_READ = "read"
        @Volatile var pendingSince = 0L
        @Volatile private var nudged = false
        @Volatile private var taskOf = -1
        @Volatile private var inFront = false

        fun captureIntent(ctx: Context): Intent {
            return ctx.getSystemService(MediaProjectionManager::class.java).createScreenCaptureIntent()
        }

        fun nudge(ctx: Context) {
            val since = pendingSince
            if (since == 0L || nudged || inFront) return
            val age = System.currentTimeMillis() - since
            if (age < 1200) return
            if (age > 120_000) { pendingSince = 0; return }
            nudged = true
            LaunchLog.add(ctx, "Whatnot in front, no answer yet after ${age / 1000.0}s: bringing the start screen back")
            try {
                val t = taskOf
                if (t >= 0) ctx.getSystemService(ActivityManager::class.java).moveTaskToFront(t, 0)
                else ctx.startActivity(Intent(ctx, ConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
            } catch (e: Exception) { LaunchLog.add(ctx, "bring back failed: ${e.message}") }
        }
    }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        taskOf = taskId
        if (b != null) return
        val from = if (intent.getBooleanExtra(EXTRA_READ, false)) "START on the panel" else if (intent.action == Intent.ACTION_MAIN) "home icon" else "Start overlay"
        if (!Settings.canDrawOverlays(this)) {
            LaunchLog.add(this, "$from: display over other apps is off, opening setup")
            Toast.makeText(this, "allow display over other apps first (Setup 1)", Toast.LENGTH_LONG).show()
            startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); finish(); return
        }
        if (OverlayService.running && OverlayService.instance?.hasCapture() == true && !intent.getBooleanExtra(EXTRA_READ, false)) {
            LaunchLog.add(this, "$from: overlay already running with a capture, showing the panel")
            startService(Intent(this, OverlayService::class.java).setAction(OverlayService.ACTION_SHOW))
            finish(); @Suppress("DEPRECATION") overridePendingTransition(0, 0); return
        }
        LaunchLog.add(this, "$from: asking for screen capture (overlay ${if (OverlayService.running) "running, no capture" else "stopped"})")
        pendingSince = System.currentTimeMillis(); nudged = false
        @Suppress("DEPRECATION")
        try { startActivityForResult(captureIntent(this), 8) } catch (e: Exception) {
            pendingSince = 0
            LaunchLog.add(this, "could not open the capture dialog: ${e.message}")
            Toast.makeText(this, "could not ask for screen capture: ${e.message}", Toast.LENGTH_LONG).show(); finish()
        }
    }

    override fun onResume() { super.onResume(); inFront = true }
    override fun onPause() { inFront = false; super.onPause() }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != 8) return
        val waited = if (pendingSince > 0) (System.currentTimeMillis() - pendingSince) / 1000.0 else 0.0
        pendingSince = 0
        if (resultCode == RESULT_OK && data != null) {
            LaunchLog.add(this, "capture allowed after ${waited}s${if (nudged) " (after bringing the screen back)" else ""}: starting the overlay")
            startForegroundService(Intent(this, OverlayService::class.java).setAction(OverlayService.ACTION_START)
                .putExtra(OverlayService.EXTRA_CODE, resultCode).putExtra(OverlayService.EXTRA_DATA, data)
                .putExtra(EXTRA_READ, intent.getBooleanExtra(EXTRA_READ, false)))
        } else {
            LaunchLog.add(this, "capture not allowed (dialog closed or cancelled after ${waited}s)")
            Toast.makeText(this, "screen capture not allowed: the read button cannot work", Toast.LENGTH_SHORT).show()
        }
        finish()
        @Suppress("DEPRECATION") overridePendingTransition(0, 0)
    }

    override fun onDestroy() { if (taskOf == taskId) taskOf = -1; super.onDestroy() }
}
