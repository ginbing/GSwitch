# Testing

Tests prove specific behavior at a specific revision. They do not replace the
product boundary, architecture ownership, real provider behavior, or release
acceptance.

## Local validation

Windows installer-helper checks use real hashing and temporary-file cleanup
with simulated metadata/download/launch calls; they never run an installer:

```powershell
pwsh -NoProfile -File scripts/test-install-helper.ps1
```

Windows CI runs these checks. Root `install.ps1` changes select their proof.
Cases include missing/malformed/unsupported digests, mismatched bytes,
network/read failures and installer failures.

Frontend source proof:

```bash
pnpm run ci:source frontend
```

Full source proof (run on Linux to match CI):

```bash
pnpm run ci:source linux
```

Desktop compilation without producing an installer:

```bash
pnpm tauri build --no-bundle
```

Release configuration checks, including the notes in `release-notes.json` for
the current version, the release asset and notes tooling, and the release's
choice of main CI run:

```bash
pnpm run version:check
node --test scripts/release-assets.nodecheck.mjs scripts/main-ci.nodecheck.mjs
```

Linux distribution bundles, on a Linux host with the current Tauri prerequisites:

```bash
pnpm run bundle:linux
```

Run focused tests while editing, then the full relevant path before handoff.

## CI coverage

The CI workflow always starts and detects changed paths inside the run, so a
path filter cannot leave a required workflow pending. `scripts/ci-scope.mjs`
selects jobs from `git diff --no-renames`, so a moved file counts on both
sides. A pull request diffs its base and head. A main push diffs the previous
main commit only when that commit's own push run passed, and otherwise selects
every job, so a cancelled or failed main run is covered by the next push and a
passing main `CI gate` covers the whole tree:

- documentation and repository metadata (`*.md` outside `src/` and
  `src-tauri/`, `docs/`, `LICENSE`, README screenshots, the README demo stubs,
  `.gitignore`) select no source job;
- frontend sources (`src/`, `index.html`, `tsconfig*.json`, `vitest.config.*`,
  `release-notes.json`) select the Frontend job only;
- everything else, including Rust, package and lock files, `.node-version`,
  Vite configuration, workflows, scripts, the root `install.ps1`,
  `.gitattributes`, other assets and any unrecognized path, selects every
  source job.

A new branch, a failed diff, or a failed lookup of the previous main run
selects every job; the weekly schedule selects none and runs only RustSec. Frontend changes call the
repository-owned `ci:source` command for the version check, UI tests, and
production frontend build. Rust changes call its Linux mode for version,
the CI scope and release tooling tests, frontend build, Rust formatting,
Clippy, and the full Rust test suite. Frontend only changes do not start the
Rust or platform workers. Changes to application
or build inputs also run Rust proof on Windows and macOS; those jobs first
build the debug application through the official Tauri CLI with `--no-bundle`,
as does Linux source proof. This checks the JavaScript/Rust package pairing and
native link boundary without generating installers. The platform jobs then run
Clippy with warnings denied and the full Rust test suite, so platform-specific
code and tests need no hand-maintained selection. Node and Cargo dependencies
use runner caches, and newer runs cancel older runs of the same event for the
same pull request or branch, so the weekly schedule never cancels a main push
run.

`CI gate` reports whether the scoped source jobs and security checks succeeded.
It runs even when a scoped source job is skipped and fails if scope detection
fails or reports no scope, or a required job for the changed paths did not
pass. During a required
check migration, keep the old job names available until the new gate passes on
the pull request, then update the GitHub ruleset and read it back before
merging.

Ordinary CI does not create or upload installers. The release workflow builds
and smoke-checks final platform packages before upload; CI success alone does
not prove interactive installation, platform signing, notarization, or public
release readiness. The release workflow does not repeat these source checks:
`scripts/main-ci.mjs` requires the CI run for the main push of the tagged
commit to pass before attestation. Pull request and weekly schedule runs also
report `CI gate` on that commit but do not count, since the schedule selects no
source job.

The CI workflow has read-only repository permissions; the scope job also reads
Actions run results. A passing CI run proves
that the checked-in revision passed those commands on those runners; it does
not publish or release anything.

The `main` ruleset is the authority for current required checks, strict update
requirements, and resolved review conversations. Read the live ruleset when
changing or reporting those requirements; this document describes workflow
behavior and migration steps only.

CI runs GitHub dependency review on every pull request (moderate-or-higher
advisories in runtime, development, or unknown scopes) and RustSec's
`cargo-audit` on pull requests and main pushes, with a weekly scheduled audit.
The dependency check deliberately does not impose a license policy. Both checks
use a read-only token; the release workflow grants write access only to its
draft-upload job. External Actions use full commit SHAs with version comments.
Rust and Node versions are owned by `rust-toolchain.toml` and `.node-version`;
pnpm is owned by `package.json`'s `packageManager`.

