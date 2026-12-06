# Security and recovery

GSwitch handles password-equivalent credential material. These invariants are
product behavior, not optional implementation polish.

The optional Windows installer helper verifies the selected release asset's
SHA-256 metadata against the downloaded bytes before launch and fails closed
when verification is unavailable. This complements updater signatures and
release provenance; it does not supply Windows publisher trust. Release tag
updates/deletions are restricted by the live GitHub tag ruleset. Distribution
procedure and trust limits belong to [release.md](./release.md).

## Secret boundary

- Complete saved credential documents, individual reset-credit IDs,
  idempotency keys, and rollback auth live in the owner-only `accounts.json`;
  pending recovery copies live in owner-only files beside it. Rust alone reads
  them, and none is returned to React.
- This is the protection Codex gives its own `auth.json` under the default
  file store: plain JSON that only the current user can read. On Unix, GSwitch
  writes these files with mode `0600` inside `0700` directories. On Windows
  they keep the per-user profile permissions of the application config
  directory. Any process running as that user can read them, and so can a
  backup of that directory.
- GSwitch 1.0.30 and earlier kept these secrets in a Stronghold vault whose
  root key lived in the platform credential manager. Only GSwitch 1.0.31 and
  1.0.32 move that vault into the owner-only files; this version cannot read
  it. A store that still references the vault leaves both files unchanged and
  the library unavailable, and recovery points to 1.0.32. A vault beside a
  newer store, such as after a storage reset, is kept unread. The renamed
  snapshot of a finished migration is deleted with its lock and temporary
  files. A root key whose deletion was interrupted or refused stays behind;
  without its snapshot it protects nothing.
- Preserve the complete Codex-generated document rather than rebuilding known
  token fields; unknown future fields must survive a round trip.
- A pasted auth document or API key may exist only in its transient input until
  submission and must be cleared immediately afterward.
- Selected or dropped auth files are read in Rust. A batch is capped at 64
  files and 64 MiB in aggregate, retains the 10 MiB per-file limit, and parses
  all readable files before sequential credential validation. File contents,
  absolute paths, and individual failure details are not placed in WebView
  storage or returned in the aggregate result.
- Import support for Cockpit Tools, Sub2API, and CPA applies to files the user
  explicitly selects or drops. GSwitch does not inspect another application's
  account storage automatically. After the user explicitly starts **Find on
  this computer**, it may read only the documented Official Codex profile
  and Cockpit allowlist, including the existing secure-storage key needed to
  decode a supported Codex detail. The read is bounded and strictly
  read-only: no key creation, rotation, repair, source rewrite, watcher,
  scheduler, or generic recursive search is allowed. A changed source
  identity invalidates the preview before normal intake runs. When a portable
  Cockpit export or local record includes non-Codex account metadata, GSwitch
  drops password, 2FA, note, phone, tag, group, provider, and mail-setting
  fields.
- Do not write credentials, raw provider payloads, reset-credit IDs, or account
  secrets to logs, telemetry, issue-report output, or user-facing errors.
- The production WebView CSP permits bundled local assets and Tauri IPC only.
  It does not grant browser-network, shell, filesystem, or path-opening access.
  OAuth URLs are opened by a Rust command after the corresponding in-memory
  login is checked.
- Credential-bearing files use atomic replacement and restrictive permissions
  where the operating system and filesystem support them.
- Portable export is explicit credential egress: Rust validates selected saved
  IDs, opens the native save dialog, and writes only after the user accepts the
  unencrypted-export warning. The WebView receives neither credential content
  nor destination path. The versioned format excludes account operational
  state, reset/recovery IDs, provider payloads, paths, and source metadata.

The GSwitch account store lives under the application's config directory. The
versioned JSON store owns a handful of saved profiles, not relational data. Do
not add a database or export subsystem without a concrete accepted need.

## Process boundary

A running Codex process may retain old credentials in memory or write state
after a file replacement. Before any live credential mutation, GSwitch detects
known Codex Desktop, CLI, App Server, and IDE-owned processes. A relevant process
whose command line cannot be inspected is unsafe, not absent.

The switch operation fails before any provider request and tells the user to
quit Codex. GSwitch does not silently kill, restart, or manage external Codex
processes. Switching checks again before an authentication-only managed refresh
and immediately before replacement to narrow both race windows.

GSwitch-owned isolated App Server children are scoped to their operation and
excluded only from that operation's external-process check. They are terminated
when the operation ends.

