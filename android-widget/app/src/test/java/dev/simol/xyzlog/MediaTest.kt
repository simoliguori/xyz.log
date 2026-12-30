package dev.simol.xyzlog

import dev.simol.xyzlog.data.MarkdownParser
import org.junit.Assert.assertEquals
import org.junit.Test

class MediaTest {
    @Test fun findsEveryAttachment() {
        val text = "ciao ![[attachments/a b.png]] e ![x](foto/uno.jpg) ![[c.pdf|nome]] fine"
        assertEquals(listOf("attachments/a b.png", "foto/uno.jpg", "c.pdf"), MarkdownParser.media(text))
        assertEquals("ciao e fine", MarkdownParser.withoutMedia(text))
    }

    @Test fun leavesLinksAlone() {
        val text = "vedi [[nota]] e [sito](https://a.it)"
        assertEquals(emptyList<String>(), MarkdownParser.media(text))
        assertEquals(text, MarkdownParser.withoutMedia(text))
    }
}