Renovate's [Dependency Dashboard](https://github.com/ginbing/GSwitch/issues/110)
lists routine npm, Cargo, and GitHub Actions updates. Minor and patch updates
open a pull request once the release is at least three days old, at most two
at a time. Major updates and lock file maintenance also wait for dashboard
approval. Recreating an update by hand follows the same age rule. Renovate
opens security remediation PRs immediately, without automerge; GitHub
Dependabot Alerts remain a signal but Dependabot Security Updates PRs are
disabled.

A Renovate pull request is a proposal, not a merge candidate. Merging it
directly records the bot as a commit author and lists it as a contributor.
Recreate its change in a maintainer-authored commit and pull request, run the
checks for the changed paths there, then close Renovate's pull request.

GitHub CodeQL default setup, rather than a repository workflow, scans Actions,
JavaScript/TypeScript, and Rust. Its effective language list and the
repository's SHA-pinning policy must be read from GitHub when making a claim
about current protection; these settings are not inferred from this document.

## Required regression areas

Credential and state work should cover the exact affected boundary, including
as applicable:

- complete credential-document preservation, including unknown fields;
- the account file and pending credential files written `0600` in `0700`
  directories on Unix, including a store that was previously more open;
- a version-4 store and its vault left byte-for-byte unchanged across starts,
  with mutation blocked and the recovery view naming the legacy vault and the
  1.0.32 release; a storage reset clearing that reason and keeping the vault;
  a vault kept unread beside a store migrated from inline credentials; the
  renamed snapshot of an earlier migration removed with its lock and temporary
  files;
- version-3 and unversioned inline-store migration with identity verification,
  pre-vault pending files read in place, an account whose credential no longer
  derives its identity failing closed, and same-identity token rotation
  advancing generation without duplicate profiles;
- a failed store write leaving the previous credential and generation in
  memory, concurrent startup migration waiting on the operation lock, and
  switch rollback and reset-credit material surviving a restart, plus
  saved-account removal leaving the live Codex file untouched;
- isolated profiles: Codex-style helper links (Unix symlinks, a Windows
  junction) removed without touching their targets, removal waiting until the
  App Server releases its profile, a profile Windows cannot remove yet being
  removed at the next start, startup removing leftovers while keeping locked
  profiles and unrelated entries, and no credential kept for recovery by
  cleanup or startup;
- Operation-owned descendant termination, inherited pipes, bounded cleanup and
  unrelated-process survival use fixture subprocesses.
- OAuth App Server-before-profile teardown and explicit cleanup errors,
  including a Windows-exclusive `auth.json` handle fixture;
- accepted OAuth completion surviving browser closure, staged retry after
  verification or save failure, target identity and generation checks, and
  cleanup failure remaining distinct from a committed login;
- re-sign-in of the selected account applying its new credential or leaving a
  visible pending action when Codex is running, followed by switching away and
  back without restoring the old login;
- generation-scoped authentication flags and local token reconciliation so a
  stale Wake, quota, or live-file result cannot overwrite a newer sign-in;
- pending-credential replay after restart, generation mismatch refusal,
  intended-identity mismatch refusal, failed-commit retry, a damaged pending
  entry failing closed, and count-only IPC;
- stable identity matching and workspace separation;
- reauthentication replacing the correct saved profile;
- single-operation and cross-process serialization;
- failed persistence leaving the in-memory owner unchanged;
- malformed or unreadable state failing closed without leaking contents;
- a damaged account store opening a recovery-only workspace, preserving its
  source on explicit reset, and leaving unrelated live Codex files untouched;
  accounts left in the vault of 1.0.30 or earlier explained in that workspace,
  with a retryable **Get GSwitch 1.0.32** action beside the reset;
- external or uninspectable Codex runtimes blocking sensitive mutation;
- current live credentials being reconciled before replacement;
- Add current account using a read-only ChatGPT access-token snapshot without
  managed refresh or live-file writes, preserving unknown credential fields,
  matching account/workspace identity, revalidating one same-identity newer
  live document, and rejecting identity changes or another update; an external
  Codex process must not block this read/save path, while API-key behavior stays
  on its existing non-refreshing path;
- switch process rejection happening before target-network validation and the
  process/fingerprint checks running again before live replacement;
- a valid ChatGPT switch snapshot using one read-only account check without
  managed refresh or credential rewrite;
- one 401/403 switch fallback through an isolated managed refresh, with all
  rate-limit, network, TLS, timeout, 5xx, and malformed-response failures
  refusing that fallback;
