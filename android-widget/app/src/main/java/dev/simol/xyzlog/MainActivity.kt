package dev.simol.xyzlog

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.simol.xyzlog.data.Habit
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.TaskPriority
import dev.simol.xyzlog.data.Todo
import dev.simol.xyzlog.data.TrackerData
import dev.simol.xyzlog.data.VaultRepository
import dev.simol.xyzlog.notify.NotificationScheduler
import dev.simol.xyzlog.ui.IntroOverlay
import dev.simol.xyzlog.ui.MonoFont
import dev.simol.xyzlog.ui.XyzMark
import dev.simol.xyzlog.ui.glass
import dev.simol.xyzlog.ui.headlineFamily
import dev.simol.xyzlog.update.Updater
import dev.simol.xyzlog.widget.Accent
import dev.simol.xyzlog.widget.Tokens
import dev.simol.xyzlog.widget.Widgets
import dev.simol.xyzlog.widget.accentFromHex
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val DarkColors = darkColorScheme(
    primary = Tokens.accentBright,
    onPrimary = Tokens.bg,
    secondary = Tokens.accent,
    background = Tokens.bg,
    onBackground = Tokens.text,
    surface = Tokens.bg2,
    onSurface = Tokens.text,
    outline = Tokens.border,
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        dev.simol.xyzlog.widget.RefreshWorker.schedule(this)
        val initialHabitId = intent.getStringExtra(EXTRA_HABIT_ID)
        setContent {
            MaterialTheme(colorScheme = DarkColors) {
                // dark "glass base": a vertical gradient with a faint accent glow on top
                Box(
                    Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                0f to Color(0xFF17171B),
                                0.5f to Tokens.bg,
                                1f to Color(0xFF121214),
                            )
                        )
                ) {
                    var introDone by remember { mutableStateOf(false) }
                    MainScreen(initialHabitId)
                    AnimatedVisibility(visible = !introDone, exit = fadeOut()) {
                        IntroOverlay(onDone = { introDone = true })
                    }
                }
            }
        }
    }

    companion object {
        const val EXTRA_HABIT_ID = "habitId"
    }
}

/** A clock that ticks once a second, for the "time since last" bad-habit timers. */
@Composable
private fun rememberTicker(): State<Long> {
    val now = remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            now.longValue = System.currentTimeMillis()
            delay(1000)
        }
    }
    return now
}

@Composable
private fun MainScreen(initialHabitId: String?) {
    val context = LocalContext.current
    val prefs = remember { Prefs(context) }
    val scope = rememberCoroutineScope()
    val serif = remember { headlineFamily(context) }

    var treeUri by remember { mutableStateOf(prefs.treeUri) }
    var data by remember { mutableStateOf<TrackerData?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var showSettings by remember { mutableStateOf(treeUri == null) }
    var selectedHabitId by remember { mutableStateOf(initialHabitId) }
    var accentHex by remember { mutableStateOf(prefs.accentHex) }
    val accent = remember(accentHex) { accentFromHex(accentHex) }

    val notifPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            notifPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        // self-update check (GitHub releases), mirrors the desktop updater
        Updater.checkOnLaunch(context)
    }

    fun reload() {
        scope.launch {
            val result = withContext(Dispatchers.IO) { runCatching { VaultRepository(context).readData() } }
            data = result.getOrNull()
            error = result.exceptionOrNull()?.message
            withContext(Dispatchers.IO) {
                Widgets.refreshAll(context)
                NotificationScheduler.scheduleNext(context)
            }
        }
    }

    fun act(block: suspend VaultRepository.() -> Unit) {
        scope.launch {
            withContext(Dispatchers.IO) { runCatching { VaultRepository(context).block() } }
            reload()
        }
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) {
            context.contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            )
            prefs.treeUri = uri.toString()
            treeUri = uri.toString()
            reload()
        }
    }

    LaunchedEffect(Unit) { if (treeUri != null) reload() }

    val tabs = listOf("Habits", "Tasks", "Bad habits")
    val pager = rememberPagerState(pageCount = { tabs.size })

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        TopBar(serif) { showSettings = !showSettings }
        TabsRow(tabs, pager.currentPage, accent, serif) { i -> scope.launch { pager.animateScrollToPage(i) } }

        if (showSettings) {
            SettingsSheet(
                prefs = prefs,
                accentHex = accentHex,
                onAccent = { accentHex = it; prefs.accentHex = it; reload() },
                onPick = { picker.launch(null) },
                onReload = { reload() },
                treeConfigured = treeUri != null,
                accent = accent,
            )
        }

        error?.let {
            Text("Error: $it", color = Tokens.overdue, fontFamily = MonoFont, fontSize = 12.sp, modifier = Modifier.padding(20.dp, 4.dp))
        }

        val d = data
        if (d == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(
                    if (treeUri == null) "Pick the vault folder ⚙" else "Loading…",
                    color = Tokens.muted, fontFamily = MonoFont,
                )
            }
        } else {
            // logical "today" for habits/bad habits, honouring the custom end-of-day
            val habitToday = MarkdownParser.logicalToday(MarkdownParser.dayEndMinutes(prefs.dayEnd))
            HorizontalPager(state = pager, modifier = Modifier.weight(1f)) { page ->
                when (page) {
                    0 -> HabitsPage(d, habitToday, accent, serif, selectedHabitId, { selectedHabitId = it }, ::act)
                    1 -> TasksPage(d, LocalDate.now(), accent, ::act)
                    else -> BadHabitsPage(d, habitToday, accent, serif, ::act)
                }
            }
        }
    }
}

