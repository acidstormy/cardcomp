package app.cardcomp.overlay

import android.content.Context
import android.content.SharedPreferences

class Prefs(ctx: Context) {
    private val p: SharedPreferences = ctx.getSharedPreferences("cardcomp", Context.MODE_PRIVATE)

    var anthropicKey: String
        get() = p.getString("anthropicKey", "") ?: ""
        set(v) = p.edit().putString("anthropicKey", v).apply()

    var ghToken: String
        get() = p.getString("ghToken", "") ?: ""
        set(v) = p.edit().putString("ghToken", v).apply()

    var model: String
        get() = p.getString("model", "sonnet") ?: "sonnet"
        set(v) = p.edit().putString("model", v).apply()

    var mode: String
        get() = p.getString("mode", "manual") ?: "manual"
        set(v) = p.edit().putString("mode", v).apply()

    var panelX: Int
        get() = p.getInt("panelX", -1)
        set(v) = p.edit().putInt("panelX", v).apply()

    var panelY: Int
        get() = p.getInt("panelY", -1)
        set(v) = p.edit().putInt("panelY", v).apply()

    var panelW: Int
        get() = p.getInt("panelW", -1)
        set(v) = p.edit().putInt("panelW", v).apply()

    var panelW2: Int
        get() = p.getInt("panelW2", -1)
        set(v) = p.edit().putInt("panelW2", v).apply()

    var panelH: Int
        get() = p.getInt("panelH", -1)
        set(v) = p.edit().putInt("panelH", v).apply()

    var fillBid: Boolean
        get() = p.getBoolean("fillBid", true)
        set(v) = p.edit().putBoolean("fillBid", v).apply()

    var bubbleX: Int
        get() = p.getInt("bubbleX", -1)
        set(v) = p.edit().putInt("bubbleX", v).apply()

    var bubbleY: Int
        get() = p.getInt("bubbleY", -1)
        set(v) = p.edit().putInt("bubbleY", v).apply()

    var lay: Int
        get() = p.getInt("lay", 0)
        set(v) = p.edit().putInt("lay", v).apply()

    var lay0: String
        get() = p.getString("lay0", "") ?: ""
        set(v) = p.edit().putString("lay0", v).apply()

    var lay1: String
        get() = p.getString("lay1", "") ?: ""
        set(v) = p.edit().putString("lay1", v).apply()
}
