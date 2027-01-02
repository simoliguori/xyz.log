package dev.simol.xyzlog.widget

import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.enableEdgeToEdge
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import dev.simol.xyzlog.R
import dev.simol.xyzlog.data.Prefs
import kotlinx.coroutines.launch

/** The look shared by the sheets that the widgets open: the app's own colours (`styles.css`, `:root`). */
internal object Ink {
    val sheet = Color(0xFF1B1B1E)
    val raised = Color(0xFF222226)
    val text = Color(0xFFE3E3E5)
    val muted = Color(0xFF8B8B91)
    val on = Color(0xFFD9D9DD)
    val danger = Color(0xFFC76A6A)
    /** keys and fields, as in the app: `--xl-bg2` and `--xl-border` */
    val key = Color(0xFF1B1B1E)
    val line = Color(0xFF333338)
}

/** A see-through screen with a [BottomSheet]. The system must not move it: only its panel does. */
abstract class SheetActivity : ComponentActivity() {
    internal var open by mutableStateOf(true)

    /** the app's accent, whatever the widgets use */
    internal val accent: Color by lazy { Color(android.graphics.Color.parseColor(Prefs(this).appAccent.ifEmpty { "#5C5C62" })) }

    /** Lets the panel slide away, then finishes. */
    fun close() { open = false }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 34) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, 0, 0)
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
        }
    }

    @Suppress("DEPRECATION")
    override fun finish() {
        super.finish()
        if (Build.VERSION.SDK_INT < 34) overridePendingTransition(0, 0)
    }
}

/** How long a sheet takes to leave. */
internal const val LEAVE_MS = 200

private val EASE = CubicBezierEasing(.22f, 1f, .36f, 1f)
private val LEAVE = CubicBezierEasing(.4f, 0f, 1f, 1f)
private val SHEET = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp)

/**
 * A panel at the bottom of an otherwise see-through screen; tapping above it closes it. The screen
 * darkens where it is and only the panel moves, with the app's own look and timing (`styles.css`,
 * bottom sheets). [scrim]: how dark the rest gets.
 */
@Composable
internal fun SheetActivity.BottomSheet(scrim: Float = .5f, content: @Composable ColumnScope.() -> Unit) {
    val shown = remember { MutableTransitionState(false) }
    shown.targetState = open
    if (shown.isIdle && !shown.currentState && !open) LaunchedEffect(Unit) { finish() }
    val dark = remember { Animatable(0f) }
    LaunchedEffect(open) { dark.animateTo(if (open) scrim else 0f, tween(if (open) 220 else LEAVE_MS)) }
    BackHandler { close() }
    Box(
        Modifier.fillMaxSize().drawBehind { drawRect(Color.Black, alpha = dark.value) }
            .clickable(remember { MutableInteractionSource() }, null, onClickLabel = "Close", onClick = ::close),
        contentAlignment = Alignment.BottomCenter,
    ) {
        AnimatedVisibility(
            shown,
            enter = slideInVertically(tween(340, easing = EASE)) { it },
            exit = slideOutVertically(tween(LEAVE_MS, easing = LEAVE)) { it },
        ) {
            Column(
                Modifier.imePadding().widthIn(max = 560.dp).fillMaxWidth()
                    // a hairline along the top edge
                    .clip(SHEET).background(Ink.line).padding(top = 1.dp)
                    .clip(SHEET).background(Ink.sheet)
                    .clickable(remember { MutableInteractionSource() }, null) {}
                    .navigationBarsPadding()
                    .padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 14.dp),
                content = content,
            )
        }
    }
}

/** A sheet's title, in the app's own heading type. */
@Composable
internal fun SheetTitle(text: String, accent: Color, modifier: Modifier = Modifier) = Text(
    text, color = lerp(accent, Color.White, .5f), fontSize = 18.sp, fontFamily = HEAD, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = modifier,
)

private val HEAD = FontFamily(Font(R.font.roboto_mono))

/** One of a few choices side by side: the chosen one is filled, like the app's tabs. */
@Composable
internal fun Chip(label: String, on: Boolean, accent: Color, onClick: () -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    val source = remember { MutableInteractionSource() }
    val fill by animateColorAsState(if (on) accent else Ink.key, tween(140), label = "chip")
    val context = LocalContext.current
    Box(
        Modifier.springy(source, 0.93f).clip(shape).background(fill).border(1.dp, if (on) accent else Ink.line, shape)
            .clickable(source, null, role = Role.Button) { Haptic.tick(context); onClick() }
            .height(40.dp).padding(horizontal = 13.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = if (on) Ink.text else Ink.muted, fontSize = 14.sp, maxLines = 1) }
}

/** The buttons at the foot of a sheet: the one that does it is filled ([strong]), the others are not. */
@Composable
internal fun TextAction(label: String, accent: Color, strong: Boolean = false, onClick: () -> Unit) {
    val shape = RoundedCornerShape(12.dp)
    val source = remember { MutableInteractionSource() }
    val context = LocalContext.current
    Box(
        Modifier.springy(source, 0.94f).clip(shape).background(if (strong) accent else Ink.raised)
            .border(1.dp, if (strong) accent else Ink.line, shape)
            .clickable(source, null, role = Role.Button) { Haptic.tick(context); onClick() }
            .height(48.dp).padding(horizontal = 20.dp),
        contentAlignment = Alignment.Center,
    ) { Text(label, color = Ink.text, fontSize = 14.5.sp, maxLines = 1) }
}