@Composable
private fun TopBar(serif: FontFamily, onSettings: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 8.dp)
            .glass(radius = 14.dp)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        XyzMark(size = 20.dp)
        Spacer(Modifier.width(8.dp))
        Text(
            "xyz.log",
            style = TextStyle(fontFamily = serif, fontWeight = FontWeight.Medium, fontSize = 16.sp, color = Tokens.accentBright),
            modifier = Modifier.weight(1f),
        )
        Text(
            "⚙",
            style = TextStyle(fontSize = 20.sp, color = Tokens.muted),
            modifier = Modifier.clickable { onSettings() }.padding(6.dp),
        )
    }
}

@Composable
private fun TabsRow(tabs: List<String>, current: Int, accent: Accent, serif: FontFamily, onSelect: (Int) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        tabs.forEachIndexed { i, label ->
            val active = i == current
            Box(
                modifier = Modifier
                    .weight(1f)
                    .clickable { onSelect(i) }
                    .then(
                        if (active) Modifier.background(accent.base, RoundedCornerShape(10.dp))
                            .border(1.dp, accent.base, RoundedCornerShape(10.dp))
                        else Modifier.glass(radius = 10.dp, fillAlpha = 0.4f)
                    )
                    .padding(vertical = 9.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    label,
                    style = TextStyle(fontFamily = serif, fontSize = 14.sp, color = if (active) Tokens.text else Tokens.muted),
                    maxLines = 1,
                )
            }
        }
    }
}

/* ---------------- Habits page ---------------- */

