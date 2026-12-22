"""Fetch one successful main release; validate every file before Pages upload."""
import hashlib, io, json, os, pathlib, re, tarfile, urllib.request, urllib.error, uuid
ROOT = pathlib.Path(__file__).resolve().parent
REPOSITORY = "lithdoo-labs/lrss-msc"
# Releases published before the repository was renamed record its previous name.
LEGACY_REPOSITORY = "lithdoo-labs/adventure-island"
ORIGIN = "https://lithdoo-labs.github.io"
# Only this deployment predates the counter. A damaged marker must not reset it.
LAST_UNSEALED = "90b48699d8f7e588dacb2fcd047864534c5b7557"

def request(url, binary=False):
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    # The site token reads public source metadata; it has no source-repo write permission.
    if url.startswith("https://api.github.com/"):
        headers["Authorization"] = "Bearer " + os.environ["GH_TOKEN"]
    with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=120) as response:
        data = response.read()
    return data if binary else json.loads(data)

def api(path):
    return request("https://api.github.com/repos/" + REPOSITORY + "/" + path)


def validate_archive(archive, sha):
    files = {}
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for member in tar:
            name = member.name.removeprefix("./")
            if member.isdir():
                continue
            assert member.isfile() and not member.issym() and not member.islnk()
            path = pathlib.PurePosixPath(name)
            assert not path.is_absolute() and ".." not in path.parts and "\\" not in name and name not in files
            assert member.size < 1000000000
            files[name] = tar.extractfile(member).read()
    assert sum(map(len, files.values())) < 1000000000
    manifest = json.loads(files["release.json"])
    assert manifest["sourceSha"] == sha and manifest["sourceRepository"] in (REPOSITORY, LEGACY_REPOSITORY) and manifest["origin"] == ORIGIN
    assert set(files) == set(manifest["files"]) | {"release.json"}
    allowed_root = {"index.html", ".nojekyll", ".well-known/assetlinks.json", "pwa/adventure-island/index.html"}
    allowed_product = {"index.html", "window.js", "session-worker.js", "worker-runner.js", "service-worker.js", "generation.json", "installation-launch.json", "manifest.json", "icons/icon-192.png", "icons/icon-512.png"}
    allowed = set(allowed_root)
    products = {"world-travel": "adventure-island", "boss-battle": "boss-battle"}
    for product in products:
        prefix = "pwa/v2/" + product + "/"
        allowed |= {prefix + n for n in allowed_product | {"bootstrap.js"}}
        index = "installation-index.json"
        allowed.add(prefix + index)
        launch = json.loads(files[prefix + "installation-launch.json"])
        if launch.get("offlineRelease", {}).get("version") != 2:
            raise ValueError("Unsealed archive. V2 release required")
        data = files[prefix + index]
        digest = hashlib.sha256(data).hexdigest()
        assert len(data) <= 16 * 1024 * 1024
        assert launch["index"] == {"path": index, "bytes": len(data), "sha256": digest, "mime": "application/json"}
        generation = launch["offlineRelease"]["generation"]
        assert launch["bundleId"] == "loomrealm-pwa-v2-" + hashlib.sha256((generation + "\0" + digest).encode()).hexdigest()
        catalog = json.loads(data)
        assert catalog["version"] == 2
        sizes = {}
        for pack in catalog["packs"]:
            h, size = pack["hash"], pack["size"]
            assert re.fullmatch("[0-9a-f]{64}", h) and h not in sizes
            assert type(size) is int and 0 <= size <= 64 * 1024 * 1024
            name = prefix + "packs/" + h + ".bin"
            allowed.add(name)
            assert len(files[name]) == size and hashlib.sha256(files[name]).hexdigest() == h
            sizes[h] = size
        assert sum(sizes.values()) == launch["packBytes"] <= 512 * 1024 * 1024
        refs = catalog["content"] + catalog["executables"]
        assert {r["pack"] for r in refs} == set(sizes)
        for ref in refs:
            offset, length = ref["offset"], ref["size"]
            assert type(offset) is int and type(length) is int and offset >= 0 and length >= 0
            assert offset + length <= sizes[ref["pack"]]
            body = memoryview(files[prefix + "packs/" + ref["pack"] + ".bin"])[offset:offset + length]
            assert ref["contentVersion"] == "sha256:" + hashlib.sha256(body).hexdigest()
        allowed.add("twa/" + product + ".apk")
    assert set(manifest["files"]) == allowed, "Unexpected or missing publishable files"
    for name, identity in manifest["files"].items():
        assert len(files[name]) == identity["bytes"] and hashlib.sha256(files[name]).hexdigest() == identity["sha256"], name

    # Archives are immutable. Recovery publishes the desired content from a newer
    # main build, keeping both launch digests and the signed APK version coherent.
    entries = manifest.get("products", [])
    if len(entries) != len(products) or {p["id"] for p in entries} != set(products):
        raise ValueError("Expected both qualified products")
    sequences = set()
    for entry in entries:
        prefix = "/pwa/v2/" + entry["id"] + "/"
        path = prefix[1:] + "installation-launch.json"
        launch = json.loads(files[path])
        meta = launch.get("offlineRelease", {})
        number = meta.get("release")
        if type(number) is not int or not 0 < number < 2**53:
            raise ValueError("Unsealed archive. Rebuild the desired content on main with offline support.")
        if (entry.get("offline") != {"release": number, "launchSha256": manifest["files"][path]["sha256"]}
                or meta.get("appId") != products[entry["id"]] or meta.get("basePath") != prefix
                or entry["basePath"] != prefix or launch["bundleId"] != entry["bundleId"]
                or entry.get("apk", {}).get("versionCode") != 1000000000 + number):
            raise ValueError("Inconsistent offline launch identity")
        sequences.add(number)
    if len(sequences) != 1:
        raise ValueError("Mixed product release sequences")
    sequence = sequences.pop()
    return files, sequence


