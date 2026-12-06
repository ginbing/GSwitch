# Workflows

This document owns durable user-visible workflow semantics. Source, tests, and
the Codex runtime own exact command names, payload fields, and behavior at a
particular revision.

## Account intake

All intake methods produce the same local saved-account model. A new login for
the currently selected account can also apply that credential to Codex after
the browser login is saved, provided Codex is closed and the live document has
not changed. Other intake never changes the live identity.

### ChatGPT OAuth

1. Create an isolated GSwitch-owned `CODEX_HOME`.
2. Ask the official Codex App Server to start ChatGPT login.
3. Show the returned HTTPS authorization URL for copying or an explicit
   **Open browser** action. Do not open it automatically. Use Codex's local
   success page so completing login does not launch the ChatGPT desktop app.
4. Wait for the matching completion event. Once accepted, show **Finishing
   sign-in**; closing the browser or dialog does not cancel this local commit.
   Read the complete credential document into an owner-only pending credential
   before ending the isolated profile. Use its fresh access-token snapshot for a
   read-only metadata check without requesting a proactive refresh.
5. Match the verified identity, email when available, and saved generation to
   the intended account. Write the complete document into the account store in
   one atomic commit that advances its credential generation. An existing
   identity replaces its original record rather than adding a duplicate.
6. If this was the selected live account when login started and is still selected,
   Codex is closed, and the live document is unchanged, apply the saved login
   through the normal switch transaction. Otherwise show **Apply** for a saved
   current login or leave a non-current account ready for its next switch.

Cancellation before the completion event and timeout end the isolated login.
OAuth is the default login experience; GSwitch does not implement a parallel
OAuth protocol. An unreadable live Codex credential does not block a new
browser login, but prevents automatic application to that live profile.
A failed status query in the WebView does not end the isolated login. Keep the
login ID and retry the read; only a terminal status from the login operation
may be presented as completed, failed, cancelled, or timed out.
For **Sign in again** on a saved account, retain the selected account ID and
compare the newly verified user and workspace identity, plus an available
email, before replacing that account's saved credential. A different login,
removed account, or changed identity leaves the saved account and live Codex
credential unchanged. The WebView receives only a safe failure category.
If account verification or saving fails after completion, the protected login
can be retried without repeating browser authorization. A rejected identity
cannot overwrite the selected account. A failed cleanup of the isolated profile
is reported separately from the saved-login result. The App Server is stopped
before the isolated profile is removed.

### JSON or file import

A complete Codex auth document is migration input, not an editable GSwitch
schema. Derive its stable identity locally, preserve unknown fields, and use
the existing access-token snapshot for the current ChatGPT account metadata
check. Require the returned workspace entry to match the imported identity.
Only an authentication-specific failure for an inactive ChatGPT identity may
fall back to the isolated official Codex runtime; network, timeout, 5xx, and
parse failures never trigger managed refresh. A current externally owned
identity gets one live-credential reread/retry and never enters that fallback.

Pasted JSON is transient form input and is cleared after submission. Selected
or dropped files are read by Rust; their contents are not returned to the
WebView. After successful saves, the normal background quota projection path
refreshes each imported ChatGPT account without making the batch wait for
network requests.

GSwitch can import a complete official Codex auth document and explicitly
user-selected public exports from Cockpit Tools, Sub2API, and CPA. It does not
inspect another application's account storage automatically. The Add Account
dialog prioritizes **Import existing** with one-shot **Find on this computer**
and **Choose files** actions, then **Add new** with official Codex sign-in;
paste JSON and API-key intake remain under Other methods. After the user starts
Find on this computer, Rust reads only the documented Official Codex profile and
Cockpit production/legacy roots (`codex_accounts.json`, direct detail files,
and the existing secure-storage key). A user-selected alternate folder is
bounded to the same allowlist. The preview contains only email, workspace or
account name, local plan, source, and New/Already/Unsupported state. Already
saved identities are disabled and never replaced.

The local migration decoder accepts only the current Cockpit version-1
`codex`/`AES-256-GCM` envelope with its existing 32-byte key and 12-byte nonce,
or an unencrypted known Codex record. It never creates, rotates, repairs, or
rewrites Cockpit files. Confirming a preview rereads the selected records and
rederives identity; a changed identity makes the preview stale. Supported
records are reduced to the minimum complete Codex credential shape and then
sent through the normal snapshot-first intake path. There is no startup scan,
watcher, scheduler, plugin source, or generic search surface.

