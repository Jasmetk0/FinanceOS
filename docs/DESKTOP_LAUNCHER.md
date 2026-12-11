# FinanceOS desktop launcher

FinanceOS ships with a Windows helper that creates two shortcuts on the Desktop:

- `FinanceOS` — update GitHub, update npm dependencies, start FinanceOS in the background, and open it in the browser.
- `FinanceOS Stop` — stop the hidden local FinanceOS server.

## Install once after this upgrade

From the FinanceOS repository, double-click:

`INSTALL_DESKTOP_LAUNCHER.cmd`

The installer replaces the older `FinanceOS.cmd` launcher with Windows shortcuts.

After that, ordinary use does not require an open terminal window.

## What FinanceOS does when started

1. verifies Git and npm,
2. refuses to continue if the repository contains uncommitted changes,
3. fetches only the remote buuk branch (without tags or submodule recursion),
4. switches to `buuk`,
5. fast-forwards using the fetched `origin/buuk` reference, without a second network fetch,
6. updates npm dependencies,
7. builds the production bundle only when the Git revision changed,
8. verifies port 3000 is free,
9. starts Next.js production mode bound to `127.0.0.1` in a hidden process,
10. waits for `/api/health`,
11. starts a hidden background sync worker,
12. opens `http://127.0.0.1:3000`.

The sync worker requests a provider sync every 15 minutes even when the browser is
closed. After a sync it also creates one credentials-free JSON backup per day under
`%LOCALAPPDATA%\FinanceOS\backups` and keeps the latest 60 days.
`FinanceOS Stop` stops both the web server and the background worker.

## Logs

Launcher, server, and background-sync logs are stored under:

`%LOCALAPPDATA%\FinanceOS`

The same directory contains the local database and encryption key.

## Safety

The launcher deliberately never uses destructive Git commands such as
`git reset --hard` and never automatically stashes local work. If the working
tree is dirty, startup stops and shows an error instead of overwriting files.

The local server is bound to `127.0.0.1`, so it is not exposed to the local network.


## Recovery before upgrading

The daily JSON backup is an unencrypted financial-data export, not a copy of the complete SQLite database or the Windows DPAPI key. Keep it private. Daily backups are staged and checked for schema, collection counts and (when present) Kraken trade-ledger evidence before publication. This is a structural check, not a full restore rehearsal or proof of financial accuracy.

Before testing an integration candidate, stop FinanceOS and its background worker. Keep a separate private copy of the complete data directory, including the SQLite database, any remaining WAL/SHM files and original master-key files. Never copy key files into Git or share them with an AI tool. Windows DPAPI keys are tied to the original Windows user; a JSON restore does not restore API credentials. Reconnect read-only providers locally if needed. Do not overwrite or delete the original directory while testing recovery.

To try a candidate, build it in a separate clean checkout and run it using a new, empty `FINANCEOS_DATA_DIR` and a different loopback port (for example 3001), without the desktop launcher or background worker. The normal launcher switches to `buuk` and uses the ordinary data directory. Verify recovery with synthetic or intentionally copied data only; the candidate is not a released upgrade.


## Windows runtime verification

The desktop shortcut runs Windows PowerShell 5.1, not PowerShell 7. CI checks script syntax and executes the same atomic backup regression suite under both runtimes. The production smoke test uses a newly allocated temporary data directory, external price fetching disabled, and asserts that SQLite is created there. These checks do not install desktop shortcuts, execute an actual Git update or demonstrate end-to-end launcher recovery on a user's machine.


## Isolated candidate Preview

From a **separate checkout** of the exact candidate revision, install its locked dependencies and build it with `npm ci` and `npm run build`. Then run:

```powershell
node scripts/preview.mjs
# Optional different unused loopback port:
node scripts/preview.mjs --port 3002
```

