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


PRODUCTS = {
    "world-travel": ("adventure-island", "ltd.lithd.adventureisland", 768 * 1024**2),
    "boss-battle": ("boss-battle", "ltd.lithd.bossbattle", 512 * 1024**2),
}
CERTIFICATE = "B9:3E:88:03:D4:36:05:1D:45:5C:22:55:57:7D:07:69:14:F0:FF:C2:22:6F:62:E4:6C:FF:B9:BB:4B:1A:CF:C7"
SITE_LIMIT = 1_000_000_000
OBJECT_LIMIT = 64 * 1024**2
RUNTIME = {"window.js", "session-worker.js", "worker-runner.js", "service-worker.js"}


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def wire(value):
    return (json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n").encode()


def validate_product(files, allowed, entry):
    """Admit only paths reachable from this sealed V3 launch and its input pages."""
    product = entry["id"]
    app_id, package_id, budget = PRODUCTS[product]
    base = "/pwa/v3/" + product + "/"
    prefix = base[1:]

    def read(path):
        allowed.add(prefix + path)
        return files[prefix + path]

    def checked(ref, path, mime):
        data = read(path)
        assert list(ref) == ["path", "mime", "bytes", "sha256"] and type(ref["bytes"]) is int
        assert ref == {"path": path, "mime": mime, "bytes": len(data), "sha256": sha256(data)}, path
        return data

    def rows(pages):
        assert isinstance(pages, list)
        for page in pages:
            digest = page["sha256"]
            assert re.fullmatch("[0-9a-f]{64}", digest)
            data = checked(page, "indexes/" + digest + ".json", "application/json")
            items = json.loads(data)
            assert isinstance(items, list) and items
            yield from items

    raw = read("installation-launch.json")
    launch = json.loads(raw)
    meta = launch.get("offlineRelease", {})
    release = meta.get("release")
    if meta.get("version") != 3 or type(release) is not int or not 0 < release <= 1_100_000_000:
        raise ValueError("Expected a sealed V3 release with a valid APK version")
    assert list(launch) == ["bundleId", "index", "packBytes", "offlineRelease"] and wire(launch) == raw
    assert list(meta) == ["version", "appId", "basePath", "generation", "release", "launchCoreHash", "shell"]
    assert meta["appId"] == app_id and meta["basePath"] == entry["basePath"] == base
    assert entry["offline"] == {"release": release, "launchSha256": sha256(raw)}
    assert sha256(wire({k: launch[k] for k in ("bundleId", "index", "packBytes")})) == meta["launchCoreHash"]
    generation = meta["generation"]
    assert re.fullmatch("pwa-v1-[0-9a-f]{32}", generation)
    assert json.loads(read("generation.json")) == {
        "version": 1, "generation": generation, "basePath": base, "appId": app_id,
        "runtime": {name: sha256(read(name)) for name in RUNTIME},
    }
    manifest = json.loads(read("manifest.json"))
    assert all(manifest[key] == base for key in ("id", "scope", "start_url"))
    assert sorted(icon["sizes"] for icon in manifest["icons"]) == ["192x192", "512x512"]
    shell = {name: "text/javascript" for name in RUNTIME - {"service-worker.js"}}
    shell.update({"index.html": "text/html", "bootstrap.js": "text/javascript", "manifest.json": "application/json"})
    for icon in manifest["icons"]:
        name = "icons/icon-" + icon["sizes"].split("x")[0] + ".png"
        assert icon["src"].split("?")[0] == name
        shell[icon["src"]] = "image/png"
    assets = list(rows(meta["shell"]))
    assert [asset["path"] for asset in assets] == sorted(shell)
    for asset in assets:
        path = asset["path"]
        assert list(asset) == ["path", "mime", "bytes", "sha256"] and type(asset["bytes"]) is int
        body = read(path.split("?")[0])
        assert asset == {"path": path, "mime": shell[path], "bytes": len(body), "sha256": sha256(body)}

    index = checked(launch["index"], "installation-index.json", "application/json")
    root = json.loads(index)
    assert list(root) == ["version", "gameEntryText", "launchManifestText", "scripts", "styles", "packs", "content", "executables"]
    assert root["version"] == 3
    digest = sha256(index)
    assert entry["bundleId"] == launch["bundleId"] == "loomrealm-pwa-v3-" + sha256((generation + "\0" + digest).encode())
    logical = 0
    for field in ("gameEntryText", "launchManifestText"):
        # Adjacent pages can split a UTF-16 surrogate pair.
        text = "".join(rows(root[field])).encode("utf-16-le", "surrogatepass").decode("utf-16-le")
        size = len(text.encode())
        assert 0 < size <= OBJECT_LIMIT and isinstance(json.loads(text), dict)
        logical += size
    wanted = {}
    for field, mime in (("scripts", "text/javascript"), ("styles", "text/css")):
        for ref in rows(root[field]):
            key = (ref["databasePath"], "resource." + ref["namespace"], ref["key"])
            assert key not in wanted
            wanted[key] = mime
    packs = {}
    ranges = {}
    for pack in rows(root["packs"]):
        assert set(pack) == {"hash", "size"}
        h, size = pack["hash"], pack["size"]
        assert re.fullmatch("[0-9a-f]{64}", h) and h not in packs
        assert type(size) is int and 0 <= size <= OBJECT_LIMIT
        body = read("packs/" + h + ".bin")
        assert len(body) == size and sha256(body) == h
        packs[h] = memoryview(body)
        ranges[h] = []
    physical = sum(map(len, packs.values()))
    assert type(launch["packBytes"]) is int and launch["packBytes"] == physical <= budget
    assert entry["distribution"] == {"indexBytes": len(index), "indexSha256": digest,
                                     "packBytes": physical, "packCount": len(packs)}
    for field in ("content", "executables"):
        descriptor = {"pack", "offset", "size", "contentVersion", "mime"}
        descriptor.update({"kind", "databasePath", "namespace", "key"} if field == "content" else {"logicalModule"})
        seen = set()
        for ref in rows(root[field]):
            assert set(ref) == descriptor
            h, offset, length = ref["pack"], ref["offset"], ref["size"]
            assert type(offset) is int and type(length) is int and offset >= 0 and 0 <= length <= OBJECT_LIMIT
            assert h in packs and offset + length <= len(packs[h])
            assert len(packs[h]) <= 4 * 1024**2 or (offset == 0 and length == len(packs[h]))
            logical += length
            assert logical <= budget, "Product logical budget exceeded"
            assert ref["contentVersion"] == "sha256:" + sha256(packs[h][offset:offset + length])
            ranges[h].append((offset, offset + length))
            if field == "content":
                assert ref["kind"] in ("resource", "record", "group")
                identity = (ref["databasePath"], ref["kind"], ref["namespace"], ref["key"])
                key = (ref["databasePath"], ref["namespace"], ref["key"])
                if ref["kind"] == "resource" and key in wanted:
                    assert ref["mime"].split(";")[0].strip().lower() == wanted.pop(key)
            else:
                identity = ref["logicalModule"]
                assert length and ref["mime"] in ("text/javascript", "application/javascript")
            assert identity not in seen
            seen.add(identity)
        assert seen
        if field == "executables":
            assert len(seen) <= 1024
        elif len(seen) > 32768:
            print(f"Warning: {product} has {len(seen)} content entries")
    assert not wanted
    for h, spans in ranges.items():
        end = 0
        for left, right in sorted(spans):
            assert left <= end, "Gap in pack"
            end = max(end, right)
        assert spans and end == len(packs[h])
    apk = "twa/" + product + ".apk"
    allowed.add(apk)
    assert entry["apk"] == {"packageId": package_id, "path": "/" + apk, "sha256": sha256(files[apk]),
                            "certificateSha256": CERTIFICATE, "versionCode": 1_000_000_000 + release}
    return release


def validate_archive(archive, sha):
    if not __debug__:
        raise RuntimeError("Archive verification requires Python assertions")
    files, size = {}, 0
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for member in tar:
            name = member.name.removeprefix("./")
            if member.isdir():
                continue
            assert member.isfile() and not member.issym() and not member.islnk()
            path = pathlib.PurePosixPath(name)
            assert str(path) == name and not path.is_absolute() and ".." not in path.parts and "\\" not in name and name not in files
            size += member.size
            assert size < SITE_LIMIT
            files[name] = tar.extractfile(member).read()
    manifest = json.loads(files["release.json"])
    assert manifest["sourceSha"] == sha and manifest["sourceRepository"] in (REPOSITORY, LEGACY_REPOSITORY) and manifest["origin"] == ORIGIN
    assert manifest["formatVersion"] == 1 and manifest["totalBytes"] == size - len(files["release.json"])
    assert set(files) == set(manifest["files"]) | {"release.json"}
    for name, identity in manifest["files"].items():
        assert identity == {"bytes": len(files[name]), "sha256": sha256(files[name])}, name
    allowed = {"index.html", ".nojekyll", ".well-known/assetlinks.json", "pwa/adventure-island/index.html"}
    entries = manifest.get("products", [])
    if len(entries) != len(PRODUCTS) or {p["id"] for p in entries} != set(PRODUCTS):
        raise ValueError("Expected both qualified products")
    sequences = set()
    for entry in entries:
        allowed.add("pwa/v2/" + entry["id"] + "/index.html")
        sequences.add(validate_product(files, allowed, entry))
    assert set(manifest["files"]) == allowed, "Unexpected or missing publishable files"
    assert json.loads(files[".well-known/assetlinks.json"]) == [
        {"relation": ["delegate_permission/common.handle_all_urls"],
         "target": {"namespace": "android_app", "package_name": PRODUCTS[p["id"]][1],
                    "sha256_cert_fingerprints": [CERTIFICATE]}} for p in entries]
    if len(sequences) != 1:
        raise ValueError("Mixed product release sequences")
    return files, sequences.pop()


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
    marker = json.dumps({"sourceSha": sha, "latestSeenRelease": release["tag_name"],
                         "offlineRelease": sequence, "archiveSha256": archive_hash}) + "\n"
    assert sum(map(len, files.values())) + len(marker.encode()) < SITE_LIMIT
    output = ROOT / "site"
    assert not output.exists(), "Publisher requires a fresh output directory"
    for name, body in files.items():
        target = output / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
    (output / ".deployment.json").write_bytes(marker.encode())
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
