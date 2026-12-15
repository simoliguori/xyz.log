package dev.simol.xyzlog.data

import android.content.Context

class Prefs(context: Context) {
    private val sp = context.getSharedPreferences("xyzlog", Context.MODE_PRIVATE)

    /** SAF (tree) URI of the vault root */
    var treeUri: String?
        get() = sp.getString("treeUri", null)
        set(value) = sp.edit().putString("treeUri", value).apply()

    /** Data subfolder inside the vault (same setting as the Obsidian plugin).
        An empty string means the tracker files sit at the picked tree root. */
    var folder: String
        get() = sp.getString("folder", "xyz.log")!!
        set(value) = sp.edit().putString("folder", value.trim()).apply()

    /** Whether the data folder has been resolved (located or created) for the
        current tree, so we don't re-scan the whole vault on every load. */
    var folderResolved: Boolean
        get() = sp.getBoolean("folderResolved", false)
        set(value) = sp.edit().putBoolean("folderResolved", value).apply()

    /** Widget background opacity, 0–100 (text always stays opaque) */
    var widgetAlpha: Int
        get() = sp.getInt("widgetAlpha", 100)
        set(value) = sp.edit().putInt("widgetAlpha", value.coerceIn(0, 100)).apply()

    /** Accent color (#RRGGBB); in the Obsidian plugin it follows the theme accent instead */
    var accentHex: String
        get() = sp.getString("accentHex", DEFAULT_ACCENT)!!
        set(value) = sp.edit().putString("accentHex", value).apply()

    /** Reminder notifications enabled */
    var notificationsEnabled: Boolean
        get() = sp.getBoolean("notifications", true)
        set(value) = sp.edit().putBoolean("notifications", value).apply()

    /** Custom end-of-day time "HH:mm" after midnight; the habit/bad-habit day rolls
        over here instead of at midnight ("00:00" = standard midnight). */
    var dayEnd: String
        get() = sp.getString("dayEnd", "00:00")!!
        set(value) = sp.edit().putString("dayEnd", value).apply()

    /** The full-app web UI's AppConfig, stored verbatim as JSON (it owns its own
        settings model, shared with the Windows widget). */
    var webConfig: String?
        get() = sp.getString("webConfig", null)
        set(value) = sp.edit().putString("webConfig", value).apply()

    /** Per-widget body mode for the main widget: "habits" or "tasks". */
    fun widgetMode(widgetId: Int): String = sp.getString("wmode_$widgetId", "habits") ?: "habits"
    fun setWidgetMode(widgetId: Int, mode: String) = sp.edit().putString("wmode_$widgetId", mode).apply()

    /** Last-read raw contents of the three tracker files, cached so the app (and
        widgets) can show the previous state instantly while the slow SAF read runs
        in the background. Null until the first successful read. */
    var cacheHabits: String?
        get() = sp.getString("cache_habits", null)
        set(value) = sp.edit().putString("cache_habits", value).apply()
    var cacheLog: String?
        get() = sp.getString("cache_log", null)
        set(value) = sp.edit().putString("cache_log", value).apply()
    var cacheTodo: String?
        get() = sp.getString("cache_todo", null)
        set(value) = sp.edit().putString("cache_todo", value).apply()

    companion object {
        const val DEFAULT_ACCENT = "#44437A"
    }
}