- the shared managed refresh saving a rotated same-identity credential before
  the repeated request, never saving another identity, reporting sign-in only
  when ChatGPT rejects the credential again, and keeping an unavailable Codex
  runtime or provider distinct from a rejected sign-in;
- API-key switching performing local structure and stable-identity checks with
  no provider request;
- target identity mismatch and live-fingerprint races preventing mutation;
- post-write identity confirmation using only a local `auth.json` reread;
- verification failure restoring the previous credential only when the live
  file still equals GSwitch's write, otherwise preserving pending recovery;
- pre-write failure retiring unwritten `pending_switch` without touching
  `auth.json`, automatic read-only reconciliation of interrupted switches
  (preserving newer `needs_apply` logins, external sign-ins, and external
  sign-outs), non-file-store enablement and removal handling pending switches
  without deadlocking, unreadable or unidentified `auth.json` retaining
  `pending_switch` and surfacing specific notices, and pending-credential
  recovery/discard (excluding active OAuth staging files) through the safety
  banner and inline-error modal;
- saved-account removal protecting the live identity, allowing removal of a
  non-current profile while Codex runs, leaving live `auth.json` untouched, and
  keeping lock and persistence failures actionable in the confirmation;
- structured switch-error codes producing account-specific frontend guidance
  without parsing Rust strings or exposing credential/provider details;
- successful switching reloading the account view with the active account first;
- delayed filesystem, provider, process, and App Server command paths running
  through the asynchronous blocking-work boundary rather than the Tauri main
  thread;
- read-only usage shape checks against local HTTP fixtures, legitimate optional
  empty windows, and invalid/failed responses preserving store bytes,
  last-success times and reset-credit data; valid usage still committing
  when its separate detail request fails;
- quota refresh lanes: automatic reads one at a time, a user's refresh not
  waiting behind them, up to three read-only reads in a full refresh, the
  official sign-in refresh only after a read shows it is needed, same-account
  refresh coalescing, six-account continuation after partial failure, toolbar
  progress, and stale or unavailable state on each failed card;
- the automatic refresh policy: unread accounts at once, the current account
  every two minutes or one minute after focus, other accounts after thirty
  minutes or once a quota window has reset, retries spaced from the last
  attempt, and failures only the user can fix left to the user; each card's
  "updated" age;
- full-state Refresh, card refresh, failed switches, and idle window focus
  synchronizing `appSnapshot` alongside quota projections;
- a failed post-Wake quota read resolving after a later successful card or
  toolbar refresh without another Wake, pending results surviving both Done
  and the close button, and superseded/cache readings never resolving failures;
- a successful credential recovery followed by an unavailable state read
  retaining an actionable error in English and Chinese, with Refresh clearing
  the old recovery notice without replaying recovery;
- Wake's fixed minimal Responses payload, complete assistant reply confirmation,
  active-token reread, available-quota and no-five-hour-window request paths,
  externally owned no-refresh path, inactive authentication-only refresh,
  no-retry sent-but-unconfirmed outcome, sequential queue continuation,
  `current_account_id` tracking, `appSnapshot` sync before completion,
  persistent **Wake all** toolbar action, per-card failure strip with
  **Details**, **Wake results** section link, and separate Wake reply vs quota
  refresh status;
- quota bucket normalization and zero remaining;
- cached and uncached refresh failures showing at most one quota warning per
  card, historical percentages and muted meters without a stale badge or
  countdown, safe failure details and the last successful time, hover/click/
  keyboard access and Escape/blur/outside dismissal, details remaining inside
  the window at its edges and after scroll/resize, stale data without a
  failure described as awaiting an update, authentication recovery, and a
  successful retry clearing the warning and historical labels;
- reopening with a successful reading older than five minutes keeping its
  normal quota presentation and existing refresh policy;
- a quota projection failure leaving the saved-account workspace and Switch
  action available;
- provider refresh before reset-credit selection;
- redeeming the picked credit rather than the earliest, matching by expiry and
  grant time, consuming nothing when the pick is gone, refusing a new pick
  while a record is pending, dropping credits that expired since the last read,
  and idempotent outcomes;
- reset credits of another kind never being listed or redeemed;
- saved reset-credit details being reused only while the usage count matches
  and they are under an hour old;
- an access token counting as expired only when its own `exp` claim has passed;
- reset failure codes distinguishing a busy lock and failures before consume
  (nothing spent) from an explicit provider rejection and an unknown outcome
  (record kept), and outcome notices naming the account and used credit;
- the reset-credit redemption flow against a scripted App Server session: a
  durable pending record before consume, its retention after a failed or
  unknown consume, replay of the recorded credit and key, refusal while another
  account's record is pending, and clearing after each authoritative outcome;
- reset recovery reading and replaying its record under one operation lock,
  and never consuming a credit when no record exists;
