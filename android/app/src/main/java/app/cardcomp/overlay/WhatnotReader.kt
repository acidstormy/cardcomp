package app.cardcomp.overlay

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Intent
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class WhatnotReader : AccessibilityService() {
    companion object {
        @Volatile var instance: WhatnotReader? = null
        @Volatile var lastPackage: String = ""
        @Volatile var lastUpload: String = ""
        fun connected(): Boolean = instance != null
    }

    override fun onServiceConnected() {
        instance = this
        serviceInfo = (serviceInfo ?: AccessibilityServiceInfo()).apply {
            flags = flags or AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS or AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
        }
    }

    private val worker = android.os.HandlerThread("cardcomp-reader").apply { start() }
    private val bg = android.os.Handler(worker.looper)
    private var lastSig = ""
    private var lastDumpAt = 0L
    private val check = Runnable { autoDump() }
    private var lastPush = 0L
    private val push = Runnable { pushScreen() }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val p = event?.packageName?.toString() ?: return
        if (p.isEmpty() || p == packageName || p == "com.android.systemui") return
        lastPackage = p
        if (p == WHATNOT && ConsentActivity.pendingSince != 0L &&
            (try { rootInActiveWindow?.packageName?.toString() == WHATNOT } catch (_: Exception) { false })) ConsentActivity.nudge(this)
        bg.removeCallbacks(check); bg.postDelayed(check, 1500)
        if (!bg.hasCallbacks(push)) bg.postDelayed(push, maxOf(0L, 350L - (System.currentTimeMillis() - lastPush)))
    }

    private fun pushScreen() {
        lastPush = System.currentTimeMillis()
        val svc = OverlayService.instance ?: return
        val all = try { nodes() } catch (_: Exception) { return }
        if (all.none { it.pkg == WHATNOT && LIVE.containsMatchIn(it.text) }) { svc.controls(NO_CONTROLS); return }
        val arr = org.json.JSONArray()
        for (n in all) {
            if (n.pkg != WHATNOT) continue
            if (!n.node.isVisibleToUser) continue
            if (n.text.isEmpty() || n.r.width() <= 0 || n.r.height() <= 0) continue
            arr.put(org.json.JSONObject().put("t", n.text.take(160)).put("l", n.r.left).put("y", n.r.top).put("r", n.r.right).put("b", n.r.bottom)
                .put("c", if (n.node.isClickable) 1 else 0))
            if (arr.length() > 600) break
        }
        svc.pushScreen(arr.toString())
        try { svc.controls(controls(all)) } catch (_: Exception) {}
    }

    private val NO_CONTROLS = "{\"c\":[]}"
    private val PRESS = Regex("""^(Custom|Bid \$[0-9,]+.*|Max bid added.*|Submit (Max |Exact )?Bid)$""", RegexOption.IGNORE_CASE)
    private fun controls(all: List<N>): String {
        val wn = all.filter { it.pkg == WHATNOT && it.node.isVisibleToUser && it.r.width() > 0 && it.r.height() > 0 }
        val out = org.json.JSONArray()
        val seen = HashSet<String>()
        fun add(r: Rect, press: Int) {
            if (r.width() <= 0 || r.height() <= 0) return
            val k = "${r.left},${r.top},${r.right},${r.bottom}"
            if (!seen.add(k)) return
            out.put(org.json.JSONArray().put(r.left).put(r.top).put(r.right).put(r.bottom).put(press))
        }
        for (n in wn) {
            if (!PRESS.matches(n.text)) continue
            val c = clickable(n.node)
            val r = Rect(); (c ?: n.node).getBoundsInScreen(r)
            add(if (c != null && r.height() < n.r.height() * 4) r else n.r, 1)
        }
        val submit = wn.firstOrNull { SUBMIT.matches(it.text) }
        if (submit != null) {
            val box = wn.filter { it.node.isEditable && it.r.bottom <= submit.r.top + 4 && submit.r.top - it.r.bottom < 600 && !it.text.startsWith("Say something", true) }
                .maxByOrNull { it.r.bottom }
            if (box != null) add(box.r, 0)
        }
        val win = Rect()
        try {
            val w = windows.firstOrNull { try { it.root?.packageName?.toString() == WHATNOT } catch (_: Exception) { false } }
            w?.getBoundsInScreen(win)
        } catch (_: Exception) {}
        val o = org.json.JSONObject().put("c", out)
        if (win.width() > 0) o.put("w", org.json.JSONArray().put(win.left).put(win.top).put(win.right).put(win.bottom))
        return o.toString()
    }

    private val AUCTION = Regex("""^(Sold|Custom|Submit (Max |Exact )?Bid|Max Bid|Awaiting Next Item|Bid \$[0-9,]+.*|\$[0-9,]+|[0-9]{1,2}:[0-9]{2}|[0-9]+ Bids?|.* won!?|.* is winning!?|Won the auction!?|Set Max Bid.*|.*\b(coupons?|promo code|discount)\b.*)$""", RegexOption.IGNORE_CASE)
    private fun autoDump() {
        try {
            val texts = nodes().map { it.text }.filter { it.isNotEmpty() }
            if (texts.none { it.startsWith("Say something") }) return
            val sig = texts.filter { AUCTION.matches(it) }.map { if (Regex("^[0-9]{1,2}:[0-9]{2}$").matches(it)) "timer" else it }.distinct().sorted().joinToString("|")
            val now = System.currentTimeMillis()
            if (sig == lastSig || now - lastDumpAt < 8000) return
            lastSig = sig; lastDumpAt = now
            val txt = dump()
            upload(txt)
        } catch (_: Exception) {}
    }
    private fun collect(n: AccessibilityNodeInfo, out: MutableList<String>, depth: Int) {
        if (depth > 60 || out.size > 2000) return
        n.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }?.let { out.add(it.replace('\n', ' ')) }
        for (i in 0 until n.childCount) { val c = try { n.getChild(i) } catch (_: Exception) { null } ?: continue; collect(c, out, depth + 1) }
    }

    private val WHATNOT = "com.whatnot_mobile"
    private val SUBMIT = Regex("""^Submit (Max |Exact )?Bid$""", RegexOption.IGNORE_CASE)
    private val LIVE = Regex("""^(Custom|Submit (Max |Exact )?Bid|Awaiting Next Item|Sold|Bid \$[0-9,]+)$|^Say something|^Max bid added""", RegexOption.IGNORE_CASE)
    private class N(val node: AccessibilityNodeInfo, val text: String, val r: Rect, val pkg: String = "")
    private fun nodes(): List<N> {
        val out = ArrayList<N>()
        val wins = try { windows } catch (_: Exception) { null } ?: emptyList()
        val roots = wins.mapNotNull { try { it.root } catch (_: Exception) { null } }.filter { it.packageName?.toString() != packageName }
        fun walk(n: AccessibilityNodeInfo, d: Int, pkg: String) {
            if (d > 60 || out.size > 4000) return
            val r = Rect(); n.getBoundsInScreen(r)
            out.add(N(n, (n.text ?: n.contentDescription ?: "").toString().replace('\n', ' ').trim(), r, pkg))
            for (i in 0 until n.childCount) { val c = try { n.getChild(i) } catch (_: Exception) { null } ?: continue; walk(c, d + 1, pkg) }
        }
        for (r in (if (roots.isEmpty()) listOfNotNull(rootInActiveWindow) else roots)) walk(r, 0, r.packageName?.toString() ?: "")
        return out
    }
    private fun clickable(n: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        var c: AccessibilityNodeInfo? = n; var i = 0
        while (c != null && i < 6) { if (c.isClickable) return c; c = c.parent; i++ }
        return null
    }
    private val MONEY = Regex("""^\$\s?([0-9][0-9,]*)$""")
    private fun dollars(t: String): Int? = MONEY.find(t)?.groupValues?.get(1)?.replace(",", "")?.toIntOrNull()

    private val fillThread = android.os.HandlerThread("cardcomp-fill").apply { start() }
    private val fillBg = android.os.Handler(fillThread.looper)
    fun fillBid(amount: Int, done: (org.json.JSONObject) -> Unit) {
        fillBg.removeCallbacksAndMessages(null)
        fillBg.post {
            val res = try { fill(amount) } catch (e: Exception) { org.json.JSONObject().put("ok", false).put("why", "error: ${e.message}") }
            done(res)
            if (!res.optBoolean("ok") && res.optString("why") !in setOf("sold", "under")) try { upload("custom fill: ${res.optString("why")}\n" + dump()) } catch (_: Exception) {}
        }
    }
    private fun fill(amount: Int): org.json.JSONObject {
        fun no(why: String) = org.json.JSONObject().put("ok", false).put("why", why)
        fun wn() = nodes().filter { it.pkg == WHATNOT }
        var all = wn()
        if (all.none { LIVE.containsMatchIn(it.text) }) return no(if (all.isEmpty()) "Whatnot not on screen" else "Whatnot live screen not in front")
        if (all.any { it.text.equals("Awaiting Next Item", true) || it.text == "Sold" }) return no("sold")
        val next = all.mapNotNull { Regex("""^Bid \$([0-9,]+)""").find(it.text)?.groupValues?.get(1)?.replace(",", "")?.toIntOrNull() }.firstOrNull()
        if (next != null && amount < next) return no("under").put("min", next)
        if (all.none { SUBMIT.matches(it.text) }) {
            val customRx = Regex("^(custom|max bid added|edit max|increase max|your max)", RegexOption.IGNORE_CASE)
            fun findCustom() = all.firstOrNull { it.text.equals("Custom", true) } ?: all.firstOrNull { customRx.containsMatchIn(it.text) }
            var custom = findCustom()
            var w = 0
            while (custom == null && w < 10 && all.none { SUBMIT.matches(it.text) }) { Thread.sleep(100); all = wn(); custom = findCustom(); w++ }
        }
        if (all.none { SUBMIT.matches(it.text) }) {
            val custom = (all.firstOrNull { it.text.equals("Custom", true) } ?: all.firstOrNull { Regex("^(custom|max bid added|edit max|increase max|your max)", RegexOption.IGNORE_CASE).containsMatchIn(it.text) })
                ?: return no("no Custom button on screen")
            val target = clickable(custom.node) ?: return no("Custom is not tappable")
            if (!target.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return no("Whatnot refused the tap on Custom")
            var t = 0
            while (t < 20) { Thread.sleep(100); all = wn(); if (all.any { SUBMIT.matches(it.text) }) break; t++ }
            if (all.none { SUBMIT.matches(it.text) }) return no("Custom sheet did not open")
        }
        var submit = all.first { SUBMIT.matches(it.text) }
        var exact = submit.text.contains("Exact", true)
        var switched = false
        if (exact) {
            val zone = all.filter { it.r.top >= submit.r.top - (submit.r.height() * 12) && it.r.bottom <= submit.r.bottom }
            val toggle = zone.firstOrNull { (it.node.viewIdResourceName ?: "").contains("toggle", true) }?.let { clickable(it.node) }
                ?: zone.firstOrNull { it.text.equals("Max Bid", true) }?.let { clickable(it.node) }
            if (toggle != null && toggle.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                var t = 0
                while (t < 12) {
                    Thread.sleep(100); all = wn()
                    val s2 = all.firstOrNull { SUBMIT.matches(it.text) }
                    if (s2 != null) submit = s2
                    if (s2 != null && !s2.text.contains("Exact", true)) { exact = false; switched = true; break }
                    t++
                }
            }
            if (exact) return no("exact")
        }
        val sheet = all.filter { it.r.top >= submit.r.top - (submit.r.height() * 12) && it.r.bottom <= submit.r.bottom }
        val edit = sheet.filter { it.node.isEditable && !it.text.contains("say something", true) && it.r.bottom <= submit.r.top + 4 }.maxByOrNull { it.r.top }
        if (edit != null) {
            var box = edit.node
            fun setBox(v: String) = box.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,
                android.os.Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, v) })
            fun boxAmount(): Int? {
                if (!box.refresh()) {
                    val e = wn().filter { it.node.isEditable && !it.text.contains("say something", true) && it.r.bottom <= submit.r.top + 4 && it.r.top >= submit.r.top - submit.r.height() * 12 }.maxByOrNull { it.r.top } ?: return null
                    box = e.node
                }
                if (box.isShowingHintText) return null
                return (box.text ?: "").toString().replace(Regex("[^0-9]"), "").toIntOrNull()
            }
            fun paste(v: String): Boolean {
                return try {
                    (getSystemService(android.content.ClipboardManager::class.java))?.setPrimaryClip(android.content.ClipData.newPlainText("bid", v))
                    box.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
                    val len = (box.text ?: "").length
                    box.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, android.os.Bundle().apply {
                        putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0); putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, if (box.isShowingHintText) 0 else len) })
                    box.performAction(AccessibilityNodeInfo.ACTION_PASTE)
                } catch (_: Exception) { false }
            }
            var touched = false
            fun touch() { if (!touched) { touched = true; try { softKeyboardController.showMode = SHOW_MODE_HIDDEN } catch (_: Exception) {} } }
            fun letGo() { if (touched) { try { box.performAction(AccessibilityNodeInfo.ACTION_CLEAR_FOCUS) } catch (_: Exception) {}
                try { softKeyboardController.showMode = SHOW_MODE_AUTO } catch (_: Exception) {} } }
            var got: Int? = null
            for (attempt in 0 until 3) {
                if (attempt == 1) { touch(); box.performAction(AccessibilityNodeInfo.ACTION_FOCUS); box.performAction(AccessibilityNodeInfo.ACTION_CLICK); Thread.sleep(120) }
                if (attempt == 2) touch()
                if (attempt < 2) { setBox(""); Thread.sleep(80); setBox(amount.toString()) }
                else { setBox(""); Thread.sleep(80); paste(amount.toString()) }
                Thread.sleep(180)
                got = boxAmount()
                if (got == amount) {
                    letGo()
                    val fin = wn().firstOrNull { SUBMIT.matches(it.text) }
                    return org.json.JSONObject().put("ok", true).put("how", if (attempt < 2) "typed" else "pasted").put("exact", fin?.text?.contains("Exact", true) ?: exact).put("maxOn", switched)
                }
            }
            setBox(""); letGo()
            return no("the box would not hold $" + amount + (if (got != null) " (it showed $" + got + ")" else " (it stayed empty)") + ": cleared it, type the amount")
        }
        fun amountNode(list: List<N>) = list.filter { dollars(it.text) != null && it.r.bottom < submit.r.top }.maxByOrNull { it.r.height() }
        var am = amountNode(sheet) ?: return no("no amount in the Custom sheet")
        val row = sheet.filter { it.node.isClickable && it.r.centerY() in am.r.top..am.r.bottom && it !== am }
        val minus = row.filter { it.r.centerX() < am.r.left }.maxByOrNull { it.r.centerX() }
        val plus = row.filter { it.r.centerX() > am.r.right }.minByOrNull { it.r.centerX() }
        if (minus == null || plus == null) return no("no − / + in the Custom sheet")
        var stuck = 0; var last = dollars(am.text) ?: return no("amount unreadable")
        for (i in 0 until 60) {
            if (last == amount) return org.json.JSONObject().put("ok", true).put("how", "stepped").put("exact", exact).put("maxOn", switched)
            (if (last < amount) plus else minus).node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            Thread.sleep(90)
            val now = wn().filter { it.r.top >= submit.r.top - (submit.r.height() * 12) && it.r.bottom <= submit.r.bottom }
            am = amountNode(now) ?: return no("amount gone")
            val v = dollars(am.text) ?: return no("amount unreadable")
            if (v == last) { if (++stuck >= 3) return no("the amount does not move: set it by hand") } else stuck = 0
            if (last < amount && v > amount) { minus.node.performAction(AccessibilityNodeInfo.ACTION_CLICK); Thread.sleep(90); return org.json.JSONObject().put("ok", true).put("how", "stepped, below max (step)").put("exact", exact).put("maxOn", switched) }
            last = v
        }
        return no("too many steps: set it by hand")
    }

    private fun upload(txt: String) {
        val tok = Prefs(this).ghToken
        if (tok.isEmpty()) return
        val name = "phone-dumps/dump-" + SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(Date()) + ".txt"
        try {
            val c = java.net.URL("https://api.github.com/repos/acidstormy/cardcomp-data/contents/$name").openConnection() as java.net.HttpURLConnection
            c.requestMethod = "PUT"; c.doOutput = true; c.connectTimeout = 10000; c.readTimeout = 20000
            c.setRequestProperty("Authorization", "Bearer $tok")
            c.setRequestProperty("Accept", "application/vnd.github+json")
            c.setRequestProperty("Content-Type", "application/json")
            val body = org.json.JSONObject().put("message", "phone screen dump").put("branch", "main")
                .put("content", android.util.Base64.encodeToString(txt.toByteArray(), android.util.Base64.NO_WRAP))
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            lastUpload = "${c.responseCode}"
            c.disconnect()
        } catch (e: Exception) { lastUpload = "error: ${e.message}" }
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        worker.quitSafely(); fillThread.quitSafely()
        instance = null
        super.onDestroy()
    }

    fun dump(): String {
        val ts = SimpleDateFormat("yyyy-MM-dd_HH-mm-ss", Locale.US).format(Date())
        val sb = StringBuilder()
        sb.append("CardComp screen dump ").append(ts).append(" last event from ").append(lastPackage).append('\n')
        val wins = try { windows } catch (_: Exception) { null } ?: emptyList()
        for (w in wins) {
            val root = try { w.root } catch (_: Exception) { null } ?: continue
            sb.append("== window type=").append(w.type).append(" layer=").append(w.layer)
                .append(" pkg=").append(root.packageName).append(" title=").append(w.title ?: "").append('\n')
            walk(root, 0, sb)
        }
        if (wins.isEmpty()) {
            val root = rootInActiveWindow
            if (root != null) { sb.append("== active pkg=").append(root.packageName).append('\n'); walk(root, 0, sb) }
            else sb.append("(no windows readable)\n")
        }
        val txt = sb.toString()
        try {
            val dir = File(filesDir, "dumps"); dir.mkdirs()
            File(dir, "dump-$ts.txt").writeText(txt)
            dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(60)?.forEach { it.delete() }
        } catch (_: Exception) {}
        return txt
    }

    private fun walk(n: AccessibilityNodeInfo, depth: Int, sb: StringBuilder) {
        if (depth > 60) return
        val r = Rect(); n.getBoundsInScreen(r)
        val cls = (n.className ?: "").toString().substringAfterLast('.')
        val id = n.viewIdResourceName?.substringAfter('/') ?: ""
        val t = n.text?.toString()?.replace('\n', ' ') ?: ""
        val d = n.contentDescription?.toString()?.replace('\n', ' ') ?: ""
        val flags = buildString {
            if (n.isClickable) append('c'); if (n.isEditable) append('e'); if (n.isFocusable) append('f')
            if (n.isScrollable) append('s'); if (!n.isVisibleToUser) append('h')
        }
        if (t.isNotEmpty() || d.isNotEmpty() || id.isNotEmpty() || n.isClickable || n.isEditable) {
            sb.append("  ".repeat(depth)).append(cls).append(' ')
                .append(r.left).append(',').append(r.top).append('-').append(r.right).append(',').append(r.bottom)
            if (flags.isNotEmpty()) sb.append(" [").append(flags).append(']')
            if (id.isNotEmpty()) sb.append(" #").append(id)
            if (t.isNotEmpty()) sb.append(" \"").append(t).append('"')
            if (d.isNotEmpty()) sb.append(" (").append(d).append(')')
            sb.append('\n')
        }
        for (i in 0 until n.childCount) {
            val c = try { n.getChild(i) } catch (_: Exception) { null } ?: continue
            walk(c, depth + 1, sb)
        }
    }
}
