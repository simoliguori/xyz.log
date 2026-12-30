package dev.simol.xyzlog.widget

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Slider
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.simol.xyzlog.MainActivity
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.link.LinkService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt
import kotlinx.coroutines.delay

/** Options of the home-screen widgets. The home stays visible: the widgets are the preview. */
class WidgetSettingsActivity : SheetActivity() {
    private val painter = Executors.newSingleThreadExecutor()
    private val waiting = AtomicBoolean()

    /** Repaint in the background; while one is running, the ones after it become one. */
    private fun repaint() {
        if (!waiting.compareAndSet(false, true)) return
        painter.execute { waiting.set(false); Widgets.repaint(this) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (intent.getBooleanExtra(UNSEEN, false)) return finish()
        // opened by the launcher for one widget: whatever is chosen, or nothing, that widget stays
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)))
        setContent { Options() }
    }

    companion object {
        /** closes as soon as it opens (see WebBridge, "widgetSettings") */
        const val UNSEEN = "unseen"
    }

    override fun onDestroy() {
        painter.shutdown()
        super.onDestroy()
    }

    /** A slider with the app's look. */
    @OptIn(ExperimentalMaterial3Api::class)
    @Composable
    private fun Range(value: Float, max: Float, set: (Float) -> Unit) = Slider(
        value = value, valueRange = 0f..max, onValueChange = set,
        thumb = { Box(Modifier.size(22.dp).background(Ink.text, CircleShape)) },
        track = {
            Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(Ink.raised).border(1.dp, Ink.line, CircleShape)) {
                Box(Modifier.fillMaxWidth(value / max).height(8.dp).background(accent))
            }
        },
    )

    /** The room between the rows, the tasks' and the habits' on their own. */
    @Composable
    private fun Fitting(cfg: ListConfig, prefs: Prefs, done: () -> Unit) {
        BackHandler { done() }
        @Composable
        fun one(label: String, start: Float, save: (Float) -> Unit) {
            var gap by remember { mutableFloatStateOf(start) }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(label, color = Ink.text, fontSize = 14.5.sp, modifier = Modifier.weight(1f))
                Text(if (gap % 1f == 0f) "${gap.toInt()}" else "$gap", color = Ink.muted, fontSize = 13.5.sp)
            }
            Range(gap, RowGaps.MAX) {
                val step = (it * 2).roundToInt() / 2f
                if (step != gap) { gap = step; save(step); repaint() }
            }
        }
        SheetTitle(cfg.t("Row spacing", "Spazio tra le righe"), accent, Modifier.padding(bottom = 12.dp))
        one(cfg.t("Tasks", "Attività"), prefs.widgetTaskGap) { prefs.widgetTaskGap = it }
        one(cfg.t("Habits", "Abitudini"), prefs.widgetHabitGap) { prefs.widgetHabitGap = it }
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.End) {
            TextAction(cfg.t("Done", "Fatto"), accent, strong = true, onClick = done)
        }
    }

    @Composable
    private fun Options() {
        val prefs = remember { Prefs(this) }
        val cfg = remember { Widgets.config(this) }
        var clear by remember { mutableIntStateOf(100 - prefs.widgetAlpha) }
        var density by remember { mutableIntStateOf(prefs.widgetDensity) }
        var byHand by remember { mutableStateOf(RowGaps(prefs).byHand) }
        // the sheet with nothing but the two sliders: it is low, and the widget stays in sight
        var fitting by remember { mutableStateOf(false) }
        var differs by remember { mutableStateOf(prefs.widgetAccentDiffers) }
        var own by remember { mutableStateOf(prefs.widgetOwnAccent) }
        var headings by remember { mutableStateOf(prefs.widgetHeadings) }
        var locked by remember { mutableStateOf(!prefs.widgetBar) }
        // the widget whose three dots were tapped, or that was held: then it may be the bad habits' one
        val held = remember {
            (intent.data?.lastPathSegment?.toIntOrNull() ?: intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 0)).takeIf {
                AppWidgetManager.getInstance(this).getAppWidgetInfo(it)?.provider?.className == MainWidget::class.java.name
            } ?: 0
        }
        var page by remember { mutableStateOf(MainWidget.page(this, held)) }

        // no darkening: the widget behind shows each change
        BottomSheet(scrim = 0f) {
            if (fitting) return@BottomSheet Fitting(cfg, prefs) { fitting = false }
            SheetTitle(cfg.t("Widget settings", "Impostazioni widget"), accent, Modifier.padding(bottom = 12.dp))
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(cfg.t("Transparency", "Trasparenza"), color = Ink.text, fontSize = 14.5.sp, modifier = Modifier.weight(1f))
                Text("$clear%", color = Ink.muted, fontSize = 13.5.sp)
            }
            Range(clear.toFloat(), 100f) {
                clear = it.roundToInt()
                prefs.widgetAlpha = 100 - clear
                repaint()
            }
            Text(cfg.t("Rows", "Righe"), color = Ink.text, fontSize = 14.5.sp, modifier = Modifier.padding(top = 8.dp))
            Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(cfg.t("Compact", "Fitte"), cfg.t("Normal", "Normali"), cfg.t("Roomy", "Ampie")).forEachIndexed { i, label ->
                    Chip(label, !byHand && density == i, accent) {
                        density = i; byHand = false
                        prefs.widgetDensity = i; prefs.widgetTaskGap = -1f; prefs.widgetHabitGap = -1f
                        repaint()
                    }
                }
                Chip(cfg.t("Custom…", "A mano…"), byHand, accent) {
                    // from where they are now
                    val now = RowGaps(prefs)
                    prefs.widgetTaskGap = now.task; prefs.widgetHabitGap = now.habit
                    byHand = true; fitting = true
                }
            }
            Toggle(cfg.t("Lock on current view and remove top bar", "Blocca sulla vista attuale e togli la barra in alto"), locked) {
                locked = it; prefs.widgetBar = !it; repaint()
            }
            // what the bar was there for (tabs, sorting)
            AnimatedVisibility(locked) {
                Column {
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(cfg.t("Shows", "Mostra"), color = Ink.text, fontSize = 14.5.sp, modifier = Modifier.weight(1f))
                        listOf("overview" to cfg.t("Overview", "Panoramica"), "tasks" to cfg.t("Tasks", "Attività"), "habits" to cfg.t("Habits", "Abitudini")).forEach { (name, label) ->
                            Chip(label, page == name, accent) { page = name; MainWidget.setPage(this@WidgetSettingsActivity, name, held); repaint() }
                        }
                    }
                    if (page != "habits") Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(cfg.t("Order of the tasks", "Ordine delle attività"), color = Ink.text, fontSize = 14.5.sp, modifier = Modifier.weight(1f))
                        TextAction(cfg.t("Sort", "Ordina"), accent) {
                            startActivity(Intent(this@WidgetSettingsActivity, SortActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
                            finish()
                        }
                    }
                }
            }
            Toggle(cfg.t("Headings in the Overview", "Titoli dei gruppi nella Panoramica"), headings) {
                headings = it; prefs.widgetHeadings = it; repaint()
            }
            Toggle(cfg.t("Different accent colour from the app", "Colore d'accento diverso dall'app"), differs) {
                differs = it; prefs.widgetAccentDiffers = it; repaint()
            }
            AnimatedVisibility(differs) {
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    SWATCHES.forEach { (hex, name) ->
                        Swatch(hex, cfg.t(name.first, name.second), own == hex) {
                            own = hex; prefs.widgetOwnAccent = hex; repaint()
                        }
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(status(cfg), color = Ink.muted, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.weight(1f))
                Spacer(Modifier.padding(6.dp))
                TextAction(cfg.t("Open app", "Apri app"), accent) {
                    startActivity(Intent(this@WidgetSettingsActivity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    finish()
                }
            }
        }
    }

    @Composable
    private fun status(cfg: ListConfig): String {
        var tick by remember { mutableIntStateOf(0) }
        LaunchedEffect(Unit) { while (true) { delay(1000); tick++ } }
        val s = remember(tick) { LinkService.status(this) }
        return when {
            Prefs(this).treeUri == null || !TrackerStore.reachable -> cfg.t("Vault not linked", "Vault non collegato")
            s.getString("state") == "connected" -> cfg.t("Vault linked. PC connected: changes are instant.", "Vault collegato. PC connesso: modifiche istantanee.")
            else -> cfg.t("Vault linked. PC not in reach: changes travel with the vault's sync.", "Vault collegato. PC non raggiungibile: le modifiche viaggiano con il sync del vault.")
        }
    }

    /** One colour to pick; the neutral one ("") shows the light grey the widgets use. */
    @Composable
    private fun Swatch(hex: String, name: String, on: Boolean, pick: () -> Unit) {
        val color = if (hex.isEmpty()) Ink.on else Color(android.graphics.Color.parseColor(hex))
        Box(
            Modifier.size(40.dp).clip(CircleShape)
                .selectable(on, role = Role.RadioButton, onClick = pick)
                .semantics { contentDescription = name }
                .border(2.dp, if (on) Ink.text else Color.Transparent, CircleShape)
                .padding(6.dp).background(color, CircleShape),
        )
    }

    @Composable
    private fun Toggle(label: String, on: Boolean, set: (Boolean) -> Unit) {
        Row(
            Modifier.fillMaxWidth().clickable { set(!on) }.heightIn(min = 50.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, color = Ink.text, fontSize = 14.5.sp, modifier = Modifier.weight(1f).padding(end = 12.dp))
            Switch(on, accent)
        }
    }
}

/** Colours for the widgets, as (hex, (English, Italian)); "" is the neutral look. */
private val SWATCHES = listOf(
    "" to ("Neutral" to "Neutro"),
    "#7675B8" to ("Indigo" to "Indaco"),
    "#5B8DB8" to ("Blue" to "Blu"),
    "#5F9E8F" to ("Teal" to "Verde acqua"),
    "#7E9F6A" to ("Green" to "Verde"),
    "#C9A15A" to ("Amber" to "Ambra"),
    "#C77F66" to ("Clay" to "Terracotta"),
    "#B8769B" to ("Pink" to "Rosa"),
)
