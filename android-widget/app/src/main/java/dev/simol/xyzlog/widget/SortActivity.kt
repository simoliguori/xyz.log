package dev.simol.xyzlog.widget

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.simol.xyzlog.data.MarkdownParser

/** The order of the tasks, from the widget: the choices of the app's own menu (`render.ts`, sortControl). */
class SortActivity : SheetActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { BottomSheet { Choices() } }
    }

    @Composable
    private fun Choices() {
        val cfg = remember { Widgets.config(this) }
        // the sheet stays: the list behind it shows at once what each choice does
        var sort by remember { mutableStateOf(cfg.sort) }
        var overdue by remember { mutableStateOf(cfg.overdue) }
        var newest by remember { mutableStateOf(cfg.overdueNewest) }

        SheetTitle(cfg.t("Sort", "Ordina"), accent, Modifier.padding(start = 2.dp, bottom = 8.dp))
        // the same words as in the app's menu (sort.ts)
        for ((id, en, it) in listOf(
            Triple("date", "Grouped by date", "Raggruppate per data"),
            Triple("due-asc", "Nearest due date first", "Scadenza più vicina per prima"),
            Triple("due-desc", "Furthest due date first", "Scadenza più lontana per prima"),
            Triple("priority", "Highest priority first", "Priorità più alta per prima"),
            Triple("added-desc", "Newest added first", "Aggiunte di recente per prime"),
            Triple("added-asc", "Oldest added first", "Aggiunte da più tempo per prime"),
        )) Choice(cfg.t(en, it), sort == id) {
            sort = id
            Widgets.setConfig(this) { put("todoSort", id) }
            Widgets.share(this, "todoSort", id)
        }
        Line()
        for ((place, en, it) in listOf(
            Triple(MarkdownParser.Overdue.TOP, "Overdue above everything", "In ritardo sopra tutto"),
            Triple(MarkdownParser.Overdue.TODAY, "Overdue together with today", "In ritardo insieme a oggi"),
            Triple(MarkdownParser.Overdue.LAST, "Overdue after today and upcoming", "In ritardo dopo oggi e le prossime"),
        )) Choice(cfg.t(en, it), overdue == place) {
            overdue = place
            Widgets.setConfig(this) { put("overdueTop", place == MarkdownParser.Overdue.TOP).put("overdueLast", place == MarkdownParser.Overdue.LAST) }
            Widgets.share(this, "overdue", place.name.lowercase())
        }
        Line()
        Choice(cfg.t("Among the overdue, latest first", "Tra quelle in ritardo, prima le più recenti"), newest) {
            newest = !newest
            Widgets.setConfig(this) { put("overdueNewest", newest) }
            Widgets.share(this, "overdueNewest", "$newest")
        }
    }

    @Composable
    private fun Line() = Box(Modifier.padding(vertical = 5.dp).fillMaxWidth().height(1.dp).background(Ink.line))

    /** A row of the app's menus, as tall as a finger. */
    @Composable
    private fun Choice(label: String, on: Boolean, onClick: () -> Unit) = Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).semantics { selected = on }
            .clickable(role = Role.Button) { Haptic.tick(this); onClick() }.height(46.dp).padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // the app's own tick, drawn as it is chosen
        val drawn by animateFloatAsState(if (on) 1f else 0f, tween(if (on) 200 else 0), label = "tick")
        Box(Modifier.padding(end = 14.dp).size(20.dp).drawBehind {
            if (drawn == 0f) return@drawBehind
            val u = size.width / 15f
            val tick = Path().apply { moveTo(3.9f * u, 8 * u); lineTo(6.4f * u, 10.5f * u); lineTo(11.2f * u, 5 * u) }
            clipRect(right = size.width * drawn) {
                drawPath(tick, Ink.text, style = Stroke(1.9f * u, cap = StrokeCap.Round, join = StrokeJoin.Round))
            }
        })
        Text(label, color = Ink.text, fontSize = 15.sp)
    }
}