def publish():
    wanted = os.environ.get("SOURCE_SHA", "")
    if wanted and not re.fullmatch("[0-9a-f]{40}", wanted):
        raise ValueError("source_sha must be a full commit SHA")
    latest = next((r for r in api("releases?per_page=100") if not r["draft"] and re.fullmatch("pages-[0-9a-f]{40}", r["tag_name"])), None)
    assert latest is not None, "No qualified release exists yet"
    try:
        # Avoid reading a previous deployment from the Pages HTTP cache.
        live = request(ORIGIN + "/.deployment.json?check=" + uuid.uuid4().hex)
    except urllib.error.HTTPError as error:
        if error.code != 404: raise
        # A missing marker on an established site cannot prove an empty history.
        raise RuntimeError("Cannot determine current deployment sequence") from error
    if live == {"sourceSha": LAST_UNSEALED, "latestSeenRelease": "pages-" + LAST_UNSEALED}:
        previous = 0
    else:
        previous = live.get("offlineRelease")
        if (type(previous) is not int or not 0 < previous < 2**53
                or not re.fullmatch("[0-9a-f]{64}", live.get("archiveSha256", ""))
                or not re.fullmatch("[0-9a-f]{40}", live.get("sourceSha", ""))):
            raise ValueError("Invalid deployment history")
    if not wanted and live.get("latestSeenRelease") == latest["tag_name"]:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out: out.write("changed=false\n")
        print("Already processed this release; preserve the active deployment.")
        raise SystemExit(0)
    releases = [api("releases/tags/pages-" + wanted)] if wanted else [latest]
    release = next((r for r in releases if not r["draft"] and re.fullmatch("pages-[0-9a-f]{40}", r["tag_name"])), None)
    if release is None:
        raise ValueError("No qualified Pages release exists yet")
    sha = release["tag_name"][6:]
    comparison = api("compare/" + sha + "...main")
    assert comparison["status"] in ("ahead", "identical"), "Release is not on source main history"
    runs = api("actions/workflows/pwa-ci.yml/runs?head_sha=" + sha + "&event=push&per_page=30")["workflow_runs"]
    assert any(r["head_branch"] == "main" and r["status"] == "completed" and r["conclusion"] == "success" for r in runs), "Exact main commit has not passed release CI"
    assets = {a["name"]: a for a in release["assets"]}
    archive = request(assets["pages-site.tgz"]["browser_download_url"], binary=True)
    checksum = request(assets["pages-site.tgz.sha256"]["browser_download_url"], binary=True).decode().strip().split()
    assert len(checksum) == 2 and checksum[1] == "pages-site.tgz"
    assert hashlib.sha256(archive).hexdigest() == checksum[0]
    files, sequence = validate_archive(archive, sha)
    if not any(run.get("run_number") == sequence and run["head_branch"] == "main"
               and run["status"] == "completed" and run["conclusion"] == "success" for run in runs):
        raise ValueError("Release sequence does not belong to a successful source build")
    archive_hash = hashlib.sha256(archive).hexdigest()
    if sequence < previous or (sequence == previous and
            (live.get("sourceSha") != sha or live.get("archiveSha256") != archive_hash)):
        raise ValueError("Stale or conflicting archive. Restore content in a new main build with a higher sequence.")
    output = ROOT / "site"
    assert not output.exists(), "Publisher requires a fresh output directory"
    for name, body in files.items():
        target = output / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
    (output / ".deployment.json").write_text(json.dumps({"sourceSha": sha, "latestSeenRelease": release["tag_name"],
        "offlineRelease": sequence, "archiveSha256": archive_hash}) + "\n", encoding="utf-8")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write("source_sha=" + sha + "\nchanged=true\n")
    print(json.dumps({"sourceSha": sha, "files": len(files), "bytes": sum(map(len, files.values()))}))


if __name__ == "__main__":
    import sys
    if sys.argv[1:2] == ["--check-archive"]:
        # Offline preflight in the source CI. Never read a token or write a site.
        _, _, filename, expected_sha, expected_sequence = sys.argv
        files, sequence = validate_archive(pathlib.Path(filename).read_bytes(), expected_sha)
        if sequence != int(expected_sequence):
            raise ValueError("Unexpected candidate release sequence")
        print(json.dumps({"files": len(files), "offlineRelease": sequence}))
    else:
        publish()
