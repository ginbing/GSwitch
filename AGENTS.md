# GSwitch

Keep GSwitch local-first. Use official Codex and Tauri interfaces. No automatic
account rotation, daemon, proxy or account mirror. Forks, vendoring internals,
monkey patches and replacing supported behavior need separate approval.

Rust owns credentials, persistence, file changes, process checks, Codex
interaction and safety decisions. The WebView only presents state. Keep
credential documents, reset-credit IDs and raw provider payloads out of
frontend state, browser storage and logs. Clear secret inputs on submission.
Keep secrets out of chat, commits and provider errors.

## Account access

Requested OAuth sign-in and user-selected imports may proceed. Only an
explicit **Find on this computer** request allows one read-only pass over
the [documented](docs/security.md) local Codex/Cockpit allowlist, including
an existing supported decryption key. No recursion, background scans, sync,
source writes or key changes.

Obtain separate explicit confirmation for real reset credits, billable or
irreversible provider actions, backup or restore of user data, deletion or
overwrite outside GSwitch storage, signing key or identity rotation,
notarization and new distribution destinations.

## GitHub and releases

Write Issues and comments in English. Use unstacked PRs. Never push protected
branches, force-push or rewrite history. The maintainer is the sole author on
`main`. No attribution trailers or direct merges of bot-authored commits.
Change version files only in a dedicated release commit.

An implementation **and publication** request authorizes the normal
[release](docs/release.md) across turns in that conversation unless stopped
or limited to review. Use the next unused patch unless specified. After
required checks, tag the exact merged `main` commit, run production updater
signing, verify draft assets and notes, and publish. Failed gates stop
publication. Optional maintainer-only account checks need no waiver.
See [testing](docs/testing.md) for checks and [docs](docs/README.md) for workflows.