The preview starts the existing build in the foreground on 127.0.0.1, prints a newly created temporary data directory, overrides any inherited FINANCEOS_DATA_DIR and refuses port 3000. It does not update Git, switch branches, install dependencies, start the background sync worker or delete any user data. Stop it with Ctrl+C. The directory is deliberately retained; remove it manually only when the process has stopped and you no longer need the preview data. Each run creates a fresh profile. If the selected port is occupied, the server fails instead of terminating the other application. External price fetching is disabled. Preview additionally blocks POST requests to the connections, sync and X-Ray live sync APIs and replaces the live connection setup UI with a notice. The health endpoint exposes a preview boolean. Other network actions are not sandboxed; use synthetic data. This does not verify the normal desktop updater or perform a full release installation.

The Windows CI also starts the actual Preview CLI against the production build with an intentionally conflicting inherited data directory, checks an empty export and the isolated SQLite file, verifies the original sentinel profile is untouched, and checks server shutdown and retained preview data. The harness stops only its own process tree and cleans its own temporary directory. This is not a real-account test or a network sandbox verification.

The shared production build detects Preview at runtime. Preview shows a persistent PREVIEW label in the top navigation, distinct sidebar text and a Preview label on the privacy curtain. Stable mode omits the indicator. The root layout is explicitly dynamic to avoid baking a build-time mode into statically generated HTML; production performance remains subject to A/B measurement.

## Synthetic demonstration portfolio

Run `node scripts/preview-demo.mjs` in the candidate checkout to create `financeos-preview-demo.json`, or supply a different unused output filename. The generator does not read or modify a database and refuses to overwrite an existing file. Import the generated backup **only into a fresh Preview profile**, using the normal JSON restore interface. Never import it into your real Stable profile: restore merges records. The fictional portfolio contains twelve monthly deposits, two fictional securities, 24 purchases and 12 reconstructed snapshots; there are no live prices, credentials or actual securities recommendations. The Windows preview smoke test imports this fixture twice to check that the normal restore pipeline is idempotent and that the original sentinel profile remains untouched. It is not a real broker statement or a benchmark of full asset coverage.

Stable restore now explicitly rejects the generated demo marker and reserved fictional fixture identifiers, including re-exported demo profiles and partial backups. This is an accidental-import guard, not a way to identify all possible synthetic datasets or intentionally altered backups. The regular production smoke test checks rejection and unchanged database collections; Preview continues to allow demo restore.

## Verified process shutdown

The launcher no longer kills arbitrary Next.js listeners on port 3000. It checks stored process IDs against the exact repository-specific command line and process executable before terminating them. If identity cannot be verified or an unmanaged listener remains, close the owner manually. This protects against accidental termination but is not an OS-level process authentication mechanism. After upgrading to this version, run `INSTALL_DESKTOP_LAUNCHER.cmd` again to replace the previously installed Stop shortcut and pass the repository location; the old installed copy cannot be made safe by changing the repository alone. The Windows test suite exercises ownership decisions with synthetic process records; actual shortcut installation and recovery still require a manual Windows test.

Both Windows PowerShell runtimes also test real child processes with temporary paths containing spaces: a fake local npm command, a sleeping mock sync worker and an unrelated sleeping process. An unverified live PID now blocks startup rather than silently skipping the new worker; the PID file is retained for manual inspection. The tests never run the real sync script or install shortcuts. If a stale PID is reported, verify the recorded process is unrelated before removing the stale PID file. Never terminate it just because the port is occupied.

## Runtime preflight before stopping the current app

The desktop launcher checks that Node.js is present and the updated checkout has a package lock, then runs `node scripts/runtime-preflight.mjs` before stopping managed processes or modifying installed dependencies. The check requires Node.js 24 or newer and performs an in-memory SQLite transaction with a read-back and rollback check. It never opens the finance database. If the check fails, the current server is not intentionally stopped; the repository may already have been fast-forwarded. This does not guarantee that the subsequent dependency installation or build will succeed, and is not an automatic rollback mechanism.

## Pre-upgrade SQLite checkpoint

