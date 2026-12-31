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


CERT = "B9:3E:88:03:D4:36:05:1D:45:5C:22:55:57:7D:07:69:14:F0:FF:C2:22:6F:62:E4:6C:FF:B9:BB:4B:1A:CF:C7"


def sha256(body):
    return hashlib.sha256(body).hexdigest()


def wire(value):
    return (json.dumps(value, separators=(",", ":")) + "\n").encode()


def archive(tamper=False, repository=REPOSITORY, numbers=(42, 42), parts=False):
    files = {name: b"fixture" for name in ["index.html", ".nojekyll", "pwa/adventure-island/index.html"]}
    entries, links = [], []
    for product, number in zip(["world-travel", "boss-battle"], numbers):
        app_id = "adventure-island" if product == "world-travel" else product
        package_id = "ltd.lithd." + app_id.replace("-", "")
        links.append({"relation": ["delegate_permission/common.handle_all_urls"],
                      "target": {"namespace": "android_app", "package_name": package_id,
                                 "sha256_cert_fingerprints": [CERT]}})
        base = "/pwa/v3/" + product + "/"
        prefix = base[1:]
        files["pwa/v2/" + product + "/index.html"] = b"upgrade"
        apk = "twa/" + product + ".apk"
        files[apk] = b"fixture"
        runtime = ["window.js", "session-worker.js", "worker-runner.js", "service-worker.js"]
        for name in runtime + ["index.html", "bootstrap.js", "icons/icon-192.png", "icons/icon-512.png"]:
            files[prefix + name] = b"fixture"
        icons = [{"src": f"icons/icon-{n}.png?v=1", "sizes": f"{n}x{n}"} for n in (192, 512)]
        files[prefix + "manifest.json"] = wire({"id": base, "scope": base, "start_url": base, "icons": icons})
        generation = "pwa-v1-" + "c" * 32
        files[prefix + "generation.json"] = wire({"version": 1, "generation": generation, "appId": app_id,
            "basePath": base, "runtime": {name: sha256(files[prefix + name]) for name in runtime}})

        def descriptor(path, mime="application/json"):
            body = files[prefix + path.split("?")[0]]
            return {"path": path, "mime": mime, "bytes": len(body), "sha256": sha256(body)}

        def pages(items):
            data = wire(items)
            path = "indexes/" + sha256(data) + ".json"
            files[prefix + path] = data
            return [descriptor(path)]

        shell = {name: "text/javascript" for name in runtime[:-1] + ["bootstrap.js"]}
        shell.update({"manifest.json": "application/json", "index.html": "text/html"})
        shell.update({icon["src"]: "image/png" for icon in icons})
        shell_pages = pages([descriptor(path, shell[path]) for path in sorted(shell)])
        raw = b"fixture"
        digest = sha256(raw)
        files[prefix + "packs/" + digest + ".bin"] = raw if parts != "corrupt" else b"changed"
        ref = {"pack": digest, "size": len(raw), "offset": 0, "mime": "text/javascript",
               "contentVersion": "sha256:" + digest}
        index = {"version": 3, "gameEntryText": pages(["{}"]), "launchManifestText": pages(["{}"]),
                 "scripts": pages([{"databasePath": "game", "namespace": "UI", "key": "main"}]), "styles": [],
                 "packs": pages([{"hash": digest, "size": len(raw)}]),
                 "content": pages([{**ref, "databasePath": "game", "namespace": "resource.UI", "kind": "resource", "key": "main"}]),
                 "executables": pages([{**ref, "logicalModule": f"main{i}.mjs"}
                                       for i in range(1025 if parts == "module-limit" else 1)])}
        files[prefix + "installation-index.json"] = wire(index)
        root = descriptor("installation-index.json")
        if parts in ("page", "shell"):
            page = (index["content"] if parts == "page" else shell_pages)[0]
            files[prefix + page["path"]] = b"[]\n"
        if parts == "orphan":
            files[prefix + "indexes/" + sha256(b"[]") + ".json"] = b"[]"
        if parts == "runtime":
            files[prefix + "service-worker.js"] = b"changed"
        launch = {"bundleId": "loomrealm-pwa-v3-" + sha256((generation + "\0" + root["sha256"]).encode()),
                  "index": root, "packBytes": len(raw)}
        if number is not None:
            launch["offlineRelease"] = {"version": 2 if parts == "v2" else 3, "appId": app_id, "basePath": base,
                                        "generation": generation, "release": number,
                                        "launchCoreHash": sha256(wire(launch)), "shell": shell_pages}
        files[prefix + "installation-launch.json"] = wire(launch)
        entries.append({"id": product, "basePath": base, "bundleId": launch["bundleId"],
                        "distribution": {"indexBytes": root["bytes"], "indexSha256": root["sha256"],
                                         "packBytes": len(raw), "packCount": 1},
                        "apk": {"versionCode": 1_000_000_000 + (number or 0), "packageId": package_id, "path": "/" + apk,
                                "certificateSha256": CERT, "sha256": sha256(files[apk])},
                        "offline": {"release": number, "launchSha256": sha256(wire(launch))}})
    files[".well-known/assetlinks.json"] = wire(links)
    manifest = {"formatVersion": 1, "products": entries, "sourceSha": SHA, "sourceRepository": repository, "origin": ORIGIN,
                "totalBytes": sum(map(len, files.values())),
                "files": {name: {"bytes": len(data), "sha256": sha256(data)} for name, data in files.items()}}
    files["release.json"] = json.dumps(manifest).encode()
    if tamper:
        files["pwa/v3/world-travel/window.js"] = b"modified"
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
            self.assertEqual(len(list((root / "site/pwa/v3").glob("*/packs/*.bin"))), 2)
        for damage in ["corrupt", "page", "shell", "orphan", "runtime", "v2", "module-limit"]:
            with self.subTest(damage=damage), tempfile.TemporaryDirectory() as temp:
                root = pathlib.Path(temp)
                with self.assertRaises((AssertionError, ValueError)):
                    self.execute(root, wanted=SHA, parts=damage)
                self.assertFalse((root / "site").exists())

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
