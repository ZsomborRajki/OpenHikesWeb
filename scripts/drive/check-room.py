"""Replay the Android merge and withdrawal blockers without opening a device or account."""
from pathlib import Path
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import xml.etree.ElementTree as ET

MERGE = "8494837d4d06a9c68b9ee29cc6940713397bcd4a"
HERE = Path(__file__).resolve().parent
CASES = {"RoomDriveReconcilerTest": 24, "RoomDriveRecoveryTest": 18,
         "RoomDrivePhotoRetentionTest": 6, "RoomDriveLinkRetentionTest": 4}


def project(repository, root):
    # Export only the reviewed commit. Never build in the Android working tree.
    archive = root / "android.tar"
    subprocess.run(["git", "--no-lazy-fetch", "--no-replace-objects", "-C", repository,
                    "archive", "--format=tar",
                    f"--output={archive}", MERGE], check=True)
    with tarfile.open(archive) as source:
        source.extractall(root, filter="data")
    tests = root / "core/data/src/test/kotlin/app/openhikes/core/data"
    fixture = tests / "RoomDriveFixture.kt"
    content = fixture.read_text()
    callback = "        override suspend fun deleted(id: HikeId) {"
    if content.count(callback) != 1:
        raise ValueError("Check the fixture’s deletion callback before running")
    # Forward the fixture’s deletion event to the real link repository when requested.
    fixture.write_text(content.replace(callback,
        "        var notifyLinks: (HikeId) -> Unit = {}\n\n" + callback + "\n            notifyLinks(id)"))
    for case in ("RoomDrivePhotoRetentionTest.kt", "RoomDriveLinkRetentionTest.kt"):
        shutil.copyfile(HERE / case, tests / case)


def check_results(root):
    folder = root / "core/data/build/test-results/testDebugUnitTest"
    for name, count in CASES.items():
        report = ET.parse(folder / f"TEST-app.openhikes.core.data.{name}.xml").getroot()
        if int(report.attrib["tests"]) != count or any(
                int(report.attrib[key]) for key in ("errors", "failures", "skipped")):
            raise ValueError(f"Expected {count} completed cases for {name}")
    print(f"Passed {sum(CASES.values())} Room cases. Retention and link defects reproduced.")


def run(repository, jars):
    if not jars.is_dir() or not any(jars.glob("android-all-instrumented-*.jar")):
        raise ValueError("Supply the directory of cached instrumented Android jars")
    # Running the cached distribution directly prevents a wrapper download.
    home = Path(os.environ.get("GRADLE_USER_HOME", Path.home() / ".gradle"))
    builds = list(home.glob("wrapper/dists/gradle-9.9.2-bin/*/gradle-9.9.2/bin/gradle"))
    if len(builds) != 1:
        raise ValueError("Expected one cached Gradle 9.9.2 binary distribution")
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary).resolve()
        project(repository, root)
        init = root / "room-offline.gradle"
        init.write_text("""allprojects {
    tasks.withType(org.gradle.api.tasks.testing.Test).configureEach {
        systemProperty 'robolectric.offline', 'true'
        systemProperty 'robolectric.dependency.dir', System.getenv('ROOM_JARS')
    }
}
""")
        subprocess.run([builds[0].resolve(), "--no-daemon", "--offline", "--max-workers=3",
                        "-I", init, ":core:common:jar", ":core:model:jar", ":core:testing:jar",
                        ":core:data:testDebugUnitTest", "--tests", "*RoomDrive*"],
                       env={**os.environ, "ROOM_JARS": str(jars.resolve())}, cwd=root, check=True)
        check_results(root)
        subprocess.run([sys.executable, HERE / "compare.py", root], cwd=HERE.parents[1], check=True)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Usage: check-room.py ANDROID_REPOSITORY INSTRUMENTED_JAR_DIRECTORY")
    run(Path(sys.argv[1]), Path(sys.argv[2]))