@Composable
private fun HabitsPage(
    data: TrackerData,
    today: LocalDate,
    accent: Accent,
    serif: FontFamily,
    selectedHabitId: String?,
    onSelect: (String?) -> Unit,
    act: (suspend VaultRepository.() -> Unit) -> Unit,
) {
    var newHabit by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp)) {
        AddRow(newHabit, { newHabit = it }, "New habit…", accent) {
            val name = newHabit.trim()
            if (name.isNotEmpty()) { act { addHabit(name) }; newHabit = "" }
        }
        Spacer(Modifier.height(8.dp))
        if (data.habits.isEmpty()) {
            Text("No habits.", color = Tokens.muted, fontFamily = MonoFont, fontSize = 13.sp)
        }
        for (habit in data.habits) {
            val counts = data.log[habit.id] ?: emptyMap()
            Column(Modifier.fillMaxWidth().padding(vertical = 3.dp).glass().padding(horizontal = 12.dp, vertical = 6.dp)) {
                HabitRow(habit, counts, today, accent, { onSelect(if (selectedHabitId == habit.id) null else habit.id) }, act)
                if (selectedHabitId == habit.id) {
                    GithubHeatmap(counts.keys, today, accent)
                    HabitSettings(habit, accent, act)
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun HabitRow(
    habit: Habit,
    counts: Map<LocalDate, Int>,
    today: LocalDate,
    accent: Accent,
    onToggleExpand: () -> Unit,
    act: (suspend VaultRepository.() -> Unit) -> Unit,
) {
    val countToday = counts[today] ?: 0
    val counterMode = habit.countable || habit.goal > 1
    val done = MarkdownParser.doneToday(habit, counts, today)
    Row(modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
        if (counterMode) {
            val label = if (habit.countable) "$countToday" else "$countToday/${habit.goal}"
            Box(
                modifier = Modifier
                    .background(if (done) accent.base else Tokens.bg2, RoundedCornerShape(6.dp))
                    .border(1.dp, if (done) accent.base else Tokens.border, RoundedCornerShape(6.dp))
                    .clickable {
                        if (!(habit.goal in 1..countToday && !habit.countable)) act { incrementHabit(habit.id, today) }
                    }
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
                Text(label, color = if (done) Tokens.text else Tokens.muted, fontFamily = MonoFont, fontSize = 12.sp)
            }
            if (countToday > 0) {
                Spacer(Modifier.width(4.dp))
                Text("−", color = Tokens.muted, fontSize = 18.sp, modifier = Modifier.clickable { act { decrementHabit(habit.id, today) } }.padding(horizontal = 4.dp))
            }
        } else {
            Box(
                modifier = Modifier.size(26.dp)
                    .background(if (done) accent.base else Color.Transparent, RoundedCornerShape(6.dp))
                    .border(1.5.dp, if (done) accent.base else accent.bright, RoundedCornerShape(6.dp))
                    .clickable { act { toggleHabit(habit.id, today) } },
                contentAlignment = Alignment.Center,
            ) { if (done) Text("✓", color = Tokens.text, fontSize = 14.sp) }
        }
        Spacer(Modifier.width(10.dp))
        Text(
            listOf(habit.emoji, habit.name).filter { it.isNotBlank() }.joinToString(" "),
            color = if (done) Tokens.muted else Tokens.text,
            fontFamily = MonoFont, fontSize = 14.sp,
            modifier = Modifier.weight(1f).clickable { onToggleExpand() },
        )
        val streak = MarkdownParser.streak(counts, today, habit.goal, habit.cadence)
        if (streak > 0) {
            Text("$streak×", color = accent.bright, fontFamily = MonoFont, fontWeight = FontWeight.Bold, fontSize = 12.sp)
            Spacer(Modifier.width(8.dp))
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            for (i in 6 downTo 0) {
                val dd = today.minusDays(i.toLong())
                Box(Modifier.padding(horizontal = 1.5.dp).size(8.dp).background(if ((counts[dd] ?: 0) >= habit.goal) accent.base else Tokens.surface, RoundedCornerShape(50)))
            }
        }
    }
}

@Composable
private fun HabitSettings(habit: Habit, accent: Accent, act: (suspend VaultRepository.() -> Unit) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        StepperRow("Times per day", habit.goal) { v -> act { setHabitFields(habit.id, mapOf("goal" to if (v == 1) "" else v.toString())) } }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Free count", color = Tokens.muted, fontFamily = MonoFont, fontSize = 13.sp, modifier = Modifier.weight(1f))
            Switch(
                checked = habit.countable,
                onCheckedChange = { on -> act { setHabitFields(habit.id, mapOf("countable" to if (on) "true" else "")) } },
                colors = SwitchDefaults.colors(checkedTrackColor = accent.base, checkedThumbColor = Tokens.text),
            )
        }
        StepperRow("Every N days", habit.cadence) { v -> act { setHabitFields(habit.id, mapOf("cadence" to if (v == 1) "" else v.toString())) } }
        RemindersEditor(habit.reminders, accent, { times -> act { setHabitReminders(habit.id, times) } })
        Text("Delete habit", color = Tokens.overdue, fontFamily = MonoFont, fontSize = 12.sp, modifier = Modifier.clickable { act { deleteHabit(habit.id) } })
    }
}

@Composable
private fun RemindersEditor(reminders: List<String>, accent: Accent, onSet: (List<String>) -> Unit) {
    var newTime by remember { mutableStateOf("") }
    Column {
        Text("Reminders", color = Tokens.muted, fontFamily = MonoFont, fontSize = 13.sp)
        Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            for (time in reminders) {
                Row(Modifier.background(accent.soft, RoundedCornerShape(50)).padding(start = 10.dp, end = 6.dp, top = 2.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(time, color = Tokens.text, fontFamily = MonoFont, fontSize = 12.sp)
                    Text("×", color = Tokens.muted, fontSize = 14.sp, modifier = Modifier.padding(start = 4.dp).clickable { onSet(reminders.filter { it != time }) })
                }
            }
        }
        Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = newTime, onValueChange = { newTime = it },
                label = { Text("HH:mm", fontFamily = MonoFont, fontSize = 11.sp) },
                textStyle = TextStyle(fontFamily = MonoFont, color = Tokens.text),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = accent.bright, unfocusedBorderColor = Tokens.border),
                modifier = Modifier.width(120.dp),
            )
            Button(
                onClick = {
                    val t = MarkdownParser.normalizeTime(newTime)
                    if (t != null && t !in reminders) { onSet((reminders + t).sorted()); newTime = "" }
                },
                colors = ButtonDefaults.buttonColors(containerColor = accent.base, contentColor = Tokens.text),
            ) { Text("+", fontFamily = MonoFont) }
        }
    }
}