GSwitch-owned helpers enter a kill-on-close Windows Job Object before their
primary thread runs, or an independent Unix process group. Only operation-owned
processes are terminated. The Unix leader stays unreaped until group cleanup
to prevent process-group ID reuse. Cleanup is bounded to five seconds; unconfirmed
cleanup blocks conflicting mutations until restart. GSwitch does not inspect
CLI release metadata or update the user's Codex installation.

Saving the current file-backed ChatGPT account uses the live access-token
snapshot for a Rust-only read-only account check. It matches the returned
workspace to the locally derived stable identity, rereads the live credential
before saving, and revalidates once if Codex has written a newer document for
the same identity. A changed identity or another change aborts. The action
never rewrites live `auth.json` or starts an isolated managed refresh, so it
remains available while Codex is running. Copying a live credential into an
isolated profile would not preserve refresh-token ownership if that profile
requested a managed refresh. API-key intake retains its existing isolated
non-refreshing check; switching and other live credential mutations retain the
external-process guard.

## Storage and concurrency

Credential-affecting operations are serialized by an in-process mutex and a
cross-process file lock. GSwitch also runs as a single instance, because a
second process would act on its own stale in-memory copy of the store and could
overwrite a pending reset record or a newer credential. Each store change is one
atomic replacement of `accounts.json`, so credentials and the rest of the
account record cannot diverge. A changed credential advances its account's
credential generation and must still derive that account's identity. Persist
the store successfully before changing its in-memory projection. Startup
loading and migration hold the same cross-process operation lock through their
commit.

Atomic writes protect against partial files; they do not by themselves prove
that the data being written is current. Every mutation must also verify identity
and expected prior state.

An accepted OAuth completion is staged as an owner-only pending credential
before its provider check and short serialized save. A failed verification or
save keeps that staged credential for a retry, without keeping the isolated
profile. The selected account ID, stable identity, and saved credential
generation are checked again at commit. Browser closure after acceptance does
not cancel the commit. Isolated-profile cleanup failure is separate from
whether the login was saved.

## Switching invariants

Before replacing live credentials:

1. the live profile must explicitly use the file store, and the official App Server in a short-lived GSwitch-owned profile must confirm that machine policy does not override it; do not initialize App Server against the live profile for this check;
2. no external Codex runtime may be active or uninspectable, and that check must
   happen before target-network validation;
3. the current live identity must be saved or the live profile must be empty;
4. the newest live credential may be reconciled into its saved profile only
   at the expected saved generation and when no newer login awaits application;
5. a ChatGPT target must pass a read-only account check with its saved snapshot,
   or an API-key target must pass local structure and stable-identity checks;
6. a ChatGPT 401 or 403 may use one isolated managed refresh after another
   external-process check, but rate limits, transport, TLS, timeout, 5xx, and
   parse failures must not enter that fallback;
7. any refreshed credential must still match the saved identity before it is
   persisted, and must pass the read-only account check before it can become
   the live credential;
8. pending recovery intent must be durably stored;
9. the external process state and live credential fingerprint must still match
   the preflight observations.

After replacement, success requires a local reread of `auth.json` to derive the
requested complete credential. That check does not start App Server or make a provider
request. Rollback is allowed only if the live file still matches the credential
GSwitch wrote. Otherwise fail closed and require recovery. A stale saved refresh
token must never overwrite a newer live token.

Changing Codex credential-store policy is explicit. Never extract keyring or
ephemeral credentials, bypass managed policy, or assume that writing
`auth.json` changes the effective identity when another store is authoritative.

## Isolated-operation invariants

OAuth, authentication-only switch/import/quota fallback, and reset redemption
use short-lived GSwitch-owned Codex profiles. Ordinary ChatGPT switch and import
validation use the Rust-only read-only backend client first. A valid switch
snapshot may update normalized non-secret metadata but must not refresh or
rewrite the saved credential. Before persisting any refreshed credential,
verify that its account kind and identity are unchanged. Delete the isolated
profile on every exit. If a refreshed credential cannot be committed to the
store, keep it as a pending credential when possible; never keep an isolated
`auth.json` as a fallback.

Ordinary quota refresh is a read-only provider projection. When Codex is
running, GSwitch rereads the file-backed live credential immediately before
the request and uses that token snapshot when its identity matches the target.
If the read gets an authentication response, it rereads once and retries only
when the same identity has a newer credential. It never writes the live file or
uses App Server for that active path. A running Codex instance on another saved
identity can still be read through the target's saved snapshot. Only an
authentication failure for an inactive account may enter the managed isolated
refresh path; 429, transport, TLS, DNS, timeout, parse, and server failures do
not.

