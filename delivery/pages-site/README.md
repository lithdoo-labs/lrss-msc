# Lithdoo Games Pages

Publishes the complete, verified release from `lithdoo-labs/lrss-msc` at `https://lithdoo-labs.github.io`.

The source repository owns WZ, builds, tests and APK signing. The site checks every file against its allowlist and digests and deploys both products together. No source write token or signing secrets are required. The publisher is mirrored in `delivery/pages-site` in the source repository.

Before the first beta.10 deployment, synchronize this publisher, tests and live checks to the site repository. Publish the two sealed V3 applications and their signed APKs together. The new paths are `/pwa/v3/world-travel/` and `/pwa/v3/boss-battle/`. Each V2 path contains a migration notice for online visitors. Older workers may continue to serve their installed copies. Open the new URL online to create a separate installation.

Run `python3 -B -m unittest discover -s delivery/pages-site -p test_publish.py` in the source repository to test the publisher. For an already built package, run `python3 delivery/pages-site/publish.py --check-archive dist/pages-site.tgz "$GITHUB_SHA" "$PWA_RELEASE_SEQUENCE"`. This offline preflight verifies the archive, both index and shell pages, Pack slices, asset links and APK identities recorded by source CI. Source CI checks the actual signed APKs with Android build tools. The deployment also counts the marker toward the site limit of strictly less than 1,000,000,000 bytes.

Keep the Android check and its startup helper together when syncing the mirror. Run `node --test android-startup.test.mjs` in this directory for the simulated-clock checks. The manual Android workflow allows 10 minutes for the first confirmed V3 install and 4 minutes for a local launch. The first install occurs after upgrading a V2 APK or before upgrading a V3 APK. The check requires the same installation ID on the local launch.

The scheduled workflow checks every 15 minutes. Manual dispatch accepts a newer sealed main release by full SHA or an exact retry of the active archive. Each product's offline sequence must match the successful push run of `pwa-ci.yml` and its signed APK version code minus 1,000,000,000. The deployment marker stores the sequence, source SHA and archive hash. Keep the marker when publishing. Its only valid predecessor without a sequence is the last unsealed site at `90b48699d8f7e588dacb2fcd047864534c5b7557`.

To restore previous content, revert the affected game changes on source main while keeping the sealing pipeline and signing identity. Publish the resulting new release with a higher sequence. V2 and unsealed archives, lower numbers and different bytes at the same number are rejected, including manual dispatches. A workflow rerun retains its original number.