@Composable
private fun StepperRow(label: String, value: Int, onChange: (Int) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = Tokens.muted, fontFamily = MonoFont, fontSize = 13.sp, modifier = Modifier.weight(1f))
        Text("−", color = Tokens.text, fontSize = 20.sp, modifier = Modifier.clickable { onChange(maxOf(1, value - 1)) }.padding(horizontal = 10.dp))
        Text("$value", color = Tokens.text, fontFamily = MonoFont, fontSize = 14.sp)
        Text("+", color = Tokens.text, fontSize = 20.sp, modifier = Modifier.clickable { onChange(value + 1) }.padding(horizontal = 10.dp))
    }
}

/* ---------------- Tasks page ---------------- */

@Composable
private fun TasksPage(data: TrackerData, today: LocalDate, accent: Accent, act: (suspend VaultRepository.() -> Unit) -> Unit) {
    var newTodo by remember { mutableStateOf("") }
    val context = LocalContext.current
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp)) {
        AddRow(newTodo, { newTodo = it }, "New task…", accent) {
            val text = newTodo.trim()
            if (text.isNotEmpty()) { act { addTodo(text, TaskPriority.NONE, null, null) }; newTodo = "" }
        }
        Spacer(Modifier.height(8.dp))
        val sources = MarkdownParser.groupBySource(data.todos)
        val groups = MarkdownParser.groupTodos(data.todos, today)
        if (groups.isEmpty() && sources.isEmpty()) {
            Text("All done ✨", color = Tokens.muted, fontFamily = MonoFont, fontSize = 13.sp)
        }
        for (g in sources) {
            Row(Modifier.padding(top = 10.dp, bottom = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(g.title.uppercase(), color = accent.bright, fontFamily = MonoFont, fontSize = 11.sp)
                Text("↗", color = Tokens.muted, fontSize = 13.sp, modifier = Modifier.clickable {
                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(MarkdownParser.obsidianOpenUrl(g.source)))) }
                }.padding(horizontal = 8.dp))
            }
            Column(Modifier.fillMaxWidth().glass().padding(horizontal = 10.dp, vertical = 4.dp)) {
                for (todo in g.todos) TodoRow(todo, today, accent, act)
            }
        }
        for ((group, todos) in groups) {
            Text(
                groupLabel(group),
                color = if (group == MarkdownParser.TodoGroup.OVERDUE) Tokens.overdue else Tokens.muted,
                fontFamily = MonoFont, fontSize = 11.sp,
                modifier = Modifier.padding(top = 10.dp, bottom = 2.dp),
            )
            Column(Modifier.fillMaxWidth().glass().padding(horizontal = 10.dp, vertical = 4.dp)) {
                for (todo in todos) TodoRow(todo, today, accent, act)
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun TodoRow(todo: Todo, today: LocalDate, accent: Accent, act: (suspend VaultRepository.() -> Unit) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(20.dp).border(1.5.dp, accent.bright, RoundedCornerShape(5.dp)).clickable { act { toggleTodo(todo.raw) } })
        Spacer(Modifier.width(8.dp))
        if (todo.priority != TaskPriority.NONE) {
            Box(Modifier.size(8.dp).background(prioColor(todo.priority, accent), RoundedCornerShape(50)))
            Spacer(Modifier.width(6.dp))
        }
        Text(todo.text, color = Tokens.text, fontFamily = MonoFont, fontSize = 13.sp, modifier = Modifier.weight(1f))
        val due = todo.due
        val label = listOfNotNull(
            due?.let { if (it == today) "today" else it.format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)) },
            todo.time,
        ).joinToString(" ")
        if (label.isNotEmpty()) {
            val overdue = due != null && due.isBefore(today)
            Text(label, color = if (overdue) Tokens.overdue else Tokens.muted, fontFamily = MonoFont, fontSize = 11.sp)
        }
    }
}

