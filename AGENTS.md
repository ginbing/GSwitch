# AGENTS.md

GSwitch is a small, local-first Codex account utility. Keep both the product and its implementation deliberately small.

## Authority by proposition

The maintainer's current request owns task scope, product acceptance, public copy, visual taste, and semantic-ownership changes:

- **Executable behavior:** observed Codex/runtime/OS behavior, then consumed code/config/schema/artifacts, then behavioral tests, then prose.
- **Durable meaning:** maintainer decision, then smallest canonical owner routed by `docs/README.md`, then source as evidence.
- **Task procedure:** current executable command/workflow and official provider contract, paired with its local document.
- **Dynamic state:** live provider, OS, GitHub, or private evidence—not an undated repository assertion.

Issues own current shared work only (never acceptance or durable truth); closed Issues, old PRs, and existing patterns do not override those sources.
Update changed durable decisions in their existing owner in the same change;
never add a second docs index, status store, mutation path, account mirror, or parallel source of truth.

## Working rules

- Inspect current source and runtime evidence, then make the smallest complete change. Preserve unrelated edits and stage only task-owned files.
- Prefer direct behavior, explicit state, official Codex/Tauri interfaces, narrow dependencies, and one owner per durable fact.
  Do not add speculative compatibility paths, a provider framework, database, proxy/router, daemon, scheduler, automatic account rotation, or extra UI structure.
- **Rust vs. WebView:** Rust owns credentials, filesystem mutation, process checks, Codex-runtime interaction, persistence, and safety-critical state transitions.
  The WebView is presentation only: credential documents, reset-credit IDs, and raw provider payloads must never enter frontend state, browser storage, or logs;
  clear transient secret inputs on submission.
- Keep the flat module structure unless a module acquires two real, independent responsibilities; do not add speculative abstractions.
- On a fresh redesign request, treat existing UI, CSS, screenshots, concepts, Issues, PRs, and snapshots as behavior/content evidence only—never visual direction;
  persist aesthetic rules only when accepted as durable design guidance.
- Inspect official docs and installed source/types before wrapping or extending Codex, Tauri, or pinned providers.
  Forks, monkey patches, vendored internals, or replacements for supported behavior require separate maintainer approval.
- Never force-push, rewrite history, push a protected branch, or stage unrelated work; name branches and PRs after the accepted product change.
- Scope each PR to one problem, root cause, or acceptance goal (code, tests, and docs), split only for independent review/rollback, and never stack PRs on unmerged commits.
  Change version files only in a dedicated release commit; product PRs leave version files untouched.
- **Single author, no trailers:** The maintainer is the sole commit author on `main`.
  Never add `Co-authored-by` or any tool/bot attribution trailer to commits or squash messages, and never merge a bot-authored commit as is.

## Documentation routing

Start from task evidence; read `docs/README.md` only when durable meaning or a procedure is needed, then read the smallest matching owner:

- New capability or scope: `PRODUCT.md`
- Tauri/Rust/React boundaries or state ownership: `docs/architecture.md`
- OAuth, import, switch, quota, reset, or Wake: `docs/workflows.md`
- UI structure or visual behavior: `docs/design.md`
- Credentials, processes, mutation, or recovery: `docs/security.md`
- Tests or CI claims: `docs/testing.md`
- Packaging, signing, versioning, or distribution: `docs/release.md`

For reusable engineering decisions, consult only the smallest matching [Ginbing Playbook](https://github.com/ginbing/ginbing-playbook) guide as guidance
and verify it against GSwitch's local docs and runtime behavior.

Before nontrivial implementation, state a short plan, expected files, and doc changes—adding affected owner, mutation path, failure mode, and behavioral scenarios
when crossing credentials, provider state, persistence, recovery, concurrency, or truth ownership. Do not invent a cross-repository ownership map.

## External and irreversible actions

Keep secrets out of chat, logs, committed files, provider error bodies, and frontend state.
Local code, inspection, and safe test doubles never authorize external provider actions.

A maintainer request to implement and publish a change authorizes the normal release sequence across turns in this conversation (unless overridden by a review-only or stop request):
choose the next unused patch version unless specified, pass required checks, tag the exact merged `main` commit, run the production updater-signing workflow,
inspect draft assets/notes, and publish the verified Release without re-asking at version choice, signing, or publication.
Optional maintainer-only real-account checks in `docs/release.md` need no waiver when omitted, do not block release, and are recorded only when performed.
Failed release gates stop publication.

Obtain separate explicit maintainer confirmation before:

- redeeming a real reset credit or executing any billable or irreversible provider action;
- deleting or overwriting user data outside GSwitch-owned storage, or backing up/restoring user data;
- rotating signing keys or identities, or adding notarization or a distribution destination.

Directly requested OAuth browser sign-in, user-selected credential import, and GitHub branch/PR actions may proceed.
Explicit **Find on this computer** discovery may read the documented local Codex/Cockpit allowlist once (including an existing supported decryption key)
strictly read-only: no automatic scan, recursive search, source writes, key creation/rotation, watcher, or background sync. Selected export files remain the manual import path.

## Issues and completion

Use Issues only for current bugs, features, or bounded tasks needing shared tracking; execute named tasks directly without scanning the Issue queue.
Read an Issue's body, comments, metadata, and relationships before editing it, and write all GitHub Issue titles, bodies, and comments in English.
After implementation, close an Issue only when acceptance evidence is satisfied; otherwise keep only the remaining gap and point durable facts to their canonical owner.

## Validation and handoff

Run focused checks while editing, then the smallest complete local proof for the changed boundary before handoff.
Credential, provider-state, storage, recovery, and capacity mutations require regression coverage across real protocol, filesystem, process-safety, and UI boundaries.
Never claim an unexecuted check ran.

Use `docs/testing.md` for the current local and CI procedures. Common local checks:

- Frontend checks and production build: `pnpm run ci:source frontend`
- Windows installer helper checks (when `install.ps1` or helper logic changes): `pwsh -NoProfile -File scripts/test-install-helper.ps1`
- Desktop compilation check without bundling: `pnpm tauri build --no-bundle`
- Release configuration check: `pnpm run version:check`

Read the active GitHub ruleset for merge requirements rather than inferring checks from this file;
CI green alone does not prove product, provider, installer, signing, or recovery claims.
Report changed behavior, actual validation, limitations, commits, and any user handoff, then stop once the accepted claim is proven.
