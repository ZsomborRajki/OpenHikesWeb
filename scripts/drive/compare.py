"""Offline cross-check. Compile only Golden.kt, using an already built Android checkout."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile

cache = Path(os.environ.get("GRADLE_USER_HOME", Path.home() / ".gradle")) / "caches/modules-2/files-2.1"
android = Path(sys.argv[1])


def jar(name, version="2.4.21", group="org.jetbrains.kotlin"):
    directory = cache / group / name / version
    return next(directory.glob(f"*/{name}-{version}.jar"))


libs = [
    jar("kotlin-stdlib"),
    jar("annotations", "23.0.0", "org.jetbrains"),
    jar("kotlinx-coroutines-core-jvm", "1.11.0", "org.jetbrains.kotlinx"),
    jar("kotlinx-serialization-json-jvm", "1.13.0", "org.jetbrains.kotlinx"),
    jar("kotlinx-serialization-core-jvm", "1.13.0", "org.jetbrains.kotlinx"),
]
compiler = libs + [
    jar("kotlin-compiler-embeddable"), jar("kotlin-build-tools-api"),
    jar("kotlin-script-runtime"), jar("kotlin-daemon-embeddable"), jar("kotlin-reflect", "1.6.10")
]
libs.extend(android / "core" / name / "build/libs" / f"{name}.jar"
            for name in ("common", "model", "testing"))


def classpath(paths):
    return os.pathsep.join(map(str, paths))


with tempfile.TemporaryDirectory() as output:
    subprocess.run([
        "java", "-cp", classpath(compiler), "org.jetbrains.kotlin.cli.jvm.K2JVMCompiler",
        "-no-stdlib", "-no-reflect", "-jvm-target", "17", "-cp", classpath(libs),
        "-d", output, "scripts/drive/Golden.kt"
    ], check=True)
    harness = ["java", "-cp", classpath(libs + [output]), "GoldenKt"]
    if sys.argv[2:] == ["--write-missing"]:
        subprocess.run(harness + ["--write-missing"], check=True)
    records = subprocess.check_output(["node", "--input-type=module", "-e", """
        import {replay} from './scripts/drive/vectors.fixtures.ts';
        import {gzipSync} from 'node:zlib';
        for(const [id, record] of Object.entries(replay()))
            console.log(id, gzipSync(JSON.stringify(record)).toString('base64'));
    """])
    subprocess.run(harness, input=records, check=True)