/* ---------------- Bad habits page ---------------- */

@Composable
private fun BadHabitsPage(data: TrackerData, today: LocalDate, accent: Accent, serif: FontFamily, act: (suspend VaultRepository.() -> Unit) -> Unit) {
    var newBad by remember { mutableStateOf("") }
    val nowMs by rememberTicker()
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp)) {
        AddRow(newBad, { newBad = it }, "New bad habit…", accent) {
            val name = newBad.trim()
            if (name.isNotEmpty()) { act { addBadHabit(name) }; newBad = "" }
        }
        Spacer(Modifier.height(8.dp))
        if (data.badHabits.isEmpty()) {
            Text("Track things to cut down — cigarettes, coffee…", color = Tokens.muted, fontFamily = MonoFont, fontSize = 13.sp)
        }
        for (bad in data.badHabits) {
            val count = data.log[bad.id]?.get(today) ?: 0
            val last = data.lastEvent[bad.id]
            val over = bad.limit > 0 && count > bad.limit
            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp).glass(radius = 16.dp).padding(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        listOf(bad.emoji, bad.name).filter { it.isNotBlank() }.joinToString(" ").ifEmpty { bad.name },
                        color = Tokens.text, fontFamily = serif, fontSize = 17.sp, modifier = Modifier.weight(1f),
                    )
                    Text("✕", color = Tokens.muted, fontSize = 13.sp, modifier = Modifier.clickable { act { deleteBadHabit(bad.id) } }.padding(6.dp))
                }
                Spacer(Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    // time since last
                    Column(Modifier.weight(1f)) {
                        Text("SINCE LAST", color = Tokens.muted, fontFamily = MonoFont, fontSize = 9.sp)
                        Text(
                            sinceLabel(last, nowMs),
                            color = accent.bright, fontFamily = MonoFont, fontWeight = FontWeight.Bold, fontSize = 22.sp,
                        )
                    }
                    // today's count (tap +1, minus to -1)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (count > 0) Text("−", color = Tokens.muted, fontSize = 22.sp, modifier = Modifier.clickable { act { decrementBad(bad.id, today) } }.padding(horizontal = 8.dp))
                        Box(
                            Modifier.size(54.dp)
                                .background(if (over) Tokens.overdue else accent.base, RoundedCornerShape(14.dp))
                                .clickable { act { incrementBad(bad.id, today) } },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("$count", color = Tokens.text, fontFamily = serif, fontWeight = FontWeight.Bold, fontSize = 22.sp)
                        }
                    }
                }
                Row(Modifier.padding(top = 6.dp)) {
                    Text(
                        if (bad.limit > 0) "today · limit ${bad.limit}" else "today",
                        color = if (over) Tokens.overdue else Tokens.muted, fontFamily = MonoFont, fontSize = 11.sp,
                    )
                }
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

