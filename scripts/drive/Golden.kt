// Standalone JVM check against the Android draft. Read only the synthetic cases.
import app.openhikes.core.common.sync.DriveFile
import app.openhikes.core.common.sync.DriveHike
import app.openhikes.core.common.sync.DriveHikeCodec
import app.openhikes.core.common.backup.ArchivedHike
import app.openhikes.core.common.backup.ArchivedPlace
import app.openhikes.core.common.backup.ArchivedRoutePoint
import app.openhikes.core.common.backup.ArchivedRouteStyle
import app.openhikes.core.common.backup.ArchivedWalk
import app.openhikes.core.testing.EnglishHikeTitleWords
import app.openhikes.core.model.RouteBoundary
import app.openhikes.core.model.TrailWalkEndReason
import java.io.File
import java.io.IOException
import java.util.Base64

private fun DriveHike.edit(writer: String, value: ArchivedHike) =
    DriveHike.changed(id, value, version, writer)

private fun join(vararg records: DriveHike): DriveHike {
    val joined = DriveHike.merge(records.toList())
    check(DriveHike.merge(records.reversed()) == joined)
    check(DriveHike.merge(records.toList() + joined + joined) == joined)
    return joined
}

private fun placeCases(first: DriveHike, trail: ArchivedHike): Map<String, DriveHike> {
    val spring = ArchivedPlace("spring", 43.2, 17.3)
    val hut = spring.copy(id = "hut")
    val saved = first.edit("phone", trail.copy(places = listOf(spring, hut)))
    val fewer = saved.edit("phone", trail.copy(places = listOf(hut), autoFollowEnabled = false))
    val lodge = hut.copy(name = "Lodge", note = "Hütte")
    val bench = spring.copy(id = "bench")
    val added = saved.edit("web", trail.copy(places = listOf(spring, lodge, bench)))
    val places = join(fewer, added)
    val more = saved.edit("third", trail.copy(places = listOf(hut, spring.copy(id = "well"), spring.copy(id = "arch"))))
    val resumed = places.edit("web", checkNotNull(places.hike).copy(autoFollowEnabled = true))
    val reordered = resumed.edit("web", trail.copy(places = listOf(bench, lodge)))
    val sorted = join(reordered, more)
    check(sorted.hike?.places?.map { it.id } == listOf("bench", "hut", "arch", "well"))
    check(resumed.hike?.places?.toSet() == setOf(lodge, bench))
    check(places.hike?.autoFollowEnabled == false)
    return mapOf(
        "saved" to saved, "fewer" to fewer, "added" to added, "places" to places, "resumed" to resumed,
        "more" to more, "reordered" to reordered, "sorted" to sorted
    ) + concurrentCases(first.edit("base", trail.copy(places = listOf(spring))), trail, spring)
}

private fun concurrentCases(base: DriveHike, trail: ArchivedHike, spring: ArchivedPlace): Map<String, DriveHike> {
    fun rename(writer: String, name: String) =
        base.edit(writer, trail.copy(places = listOf(spring.copy(name = name))))
    val cold = rename("a", "Cold spring")
    val same = rename("b", "Cold spring")
    val fountain = rename("c", "Fountain")
    val dropCold = cold.edit("a", trail)
    val dropFountain = fountain.edit("c", trail)
    val equal = join(cold, same)
    val different = join(cold, fountain)
    val combined = join(equal, fountain)
    check(combined == join(cold, same, fountain))
    val revealed = join(combined, dropFountain)
    check(revealed.version.places == equal.version.places)
    val keepSame = join(equal, dropCold)
    val keepCold = join(different, dropFountain)
    val keepFountain = join(different, dropCold)
    check(keepSame == join(cold, same, dropCold) && keepSame.hike == same.hike)
    check(keepCold == join(cold, fountain, dropFountain) && keepCold.hike == cold.hike)
    check(keepFountain == join(cold, fountain, dropCold) && keepFountain.hike == fountain.hike)
    val clear = different.edit("phone", trail)
    check(join(clear, cold, fountain, different) == clear)
    val renamed = different.edit("web", checkNotNull(different.hike).copy(customName = "Water"))
    check(renamed.version.places == different.version.places)
    return mapOf(
        "spring" to base, "cold" to cold, "same" to same, "fountain" to fountain,
        "dropCold" to dropCold, "dropFountain" to dropFountain, "equal" to equal, "different" to different,
        "keepSame" to keepSame, "keepCold" to keepCold, "keepFountain" to keepFountain,
        "clear" to clear, "renamed" to renamed, "combined" to combined, "revealed" to revealed
    )
}