- a pending reset being surfaced with its account name only and replayed only
  after a new explicit user action; a discard offered only after a rejected
  replay of a credit no longer listed or for a removed account, never after an
  unknown outcome, and confirmed by a second click; removal refused while the
  account has a pending reset;
- Wake's fixed minimal Responses payload, complete assistant reply confirmation,
  active-token reread, available-quota and no-five-hour-window request paths,
  externally owned no-refresh path, inactive authentication-only refresh,
  no-retry sent-but-unconfirmed outcome, sequential queue continuation, saved
  email/workspace identity, localized outcome, and foreground progress;
- frontend clearing secret inputs, confirming reset consumption, and disabling
  conflicting actions;
- a dialog staying closable while unrelated work such as a full refresh runs;
- one quota acceptance owner rejecting old cache/point/reset results, errors
  superseded by newer data, removed/re-added memberships and changed credential
  revisions; a changed revision alone keeping the last reading current without
  another read; queued removed accounts never reaching the provider, and
  post-login reads waiting for the matching revision;
- the reread after a switch, Wake or repeated sign-in that saves new tokens
  keeping the card's reading current until its result arrives;
- pending login dismissal cancelling, accepted completion saving with its dialog
  closed, and OAuth/Wake polling retaining their intervals across same-phase
  status renders;
- two-click confirmations ignoring a double-click and disarming on an outside
  click;
- the reset dialog listing each credit with its provider title and its own
  two-click button, redeeming the picked row, and naming the workspace only
  for an ambiguous email;
- the card showing the quota a reset returns without a manual refresh or
  another read, also when the reset changes the account revision; a confirmed
  reset that returns no reading leaving the last one unread until it is read
  again; and a failed reset reloading state so the recovery prompt appears;
- browser-login cancellation, selected-file import boundaries, account-space
  empty state, quota stale state, and visible Wake progress in English and
  Simplified Chinese at the minimum and default window sizes in light and dark
  themes;
- local migration allowlisting, no startup scan, plaintext and supported
  encrypted Cockpit records, missing/bad key and envelope fail-closed behavior,
  source immutability, sanitized previews, existing-identity suppression,
  preview-confirm identity revalidation, bounded custom roots, mixed source
  states, and handoff through normal intake;
- multi-file import picker and drop paths, one-file compatibility, cross-file
  identity deduplication, saved-identity duplicates, mixed parse outcomes,
  batch file/byte limits, sequential validation, sanitized aggregate results,
  and successful persistence when post-import quota refresh fails.
- versioned portable export structure, intentional omissions, empty/stale
  selections, cancellation before write, Unix private permissions, version-1
  import round-trip, unknown-version rejection, saved-identity deduplication,
  and aggregate-only command output;
- shared first-use and Add Account choices, direct browser-sign-in launch,
  disabled choices during launch, launch failure and cancellation, collapsed
  other methods, explicit scanning and file selection, and the shortcut to save
  the current account; account selection controls, selected Wake, unencrypted-export
  confirmation, and result feedback without credential data.
- the toolbar's centered brand without a duplicate current-account label,
  current-card identification, signed-out and recovery notices, theme-aware
  language icon, plus the canonical SVG and generated native/installer icon dimensions.
- system-language selection, unsupported-locale fallback, immediate manual
  language selection, language preference persistence, locale-aware reset-time
  formatting, and the main account flow in Simplified Chinese.
- the update prompt: Later for the current run, the Debian release-page
  fallback, restart after a relaunch update, release notes in the UI language
  with English fallback and no markup interpretation, at most twelve notes of
  300 characters, no list without notes, a foreground check only an hour after
  the last one, a retry five minutes after a failed check, the check timeout,
  and a later check never replacing an update being installed or
  resetting a failed install of the same version;
- release notes in `release-notes.json` required for the current version, and
  `latest.json` and the draft body written from them, with a mismatch failing
  verification.

Prefer behavior assertions over broad snapshots. Mock protocol payloads prove
normalization and local policy; they do not prove the current remote provider.

## What CI does not prove

Standard CI does not by itself prove:

- a real OAuth login, installed Codex App Server, or live provider response;
- process detection against every Codex/IDE version;
- a signed or notarized installer;
- clean install, upgrade, uninstall, or OS security-dialog behavior;
- actual Linux desktop launch, OAuth browser handoff, Codex credential-store
  behavior, or package-manager integration outside the Linux runner;
- the exact permissions of a packaged artifact;
- public-release readiness.

Those claims require the matching integration or release check. Optional
maintainer real-account checks are described in
[`release.md`](./release.md#real-account-acceptance); omitting them requires no
waiver and does not block a release. Never report a platform,
provider, installer, or recovery path as validated unless that exact proof ran.