/** "3d 04:12:55" / "04:12:55" style elapsed since the last event. */
private fun sinceLabel(last: LocalDateTime?, nowMs: Long): String {
    if (last == null) return "—"
    val nowDt = java.time.Instant.ofEpochMilli(nowMs).atZone(java.time.ZoneId.systemDefault()).toLocalDateTime()
    var secs = Duration.between(last, nowDt).seconds
    if (secs < 0) secs = 0
    val d = secs / 86400
    val h = (secs % 86400) / 3600
    val m = (secs % 3600) / 60
    val s = secs % 60
    return if (d > 0) "%dd %02d:%02d:%02d".format(d, h, m, s) else "%02d:%02d:%02d".format(h, m, s)
}

/* ---------------- settings ---------------- */

@Composable
private fun SettingsSheet(
    prefs: Prefs,
    accentHex: String,
    onAccent: (String) -> Unit,
    onPick: () -> Unit,
    onReload: () -> Unit,
    treeConfigured: Boolean,
    accent: Accent,
) {
    var alpha by remember { mutableStateOf(prefs.widgetAlpha.toFloat()) }
    var notif by remember { mutableStateOf(prefs.notificationsEnabled) }
    var hex by remember { mutableStateOf(accentHex) }
    var dayEnd by remember { mutableStateOf(prefs.dayEnd) }
    val context = LocalContext.current

    Column(
        Modifier.fillMaxWidth().padding(14.dp).glass(radius = 16.dp).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(if (treeConfigured) "Vault connected ✓" else "No vault configured.", color = if (treeConfigured) accent.bright else Tokens.overdue, fontFamily = MonoFont, fontSize = 13.sp)
        Button(onClick = onPick, colors = ButtonDefaults.buttonColors(containerColor = accent.base, contentColor = Tokens.text)) {
            Text("Pick the vault folder", fontFamily = MonoFont)
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Reminder notifications", color = Tokens.text, fontFamily = MonoFont, fontSize = 13.sp, modifier = Modifier.weight(1f))
            Switch(
                checked = notif,
                onCheckedChange = { on -> notif = on; prefs.notificationsEnabled = on; NotificationScheduler.scheduleNext(context) },
                colors = SwitchDefaults.colors(checkedTrackColor = accent.base, checkedThumbColor = Tokens.text),
            )
        }
        // custom end-of-day: habits/bad habits roll over at this time, not midnight
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("End of day", color = Tokens.text, fontFamily = MonoFont, fontSize = 13.sp)
                Text("habits roll over here (00:00 = midnight)", color = Tokens.muted, fontFamily = MonoFont, fontSize = 10.sp)
            }
            Text(
                dayEnd.ifEmpty { "00:00" },
                color = accent.bright, fontFamily = MonoFont, fontSize = 15.sp,
                modifier = Modifier
                    .background(Tokens.bg2, RoundedCornerShape(8.dp))
                    .border(1.dp, Tokens.border, RoundedCornerShape(8.dp))
                    .clickable {
                        val mins = MarkdownParser.dayEndMinutes(dayEnd)
                        android.app.TimePickerDialog(
                            context,
                            { _, h, m ->
                                val v = "%02d:%02d".format(h, m)
                                dayEnd = v; prefs.dayEnd = v; onReload()
                            },
                            mins / 60, mins % 60, true,
                        ).show()
                    }
                    .padding(horizontal = 12.dp, vertical = 6.dp),
            )
        }
        Text("Widget background opacity: ${alpha.toInt()}%", color = Tokens.text, fontFamily = MonoFont, fontSize = 13.sp)
        Slider(
            value = alpha, onValueChange = { alpha = it },
            onValueChangeFinished = { prefs.widgetAlpha = alpha.toInt(); onReload() },
            valueRange = 0f..100f, steps = 19,
            colors = SliderDefaults.colors(thumbColor = accent.bright, activeTrackColor = accent.base, inactiveTrackColor = Tokens.surface),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(30.dp).background(accent.base, RoundedCornerShape(15.dp)).border(1.dp, accent.bright, RoundedCornerShape(15.dp)))
            Spacer(Modifier.width(10.dp))
            OutlinedTextField(
                value = hex,
                onValueChange = { v ->
                    hex = v
                    val norm = v.trim().let { if (it.startsWith("#")) it else "#$it" }
                    if (Regex("^#[0-9a-fA-F]{6}$").matches(norm)) onAccent(norm)
                },
                label = { Text("accent hex", fontFamily = MonoFont, fontSize = 11.sp) },
                textStyle = TextStyle(fontFamily = MonoFont, color = Tokens.text),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = accent.bright, unfocusedBorderColor = Tokens.border),
                modifier = Modifier.weight(1f),
            )
        }
        Button(
            onClick = { Updater.checkManually(context) },
            colors = ButtonDefaults.buttonColors(containerColor = Tokens.bg2, contentColor = Tokens.text),
        ) { Text("Check for updates", fontFamily = MonoFont, fontSize = 12.sp) }
        Text("v${BuildConfig.VERSION_NAME} · credits: eccerobot.xyz", color = Tokens.muted, fontFamily = MonoFont, fontSize = 10.sp, modifier = Modifier.fillMaxWidth())
    }
}

