# Release automation

`release.yml` is the only publisher of GitHub Release assets. It can be called
by tag push or by `auto-release.yml`; do not run a manual `gh release create`
while a workflow is running.

## Normal path

1. Open a release PR that updates:
   - `internal/version/version.go`
   - `web/package.json`
   - `README.md`
   - `README.zh-CN.md`
   - `CHANGELOG.md`
2. CI runs `scripts/check-versions.mjs`; all five versions must match.
3. Squash-merge to `main`.
4. `auto-release.yml` runs after the main CI workflow succeeds:
   - reads the version;
   - refuses lower versions;
   - no-ops if the tag and a complete release already exist;
   - refuses a partial existing release;
   - creates an annotated tag and calls the reusable `release.yml`.
5. GoReleaser uploads six platform archives plus `checksums.txt`.

## Manual fallback

If auto-release fails after creating the tag:

1. Do not delete or force-push the tag.
2. Check the release state before publishing:
   ```bash
   gh release view "vX.Y.Z" --json assets
   ```
3. If the tag exists and no release exists, run `release.yml` manually with
   that tag (or rerun the failed auto-release).
4. If a release exists with incomplete assets, delete the **release** (not the
   tag), then rerun the release workflow. Never upload over existing assets.
5. Only one publisher at a time. Wait for or cancel any running release before
   manual intervention.

## Dry run

`auto-release.yml` has a `workflow_dispatch` boolean `dry_run` (default `true`).
It performs version/tag/release preflight without tagging or publishing.
`release.yml` keeps its snapshot workflow dispatch for build-only validation.
