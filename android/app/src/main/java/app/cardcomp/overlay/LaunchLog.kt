package app.cardcomp.overlay

import android.content.Context
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object LaunchLog {
    private const val KEEP = 80
    private val fmt = SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US)

    @Synchronized fun add(ctx: Context, step: String) {
        try {
            val f = File(ctx.filesDir, "launch.log")
            val old = if (f.exists()) f.readLines() else emptyList()
            f.writeText((old + (fmt.format(Date()) + "  " + step)).takeLast(KEEP).joinToString("\n") + "\n")
        } catch (_: Exception) {}
    }

    @Synchronized fun text(ctx: Context): String =
        try { File(ctx.filesDir, "launch.log").takeIf { it.exists() }?.readText() ?: "" } catch (_: Exception) { "" }
}