The native picker and drop handler accept one or more files in one bounded
operation: at most 64 files and 64 MiB in aggregate, with the existing 10 MiB
per-file limit. Rust reads and parses all readable files before starting
credential validation, deduplicates candidates across the selection and saved
profiles by `AccountIdentity`, then validates candidates sequentially. The
result reports imported accounts plus duplicate, unsupported, and failed
counts; it does not expose file paths, credential material, or provider errors.
Portable exports are converted only to the minimum complete Codex credential
shape needed for validation. Cockpit-specific private metadata such as 2FA
secrets, passwords, phone fields, notes, labels, tags, and mail settings is
dropped rather than copied into GSwitch.

### Portable GSwitch export

Selection mode is the normal way to act on several saved accounts. The
WebView holds only selected account IDs; Rust verifies those IDs under the
operation lock, reads the matching complete snapshots from the account store,
opens the native save dialog, and writes one explicitly user-authorized
portable document. It returns only an aggregate count or cancellation state.

The version-1 format is a single JSON object:

```json
{"format":"gswitch-accounts","version":1,"accounts":[...]}
```

Each entry contains the complete credential document and optional label or
workspace display metadata. It excludes account IDs, account kind, email, plan,
identity, quota/cache data, reset-credit state, Wake state, recovery records,
settings, paths, updater data, and source metadata. Before the native save
dialog, the UI makes clear that the file is unencrypted. On Unix the write uses
private file permissions; users still choose a private location and remain
responsible for deleting the export when finished.

The existing bounded Rust batch parser recognizes this format by its explicit
`format` field, accepts only version 1, and fails closed for other versions. It
then uses the normal identity deduplication and validation path. Filename or
extension never selects a parser.

### API key

Use the official Codex login surface in an isolated profile. The key field is
transient and cleared after submission. API-key accounts are stored as
unverified for subscription behavior: GSwitch must not make a hidden billable
request merely to validate them, and subscription quota, reset credits, and
Wake do not apply.

## First launch and live identity

GSwitch inspects the effective Codex credential-store policy and current live
identity. If the current identity is unknown to GSwitch, it is user data: show
it as an unsaved current account and offer to save it before any replacement.

**Add current account** reads a file-backed ChatGPT credential and derives its
stable user/workspace identity locally. A read-only account check uses that
access-token snapshot; the returned workspace must match. Before saving the
complete live document and non-secret account metadata, GSwitch rereads the
live credential. If Codex has written a newer document for the same identity,
it retries the read-only check once with that snapshot; an identity change or
another update aborts. It never requests a managed refresh, even when the
read-only check returns an authentication error. Copying the live document to
an isolated profile would not make such a refresh safe: it could rotate the
provider's refresh-token chain while Codex still owns the live credential.
This read/save action remains available while Codex is running and never writes
live `auth.json`. API-key current-account intake keeps its existing isolated
non-refreshing account read.

Switching requires an effective file-backed credential store. Any supported
change to that policy is explicit, preserves other Codex configuration, checks
the effective configuration through Codex, and refuses managed, keyring-only,
ephemeral, or ambiguous states it cannot migrate safely.

## Switch account

The visible interaction is one **Switch** action. Rust owns the full transaction:

1. acquire the single credential-operation lock;
2. reject an active or uninspectable external Codex runtime before any provider
   request;
3. confirm the effective file-backed store through the supported Codex
   configuration surface, then stop that helper process, and settle any
   interrupted switch bookkeeping against a stable read of live `auth.json`;
4. read the live credential and preserve it into the matching saved profile only
   when it belongs to the same saved generation and no newer login awaits
   application;
5. validate the target snapshot: ChatGPT uses the saved access token for one
   read-only account check, routing it to the selected workspace from the
   credential or its stable identity claim; API-key identity is checked locally
   without a network request;