When the build revision changes or BUILD_ID is missing, the launcher stops its verified processes and creates a uniquely named SQLite checkpoint in the local data directory's `recovery` folder before dependency installation or building. The SQLite backup API captures committed data, including committed WAL content. The copy must pass `PRAGMA integrity_check` before publication; failure aborts the upgrade. A first installation without a database skips the checkpoint. Existing checkpoints are not overwritten or automatically removed. The checkpoint contains private financial data and may contain encrypted connection credentials; it does not copy the master key. Preserve the original master-key files separately in a private location. This is not an automatic downgrade or a guarantee of application-level restore compatibility. To prevent a checkpoint of the wrong profile, the desktop launcher refuses a custom FINANCEOS_DATA_DIR or the Preview flag; use the documented manual CLI for such profiles. Test coverage uses synthetic SQLite databases only.

The checkpoint is explicitly converted to rollback-journal mode (`DELETE`) before integrity validation, so the published database is independently readable without WAL/SHM sidecars. A regression test copies just the first checkpoint to a new temporary directory and opens it read-only, verifies its data and integrity, and checks that the original database remains in WAL mode. Never replace a live database; this isolated copy rehearsal is not a full application downgrade.

### Read-only checkpoint inspection

Run `node scripts/inspect-checkpoint.mjs "<path to recovery/pre-upgrade-.../financeos.sqlite>"` to check a standalone checkpoint before considering recovery. It verifies SQLite integrity and the required FinanceOS table names, prints a SHA-256 fingerprint, byte count, SQLite user_version and aggregate row counts only, and rejects unexpected SQLite sidecars. It does not expose row contents or keys, restore any data, or validate financial calculations. The fingerprint identifies the current file, not its authenticity; compare it to a separately saved trusted fingerprint if needed. The smoke harness creates and inspects a checkpoint from the actual populated Preview database after shutdown. Do not copy a checkpoint over a running application.

### Isolated recovery rehearsal copy

Run `node scripts/recovery-rehearsal.mjs "<path to recovery/pre-upgrade-.../financeos.sqlite>"` to produce a fresh `recovery-rehearsal-*` sibling directory in the same recovery folder. The tool verifies the original, creates a new copy exclusively, verifies its integrity and compares SHA-256 fingerprints of both files. It never replaces the live database, starts a server, copies master keys or deletes previously created checkpoints. The copied database can still contain private data and encrypted credentials: keep it in the private recovery folder, do not upload it, and do not run the Stable launcher against it. This is a file-level recovery rehearsal, not a full application downgrade or credential recovery. A failed rehearsal removes only its own new directory. No automatic retention is implemented. The populated production Preview smoke test checks the new copy against its original checkpoint.

The production smoke harness also boots the same production build on the isolated rehearsal copy (synthetic data only), checks the Preview indicator and blocked live sync, and compares all rows in eight financial/connection collections with the pre-shutdown export. The source checkpoint must retain its original SHA-256, and the original sentinel profile must remain unchanged. This tests same-version application recovery, not cross-version downgrades or credentials. The public rehearsal CLI still only prepares a copy and never launches a server.

Automatic upgrade checkpoints also include `checkpoint.json`, recording the previously recorded build Git SHA (or unknown), requested target Git SHA, UTC creation time, SQLite file size and SHA-256. The inspector verifies this metadata when present; older and manually generated checkpoints without a manifest remain readable. The recorded previous build SHA is a launcher record, not proof of the last database schema revision. A checksum detects accidental mismatch, not malicious tampering with both files. Recovery rehearsal still copies only the verified SQLite file and not the manifest or master keys.

The checkpoint inspector rejects WAL-format SQLite headers before opening SQLite, even if the corresponding WAL/SHM files are absent, to avoid creating new sidecars during read-only diagnostics. Direct symlinked checkpoint directories and recovery folders are rejected. A missing main database accompanied by any SQLite journal sidecar is treated as a recovery error, not a clean installation; the launcher stops rather than proceeding with the upgrade. These checks do not constitute protection against concurrent malicious filesystem changes. Tests use synthetic SQLite files only.

