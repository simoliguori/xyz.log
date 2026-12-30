package dev.simol.xyzlog.data

import android.content.Context
import org.json.JSONObject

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
        get() = sp.getInt("widgetAlpha", 80)
        set(value) = sp.edit().putInt("widgetAlpha", value.coerceIn(0, 100)).apply()

    /** Whether the home-screen widgets have a colour of their own ([widgetOwnAccent])
        instead of the app's accent. */
    var widgetAccentDiffers: Boolean
        get() = sp.getBoolean("widgetAccentDiffers", false)
        set(value) = sp.edit().putBoolean("widgetAccentDiffers", value).apply()

    /** The widgets' own colour (#RRGGBB), or "" for the neutral look */
    var widgetOwnAccent: String
        get() = sp.getString("widgetOwnAccent", "")!!
        set(value) = sp.edit().putString("widgetOwnAccent", value).apply()

    /** The accent the app shows right now (#RRGGBB), or "" when it is neutral */
    val appAccent: String
        get() = runCatching { JSONObject(webConfig!!).optString("accentShown", "") }.getOrDefault("")

    /** Whether the main widget has its bar; without it there is only a small + in the corner, and
        its page, sorting and options are in the widget settings */
    var widgetBar: Boolean
        get() = sp.getBoolean("widgetBar", true)
        set(value) = sp.edit().putBoolean("widgetBar", value).apply()

    /** Row height of the widget lists: 0 compact, 1 normal, 2 roomy */
    var widgetDensity: Int
        get() = sp.getInt("widgetDensity", 1)
        set(value) = sp.edit().putInt("widgetDensity", value.coerceIn(0, 2)).apply()

    /** The room above and below each row, in dp, when it was set by hand; below 0: as [widgetDensity] says */
    var widgetTaskGap: Float
        get() = sp.getFloat("widgetTaskGap", -1f)
        set(value) = sp.edit().putFloat("widgetTaskGap", value).apply()
    var widgetHabitGap: Float
        get() = sp.getFloat("widgetHabitGap", -1f)
        set(value) = sp.edit().putFloat("widgetHabitGap", value).apply()

    /** Date/category headings also in the Overview (the other pages always have them) */
    var widgetHeadings: Boolean
        get() = sp.getBoolean("widgetHeadings", false)
        set(value) = sp.edit().putBoolean("widgetHeadings", value).apply()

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

    /** Page a main widget is on: "overview", "tasks" or "habits". */
    fun widgetPage(widgetId: Int): String = sp.getString("wpage_$widgetId", "overview")!!
    fun setWidgetPage(widgetId: Int, page: String) = sp.edit().putString("wpage_$widgetId", page).apply()
    /** Which way it came to that page: "l", "r" or "" (see MainWidget). It stays until the next change,
        or the widget would be built anew just to say the same thing. */
    fun widgetTurn(widgetId: Int): String = sp.getString("wturn_$widgetId", "")!!
    fun setWidgetTurn(widgetId: Int, turn: String) = sp.edit().putString("wturn_$widgetId", turn).apply()

    /** The day chosen in the habits ("" = today) and until when it stays (see Widgets.shownDay). */
    val widgetDay: String get() = sp.getString("wday", "")!!
    val widgetDayUntil: Long get() = sp.getLong("wdayUntil", 0)
    fun setWidgetDay(day: String, until: Long) = sp.edit().putString("wday", day).putLong("wdayUntil", until).apply()

    /** Direct PC link (see link/LinkService.kt) */
    var linkEnabled: Boolean
        get() = sp.getBoolean("linkEnabled", true)
        set(value) = sp.edit().putBoolean("linkEnabled", value).apply()
    /** name of the last PC that connected */
    var linkPeer: String
        get() = sp.getString("linkPeer", "")!!
        set(value) = sp.edit().putString("linkPeer", value).apply()
}
