# macOS TCC prompts after rebuilding

macOS privacy controls (TCC) identify a command-line binary by its code
signature, not just its path. A Go binary built without `codesign` is
**ad-hoc/linker-signed** and its designated requirement is a CDHash. Replacing
the binary changes that hash, so the previous Desktop/Documents grant no longer
matches and macOS asks again.

## Correct install path

For source installs:

```bash
make install
```

This builds `bin/rockymem`, installs it at `~/.local/bin/rockymem`, signs it
with `Developer ID Application` and identifier `com.rocky-mem.cli`, and restarts
the launchd job if present. Override the identity with:

```bash
ROCKYMEM_CODESIGN_IDENTITY="Developer ID Application: ..." make install
```

Verify the stable requirement:

```bash
codesign -dv --verbose=4 ~/.local/bin/rockymem
codesign -d -r- ~/.local/bin/rockymem
```

It should show a Team identifier and a designated requirement based on the
identifier/certificate, not `Signature=adhoc` and a bare `cdhash`.

## Keep runtime paths out of Desktop/Documents

The daemon and MCP proxy must not inherit a workspace directory under Desktop:

- `service install` writes `WorkingDirectory` as
  `~/Library/Application Support/rocky-mem` to the launchd plist.
- `scripts/rockymem-mcp.sh` changes to `$ROCKYMEM_HOME` before starting the
  stdio proxy.
- The database, WAL, token, logs and backups stay under
  `~/Library/Application Support/rocky-mem`.
- Tests and throwaway databases should use `mktemp -d` or
  `~/Library/Caches/rocky-mem`, not a project `.local/` directory under Desktop.

After updating the service template, regenerate the installed plist:

```bash
rockymem service install
launchctl print "gui/$(id -u)/com.rocky-mem.serve" | sed -n '/working directory/p'
```

## One-time TCC grant

Only grant after the binary has a stable signature:

1. Open **System Settings → Privacy & Security → Files and Folders**.
2. Remove stale `rockymem` / `a.out` entries.
3. Trigger one operation that needs Desktop access, then choose **Allow**.
4. Rebuild/reinstall with `make install` afterwards; the stable identity keeps
   the grant.

Command-line tools do not always expose a bundle identifier to `tccutil`, so
remove stale `rockymem` / `a.out` rows through System Settings. For a bundled
app, `tccutil reset SystemPolicyDesktopFolder <bundle-id>` removes only that
app's Desktop-folder grant; do not reset the whole service unless you intend to
re-grant every app.

If no Desktop access is actually needed, deny it. Moving all writes to
`~/Library/Application Support` is preferable to granting Full Disk Access.

## Diagnose the exact path

`fs_usage` requires root:

```bash
sudo fs_usage -w -f filesys rockymem
```

Without root, stream the process log while reproducing:

```bash
log stream --predicate 'process == "rockymem"'
```

If the prompt still appears after signing and path isolation, capture the path
being opened; a remaining relative path or a client-supplied workspace `cwd` is
the likely cause.

## Backup LaunchAgent caveat

`scripts/install-backup-launchd.sh` currently uses the project `.local/`
directory. If the repository lives under Desktop/Documents, run the backup from
an interactive shell or move its DB/backup path outside TCC-protected folders;
do not grant Full Disk Access to `/bin/bash` just for this.