6. only when that ChatGPT check returns 401 or 403, check the external process
   state again, allow one [managed refresh](#managed-refresh), and repeat the
   account check once with the resulting credential;
7. persist pending-switch metadata and protected rollback auth;
8. check the external process state and live credential fingerprint again, then
   atomically replace the live credential (if the final process check,
   fingerprint check, or write fails, immediately settle unwritten intent when
   `auth.json` is readable);
9. reread `auth.json` and confirm the requested complete credential locally;
10. commit the active profile only after that verification.

A switch back to the same identity is still a transaction when the saved login
is newer than the live document. Identity equality alone cannot report success.
The write and readback must apply that saved generation. A normal Codex token
rotation may still reconcile to the saved record when it matches the expected
prior generation.

A successful ChatGPT snapshot check updates only normalized non-secret account
metadata. It does not start an isolated App Server, refresh the token, or rewrite
the saved credential. Rate limits, transport and TLS failures, timeouts, 5xx
responses, and malformed responses fail the switch without entering managed
refresh. The write-time verification never starts a second App Server.

If verification fails, restore the previous credential only when the live file
still matches what GSwitch wrote. An external change makes the result ambiguous,
so recovery fails closed instead of overwriting it.

Switch failures cross the Tauri boundary only as a sanitized code. Target
provider unavailability, workspace mismatch, local verification failure, and
post-write verification with a successful rollback are distinguished from
sign-in, open-Codex, credential-change, file-store, and recovery failures. The
frontend combines the code with already-present account display data; provider
errors, credential contents, and filesystem paths remain in Rust.

The UI never marks a target active optimistically. A failed switch reloads the
workspace snapshot immediately so live-account and recovery state reflect disk
reality. If Codex is running, ask the user to quit it and retry; v1 does not
kill or restart Codex.

Removing a saved profile is serialized by GSwitch's single-operation lock and
settles any interrupted switch from live `auth.json` before acting (refusing
removal when the current Codex account cannot be confirmed). GSwitch protects the live identity:
it cannot remove a profile that matches the current file-backed Codex credential
or the account marked active in its store. Removing another saved profile only
updates GSwitch's account library; it never edits live `auth.json` and is allowed
while Codex runs. If another GSwitch operation owns the lock, the confirmation
stays open and asks the user to retry after that operation finishes.

## Managed refresh

Switch, a manual quota refresh, and Wake share one isolated refresh for a saved
ChatGPT sign-in that ChatGPT rejected with 401 or 403 and that no running Codex
process owns. GSwitch copies the saved credential into a GSwitch-owned profile
and asks the official App Server for one token refresh.

Codex does not report that refresh's outcome in a supported form. The minimum
supported version answers from its cached account after a failed refresh, and
current versions reject the read without a typed reason. GSwitch therefore
never takes the outcome from the App Server reply. It rereads the profile's
complete credential and requires the saved identity. A rotated document is
committed immediately, or kept as a pending credential if that commit fails, so a
consumed refresh token never stays saved; a document for another identity is
never saved.

The caller then repeats its own provider request once with that credential. A
second 401 or 403 is the confirmed rejection, and only then is the account
marked as needing sign-in. A Codex runtime that cannot start or answer, an
unreadable profile, and every non-authentication provider failure leave the
sign-in unjudged and are reported as unavailable. A refresh that fails only
transiently at the identity provider while ChatGPT stays reachable cannot be
told apart from a rejected one and is also reported as needing sign-in; a
later successful refresh or a new sign-in clears it.

## Quota

Quota is read from ChatGPT's current read-only usage endpoint with the live
access-token snapshot when Codex is running, or the saved credential snapshot
when it is not. GSwitch sends no App Server request and writes no credential
for a successful ordinary read. All provider reads share one HTTP client, so
reads after the first reuse its open connection instead of a new TLS
handshake. It normalizes the provider's primary,
secondary, and additional buckets into five-hour, weekly, and other windows by
the durations supplied by the provider; missing or malformed values remain
unknown. The card renders whichever Codex windows the provider actually supplies,
including a five-week Free-plan window, with its reset time. It does not
invent a five-hour or weekly window for a plan that lacks one.

Codex starts a window with the first request after the previous one ended.
Until then the provider reports an unused window whose reset is a full window
after the moment of reading, so its reset time moves with every read. Rust
marks such a window, unused with the full duration left, as not started, and
the card says it starts on next use instead of counting down. A started window,
even seconds after Wake, already counts down and keeps its reset time.

Before normalization, Rust validates the consumed usage-response structure:
the plan marker, optional quota containers, and supplied windows and reset
summary. Absent/null optional windows and unknown plan names remain valid;
unrecognized JSON and wrongly typed containers are invalid responses. A failed
read preserves the last successful quota, reset details, and reading time.
It never becomes an authentication failure merely because parsing failed.

The supported minimum is Codex 0.144.5. GSwitch sends its rate-limit request
with a null parameter payload for that version and retries once with an empty
object only when a newer server explicitly rejects the parameter shape. It
never treats a cached `account/read` result as proof that a credential can reach
the provider.

If the read-only endpoint rejects an inactive saved credential with an
authentication response, a manual refresh may use the
[managed refresh](#managed-refresh) and then repeats the read-only request
once. When the saved access token's own expiry has already passed, that
request is certain to be rejected: a manual refresh goes straight to the
managed refresh, and an automatic refresh asks for a manual refresh without
sending it. A successful read-only result stores only the quota projection. A reading stays current until
it is replaced, and the card shows how long ago it was read; only a reading
marked unread after a reset, or kept after a failed read, is shown as stale.
API-key accounts show quota as not applicable.

GSwitch reads an account when its quota can have changed. While the window is
visible it reads the current Codex account every two minutes, or one minute
after the window regains focus; another account after thirty minutes, or as
soon as one of its quota windows passes its reset time; an unread account at
once; and an account right after the user switches to it, wakes it, or signs
in again. A hidden window makes no reads. Retries count from the actual attempt
and its completion, so time spent waiting in a lane cannot consume the retry
interval. Manual refresh remains available,
and a failure only the user can fix (a rejected sign-in, a sign-in that needs
a manual refresh, or an identity mismatch) waits for the user.
Quota is operational account state, not usage analytics.

The workspace renders its cached quota immediately and refreshes unknown or
stale ChatGPT accounts in the background. Automatic reads run one at a time.
A user's Refresh or Refresh all runs in its own lane of up to three read-only
reads, so it never waits behind automatic reads; a still-waiting automatic
read for the same account gives way to it, and a started read is joined. Only
an account whose read shows that its saved sign-in needs the official token
refresh then takes the credential lock, one account at a time. Read-only and
automatic refresh use only a credential snapshot for its provider
read. It does not hold the credential-operation lock while waiting for the
provider or start a managed token refresh. A short locked commit rechecks the
saved account identity and credential generation, so a concurrent switch or
sign-in cannot make an old result authoritative. If the saved sign-in is
rejected, the card asks for a manual refresh, which may use the existing
identity-checked managed refresh path when safe. One failed account does not
stop the remaining queue. Its card keeps
the last result marked stale, or shows quota as unavailable when no snapshot
exists. A compact warning on that card explains the safe failure category and
last successful update; old percentages are explicitly labelled as the last
result. The batch notice reports failed quota refreshes, or confirms refreshed state
and quota when all succeeded. Toolbar **Refresh** syncs `appSnapshot` first so
live account state, active badges, safety notices, and newly recovered accounts
are current before the quota batch starts; card **Refresh** and idle window
focus or visibility changes also sync `appSnapshot` quietly. Adding, importing,
or saving an account follows the same refresh path. When a running Codex instance is
identified as using the account, GSwitch rereads the live file-backed
credential immediately before the request and retries once only when the same
identity has a newer credential. If the active identity cannot be safely
identified, the cached projection remains and the UI offers a retry. A 429,
transport, TLS, DNS, timeout, parse, or provider-server failure never starts a
managed refresh. Reset-credit detail failure does not erase a successful usage
result; its detailed rows remain unavailable until a later successful detail
read. A refresh reads credit details only when the usage response's credit
count differs from the saved list, the saved list is missing, or this GSwitch
process has not read it in the last hour. Otherwise it keeps the saved list,
which is filtered for expiry when read; redemption still matches the pick
against a fresh provider read. That read time stays in memory: the credential
generation advances only when the count or the list itself changes, never to
confirm an unchanged list.

## Reset credits

The provider's available count is authoritative. Individual credit details stay
in Rust-owned storage; the frontend receives only the useful summary needed for
display and action eligibility.

**Use reset** is always explicit. Immediately before redemption GSwitch:

1. refreshes the provider's reset-credit state;
2. keeps only available and unexpired credits of the Codex rate-limit reset
   kind (a credit with no reported kind comes from an older payload that
   carried only Codex resets; any other kind is never listed or redeemed);
3. finds the credit the user picked by its expiry and, when both sides report
   it, its grant time. The WebView never holds a credit ID; if the picked
   credit is no longer available, nothing is consumed and the refreshed list is
   saved for the dialog;
4. persists a non-secret pending reference plus the selected credit and unique
   idempotency key in protected storage;
5. consumes that exact credit through Codex;
6. clears the pending record only after an authoritative outcome;
7. refreshes quota and reset-credit state, and the card shows that result
   immediately without a manual refresh.

If detailed credits are unavailable, GSwitch may show the count but cannot
redeem safely. A confirmed redemption remains confirmed if the post-action
refresh fails; the UI reports the refresh warning separately. An interrupted
request reuses the durable idempotency key during recovery. After a failed
request the workspace reloads its state, so a pending record shows the recovery
prompt at once.

A new pick is refused while any reset record is pending, so it can never
silently consume the recorded, possibly different credit; only recovery replays
that record. Saved credit lists are recomputed when read, so a credit that
expired after the last provider read is no longer offered.

`reset` and `alreadyRedeemed` are confirmed outcomes. `nothingToReset` and
`noCredit` explicitly mean no credit was consumed. Each outcome tells the user
whether a credit was used; a confirmed reset names the account and the expiry
of the credit it used, and `nothingToReset` says the account does not need a
reset right now.

A failure crosses IPC as a code that says whether a credit could have been
used. Before the consume request nothing was spent, so those failures are
"not started" unless they name a more specific cause: GSwitch busy, Codex
running, recovery required, credit details unavailable, or a picked credit no
longer available. After the consume request, an explicit provider rejection
and an unknown outcome are reported separately; both keep the pending record
so a retry reuses the same credit and key. Recovery is a user-directed
retry of the exact recorded credit and key; it never selects a replacement
credit automatically. When recovery is pending, the workspace names the saved
account it belongs to; it never exposes the credit ID or idempotency key.

A pending reset can be discarded only when retrying can no longer help: its
saved account is gone, or the provider rejected a replay of a credit it no
longer lists as available. Neither case can lead to a second consumption by
GSwitch, but GSwitch also cannot confirm whether the original request went
through, and the dialog says so. A timeout or other unknown outcome never
permits a discard. An account with a pending reset cannot be removed.

There is no automatic redemption, expiry watcher, or scheduler.

## Wake

Wake sends one short Codex model request for each selected saved ChatGPT
account, even when quota is already available or that plan has no five-hour
window. It does not redeem reset credits, route normal work, schedule future
requests, or rotate the active account. The card exposes Wake for every saved
ChatGPT account; quota display and refresh are separate actions. A running
Codex process does not make an account ineligible: a matching active identity
uses one live access-token snapshot, a different identity uses the saved
snapshot, and an unidentifiable active process uses the saved snapshot without
a managed refresh. GSwitch never writes live `auth.json`.

An authentication failure for a definitely inactive account may use one
[managed refresh](#managed-refresh), after which the Wake request is sent once
more. Only a second authentication failure reports Needs sign-in; a refresh
that could not run reports Failed. An active or uncertain account never
enters this fallback. GSwitch reads the live token once immediately before the
request. It does not retry after uncertain delivery.

The request is one direct streaming `POST /codex/responses` call through the
current ChatGPT Codex route: `gpt-6-luna`, low reasoning effort, the provider's
default service tier, a single `hi` text input, no tools, files, or project context, and
`store: false`. HTTP success alone is insufficient: the response stream must contain
nonempty assistant output and `response.completed`. A rejected, incomplete,
malformed, or interrupted stream is never labeled successful. If ChatGPT
explicitly rejects the default model, the result offers a user-initiated retry
of that account with `gpt-5.6-luna` at low effort. Other failures do not offer
that model retry. There is no generic Responses client, proxy, second App
Server, or automatic retry after a request may have reached ChatGPT. GSwitch
does not create a local Codex conversation or persist the Wake prompt or reply.
`store: false` is a request setting, not a claim that the provider retains no
operational records. A card's quota reset countdown is unrelated to whether
Wake sent a request or received a reply.

Wake all, one-account Wake, and selected-account Wake run sequentially and are
cancellable between accounts. One Wake operation runs at a time. Its requests
hold no credential-operation lock, so quota refresh, switching, and other
GSwitch work continue during a Wake and never make it fail as busy; a card can
start Wake while its own quota refresh runs. Only the managed refresh after an
authentication failure waits for that lock, then rereads the saved account and
checks again that no running Codex owns or hides the identity. Needs sign-in
marks only the saved credential generation that ChatGPT rejected, so a
credential saved while the request was in flight stays usable. They return one result per ChatGPT account:
Reply received, Rate limited, Needs sign-in, Sent but not confirmed, Model
unavailable, Invalid request, Service unavailable, Request rejected, Failed,
or Cancelled. Rust records each account's request state as not sent, possibly
sent, or sent. It exposes the HTTP status when one exists, while provider bodies
and credentials stay in Rust. The focused result dialog resolves each result to
the saved account's email and workspace and shows a localized status. The
heading counts replies, uncertain requests, failures, and cancellations. If the WebView temporarily cannot read
progress, it retains the operation ID and retries status reads without
restarting the request. Wake all, selected Wake, and single-card Wake all run in
the background without auto-opening a dialog; the card actively being woken
(`current_account_id`) shows a non-blocking spinner on its Wake button while
leaving Refresh, Switch, and clicking Wake to open progress enabled. While running, the toolbar button shows
`Waking (n)` and opens details on click; closing running details does not cancel
the operation or its status reads. Completion syncs `appSnapshot` first, queues
post-Wake quota refreshes for accounts where a request was sent or possibly sent
(skipping `cancelled`, `needs_sign_in`, and `not_sent` rows, and waiting for any
already-started pre-Wake refresh before reading post-Wake quota), fires a summary notice, and returns the toolbar button to
**Wake all** so a second click starts a new Wake rather than reopening old
results. Each eligible row in `WakeDialog` shows the Wake reply status separately from
its post-Wake quota refresh status (`Quota updated`, `Quota update pending`, or
`Quota update failed`). When an account had a Wake failure or post-Wake quota refresh
failure, its card shows a compact status strip with **Details**, and the
section header exposes **Wake results** until the next Wake starts. A later
accepted fresh quota reading resolves that account's failed follow-up; an old
cache or superseded response cannot resolve it. Closing `WakeDialog` preserves
pending follow-ups and their eventual failures. Only when every account replied
and its quota update succeeded does closing the dialog clear completed results.
There is no result history dashboard.
One account's failure does not stop the remaining queue.

## Recovery

Interrupted switch and reset-credit actions retain non-secret durable intent
plus recovery material in the account store. Interrupted switches reconcile
automatically whenever `appSnapshot`, live-account inspection, switching, or
another credential operation reads a stable file-backed `auth.json` twice:
GSwitch never writes `auth.json` or refreshes tokens during reconciliation,
preserves external sign-ins (`UnknownAccount`) and sign-outs (`NotSignedIn`),
and clears `needs_apply` only when live `auth.json` matches the saved
credential so a newer saved login stays pending application. If `auth.json` is
unreadable (`credential_unreadable`), its identity cannot be derived
(`identity_unverified`), or the operation lock or store commit fails
(`state_unavailable`), GSwitch keeps `pending_switch` intact and surfaces a
specific notice with **Refresh**. If a validated credential
refresh cannot be committed to the store, GSwitch keeps it as an owner-only
pending credential. If that write also fails, the isolated profile is removed
instead of being kept. Older inline stores are verified and rewritten, and a
version-4 store from the Stronghold vault is left for GSwitch 1.0.32 to move,
as described in [architecture.md](./architecture.md); interruption leaves the
old source recoverable.

Pending-credential recovery is an explicit Rust command, not automatic startup
replay. `AppSnapshot` exposes only the non-active `pending_credentials` count
(excluding actively finishing OAuth staging files) and whether all remaining
entries are permanently obsolete (`pending_credentials_discardable`), surfacing a
recovery notice and confirmation dialog in the WebView. Confirming recovery
rederives identity, checks the saved generation before replacing an existing
credential, and refuses a stale or ambiguous entry. For an account not yet
saved, it creates one local recovered profile without a provider request. A
successful store commit precedes removal of the pending file; the command
returns only the number recovered. The UI keeps the save result separate from
its subsequent account-state check. If saving succeeds but that check fails,
the error says credentials were saved and directs the user to Refresh rather
than retrying recovery. When only permanently unapplicable entries
remain (for example, superseded by a newer sign-in or belonging to a removed
account), the dialog offers an explicit two-click discard that retires only
those obsolete entries and never deletes a recoverable copy.

A damaged GSwitch account store starts in recovery mode. Resetting it preserves
the damaged file under a recovery name and creates an empty GSwitch store; it
never deletes or rewrites the live Codex credential. The recovery workspace
does not show an empty-state onboarding flow or allow account actions: the user
must explicitly confirm the GSwitch-only reset before normal intake resumes.