The Windows CI runtime checks now exercise the same desktop shortcut writer used by the installer, in disposable directories containing spaces. They create real Windows `.lnk` files using WScript.Shell, reopen them to verify executable, arguments, working directory and window style, compare copied scripts and verify reinstall behavior. The test does not execute the shortcuts, contact origin/buuk, or modify the user's actual Desktop. Full start/update/stop via desktop remains a separate release rehearsal.

The shortcut rehearsal additionally launches the actual `.lnk` files using Windows ShellExecute. Inert synthetic scripts record the received repository argument and working directory in the temporary launcher folder; after reinstall, the Stop shortcut must execute the revised synthetic script. The real updater and server are not launched by this test, and no user profile or network service is accessed by the synthetic targets. Fresh CI verification is required.


## Git update hangs

The cached bootstrap and launcher each drain Git stdout and stderr concurrently, close stdin, disable terminal credential prompts and apply a 120-second deadline to each Git invocation (plus bounded process cleanup). This prevents the full-pipe deadlock possible when a fetch emits many branch updates. Both fetch only buuk; the launcher then merges the fetched ref with --ff-only, preserving local history. The bootstrap can use its existing cached launcher if fetching fails. The launcher can start an existing build after a failed or timed-out fetch only when the checkout is clean, the current branch is `buuk`, its exact Git revision matches `built.sha`, a nonempty production BUILD_ID and Next executable exist, and the installed dependency lock hash still matches `package-lock.json`. Otherwise it stops before runtime preflight, process shutdown or database checkpoint. Offline startup does not switch branches or advance a cached remote ref. Logs distinguish fetch, switch and fast-forward stages. If an older launcher is already stuck, restart Windows before retrying the shortcut after the fix is merged; do not delete the data directory. Windows regression tests exercise both exact Git helpers using large stderr output, a nonzero exit, a timed-out Git command, and a subsequent successful invocation. The local bootstrap rehearsal also checks that unrelated remote branches are not fetched. These tests do not reproduce the user's specific Windows environment or verify their real database.


## Updating an older installed bootstrap

The desktop shortcut runs a copy under the local FinanceOS launcher directory. A Git update changes the repository copy; it does not replace that initially installed loader. Normally the loader downloads the current bootstrap itself, but an older loader stuck in its initial Git fetch cannot reach that self-update step.

After closing a stuck launcher (or restarting Windows), open a terminal in the FinanceOS repository. Keep any local edits; the commands below require a clean checkout and a fast-forwardable `buuk` branch:

```powershell
git status --short
git fetch --no-tags --no-recurse-submodules origin +refs/heads/buuk:refs/remotes/origin/buuk
git switch buuk
git merge --ff-only refs/remotes/origin/buuk
.\INSTALL_DESKTOP_LAUNCHER.cmd
```

Continue to the installer only after the Git commands succeed. Reinstalling refreshes the installed bootstrap and Stop script while preserving the database, keys and existing backups. Restarting Windows by itself only releases old processes; it does not replace a stale installed script.

Windows PowerShell 5.1 and PowerShell 7 regression tests exercise the real launcher update/fallback block with a disposable Git checkout and an unavailable local remote. They verify the exact build revision, dependency hash, missing/empty artifacts, detached or alternate branches, and thrown Git timeout failures. These checks complement the bootstrap's existing cached-loader test; they do not certify a particular user's installation.


## Repairing an incomplete dependency installation

An unchanged package-lock hash alone does not prove that the installed files remain present. Before reusing online dependencies, the launcher also requires a nonempty Next.js entry file at `node_modules/next/dist/bin/next`. If that file is missing, empty or replaced by a directory, the launcher runs the existing locked `npm ci` repair after stopping only its verified processes and before starting the server. It validates that the entry exists after installation before recording success. A valid matching installation is reused. This is a startup-entry check, not a complete integrity audit of every dependency; the offline path continues to refuse an incomplete installation instead of attempting a network repair.