/** The app's switch (`.xl-set-toggle`). */
@Composable
internal fun Switch(on: Boolean, accent: Color) {
    val at by animateFloatAsState(if (on) 1f else 0f, tween(180), label = "switch")
    Box(
        Modifier.size(42.dp, 24.dp).clip(CircleShape).background(lerp(Ink.raised, accent, at))
            .border(1.dp, lerp(Ink.line, accent, at), CircleShape).padding(3.dp),
        contentAlignment = Alignment.CenterStart,
    ) { Box(Modifier.graphicsLayer { translationX = 18.dp.toPx() * at }.size(18.dp).background(Ink.text, CircleShape)) }
}

/** A field to write in, as in the app: what is written stands in the middle of it, and it grows with it. */
@Composable
internal fun Field(
    value: TextFieldValue, hint: String, change: (TextFieldValue) -> Unit, modifier: Modifier = Modifier,
    size: TextUnit = 16.sp, tall: Boolean = false, look: VisualTransformation = VisualTransformation.None, done: (() -> Unit)? = null,
) {
    var focused by remember { mutableStateOf(false) }
    val shape = RoundedCornerShape(12.dp)
    val edge by animateColorAsState(if (focused) Ink.on else Ink.line, tween(140), label = "edge")
    // without the font's own margins, or the words sit lower than the middle
    val style = TextStyle(color = Ink.text, fontSize = size, lineHeight = size * 1.4f, platformStyle = PlatformTextStyle(includeFontPadding = false))
    BasicTextField(
        value = value, onValueChange = change,
        modifier = modifier.onFocusChanged { focused = it.isFocused }.clip(shape).background(Ink.key).border(if (focused) 1.5.dp else 1.dp, edge, shape)
            .heightIn(min = if (tall) 64.dp else 50.dp, max = 160.dp).padding(horizontal = 13.dp, vertical = 11.dp),
        textStyle = style, cursorBrush = SolidColor(Ink.on), visualTransformation = look,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = if (done != null) ImeAction.Done else ImeAction.Default),
        keyboardActions = KeyboardActions(onDone = { done?.invoke() }),
        decorationBox = { field ->
            Box(contentAlignment = if (tall) Alignment.TopStart else Alignment.CenterStart) {
                if (value.text.isEmpty()) Text(hint, style = style, color = Ink.muted)
                field()
            }
        },
    )
}

/** Sinks under the finger at once and springs back: the app's `press.ts`, for the sheets. */
internal fun Modifier.springy(source: InteractionSource, depth: Float = 0.88f): Modifier = composed {
    val scale = remember { Animatable(1f) }
    LaunchedEffect(source) {
        source.interactions.collect {
            // one after the other, so that even the quickest tap is seen going down
            if (it is PressInteraction.Press) scale.animateTo(depth, tween(70))
            else if (it is PressInteraction.Release || it is PressInteraction.Cancel) launch { scale.animateTo(1f, spring(0.42f, 520f)) }
        }
    }
    graphicsLayer { scaleX = scale.value; scaleY = scale.value }
}

/** The app's UI glyphs (Symbols Nerd Font, already there for the web UI); see `nf.ts`. */
internal object Glyph {
    const val BACK = "\uf053"
    const val ON = "\uf054"
    const val CALENDAR = "\uf073"
    const val CLOCK = "\uf017"
    const val PRIORITY = "\uf0cb"
    const val CLIP = "\uf0c6"
    const val TRASH = "\uf1f8"
    const val PLUS = "\uf067"
    const val HIGHEST = "\uf102"
    const val HIGH = "\uf106"
    const val LOW = "\uf107"
    const val LOWEST = "\uf103"
    const val LINK = "\uf08e"
    const val CLOSE = "\uf00d"
    const val SORT = "\uf160"
    const val PIN = "\uf08d"
    const val BOX = "\uf096"
    const val NEST = "\uf149"
    const val FILE = "\uf15b"

    private var family: FontFamily? = null
    fun font(context: Context) = family
        ?: FontFamily(Font("webui/fonts/SymbolsNerdFontMono-Regular.ttf", context.assets)).also { family = it }
}

/**
 * A key of the composer, with the app's look and a thumb's size: a glyph, a label or both.
 * [on] fills it with the accent.
 */
@Composable
internal fun Key(
    name: String, accent: Color, glyph: String? = null, label: String? = null, on: Boolean = false,
    tint: Color? = null, modifier: Modifier = Modifier, image: Bitmap? = null, onClick: () -> Unit,
) {
    val context = LocalContext.current
    val source = remember { MutableInteractionSource() }
    val fill by animateColorAsState(if (on) accent else Ink.key, tween(140), label = "key")
    val shape = RoundedCornerShape(12.dp)
    Row(
        modifier.springy(source).height(48.dp).widthIn(min = 50.dp)
            .clip(shape).background(fill).border(1.dp, if (on) accent else Ink.line, shape)
            .clickable(source, null, role = Role.Button, onClickLabel = name) { Haptic.tick(context); onClick() }
            .semantics { contentDescription = name }
            .padding(horizontal = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(9.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (image != null) Image(image.asImageBitmap(), null, Modifier.size(18.dp))
        if (glyph != null) Text(glyph, color = tint ?: Ink.text, fontSize = 18.sp, fontFamily = Glyph.font(context), maxLines = 1)
        if (label != null) Text(label, color = Ink.text, fontSize = 14.sp, maxLines = 1)
    }
}