// Pin the draft's place loss so a corrected Android merge prompts a review of both clients.
private fun deletionCases(spring: DriveHike, name: DriveHike): Map<String, DriveHike> {
    val hike = checkNotNull(spring.hike)
    val tombstone = DriveHike.changed(spring.id, null, spring.version, "base")
    val ridge = spring.edit("alternate", hike.copy(customName = "Ridge"))
    val retained = join(tombstone, ridge)
    check(retained.hike == ridge.hike && retained.version.places == ridge.version.places)
    val compacted = join(tombstone, name)
    val direct = join(tombstone, name, ridge)
    val staged = join(compacted, ridge)
    check(direct.version.clock == staged.version.clock)
    check(checkNotNull(direct.hike).places == hike.places)
    check(checkNotNull(staged.hike).places.isEmpty() && staged.version.places.isEmpty())
    return mapOf(
        "tombstone" to tombstone, "ridge" to ridge, "retained" to retained,
        "compacted" to compacted, "direct" to direct, "staged" to staged
    )
}

// Two phones can publish different results for the same clock before either sees the other.
private fun checkListings(codec: DriveHikeCodec, cases: Map<String, DriveHike>, web: Map<String, ByteArray>) {
    fun checkListing(expected: String, vararg heads: String) {
        val result = cases.getValue(expected)
        val current = heads.map(cases::getValue)
        val files = (listOf("spring") + heads).flatMap { key ->
            listOf(codec.encode(cases.getValue(key)), web.getValue(key))
        }
        for (listing in listOf(files, files.reversed())) {
            val reader = codec.Reader(result.id)
            listing.forEachIndexed { index, bytes -> reader.add(DriveFile("file-$index", result.id), bytes) }
            check(reader.missing().isEmpty())
            val records = reader.records().values.toList()
            check(records.size == current.size && records.toSet() == current.toSet()) { "Heads for $expected" }
            check(DriveHike.merge(records) == result) { "Merge for $expected" }
        }
    }

    checkListing("direct", "tombstone", "name", "ridge")
    checkListing("compacted", "tombstone", "name")
    checkListing("staged", "compacted", "ridge")
    checkListing("staged", "direct", "staged")
}

private fun recordingCases(first: DriveHike, trail: ArchivedHike): Map<String, DriveHike> {
    fun walk(distance: Double) = ArchivedWalk(
        "recorded", 50L, 100L, distance, distance / 2, endReason = TrailWalkEndReason.RECORDED.storedId
    )
    val saved = trail.copy(walks = listOf(walk(72.0)))
    val recording = first.edit("phone", saved)
    val shorter = trail.copy(
        distanceMeters = 36.0, route = listOf(trail.route.first(), ArchivedRoutePoint(43.2, 17.3005)),
        walks = listOf(walk(36.0))
    )
    val trimmed = recording.edit("phone", shorter)
    val extra = ArchivedWalk("evening", 150L, 200L, 10.0, 5.0)
    val walked = recording.edit("web", saved.copy(walks = saved.walks + extra))
    val recorded = join(trimmed, walked)
    check(recorded.hike == shorter.copy(walks = shorter.walks + extra))
    return mapOf("recording" to recording, "trimmed" to trimmed, "walked" to walked, "recorded" to recorded)
}

fun main(args: Array<String>) {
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
    val places = placeCases(first, trail)
    val spring = places.getValue("spring")
    val unmarked = spring.copy(version = spring.version.copy(places = emptyMap()))
    check(runCatching { codec.encode(unmarked) }.exceptionOrNull() is IllegalArgumentException)
    val cases = mapOf(
        "initial" to first, "name" to a, "style" to b, "otherName" to c, "delete" to removed,
        "collision" to duplicate, "joined" to joined, "survivor" to survivor,
        "sameField" to DriveHike.merge(listOf(c, a)),
        "finalDelete" to DriveHike.changed(trail.id, null, survivor.version, "web")
    ) + places + deletionCases(spring, a) + recordingCases(first, trail)
    fun fixture(key: String) = File("scripts/drive/fixtures/$key.json.gz")
    if (args.contentEquals(arrayOf("--write-missing"))) {
        for ((key, record) in cases) {
            val file = fixture(key)
            if (!file.exists()) file.writeBytes(codec.encode(record))
        }
        return
    }
    val web = generateSequence(::readlnOrNull).associate {
        val (key, bytes) = it.split(' ')
        key to Base64.getDecoder().decode(bytes)
    }
    check(web.keys == cases.keys)
    for ((key, record) in cases) {
        check(codec.decode(trail.id, codec.encode(record)) == record)
        check(codec.decode(trail.id, fixture(key).readBytes()) == record)
        check(codec.decode(trail.id, web.getValue(key)) == record) { key }
    }
    checkListings(codec, cases, web)
    println("Android validated all ${cases.size} fixtures and TypeScript results.")
}
