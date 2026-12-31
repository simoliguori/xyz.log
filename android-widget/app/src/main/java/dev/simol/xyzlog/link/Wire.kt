package dev.simol.xyzlog.link

import org.json.JSONObject
import java.io.DataInputStream
import java.io.IOException
import java.net.Socket
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/** Crypto and framing of the PC link. Mirror of `src-tauri/src/link.rs`: change both. */
internal object Wire {
    const val PORT = 47821
    private const val MAX_FRAME = 16 * 1024 * 1024

    /** The key in the frontmatter of Habits.md (`link: …`), put there by the PC app. */
    fun keyOf(habits: String): String? {
        val lines = habits.lineSequence().iterator()
        if (!lines.hasNext() || lines.next().trimEnd() != "---") return null
        return lines.asSequence().takeWhile { it.trimEnd() != "---" }
            .filter { it.startsWith("link:") }
            .map { it.removePrefix("link:").trim().trim('"') }
            .filter { it.length >= 16 }
            .minOrNull()
    }

    /** The habits file with this key in place of the one it had. */
    fun withKey(habits: String, key: String): String {
        val lines = habits.split('\n')
        val nl = if (lines[0].endsWith('\r')) "\r\n" else "\n"
        val end = lines.drop(1).indexOfFirst { it.trimEnd() == "---" } + 1
        if (lines[0].trimEnd() != "---" || end == 0) return "---${nl}link: $key${nl}habits:${nl}---$nl$nl$habits"
        val kept = lines.subList(1, end).filterNot { it.startsWith("link:") }
        return (listOf(lines[0], "link: $key" + nl.dropLast(1)) + kept + lines.drop(end)).joinToString("\n")
    }

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray =
        Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(data) }

    /** HKDF-SHA256 with a 32-byte output, so a single expand block. */
    private fun derive(ikm: ByteArray, salt: ByteArray, info: String): ByteArray =
        hmac(hmac(salt, ikm), info.toByteArray() + 1)

    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

    fun hash(s: String): String = hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray(Charsets.UTF_8)))

    class Secret(vaultKey: String) {
        private val salt = "xyz.log/link/1".toByteArray()
        val key: ByteArray = derive(vaultKey.toByteArray(), salt, "key")
        /** public name of the pairing, used for discovery */
        val id: String = hex(derive(key, salt, "id").copyOf(8))
    }

    /** PBKDF2: the code is short and its public name goes around the network. */
    fun stretch(code: String, rounds: Int): String = hex(
        SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
            .generateSecret(PBEKeySpec(code.toCharArray(), "xyz.log/pair/1".toByteArray(), rounds, 256)).encoded,
    )

    /** What the code shown by the PC protects: the one exchange in which it hands its key over. */
    fun fromCode(code: String) = Secret(stretch(code, 200_000))

    private class Box(key: ByteArray, private val mode: Int) {
        private val key = SecretKeySpec(key, "AES")
        private var n = 0L
        fun run(data: ByteArray): ByteArray {
            val nonce = ByteBuffer.allocate(12).putInt(0).putLong(n++).array()
            return Cipher.getInstance("AES/GCM/NoPadding").run {
                init(mode, key, GCMParameterSpec(128, nonce))
                doFinal(data)
            }
        }
    }

    /** One authenticated connection, seen from the phone. */
    class Conn(private val sock: Socket, secret: Secret) {
        private val input = DataInputStream(sock.getInputStream().buffered())
        private val out = sock.getOutputStream()
        private val seal: Box
        private val open: Box
        private var proven = false

        init {
            sock.tcpNoDelay = true
            val mine = ByteArray(16).also { SecureRandom().nextBytes(it) }
            out.write(mine)
            out.flush()
            val theirs = ByteArray(16).also { input.readFully(it) }
            val salt = theirs + mine
            seal = Box(derive(secret.key, salt, "phone>pc"), Cipher.ENCRYPT_MODE)
            open = Box(derive(secret.key, salt, "pc>phone"), Cipher.DECRYPT_MODE)
        }

        @Synchronized
        fun send(m: JSONObject) {
            val ct = seal.run(m.toString().toByteArray(Charsets.UTF_8))
            out.write(ByteBuffer.allocate(4 + ct.size).putInt(ct.size).put(ct).array())
            out.flush()
        }

        fun recv(): JSONObject {
            val len = input.readInt()
            // until the other side has proven it knows the key, don't allocate much for it
            if (len < 16 || len > (if (proven) MAX_FRAME else 4096)) throw IOException("bad frame")
            val plain = open.run(ByteArray(len).also { input.readFully(it) })
            proven = true
            return JSONObject(String(plain, Charsets.UTF_8))
        }

        fun close() = runCatching { sock.close() }
    }
}
