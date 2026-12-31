package dev.simol.xyzlog.link

import org.junit.Assert.assertEquals
import org.junit.Test

class WireTest {
    /** The same number as in `link.rs`: both sides must make one key out of one code. */
    @Test
    fun aCodeBecomesTheSameKeyAsOnThePc() = assertEquals("21e816494816176591bc5954b281dc50b123e7b37913049aa6745e1b15e9bcd1", Wire.stretch("2345ABCD", 1000))

    @Test
    fun theKeyTakesThePlaceOfTheOldOne() {
        val key = "0123456789abcdef"
        val doc = "---\nhabits:\n  - id: a\n---\n\n# Habits\nlink: not this\n"
        val once = Wire.withKey(doc, key)
        assertEquals("---\nlink: $key\nhabits:\n  - id: a\n---\n\n# Habits\nlink: not this\n", once)
        assertEquals(once, Wire.withKey(once.replaceFirst(key, "f".repeat(32)), key))
        assertEquals(once.replace("\n", "\r\n"), Wire.withKey(doc.replace("\n", "\r\n"), key))
        assertEquals(key, Wire.keyOf(Wire.withKey("# Habits\n", key)))
    }
}
