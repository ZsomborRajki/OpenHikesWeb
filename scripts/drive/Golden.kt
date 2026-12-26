// Standalone JVM check against the Android draft. Read only the ten synthetic cases.
import app.openhikes.core.common.sync.DriveHike
import app.openhikes.core.common.sync.DriveHikeCodec
import app.openhikes.core.common.backup.ArchivedHike
import app.openhikes.core.common.backup.ArchivedRoutePoint
import app.openhikes.core.common.backup.ArchivedRouteStyle
import app.openhikes.core.common.backup.ArchivedWalk
import app.openhikes.core.testing.EnglishHikeTitleWords
import app.openhikes.core.model.RouteBoundary
import java.io.File
import java.io.IOException
import java.util.Base64

fun main() {
    val codec = DriveHikeCodec(EnglishHikeTitleWords)
    val trail = ArchivedHike(
        "route", "Hügelweg", distanceMeters = 72.0, dateEpochMillis = 12L,
        route = listOf(
            ArchivedRoutePoint(43.2, 17.3),
            ArchivedRoutePoint(43.2, 17.301, boundary = RouteBoundary.PAUSED)
        )
    )
    val first = DriveHike.changed(trail.id, trail, null, "phone")
    fun edit(writer: String, value: ArchivedHike?) =
        DriveHike.changed(trail.id, value, first.version, writer)
    fun walk(id: String) = ArchivedWalk(id, 50L, 100L, 10.0, 5.0)
    val a = edit("phone", trail.copy(customName = "Day one", walks = listOf(walk("second"))))
    val b = edit("web", trail.copy(style = ArchivedRouteStyle(widthDp = 5.0), walks = listOf(walk("first"))))
    val c = edit("web", trail.copy(customName = "Hill"))
    val removed = edit("laptop", null)
    val duplicate = edit("other", trail.copy(walks = listOf(walk("second").copy(distanceMeters = 99.0))))
    val joined = DriveHike.merge(listOf(a, b, first))
    val survivor = DriveHike.merge(listOf(removed, a, first))
    check(DriveHike.merge(listOf(first, removed)) == removed)
    check(DriveHike.merge(listOf(b, a)) == joined)
    check(DriveHike.merge(listOf(joined, b, first, a, joined)) == joined)
    check(runCatching { DriveHike.merge(listOf(a, duplicate)) }.exceptionOrNull() is IOException)
    val cases = mapOf(
        "initial" to first, "name" to a, "style" to b, "otherName" to c, "delete" to removed,
        "collision" to duplicate, "joined" to joined, "survivor" to survivor,
        "sameField" to DriveHike.merge(listOf(c, a)),
        "finalDelete" to DriveHike.changed(trail.id, null, survivor.version, "web")
    )
    val web = generateSequence(::readlnOrNull).associate {
        val (key, bytes) = it.split(' ')
        key to Base64.getDecoder().decode(bytes)
    }
    check(web.keys == cases.keys)
    for ((key, record) in cases) {
        check(codec.decode(trail.id, codec.encode(record)) == record)
        check(codec.decode(trail.id, File("scripts/drive/fixtures/$key.json.gz").readBytes()) == record)
        check(codec.decode(trail.id, web.getValue(key)) == record) { key }
    }
    println("Android validated all ${cases.size} fixtures and TypeScript results.")
}
