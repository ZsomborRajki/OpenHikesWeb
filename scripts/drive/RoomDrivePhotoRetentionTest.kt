package app.openhikes.core.data

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// These tests characterize a release blocker. A passing rename case reproduces the defect.
// Run only in a disposable copy alongside the Android RoomDriveFixture tests.
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
internal class RoomDrivePhotoRetentionTest : RoomDriveFixture() {
    @Test fun renameAfterRetainedDeletionWithCheckpoint() = verifyDeletion(false, false, true)
    @Test fun renameAfterRetainedDeletionWithoutCheckpoint() = verifyDeletion(true, false, true)
    @Test fun renameAfterRetainedDeletionWithoutEither() = verifyDeletion(true, true, true)
    @Test fun unchangedAfterRetainedDeletionWithCheckpoint() = verifyDeletion(false, false, false)
    @Test fun unchangedAfterRetainedDeletionWithoutCheckpoint() = verifyDeletion(true, false, false)
    @Test fun unchangedAfterRetainedDeletionWithoutEither() = verifyDeletion(true, true, false)

    private fun verifyDeletion(loseCheckpoint: Boolean, loseRemote: Boolean, rename: Boolean) = runTest {
        val (first, second) = paired()
        second.photos.insert(photo())
        first.hikes.deleteHikeById("hill")
        first.sync()
        second.sync()
        assertThat(remote().hike).isNull()
        assertThat(second.read()).isNotNull()
        assertThat(second.deleted).isEmpty()
        assertThat(second.photos.getById("picture")).isEqualTo(photo())
        if (loseCheckpoint) second.loseCheckpoints()
        if (loseRemote) files.records.clear()
        if (rename) second.hikes.updateCustomName("hill", "Renamed retained copy")
        second.sync()
        assertThat(second.photos.getById("picture")).isEqualTo(photo())
        assertThat(second.deleted).isEmpty()
        when {
            rename -> assertThat(remote().hike?.customName).isEqualTo("Renamed retained copy")
            loseRemote -> assertThat(files.records).isEmpty()
            else -> assertThat(remote().hike).isNull()
        }
        val fresh = phone()
        fresh.sync()
        if (rename) assertThat(fresh.read()?.customName).isEqualTo("Renamed retained copy")
        else assertThat(fresh.read()).isNull()
    }
}
