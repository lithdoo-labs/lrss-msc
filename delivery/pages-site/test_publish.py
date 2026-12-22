"""Publisher accepts forward recovery or an identical retry."""
import hashlib
import io
import json
import os
import pathlib
import runpy
import tarfile
import tempfile
import unittest
import urllib.error
from unittest.mock import patch

SCRIPT = pathlib.Path(__file__).with_name("publish.py").read_text(encoding="utf-8")
SHA = "a" * 40
TAG = "pages-" + SHA
LAST_UNSEALED = "90b48699d8f7e588dacb2fcd047864534c5b7557"
REPOSITORY = "lithdoo-labs/lrss-msc"
LEGACY_REPOSITORY = "lithdoo-labs/adventure-island"
ORIGIN = "https://lithdoo-labs.github.io"
RELEASE = {"draft": False, "tag_name": TAG, "assets": [
    {"name": name, "browser_download_url": "https://download.example/" + name}
    for name in ["pages-site.tgz", "pages-site.tgz.sha256"]]}


def archive(tamper=False, repository=REPOSITORY, numbers=(42, 42), parts=False):
    files = {name: b"fixture" for name in ["index.html", ".nojekyll", ".well-known/assetlinks.json", "pwa/adventure-island/index.html"]}
    entries = []
    for product, number in zip(["world-travel", "boss-battle"], numbers):
        files["twa/" + product + ".apk"] = b"fixture"
        for name in ["index.html", "window.js", "session-worker.js", "worker-runner.js", "service-worker.js", "generation.json", "installation-bundle.json", "installation-launch.json", "manifest.json", "icons/icon-192.png", "icons/icon-512.png", "bootstrap.js"]:
            files["pwa/v2/" + product + "/" + name] = b"fixture"
        base = "/pwa/v2/" + product + "/"
        launch = {"bundleId": product}
        if number is not None:
            launch["offlineRelease"] = {"appId": "adventure-island" if product == "world-travel" else product,
                                        "basePath": base, "release": number}
        raw = files.pop(base[1:] + "installation-bundle.json")
        digest = hashlib.sha256(raw).hexdigest()
        files[base[1:] + "packs/" + digest + ".bin"] = raw if parts != "corrupt" else b"changed"
        ref = {"pack": digest, "size": len(raw), "offset": 0, "contentVersion": "sha256:" + digest}
        data = json.dumps({"version": 2, "packs": [{"hash": digest, "size": len(raw)}],
                           "content": [ref], "executables": []}).encode()
        files[base[1:] + "installation-index.json"] = data
        index_hash = hashlib.sha256(data).hexdigest()
        launch["index"] = {"path": "installation-index.json", "mime": "application/json",
                           "bytes": len(data), "sha256": index_hash}
        launch["packBytes"] = len(raw)
        launch["bundleId"] = "loomrealm-pwa-v2-" + hashlib.sha256(("generation\0" + index_hash).encode()).hexdigest()
        if number is not None:
            launch["offlineRelease"].update(version=2, generation="generation")
        data = json.dumps(launch).encode()
        files[base[1:] + "installation-launch.json"] = data
        entries.append({"id": product, "basePath": base, "bundleId": launch["bundleId"],
                        "apk": {"versionCode": 1000000000 + (number or 0)},
                        "offline": {"release": number, "launchSha256": hashlib.sha256(data).hexdigest()}})
    manifest = {"products": entries, "sourceSha": SHA, "sourceRepository": repository, "origin": ORIGIN,
                "files": {name: {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()} for name, data in files.items()}}
    files["release.json"] = json.dumps(manifest).encode()
    if tamper:
        files["pwa/v2/world-travel/window.js"] = b"modified"
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode="w:gz") as tar:
        for name, data in files.items():
            info = tarfile.TarInfo("./" + name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return output.getvalue()


class PublisherTest(unittest.TestCase):
    def execute(self, folder, *, tamper=False, already=False, wanted="", repository=REPOSITORY,
                numbers=(42, 42), previous=0, retry=False, missing=False, parts=False):
        content = archive(tamper, repository, numbers, parts)
        def respond(request, **kwargs):
            url = request.full_url
            if url.startswith(ORIGIN + "/.deployment.json?check="):
                if missing:
                    raise urllib.error.HTTPError(url, 404, "Not found", {}, None)
                value = {"latestSeenRelease": "pages-" + LAST_UNSEALED, "sourceSha": LAST_UNSEALED}
                if previous or already:
                    value = {"latestSeenRelease": TAG if already else "old", "sourceSha": "b" * 40,
                             "archiveSha256": "c" * 64, "offlineRelease": previous or 42}
                if retry:
                    value.update(sourceSha=SHA, archiveSha256=hashlib.sha256(content).hexdigest())
            elif url.endswith("releases?per_page=100"):
                value = [RELEASE]
            elif url.endswith("releases/tags/" + TAG):
                value = RELEASE
            elif "/compare/" in url:
                value = {"status": "identical"}
            elif "/actions/" in url:
                value = {"workflow_runs": [{"head_branch": "main", "status": "completed", "conclusion": "success", "run_number": 42}]}
            elif url.endswith(".sha256"):
                return io.BytesIO((hashlib.sha256(content).hexdigest() + "  pages-site.tgz\n").encode())
            elif url.endswith(".tgz"):
                return io.BytesIO(content)
            else:
                raise AssertionError(url)
            return io.BytesIO(json.dumps(value).encode())
        script = folder / "publish.py"
        script.write_text(SCRIPT, encoding="utf-8")
        with patch.dict(os.environ, {"GH_TOKEN": "test-only", "SOURCE_SHA": wanted, "GITHUB_OUTPUT": str(folder / "output")}), patch("urllib.request.urlopen", respond):
            runpy.run_path(str(script), run_name="__main__")

    def test_valid_complete_artifact(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            self.execute(root)
            self.assertEqual(json.loads((root / "site/.deployment.json").read_text())["sourceSha"], SHA)
            self.assertIn("changed=true", (root / "output").read_text())

    def test_source_ci_checks_candidate_without_contacting_pages(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            script = root / "publish.py"
            script.write_text(SCRIPT, encoding="utf-8")
            candidate = root / "pages-site.tgz"
            candidate.write_bytes(archive(parts=True))
            args = [str(script), "--check-archive", str(candidate), SHA, "42"]
            with patch("sys.argv", args), patch("urllib.request.urlopen", side_effect=AssertionError("network")):
                runpy.run_path(str(script), run_name="__main__")
                args[-1] = "43"
                with self.assertRaisesRegex(ValueError, "Unexpected candidate release sequence"):
                    runpy.run_path(str(script), run_name="__main__")
            self.assertFalse((root / "site").exists())

    def test_changed_bytes_rejected_before_writing(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            with self.assertRaises(AssertionError):
                self.execute(root, tamper=True)
            self.assertFalse((root / "site").exists())

    def test_publish_parts_and_reject_rehashed_corruption(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            self.execute(root, wanted=SHA, parts=True)
            self.assertEqual(len(list((root / "site/pwa/v2").glob("*/packs/*.bin"))), 2)
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(AssertionError):
                self.execute(pathlib.Path(temp), wanted=SHA, parts="corrupt")

    def test_scheduled_check_preserves_active_release(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            with self.assertRaises(SystemExit) as exit:
                self.execute(root, already=True)
            self.assertEqual(exit.exception.code, 0)
            self.assertFalse((root / "site").exists())
            self.assertEqual((root / "output").read_text(), "changed=false\n")

    def test_explicit_selection_republishes(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            self.execute(root, already=True, wanted=SHA, previous=42, retry=True)
            self.assertTrue((root / "site/release.json").exists())

    def test_newer_sequence_allows_restored_content(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            self.execute(root, wanted=SHA, previous=41)
            self.assertEqual(json.loads((root / "site/.deployment.json").read_text())["offlineRelease"], 42)

    def test_reject_unsafe_candidates_before_writing(self):
        for options in [dict(previous=43), dict(previous=42), dict(previous=-1), dict(numbers=(42, 43)),
                        dict(numbers=(None, None), repository=LEGACY_REPOSITORY), dict(numbers=(45, 45)),
                        dict(numbers=(0, 0)), dict(numbers=(True, True)), dict(missing=True)]:
            with self.subTest(options=options), tempfile.TemporaryDirectory() as temp:
                root = pathlib.Path(temp)
                with self.assertRaises((ValueError, RuntimeError)):
                    self.execute(root, wanted=SHA, **options)
                self.assertFalse((root / "site").exists())

    def test_other_source_repository_rejected_before_writing(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            with self.assertRaises(AssertionError):
                self.execute(root, wanted=SHA, repository="lithdoo-labs/another-repository")
            self.assertFalse((root / "site").exists())


if __name__ == "__main__":
    unittest.main()
