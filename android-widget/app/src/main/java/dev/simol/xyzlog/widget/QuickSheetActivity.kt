package dev.simol.xyzlog.widget

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.text.format.DateFormat
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.lifecycleScope
import dev.simol.xyzlog.R
import dev.simol.xyzlog.data.MarkdownParser
import dev.simol.xyzlog.data.Prefs
import dev.simol.xyzlog.data.QuickAdd
import dev.simol.xyzlog.data.TaskPriority
import dev.simol.xyzlog.data.Todo
import dev.simol.xyzlog.data.TrackerStore
import dev.simol.xyzlog.data.VaultRepository
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The sheet behind the widget's "+" and behind a task's text: add a task or a habit, or
 * edit a task, without leaving the home screen.
 */
class QuickSheetActivity : SheetActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // the tap may have started the process: what is saved here moves the rows from where they are now
        Thread { Widgets.repaintMain(applicationContext) }.start()
        show()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        open = true
        show()
    }

    // what isn't saved is dropped, like tapping outside
    override fun onStop() {
        super.onStop()
        if (!isChangingConfigurations && !picking) finish()
    }

    private fun show() {
        val uri = intent.data
        val raw = uri?.takeIf { it.host == "edit" }?.getQueryParameter("raw")
        // the list knows more than the line alone (the description below it)
        val todo = raw?.let { r -> TrackerStore.data(this).todos.find { it.raw == r } ?: MarkdownParser.parseTodoLine(r) }
        if (raw != null && todo == null) return finish()
        val habitFirst = uri?.host == "add" && uri.lastPathSegment == "habit"
        setContent { Editor(todo, habitFirst) }
    }

    @Composable
    private fun Editor(todo: Todo?, habitFirst: Boolean) {
        val cfg = remember { Widgets.config(this) }
        val palette = remember { Palette(Prefs(this)) }
        val today = LocalDate.now()
        val start = todo?.let { MarkdownParser.withoutMedia(MarkdownParser.editableText(it)) } ?: ""
        var habit by remember(todo) { mutableStateOf(habitFirst && todo == null) }
        var text by remember(todo) { mutableStateOf(TextFieldValue(start, TextRange(start.length))) }
        var pickedDue by remember(todo) { mutableStateOf(todo?.due) }
        var pickedTime by remember(todo) { mutableStateOf(todo?.time) }
        var pickedPriority by remember(todo) { mutableStateOf(todo?.priority ?: TaskPriority.NONE) }
        val media = remember(todo) { mutableStateListOf<String>().apply { todo?.let { addAll(MarkdownParser.media(it.text)) } } }
        var notes by remember(todo) { mutableStateOf(TextFieldValue(todo?.description ?: "")) }
        var pinned by remember(todo) { mutableStateOf(todo?.pinned ?: false) }
        var category by remember { mutableStateOf("") }
        // the tasks under this one, and the one it is under
        val all = remember(todo) { TrackerStore.data(this).todos }
        val own = remember(todo) { if (todo == null) emptyList() else MarkdownParser.withSubtasks(all, all.find { it.raw == todo.raw } ?: todo).drop(1) }
        val was = remember(todo) { if (todo == null || todo.depth == 0) null else all.takeWhile { it.raw != todo.raw }.lastOrNull { it.depth < todo.depth } }
        var under by remember(todo) { mutableStateOf(was) }
        val added = remember(todo) { mutableStateListOf<String>() }
        var subtask by remember(todo) { mutableStateOf(TextFieldValue("")) }
        var open by remember(todo) { mutableStateOf<Panel?>(null) }
        val focus = remember { FocusRequester() }
        LaunchedEffect(todo) { if (todo == null) focus.requestFocus() }

        // what the words themselves say, as in the app; a key that was pressed wins over them
        val smart = if (todo == null && !habit) QuickAdd.analyze(text.text, today) else null
        val due = pickedDue ?: smart?.due
        val time = pickedTime ?: smart?.time
        val priority = pickedPriority.takeIf { it != TaskPriority.NONE } ?: smart?.priority ?: TaskPriority.NONE

        fun save() {
            val typed = text.text.trim()
            val attached = media.joinToString("") { " ![[$it]]" }
            if (typed.isEmpty() && (habit || attached.isEmpty())) return close()
            when {
                todo != null -> {
                    // untouched words and attachments stay written as they were
                    val same = typed == start && media.toList() == MarkdownParser.media(todo.text)
                    val body = if (same) MarkdownParser.editableText(todo) else (typed + attached).trim()
                    val line = MarkdownParser.updateTodoLine(todo, body, pickedPriority, pickedDue, pickedTime, pinned && under == null)
                    val subs = (added + subtask.text.trim()).filter { it.isNotEmpty() }.map { MarkdownParser.serializeTodo(it, TaskPriority.NONE, null) }
                    val said = notes.text.trim() != todo.description.orEmpty().trim()
                    val moved = under?.raw != was?.raw
                    if (line != todo.raw || said || moved || subs.isNotEmpty()) editTasks { c ->
                        var out = MarkdownParser.replaceLine(c, todo.raw) { line }
                        if (said) out = MarkdownParser.setDescription(out, line, notes.text)
                        if (subs.isNotEmpty()) out = MarkdownParser.addSubtasks(out, line, subs)
                        if (moved) out = under?.let { MarkdownParser.moveTodoBlock(out, line, it.raw) } ?: MarkdownParser.liftTodoBlock(out, line)
                        out
                    }
                }
                habit -> { WidgetSound.add(this); addHabit(typed, category) }
                else -> {
                    WidgetSound.add(this)
                    // only "tomorrow" and nothing else: then that is the task's name
                    val named = smart!!.text.isNotEmpty()
                    val name = (if (named) smart.text else typed).replace(Regex("\\s*\\n\\s*"), " ") + attached
                    val at = if (named) time else pickedTime
                    // a time needs a day to ring on
                    val on = (if (named) due else pickedDue) ?: at?.let { today }
                    val line = MarkdownParser.serializeTodo(name, if (named) priority else pickedPriority, on, at, pinned) +
                        notes.text.lines().map { it.trim() }.filter { it.isNotEmpty() }.joinToString("") { "\n\t" + it }
                    editTasks { MarkdownParser.appendLine(it, line) }
                }
            }
            close()
        }

        BottomSheet {
            if (todo == null) {
                Row(Modifier.padding(bottom = 14.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Tab(cfg.t("Task", "Attività"), !habit, accent) { habit = false }
                    Tab(cfg.t("Habit", "Abitudine"), habit, accent) { habit = true; open = null }
                }
            } else Row(Modifier.padding(bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                SheetTitle(cfg.t("Edit task", "Modifica attività"), accent, Modifier.weight(1f))
                MarkdownParser.firstUrl(todo.raw + " " + todo.description.orEmpty())?.let { url ->
                    Key(cfg.t("Open link", "Apri link"), accent, Glyph.LINK) {
                        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                        close()
                    }
                }
                // a subtask goes where its task goes
                if (under == null) Key(if (pinned) cfg.t("Unpin", "Togli dalle fissate") else cfg.t("Pin to top", "Fissa in alto"), accent, Glyph.PIN, on = pinned) { pinned = !pinned }
                Key(cfg.t("Delete", "Elimina"), accent, Glyph.TRASH, tint = Ink.danger) {
                    editTasks { MarkdownParser.removeTodoBlock(it, todo.raw) }
                    close()
                }
            }
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Field(
                    text, if (habit) cfg.t("New habit…", "Nuova abitudine…") else cfg.t("New task…", "Nuova attività…"), { text = it },
                    Modifier.fillMaxWidth().focusRequester(focus), done = ::save,
                    look = {
                        val marked = buildAnnotatedString {
                            append(it.text)
                            smart?.spans?.forEach { r ->
                                if (r.last < length) addStyle(SpanStyle(color = Color.White, background = accent), r.first, r.last + 1)
                            }
                        }
                        TransformedText(marked, OffsetMapping.Identity)
                    },
                )
                if (!habit) Field(notes, cfg.t("Description…", "Descrizione…"), { notes = it }, Modifier.fillMaxWidth(), size = 14.sp, tall = todo != null)

                val dateKey = @Composable { Key(cfg.t("Date", "Data"), accent, Glyph.CALENDAR, due?.let { shortDay(it, today, cfg) }, on = due != null) { open = if (open == Panel.DATE) null else Panel.DATE } }
                val timeKey = @Composable { Key(cfg.t("Time", "Ora"), accent, Glyph.CLOCK, time, on = time != null) { open = if (open == Panel.TIME) null else Panel.TIME } }
                val set = PRIORITIES.find { it.first == priority }
                val prioKey = @Composable {
                    Key(
                        cfg.t("Priority", "Priorità"), accent, set?.second ?: Glyph.PRIORITY,
                        // in the edit sheet, as in the app's, it says which
                        if (todo == null) null else set?.third?.let { cfg.t(it.first, it.second) } ?: cfg.t("None", "Nessuna"),
                        tint = set?.let { tintOf(it.first, palette) },
                    ) { open = if (open == Panel.PRIORITY) null else Panel.PRIORITY }
                }
                val plus = @Composable { Key(cfg.t("Add", "Aggiungi"), accent, Glyph.PLUS, on = true, modifier = Modifier.width(60.dp)) { save() } }
                when {
                    habit -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        val art = remember { WidgetArt(this@QuickSheetActivity, palette) }
                        val chosen = categories.find { it.icon == category }
                        Key(
                            cfg.t("Category", "Categoria"), accent, label = chosen?.name ?: cfg.t("Category", "Categoria"), on = chosen != null,
                            image = art.icon(chosen?.icon ?: "lucide-shapes", 17f, Ink.text.toArgb()),
                        ) { open = if (open == Panel.CATEGORY) null else Panel.CATEGORY }
                        Spacer(Modifier.weight(1f))
                        plus()
                    }
                    todo != null -> Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) { dateKey(); timeKey(); prioKey() }
                    else -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            dateKey(); timeKey(); prioKey()
                            Key(cfg.t("Attach media", "Allega media"), accent, Glyph.CLIP, on = media.isNotEmpty()) { attach { media += it } }
                            Key(cfg.t("Pin to top", "Fissa in alto"), accent, Glyph.PIN, on = pinned) { pinned = !pinned }
                        }
                        plus()
                    }
                }
                // the choices of the key that was pressed, right below it
                AnimatedContent(open, label = "choices") { panel ->
                    when (panel) {
                        Panel.DATE -> Choices {
                            fun pick(d: LocalDate) { pickedDue = if (pickedDue == d) null else d; open = null }
                            val known = listOf(today to cfg.t("Today", "Oggi"), today.plusDays(1) to cfg.t("Tomorrow", "Domani"), today.plusDays(7) to cfg.t("In a week", "Tra una settimana"))
                            known.forEach { (d, label) -> Key(label, accent, label = label, on = due == d) { pick(d) } }
                            val other = due?.takeIf { d -> known.none { it.first == d } }
                            Key(cfg.t("Pick a date", "Scegli la data"), accent, Glyph.CALENDAR, other?.let { dayLabel(it, cfg) } ?: cfg.t("Other…", "Altro…"), on = other != null) {
                                pickDate(due ?: today) { pickedDue = it; open = null }
                            }
                            if (pickedDue != null) Key(cfg.t("No date", "Senza data"), accent, Glyph.CLOSE, tint = Ink.muted) { pickedDue = null; open = null }
                        }
                        Panel.TIME -> Choices {
                            val known = listOf("09:00", "13:00", "18:00", "21:00")
                            known.forEach { t -> Key(t, accent, label = t, on = time == t) { pickedTime = if (pickedTime == t) null else t; open = null } }
                            val other = time?.takeIf { it !in known }
                            Key(cfg.t("Pick a time", "Scegli l'ora"), accent, Glyph.CLOCK, other ?: cfg.t("Other…", "Altro…"), on = other != null) {
                                pickTime { pickedTime = it; open = null }
                            }
                            if (pickedTime != null) Key(cfg.t("No time", "Senza ora"), accent, Glyph.CLOSE, tint = Ink.muted) { pickedTime = null; open = null }
                        }
                        Panel.PRIORITY -> Choices {
                            PRIORITIES.forEach { (p, glyph, label) ->
                                val name = cfg.t(label.first, label.second)
                                Key(name, accent, glyph, name, on = priority == p, tint = tintOf(p, palette)) {
                                    pickedPriority = if (pickedPriority == p) TaskPriority.NONE else p
                                    open = null
                                }
                            }
                        }
                        Panel.CATEGORY -> Choices {
                            val art = remember { WidgetArt(this@QuickSheetActivity, palette) }
                            categories.forEach { k ->
                                Key(k.name, accent, label = k.name, on = category == k.icon, image = art.icon(k.icon, 17f, Ink.text.toArgb())) {
                                    category = if (category == k.icon) "" else k.icon
                                    open = null
                                }
                            }
                            // a new one needs an icon to choose: that is done in the app
                            if (categories.isEmpty()) Text(cfg.t("Create categories in the app", "Le categorie si creano nell'app"), color = Ink.muted, fontSize = 13.5.sp)
                        }
                        null -> Spacer(Modifier.fillMaxWidth())
                    }
                }
                if (todo != null) Column {
                    own.forEach { t ->
                        Line(Glyph.BOX, MarkdownParser.displayText(t.text), Modifier.padding(start = ((t.depth - todo.depth - 1) * 16).dp)) { setContent { Editor(t, false) } }
                    }
                    added.toList().forEach { t -> Line(Glyph.BOX, t, off = { added.remove(t) }) }
                    Row(Modifier.fillMaxWidth().height(44.dp).padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(Glyph.PLUS, color = Ink.muted, fontSize = 14.sp, fontFamily = Glyph.font(this@QuickSheetActivity), modifier = Modifier.width(27.dp))
                        BasicTextField(
                            subtask, { subtask = it }, Modifier.weight(1f), singleLine = true, cursorBrush = SolidColor(Ink.on),
                            textStyle = TextStyle(color = Ink.text, fontSize = 15.sp),
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = {
                                if (subtask.text.isBlank()) save() else { added += subtask.text.trim(); subtask = TextFieldValue("") }
                            }),
                            decorationBox = { field -> Box { if (subtask.text.isEmpty()) Text(cfg.t("Add a subtask…", "Aggiungi subtask…"), color = Ink.muted, fontSize = 15.sp); field() } },
                        )
                    }
                    var picking by remember(todo) { mutableStateOf(false) }
                    Line(
                        Glyph.NEST, under?.let { MarkdownParser.displayText(it.text) } ?: cfg.t("Put under another task", "Metti sotto un'altra attività"),
                        quiet = under == null, off = if (under == null) null else ({ under = null }),
                    ) { picking = !picking }
                    AnimatedVisibility(picking) {
                        Column {
                            var search by remember { mutableStateOf(TextFieldValue("")) }
                            Field(search, cfg.t("Find a task…", "Cerca un'attività…"), { search = it }, Modifier.fillMaxWidth().padding(vertical = 4.dp), size = 14.sp)
                            val hits = all.filter { t -> !t.done && t.raw != todo.raw && own.none { it.raw == t.raw } && MarkdownParser.displayText(t.text).contains(search.text.trim(), true) }
                            Column(Modifier.heightIn(max = 190.dp).verticalScroll(rememberScrollState())) {
                                hits.take(40).forEach { t ->
                                    Line(null, MarkdownParser.displayText(t.text), Modifier.padding(start = (t.depth * 14).dp)) { under = t; picking = false }
                                }
                                if (hits.isEmpty()) Line(null, cfg.t("No tasks", "Nessuna attività"), quiet = true)
                            }
                        }
                    }
                }
                if (todo != null || media.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    media.toList().forEach { path -> Attachment(path, cfg) { media -= path } }
                    if (todo != null) AddTile(cfg.t("Attach media", "Allega media")) { attach { media += it } }
                }
            }
            if (todo != null) Row(Modifier.fillMaxWidth().padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                TextAction(cfg.t("Cancel", "Annulla"), accent) { close() }
                TextAction(cfg.t("Save", "Salva"), accent, strong = true) { save() }
            }
        }
    }

    /** A line of the sheet, as in the app's: a quiet glyph and a name; [off] puts a cross at its end. */
    @Composable
    private fun Line(glyph: String?, text: String, modifier: Modifier = Modifier, quiet: Boolean = false, off: (() -> Unit)? = null, onClick: (() -> Unit)? = null) = Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .height(44.dp).padding(horizontal = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (glyph != null) Text(glyph, color = Ink.muted, fontSize = 14.sp, fontFamily = Glyph.font(this@QuickSheetActivity), modifier = Modifier.width(27.dp))
        Text(text, color = if (quiet) Ink.muted else Ink.text, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        if (off != null) Box(Modifier.size(44.dp).clickable(role = Role.Button, onClick = off), contentAlignment = Alignment.Center) {
            Text(Glyph.CLOSE, color = Ink.muted, fontSize = 14.sp, fontFamily = Glyph.font(this@QuickSheetActivity))
        }
    }

    /** The dashed tile that attaches something, last in the row of attachments. */
    @Composable
    private fun AddTile(name: String, onClick: () -> Unit) = Box(
        Modifier.size(72.dp).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClickLabel = name, onClick = onClick).semantics { contentDescription = name }
            .drawBehind {
                drawRoundRect(Ink.line, style = Stroke(1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx()))), cornerRadius = CornerRadius(12.dp.toPx()))
            },
        contentAlignment = Alignment.Center,
    ) { Text(Glyph.CLIP, color = Ink.muted, fontSize = 20.sp, fontFamily = Glyph.font(this@QuickSheetActivity)) }

    /** An attachment: its picture (or its name), which opens it, and a cross to take it off. */
    @Composable
    private fun Attachment(path: String, cfg: ListConfig, remove: () -> Unit) {
        val thumb by produceState<Bitmap?>(null, path) { value = withContext(Dispatchers.IO) { Thumbs.of(this@QuickSheetActivity, path) } }
        // looked up at once: asking the vault takes a while, and a tap should not wait for it
        val file = remember(path) { lifecycleScope.async(Dispatchers.IO) { runCatching { VaultRepository(this@QuickSheetActivity).mediaFile(path) }.getOrNull() } }
        val shape = RoundedCornerShape(12.dp)
        Box(Modifier.height(72.dp).widthIn(min = 72.dp).clip(shape).background(Ink.key).border(1.dp, Ink.line, shape)
            .clickable(role = Role.Button, onClickLabel = cfg.t("Open", "Apri")) { show(file) }) {
            thumb?.let { Image(it.asImageBitmap(), path.substringAfterLast('/'), Modifier.size(72.dp), contentScale = ContentScale.Crop) }
                ?: Text(path.substringAfterLast('/').take(22), color = Ink.muted, fontSize = 13.sp, modifier = Modifier.align(Alignment.Center).padding(start = 14.dp, end = 34.dp))
            // the cross looks small, its tap area doesn't
            Box(
                Modifier.align(Alignment.TopEnd).size(34.dp).clickable(role = Role.Button, onClickLabel = cfg.t("Remove", "Rimuovi")) { Haptic.tick(this@QuickSheetActivity); remove() }
                    .semantics { contentDescription = cfg.t("Remove", "Rimuovi") },
                contentAlignment = Alignment.Center,
            ) {
                Box(Modifier.size(20.dp).clip(RoundedCornerShape(10.dp)).background(Color(0xB3151517)), contentAlignment = Alignment.Center) {
                    Text(Glyph.CLOSE, color = Ink.text, fontSize = 11.sp, fontFamily = Glyph.font(this@QuickSheetActivity))
                }
            }
        }
    }

    private fun show(found: Deferred<DocumentFile?>) {
        lifecycleScope.launch {
            val file = found.await() ?: return@launch
            runCatching { startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(file.uri, file.type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
        }
    }

    /** A tab like the app's: only the one you are on is filled. */
    @Composable
    private fun Tab(label: String, on: Boolean, accent: Color, onClick: () -> Unit) {
        val source = remember { MutableInteractionSource() }
        Box(
            Modifier.springy(source, 0.93f).clip(RoundedCornerShape(11.dp)).background(if (on) accent else Color.Transparent)
                .selectable(on, source, null, role = Role.Tab, onClick = onClick).height(42.dp).padding(horizontal = 16.dp),
            contentAlignment = Alignment.Center,
        ) { Text(label, color = if (on) Ink.text else Ink.muted, fontSize = 15.sp) }
    }

    @Composable
    private fun Choices(content: @Composable RowScope.() -> Unit) = Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp), content = content,
    )

    private enum class Panel { DATE, TIME, PRIORITY, CATEGORY }

    private val categories by lazy { MarkdownParser.habitCategories(TrackerStore.data(this)) }

    private val PRIORITIES = listOf(
        Triple(TaskPriority.HIGHEST, Glyph.HIGHEST, "Highest" to "Massima"),
        Triple(TaskPriority.HIGH, Glyph.HIGH, "High" to "Alta"),
        Triple(TaskPriority.LOW, Glyph.LOW, "Low" to "Bassa"),
        Triple(TaskPriority.LOWEST, Glyph.LOWEST, "Lowest" to "Minima"),
    )

    private fun tintOf(p: TaskPriority, palette: Palette) = palette.priority(p)?.let { Color(it) }

    /* ---- attachments ---- */
    private var picking = false
    private var onAttached: (String) -> Unit = {}
    private val picker = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        picking = false
        lifecycleScope.launch {
            for (uri in uris) {
                val path = withContext(Dispatchers.IO) { runCatching { copyToVault(uri) }.getOrDefault("") }
                if (path.isNotEmpty()) onAttached(path)
            }
        }
    }

    private fun attach(done: (String) -> Unit) {
        onAttached = done
        picking = true
        picker.launch(arrayOf("image/*", "video/*", "audio/*", "application/pdf"))
    }

    private fun copyToVault(uri: Uri): String {
        val name = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "attachment"
        val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return ""
        return VaultRepository(this).attachMedia(name, bytes)
    }

    private fun shortDay(d: LocalDate, today: LocalDate, cfg: ListConfig) = when (d) {
        today -> cfg.t("Today", "Oggi")
        today.plusDays(1) -> cfg.t("Tomorrow", "Domani")
        else -> d.format(DateTimeFormatter.ofPattern("d MMM", if (cfg.italian) Locale.ITALIAN else Locale.ENGLISH))
    }

    /** The rows of the widget move once this sheet is out of the way. */
    private fun editTasks(op: (String) -> String) {
        Fold.hold(this, LEAVE_MS.toLong())
        TrackerStore.edit(this, "todo", op)
    }

    private fun addHabit(name: String, category: String) {
        val data = TrackerStore.data(this)
        val taken = (data.habits + data.badHabits).map { it.id }.toSet()
        val base = MarkdownParser.slugifyHabitId(name)
        val id = generateSequence(1) { it + 1 }.map { if (it == 1) base else "$base-$it" }.first { it !in taken }
        TrackerStore.edit(this, "habits") { MarkdownParser.addHabitToFrontmatter(it, id, name, icon = category) }
    }

    private fun dayLabel(d: LocalDate, cfg: ListConfig) =
        d.format(DateTimeFormatter.ofPattern("EEE d MMM", if (cfg.italian) Locale.ITALIAN else Locale.ENGLISH))

    private fun pickDate(from: LocalDate, onPick: (LocalDate) -> Unit) = DatePickerDialog(
        this, R.style.Theme_Xyzlog_Dialog,
        { _, y, m, d -> onPick(LocalDate.of(y, m + 1, d)) }, from.year, from.monthValue - 1, from.dayOfMonth,
    ).show()

    private fun pickTime(onPick: (String) -> Unit) {
        val now = LocalTime.now().plusHours(1)
        TimePickerDialog(
            this, R.style.Theme_Xyzlog_Dialog,
            { _, h, m -> onPick("%02d:%02d".format(h, m)) }, now.hour, 0, DateFormat.is24HourFormat(this),
        ).show()
    }
}