Wake uses a Rust-owned, direct ChatGPT Codex Responses request with one
access-token snapshot. A matching running Codex identity remains eligible, but
retains sole refresh-token ownership: GSwitch rereads its live file-backed token
once before sending and never writes live `auth.json` or starts a second App
Server. A safely inactive identity may use one isolated refresh only after an
authentication failure; an unidentifiable running process is never a reason to
skip Wake, but prevents that refresh fallback. Because the request itself holds
no operation lock, that refresh first takes the lock, rereads the saved
credential, and repeats the running-process check, and a sign-in mark applies
only to the credential generation that was rejected. The one standard-tier text
request has no tools, project or file context, locally saved conversation,
reset credit, or Reserve use. It sets `store: false` and does not retain the
prompt or model reply. Once it may have reached the provider, GSwitch reports
uncertainty instead of retrying. Only an explicit model rejection can offer a
separate user-initiated alternate-model request.

## Recovery invariants

- A pending switch records the target, expected identity, previous active
  profile, transaction stage, and the previous live auth. If a pre-write check
  or the live write fails, or if an operation was interrupted, GSwitch
  reconciles its own store only after two matching reads of `auth.json` with a
  verified identity (or confirmed absence), never writing `auth.json` or
  marking a newer saved login applied. Unreadable `auth.json`, unverified
  identity, or a failed store commit retains `pending_switch` and reports a
  specific status.
- A pending reset records the account, start time, and the exact credit and
  idempotency key so retry cannot intentionally double-consume.
- The WebView receives only the saved account of a pending reset and whether
  it may be discarded. It cannot read the provider credit or idempotency key.
- A pending reset may be discarded only when retrying can no longer consume
  its credit: the saved account is gone, or the provider rejected a replay of
  a credit it no longer lists as available. An unknown outcome never permits a
  discard, and an account with a pending reset cannot be removed.
- Ambiguous external changes are preserved, not overwritten.
- Switch errors returned to the WebView contain only a structured code for
  Codex-open, sign-in-required, file-store-required, credentials-changed,
  recovery-required, or verification-failed. Detailed provider, filesystem,
  and recovery errors stay in Rust.
- A failed account-store write must not silently discard a credential refreshed
  by Codex: keep a pending recovery copy when possible. If that write also
  fails, remove the isolated profile rather than keep its `auth.json` as a
  fallback.
- An explicit pending-credential recovery reads the pending files only in
  Rust. `AppSnapshot` exposes only the count of non-active pending files and
  whether all remaining entries are permanently unapplicable so the WebView can
  offer recovery or explicit discard. Recovery derives the document identity again, accepts an existing account
  only at the recorded generation, and refuses to overwrite a newer secret.
  It commits the store before retiring the pending file, so interruption can
  be retried. A document that fails the intended identity check stays pending
  and cannot be applied as another account; explicit discard retires only
  provably unapplicable entries and never removes a recoverable copy or an
  actively finishing OAuth staging file. IPC receives only a count, never a
  credential or recovery reference.
- An isolated profile is removed when its operation ends, once GSwitch has
  stopped the App Server's owned process group/job or its five-second cleanup
  bound has expired. Removal does not follow links, so the helper links Codex
  creates inside the profile are deleted without touching their targets. A
  profile that cannot be removed then, such as one a helper still holds open on
  Windows, stays until the next start.
- A forced stop can leave a profile behind. Each start removes leftover
  `gswitch-*` profiles unless a running GSwitch holds a profile's owner lock.
  Nothing in a leftover is read, applied, or kept for recovery. If Codex had
  rotated a token during the interrupted operation, that account may need
  **Sign in again**. This does not promise secure disk erasure.
- A damaged store, an account whose credential no longer derives its recorded
  identity, an unreadable pending credential, or an incomplete migration
  blocks mutation. None becomes an empty library. A store reset preserves the
  damaged file and never changes `CODEX_HOME/auth.json`. The recovery-only UI disables
  account intake, switching, quota refresh, reset credits, and Wake until the
  user explicitly confirms that GSwitch-only reset.
- Removing a saved account never removes the live Codex login.

Unknown, missing, stale, timed-out, or conflicting state remains unknown. Never
turn it into invented success.
