package app.openhikes.core.data

import app.openhikes.core.common.storage.LibraryStorage
import app.openhikes.core.model.Hike
import app.openhikes.core.model.HikeId
import app.openhikes.core.model.HikeLinkAnswer
import app.openhikes.core.testing.EnglishHikeTitleWords
import app.openhikes.core.testing.FakeHikeLinkPublisher
import app.openhikes.core.testing.TestClock
import app.openhikes.core.testing.android.FakeHikeRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// A passing retained-photo case reproduces the defect. No network or persistent user data.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
internal class RoomDriveLinkRetentionTest : RoomDriveFixture() {
    private val site = FakeHikeLinkPublisher()
    private val id = HikeId("hill")

    @Test fun retainedPhotoLeavesConfirmedLinkOpen() = deletion(photoPresent = true)
    @Test fun noPhotoStopsLink() = deletion(photoPresent = false)
    @Test fun noPhotoRetriesFailedStop() = deletion(photoPresent = false, offline = true)
    @Test fun noPhotoRecoversMissedCallback() = deletion(photoPresent = false, missed = true)

    private fun deletion(photoPresent: Boolean, offline: Boolean = false, missed: Boolean = false) = runTest {
        val (first, second) = paired()
        if (photoPresent) second.photos.insert(photo())
        val links = repository(second)
        val rows = second.db.local.hikeLinkDao()
        check(links.share(id) { it.name } is HikeLinkShare.Shared)
        val original = rows.getAll().single()
        check(original.isConfirmed && !original.isStopping)
        assertThat(site.open.size).isEqualTo(1)
        links.onAppForegrounded().join()
        assertThat(site.requestCount).isEqualTo(1)
        var stop: Job? = null
        if (!missed) second.notifyLinks = { stop = links.onHikeDeleted(it) }
        if (offline) site.refusal = HikeLinkAnswer.OFFLINE
        first.hikes.deleteHikeById(id.value)
        first.sync()
        second.sync()
        stop?.join()
        assertThat(remote().hike).isNull()
        assertThat(second.read() != null).isEqualTo(photoPresent)
        assertThat(second.deleted.size).isEqualTo(if (photoPresent) 0 else 1)
        if (offline || missed) {
            val pending = rows.getAll().single()
            check(pending.linkKey == original.linkKey && pending.isConfirmed && pending.isStopping == offline)
            assertThat(site.open.size).isEqualTo(1)
            site.refusal = null
        }
        if (!photoPresent && !missed && !offline) assertThat(site.open.size).isEqualTo(0)
        links.onAppForegrounded().join()
        assertThat(site.open.size).isEqualTo(if (photoPresent || missed) 1 else 0)
        repository(second).onAppForegrounded().join()
        if (photoPresent) {
            assertThat(second.photos.getById("picture")).isEqualTo(photo())
            check(rows.getAll().single() == original)
            assertThat(site.requestCount).isEqualTo(1)
            assertThat(site.open.size).isEqualTo(1)
            assertThat(site.stopped.size).isEqualTo(0)
        } else {
            check(rows.getAll().isEmpty())
            assertThat(site.requestCount).isEqualTo(if (offline) 3 else 2)
            assertThat(site.open.size).isEqualTo(0)
            assertThat(site.stopped.size).isEqualTo(1)
        }
    }

    private fun TestScope.repository(phone: Phone): HikeLinkRepository {
        val dispatcher = StandardTestDispatcher(testScheduler)
        // Each read reflects the actual in-memory Room row used by DriveLibrary.
        val source = object : HikeRepository by FakeHikeRepository(emptyList()) {
            override fun observeHike(hikeId: HikeId) = flow {
                check(hikeId == id)
                emit(phone.read()?.let { hike ->
                    Hike(
                        id = hikeId, title = hike.title, distanceMeters = hike.distanceMeters,
                        dateEpochMillis = hike.dateEpochMillis, route = hike.route.map { it.toRouteCoordinate() }
                    )
                })
            }
        }
        return DefaultHikeLinkRepository(
            site, phone.db.local.hikeLinkDao(), source, EnglishHikeTitleWords, TestClock(),
            this, dispatcher, dispatcher, LibraryStorage.Durable
        )
    }
}