/* ---------------- UI helpers ---------------- */

@Composable
private fun AddRow(value: String, onValue: (String) -> Unit, placeholder: String, accent: Accent, onAdd: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
            value = value, onValueChange = onValue,
            label = { Text(placeholder, fontFamily = MonoFont, fontSize = 11.sp) },
            textStyle = TextStyle(fontFamily = MonoFont, color = Tokens.text),
            colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = accent.bright, unfocusedBorderColor = Tokens.border),
            modifier = Modifier.weight(1f),
        )
        Spacer(Modifier.width(8.dp))
        Button(onClick = onAdd, colors = ButtonDefaults.buttonColors(containerColor = accent.base, contentColor = Tokens.text)) {
            Text("+", fontFamily = MonoFont, fontSize = 18.sp)
        }
    }
}

private fun groupLabel(g: MarkdownParser.TodoGroup): String = when (g) {
    MarkdownParser.TodoGroup.TODAY -> "TODAY"
    MarkdownParser.TodoGroup.NEXT7 -> "NEXT 7 DAYS"
    MarkdownParser.TodoGroup.LATER -> "LATER"
    MarkdownParser.TodoGroup.OVERDUE -> "OVERDUE"
    MarkdownParser.TodoGroup.NODATE -> "NO DATE"
}

private fun prioColor(p: TaskPriority, accent: Accent): Color = when (p) {
    TaskPriority.HIGHEST -> Tokens.prioHighest
    TaskPriority.HIGH -> Tokens.prioHigh
    TaskPriority.MEDIUM -> accent.bright
    TaskPriority.LOW -> Tokens.prioLow
    TaskPriority.LOWEST -> Tokens.prioLowest
    TaskPriority.NONE -> Tokens.muted
}

@Composable
private fun GithubHeatmap(dates: Set<LocalDate>, today: LocalDate, accent: Accent, weeks: Int = 52) {
    val monday = today.minusDays((today.dayOfWeek.value - 1).toLong())
    val start = monday.minusWeeks((weeks - 1).toLong())
    val scroll = rememberScrollState()
    LaunchedEffect(Unit) { scroll.scrollTo(scroll.maxValue) }
    val done = dates.count { !it.isBefore(start) && !it.isAfter(today) }

    Column(modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Column(Modifier.horizontalScroll(scroll)) {
            Row {
                for (w in 0 until weeks) {
                    Column(Modifier.width(12.dp)) {
                        for (dow in 0..6) {
                            val date = start.plusWeeks(w.toLong()).plusDays(dow.toLong())
                            val color = when {
                                date.isAfter(today) -> Color.Transparent
                                date in dates -> accent.base
                                else -> Tokens.surface
                            }
                            Box(
                                Modifier.padding(1.dp).size(10.dp).background(color, RoundedCornerShape(2.dp))
                                    .then(if (date == today) Modifier.border(1.dp, accent.bright, RoundedCornerShape(2.dp)) else Modifier),
                            )
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text("$done completions in the last $weeks weeks", style = TextStyle(fontFamily = MonoFont, fontSize = 11.sp, color = Tokens.muted))
    }
}
