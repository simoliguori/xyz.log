package dev.simol.xyzlog.data

/**
 * Three-way, line-based merge for the tracker files. Kotlin mirror of
 * `apps/windows-widget/src-tauri/src/merge.rs`: both are checked against
 * `packages/core/test/fixtures/merge.json`, so change them together.
 */
object Merge {
    private const val MAX_CELLS = 4_000_000L

    private class Edit(n: Int) {
        val keep = BooleanArray(n)
        /** lines inserted before base line i (the last slot is the end of the file) */
        val ins = Array(n + 1) { mutableListOf<String>() }
    }

    private fun lines(s: String): List<String> = s.split('\n').map { it.removeSuffix("\r") }

    private val FIELD = Regex("""^\s+(\w+):""")
    private val LOG_DATE = Regex("""^\d{4}-.{5}""")

    /** What a line is about, ignoring its state; empty when it can't be told. */
    private fun key(line: String): String {
        val t = line.trimStart()
        if (t.startsWith("- [ ] ") || t.startsWith("- [x] ") || t.startsWith("- [X] ")) {
            val rest = t.substring(6)
            if (LOG_DATE.containsMatchIn(rest)) return ""
            val words = mutableListOf<String>()
            var skip = false
            for (w in rest.split(' ', '\t').filter { it.isNotEmpty() }) {
                if (skip) { skip = false; continue }
                when (w) {
                    "📅", "✅", "⏰", "🆔" -> skip = true
                    "🔺", "⏫", "🔼", "🔽", "⏬" -> {}
                    else -> words.add(w)
                }
            }
            return "task:" + words.joinToString(" ")
        }
        if (!t.startsWith("-")) FIELD.find(line)?.let { return "field:" + it.groupValues[1] }
        return ""
    }

    private fun isDone(line: String): Boolean =
        line.trimStart().let { it.startsWith("- [x] ") || it.startsWith("- [X] ") }

    /** Matching index pairs (longest common subsequence). */
    private fun lcs(a: List<String>, b: List<String>): List<IntArray> {
        var pre = 0
        while (pre < a.size && pre < b.size && a[pre] == b[pre]) pre++
        var suf = 0
        while (suf < a.size - pre && suf < b.size - pre && a[a.size - 1 - suf] == b[b.size - 1 - suf]) suf++
        val out = ArrayList<IntArray>()
        for (i in 0 until pre) out.add(intArrayOf(i, i))
        val n = a.size - pre - suf
        val m = b.size - pre - suf
        if (n.toLong() * m <= MAX_CELLS) {
            val w = m + 1
            val t = IntArray((n + 1) * w)
            for (i in n - 1 downTo 0) for (j in m - 1 downTo 0) {
                t[i * w + j] = if (a[pre + i] == b[pre + j]) t[(i + 1) * w + j + 1] + 1
                else maxOf(t[(i + 1) * w + j], t[i * w + j + 1])
            }
            var i = 0
            var j = 0
            while (i < n && j < m) {
                if (a[pre + i] == b[pre + j]) { out.add(intArrayOf(pre + i, pre + j)); i++; j++ }
                else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++
                else j++
            }
        } else {
            val at = HashMap<String, MutableList<Int>>()
            for (j in 0 until m) at.getOrPut(b[pre + j]) { mutableListOf() }.add(j)
            var next = 0
            for (i in 0 until n) {
                val j = at[a[pre + i]]?.firstOrNull { it >= next } ?: continue
                out.add(intArrayOf(pre + i, pre + j))
                next = j + 1
            }
        }
        for (k in 0 until suf) out.add(intArrayOf(a.size - suf + k, b.size - suf + k))
        return out
    }

    private fun edits(base: List<String>, x: List<String>): Edit {
        val e = Edit(base.size)
        var i = 0
        var j = 0
        for ((pi, pj) in lcs(base, x).map { it[0] to it[1] } + (base.size to x.size)) {
            // a rewritten line goes back to the slot of the line it replaces
            var slot = i
            for (l in x.subList(j, pj)) {
                val k = key(l)
                if (k.isNotEmpty()) (slot until pi).firstOrNull { key(base[it]) == k }?.let { slot = it }
                e.ins[slot].add(l)
            }
            if (pi < base.size) e.keep[pi] = true
            i = pi + 1
            j = pj + 1
        }
        return e
    }

    /** Group a line with the indented ones that belong to it. */
    private fun blocks(ls: List<String>): MutableList<List<String>> {
        val out = mutableListOf<MutableList<String>>()
        for (l in ls) {
            val head = (l.isNotEmpty() && !l[0].isWhitespace()) || l.trimStart().startsWith("-")
            val last = out.lastOrNull()
            if (!head && l.isNotBlank() && last != null && last[0].trimStart().startsWith("-")) last.add(l)
            else out.add(mutableListOf(l))
        }
        return out.toMutableList()
    }

    /** Both sides' insertions in one slot: everything from [a], then what only [b] has. */
    private fun union(a: List<String>, b: List<String>): List<String> {
        if (b.isEmpty() || a == b) return a
        val out = blocks(a)
        val free = BooleanArray(out.size) { true }
        val extra = mutableListOf<List<String>>()
        for (block in blocks(b)) {
            val same = free.indices.firstOrNull { free[it] && out[it] == block }
            if (same != null) { free[same] = false; continue }
            val k = key(block[0])
            val twin = free.indices.firstOrNull { free[it] && k.isNotEmpty() && key(out[it][0]) == k }
            if (twin == null) { extra.add(block); continue }
            free[twin] = false
            // one task (or field) edited on both sides: done wins, then the incoming one
            if (!isDone(out[twin][0]) || isDone(block[0])) out[twin] = block
        }
        return (out + extra).flatten()
    }

    /** Merge [a] (this device) and [b] (incoming) given their last common content. */
    fun merge3(base: String?, a: String, b: String): String {
        if (a == b || base == b) return a
        if (base == a) return b
        val la = lines(a)
        val lb = lines(b)
        val lbase = if (base != null) lines(base) else lcs(la, lb).map { la[it[0]] }
        val ea = edits(lbase, la)
        val eb = edits(lbase, lb)
        val out = ArrayList<String>(maxOf(la.size, lb.size))
        for (i in 0..lbase.size) {
            out.addAll(union(ea.ins[i], eb.ins[i]))
            if (i < lbase.size && ea.keep[i] && eb.keep[i]) out.add(lbase[i])
        }
        return out.joinToString(if (a.contains("\r\n")) "\r\n" else "\n")
    }
}
