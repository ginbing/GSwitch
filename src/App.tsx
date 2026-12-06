import {
  Check,
  CircleAlert,
  CircleCheck,
  Download,
  ListChecks,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { api } from "./api";
import {
  createTranslator,
  formatDateTime,
  formatNumber,
  formatRelativeTime,
  readLanguagePreference,
  resolveLocale,
  saveLanguagePreference,
  type LanguagePreference,
  type Translator,
} from "./i18n";
import { AccountCard, accountPrimaryName, accountSecondaryName, type AccountBusyAction } from "./AccountCard";
import { PopoverMenu } from "./PopoverMenu";
import { useAccountQuota } from "./useAccountQuota";
import type {
  AccountView,
  LiveAccountView,
  PendingResetView,
  ResetCreditDetail,
  ResetCreditOutcome,
  StorageView,
  SwitchFailure,
  SwitchFailureCode,
} from "./types";
import { AccountIntakeDialog, FirstRun, useAccountIntake } from "./AccountIntake";
import { WakeDialog, needsWakeQuotaRefresh, useWake, wakeResultLabel } from "./Wake";
import { Modal } from "./Modal";
import { friendlyError, type Notice } from "./feedback";
import { UpdateNotice, useUpdate } from "./Update";

type Dialog =
  | "add"
  | "enable-switching"
  | "recover-credentials"
  | "recover-reset-credit"
  | "storage-recovery"
  | "reset"
  | "remove"
  | "export"
  | "wake"
  | null;


const switchFailureCodes = new Set<SwitchFailureCode>([
  "operation_busy",
  "codex_open",
  "account_needs_sign_in",
  "file_store_required",
  "credentials_changed",
  "recovery_required",
  "local_verification_failed",
  "codex_app_server_unavailable",
  "codex_config_unavailable",
  "codex_config_cleanup_failed",
  "current_credential_unreadable",
  "current_account_not_saved",
  "target_check_unavailable",
  "target_workspace_mismatch",
  "post_write_verification_failed",
  "verification_failed",
]);

function asSwitchFailure(error: unknown): SwitchFailure | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && switchFailureCodes.has(code as SwitchFailureCode)
    ? { code: code as SwitchFailureCode }
    : undefined;
}

function switchFailureMessage(t: Translator, error: unknown, account: AccountView) {
  const failure = asSwitchFailure(error);
  const messages = {
    operation_busy: "switch.error.operationBusy",
    codex_open: "switch.error.codexOpen",
    account_needs_sign_in: "switch.error.needsSignIn",
    file_store_required: "switch.error.fileStoreRequired",
    credentials_changed: "switch.error.credentialsChanged",
    recovery_required: "switch.error.recoveryRequired",
    local_verification_failed: "switch.error.localVerificationFailed",
    codex_app_server_unavailable: "switch.error.codexAppServerUnavailable",
    codex_config_unavailable: "switch.error.codexConfigUnavailable",
    codex_config_cleanup_failed: "switch.error.codexConfigCleanupFailed",
    current_credential_unreadable: "switch.error.currentCredentialUnreadable",
    current_account_not_saved: "switch.error.currentAccountNotSaved",
    target_check_unavailable: "switch.error.targetCheckUnavailable",
    target_workspace_mismatch: "switch.error.targetWorkspaceMismatch",
    post_write_verification_failed: "switch.error.postWriteVerificationFailed",
    verification_failed: "switch.error.verificationFailed",
  } as const;
  const key = failure ? messages[failure.code] : messages.verification_failed;
  return t(key, { name: accountPrimaryName(account) });
}

function removeFailureMessage(t: Translator, error: unknown) {
  const message = String(error);
  if (/another gswitch operation is already in progress/i.test(message)) {
    return t("remove.operationBusy");
  }
  if (/active codex account cannot be removed/i.test(message)) {
    return t("remove.activeAccount");
  }
  if (/recover a previous switch before starting another|could not confirm the current codex account/i.test(message)) {
    return t("remove.recoveryRequired");
  }
  if (/unfinished reset/i.test(message)) {
    return t("remove.pendingReset");
  }
  return t("remove.failed");
}

function sameAccountView(left: AccountView, right: AccountView) {
  return (
    left.id === right.id &&
    left.label === right.label &&
    left.kind === right.kind &&
    left.email === right.email &&
    left.plan_type === right.plan_type &&
    left.workspace_name === right.workspace_name &&
    left.active === right.active &&
    Boolean(left.needs_apply) === Boolean(right.needs_apply) &&
    Boolean(left.sign_in_required) === Boolean(right.sign_in_required) &&
    (left.revision ?? 0) === (right.revision ?? 0)
  );
}

function accountGridHasGlobalMutation(busy: string | null) {
  if (!busy) {
    return false;
  }

  return [
    "import",
    "migration-import",
    "import-json",
    "import-key",
    "save-current",
    "enable-switching",
    "recover-credentials",
    "discard-credentials",
    "recover-reset-credit",
    "reset-damaged-store",
  ].includes(busy) || busy.startsWith("switch:") || busy.startsWith("reset:") || busy.startsWith("remove:");
}

// Irreversible actions take two clicks on the same button, as Codex's own
// reset button does. A second click within 300 ms of the first is ignored so a
// double-click cannot act on its own, and pressing anywhere else disarms it.
const CONFIRM_GUARD_MS = 300;

function useConfirmClick() {
  const [armed, setArmed] = useState<string | null>(null);
  const armedAt = useRef(0);

  useEffect(() => {
    if (armed === null) return;
    const disarmElsewhere = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[data-confirm]")?.getAttribute("data-confirm") !== armed) {
        setArmed(null);
      }
    };
    document.addEventListener("pointerdown", disarmElsewhere, true);
    return () => document.removeEventListener("pointerdown", disarmElsewhere, true);
  }, [armed]);

  const click = (id: string, action: () => void) => {
    if (armed !== id) {
      setArmed(id);
      armedAt.current = Date.now();
      return;
    }
    if (Date.now() - armedAt.current < CONFIRM_GUARD_MS) {
      return;
    }
    setArmed(null);
    action();
  };

  return { armed, click, disarm: () => setArmed(null) };
}

export default function App() {
  const [languagePreference, setLanguagePreference] = useState<LanguagePreference>(() => readLanguagePreference());
  const [accounts, setAccounts] = useState<AccountView[]>([]);
  const accountsRef = useRef<AccountView[]>([]);
  const [accountSignInNeeded, setAccountSignInNeeded] = useState<Record<string, boolean>>({});
  const [live, setLive] = useState<LiveAccountView | null>(null);
  const [storage, setStorage] = useState<StorageView | null>(null);
  const [pendingCredentials, setPendingCredentials] = useState(0);
  const [pendingCredentialsDiscardable, setPendingCredentialsDiscardable] = useState(false);
  const [discardCredentialsConfirmation, setDiscardCredentialsConfirmation] = useState(false);
  const [refreshingWorkspace, setRefreshingWorkspace] = useState(false);
  const workspaceRefreshRunning = useRef(false);
  const [pendingReset, setPendingReset] = useState<PendingResetView | null>(null);
  const pendingResetCredit = pendingReset !== null;
  const [discardConfirmation, setDiscardConfirmation] = useState(false);
  const [loading, setLoading] = useState(true);
  const [taskBusy, setBusy] = useState<string | null>(null);
  const [accountBusy, setAccountBusy] = useState<Record<string, AccountBusyAction>>({});
  const [dialog, setDialogState] = useState<Dialog>(null);
  const currentDialog = useRef<Dialog>(null);
  useLayoutEffect(() => {
    currentDialog.current = dialog;
  }, [dialog]);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const confirm = useConfirmClick();
  const [notice, setNoticeState] = useState<Notice | null>(null);
  const setNotice = useCallback((next: Notice | null) => {
    setNoticeState(next);
  }, []);
  const clearDialogError = useCallback((target: NonNullable<Dialog>) => {
    setNoticeState((current) => current?.target === target ? null : current);
  }, []);
  const setDialog = useCallback((next: Dialog) => {
    currentDialog.current = next;
    setDialogState(next);
    setNoticeState((current) => current?.target ? null : current);
  }, []);
  const [resetAccount, setResetAccount] = useState<AccountView | null>(null);
  const [removeAccount, setRemoveAccount] = useState<AccountView | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [redeemingCredit, setRedeemingCredit] = useState<string | null>(null);
  const accountOperations = useRef(new Set<string>());
  const snapshotSequence = useRef(0);
  const initialSnapshotLoaded = useRef(false);
  const locale = useMemo(() => resolveLocale(languagePreference), [languagePreference]);
  const t = useMemo(() => createTranslator(locale.language), [locale.language]);
  const wakeQuotaRefreshed = useRef<((id: string) => void) | undefined>(undefined);

  const { quotas, failures: quotaFailures, now: clock, progress: refreshProgress, refresh: requestQuotaRefresh, refreshAll: refreshAllQuotas, refreshAfterChange: refreshChangedQuota, refreshAfterWake, invalidate: invalidateQuota, applyReset: applyResetQuota, syncAccounts: syncQuotaAccounts } = useAccountQuota({
    accounts, activeId: live?.account?.id, enabled: !loading && storage?.status === "ready",
    onFreshQuota: (id) => wakeQuotaRefreshed.current?.(id),
  });

  useEffect(() => {
    if (!notice || notice.kind === "error") return;
    const timeout = window.setTimeout(() => {
      setNoticeState((current) => current === notice ? null : current);
    }, notice.kind === "success" ? 4000 : 6000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const changeLanguage = (preference: LanguagePreference) => {
    setLanguagePreference(preference);
    saveLanguagePreference(preference);
  };

  const loadSnapshot = useCallback(async (): Promise<boolean> => {
    const sequence = ++snapshotSequence.current;
    if (!initialSnapshotLoaded.current) setLoading(true);
    try {
      const initial = await api.appSnapshot();
      if (sequence !== snapshotSequence.current) return false;
      const activeAccountId = initial.live?.account?.id;
      const nextAccounts = initial.accounts
        .map((account) => ({ ...account, active: account.id === activeAccountId }))
        .sort((left, right) => Number(right.active) - Number(left.active));
      const previousAccounts = accountsRef.current;
      let orderedAccounts: AccountView[];
      if (!previousAccounts.length) {
        orderedAccounts = nextAccounts;
      } else {
        const byId = new Map(nextAccounts.map((account) => [account.id, account]));
        const retained = previousAccounts.flatMap((account) => byId.has(account.id) ? [byId.get(account.id)!] : []);
        const added = nextAccounts.filter((account) => !previousAccounts.some((saved) => saved.id === account.id));
        orderedAccounts = [...retained, ...added];
      }
      if (
        orderedAccounts.length === previousAccounts.length &&
        orderedAccounts.every((account, index) => sameAccountView(account, previousAccounts[index]!))
      ) {
        orderedAccounts = previousAccounts;
      }
      accountsRef.current = orderedAccounts;
      setAccounts(orderedAccounts);
      setSelectedAccountIds((current) =>
        current.filter((id) => orderedAccounts.some((account) => account.id === id)),
      );
      setStorage(initial.storage);
      setPendingReset(initial.pending_reset ?? null);
      setPendingCredentials(initial.pending_credentials ?? 0);
      setPendingCredentialsDiscardable(Boolean(initial.pending_credentials_discardable));
      setLive(initial.live || null);
      syncQuotaAccounts(orderedAccounts, activeAccountId, initial.storage.status === "ready");
      return true;
    } catch (error) {
      setNotice({
        kind: "error",
        text: friendlyError(t, error, t("error.snapshot")),
      });
      return false;
    } finally {
      if (sequence === snapshotSequence.current) {
        initialSnapshotLoaded.current = true;
        setLoading(false);
      }
    }
  }, [setNotice, syncQuotaAccounts, t]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const updateFlow = useUpdate();

  const intake = useAccountIntake({
    t,
    formatLocale: locale.formatLocale,
    dialogOpen: dialog === "add",
    clearDialogError: () => clearDialogError("add"),
    notify: setNotice,
    onChanged: async () => { await loadSnapshot(); },
    onShow: visible => setDialog(visible ? "add" : null),
    onStartingSignIn: invalidateQuota,
    onAuthenticated: (account, target) => {
      if (target) setAccountSignInNeeded(current => ({ ...current, [target.id]: false }));
      invalidateQuota(account.id); refreshChangedQuota(account);
    },
  });
  const { startOAuth, chooseImportFile, openAddDialog } = intake;
  const wakeFlow = useWake({
    t,
    dialogOpen: dialog === "wake",
    clearDialogError: () => clearDialogError("wake"),
    notify: setNotice,
    onChanged: loadSnapshot,
    onRefreshed: refreshAfterWake,
    onShow: visible => setDialog(visible ? "wake" : null),
  });
  const { wake, startWake } = wakeFlow;
  useLayoutEffect(() => { wakeQuotaRefreshed.current = wakeFlow.quotaRefreshed; }, [wakeFlow.quotaRefreshed]);
  const startSelectedWake = () => wakeFlow.startSelectedWake(accounts.filter(account => account.kind === "chat_gpt" && selectedAccountIds.includes(account.id)).map(account => account.id));
  const busy = taskBusy ?? intake.busy ?? wakeFlow.busy;

  useEffect(() => {
    let syncing = false;
    const sync = () => {
      if (syncing || loading || busy !== null || dialog !== null || workspaceRefreshRunning.current || document.visibilityState === "hidden") return;
      syncing = true;
      void loadSnapshot().finally(() => { syncing = false; });
    };
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [busy, dialog, loading, loadSnapshot]);

  const runTask = useCallback(
    async <T,>(key: string, task: () => Promise<T>, reload = true): Promise<T | undefined> => {
      const target = currentDialog.current ?? undefined;
      if (target) clearDialogError(target);
      setBusy(key);
      try {
        const result = await task();
        if (reload) {
          await loadSnapshot();
        }
        return result;
      } catch (error) {
        setNotice({ kind: "error", text: friendlyError(t, error), target });
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [clearDialogError, loadSnapshot, setNotice, t],
  );

  const runVoidTask = useCallback(
    async (key: string, task: () => Promise<void>, reload = true): Promise<boolean> => {
      const target = currentDialog.current ?? undefined;
      if (target) clearDialogError(target);
      setBusy(key);
      try {
        await task();
        if (reload) {
          await loadSnapshot();
        }
        return true;
      } catch (error) {
        setNotice({ kind: "error", text: friendlyError(t, error), target });
        return false;
      } finally {
        setBusy(null);
      }
    },
    [clearDialogError, loadSnapshot, setNotice, t],
  );

  // A refresh only reads quota, so the same account can start Wake while it
  // runs; a second request for an action already running is ignored.
  const runAccountTask = useCallback(
    async <T,>(accountId: string, action: Exclude<AccountBusyAction, "switch">, task: () => Promise<T>): Promise<T | undefined> => {
      const key = accountId + ":" + action;
      if (accountOperations.current.has(key)) {
        return undefined;
      }

      accountOperations.current.add(key);
      setAccountBusy((current) => ({ ...current, [accountId]: action }));
      try {
        return await task();
      } catch (error) {
        setNotice({ kind: "error", text: friendlyError(t, error) });
        return undefined;
      } finally {
        accountOperations.current.delete(key);
        const stillRunning = (["refresh", "wake"] as const).find((other) =>
          accountOperations.current.has(accountId + ":" + other));
        setAccountBusy((current) => {
          const remaining = { ...current };
          if (stillRunning) {
            remaining[accountId] = stillRunning;
          } else {
            delete remaining[accountId];
          }
          return remaining;
        });
      }
    },
    [setNotice, t],
  );

  const copyAccountEmail = async (account: AccountView) => {
    if (!account.email) return;
    try {
      await navigator.clipboard.writeText(account.email);
      setNotice({ kind: "success", text: t("notice.emailCopied") });
    } catch {
      setNotice({ kind: "error", text: t("notice.emailCopyFailed") });
    }
  };

  const refreshAll = async () => {
    if (workspaceRefreshRunning.current) return;
    workspaceRefreshRunning.current = true;
    setRefreshingWorkspace(true);
    try {
      const synced = await loadSnapshot();
      const result = await refreshAllQuotas();
      if (!synced) return;
      setNotice({
        kind: result.failures ? "info" : "success",
        text: result.failures
          ? t("notice.quotaUnavailable", { count: formatNumber(result.failures, locale.formatLocale) })
          : result.total
            ? t("notice.refreshed", { count: formatNumber(result.total, locale.formatLocale) })
            : t("notice.stateRefreshed"),
      });
    } finally {
      workspaceRefreshRunning.current = false;
      setRefreshingWorkspace(false);
    }
  };

  const switchAccount = async (account: AccountView) => {
    ++snapshotSequence.current;
    setBusy("switch:" + account.id);
    try {
      const outcome = await api.switchAccount(account.id);
      ++snapshotSequence.current;
      setAccountSignInNeeded((current) => ({ ...current, [account.id]: false }));
      setAccounts((current) => {
        const next = current.map((saved) =>
          saved.id === outcome.account.id
            ? { ...outcome.account, active: true }
            : { ...saved, active: false },
        ).sort((left, right) => Number(right.active) - Number(left.active));
        accountsRef.current = next;
        return next;
      });
      setLive({ status: "ready", credential_store: "file", account: outcome.account });
      setNotice(null);
      refreshChangedQuota(outcome.account);
    } catch (error) {
      if (asSwitchFailure(error)?.code === "account_needs_sign_in") {
        setAccountSignInNeeded((current) => ({ ...current, [account.id]: true }));
      }
      await loadSnapshot();
      setNotice({ kind: "error", text: switchFailureMessage(t, error, account) });
    } finally {
      setBusy(null);
    }
  };

  // The card itself shows the refreshed quota; only failures need a notice.
  const refreshAccount = async (account: AccountView) => {
    await Promise.all([
      runAccountTask(account.id, "refresh", () => requestQuotaRefresh(account.id)),
      loadSnapshot(),
    ]);
  };

  const exportSelectedAccounts = async () => {
    const result = await runTask(
      "export-accounts",
      () => api.exportAccounts(selectedAccountIds),
      false,
    );
    if (result) {
      confirm.disarm();
      setDialog(null);
      if (!result.cancelled) {
        setNotice({
          kind: "success",
          text: t("notice.exported", {
            count: formatNumber(result.exported_count, locale.formatLocale),
          }),
        });
      }
    }
  };

  // Each outcome says whether a credit was used, and which one.
  const resetOutcomeNotice = (result: ResetCreditOutcome): Notice => {
    const account = accounts.find((saved) => saved.id === result.account_id);
    const name = account ? accountPrimaryName(account) : t("recovery.removedAccount");
    switch (result.outcome) {
      case "reset":
        if (result.refresh_warning) {
          return { kind: "success", text: t("notice.resetRefreshWarning") };
        }
        return {
          kind: "success",
          text: result.used_expires_at
            ? t("notice.resetUsed", { name, date: formatDateTime(result.used_expires_at, locale.formatLocale) })
            : t("notice.resetUsedUndated", { name }),
        };
      case "already_redeemed":
        return {
          kind: "success",
          text: result.refresh_warning ? t("notice.resetRefreshWarning") : t("notice.resetAlreadyApplied"),
        };
      case "nothing_to_reset":
        return { kind: "info", text: t("notice.resetNotNeeded", { name }) };
      case "no_credit":
        return { kind: "info", text: t("notice.resetNoCredit", { name }) };
    }
  };

  // Redeems the credit on the row the user confirmed. Rust matches it again
  // against a fresh provider read before consuming anything.
  const redeemReset = async (credit: ResetCreditDetail, pick: string) => {
    if (!resetAccount) {
      return;
    }
    invalidateQuota(resetAccount.id);
    setRedeemingCredit(pick);
    const result = await runTask(
      "reset:" + resetAccount.id,
      () => api.redeemResetCredit(resetAccount.id, credit),
    );
    invalidateQuota(resetAccount.id);
    setRedeemingCredit(null);
    if (!result) {
      // A failed request may have left a pending record that needs recovery.
      void loadSnapshot();
      return;
    }
    applyResetQuota(result.account_id, result.quota);
    setNotice(resetOutcomeNotice(result));
    setResetAccount(null);
    setDialog(null);
  };

  const recoverPendingResetCredit = async () => {
    if (pendingReset) invalidateQuota(pendingReset.account_id);
    const result = await runTask("recover-reset-credit", api.recoverPendingResetCredit);
    if (!result) {
      void loadSnapshot();
      return;
    }
    applyResetQuota(result.account_id, result.quota);
    setNotice(resetOutcomeNotice(result));
    setDialog(null);
  };

  // Rust offers a discard only when retrying can no longer consume the
  // recorded credit; the second click confirms.
  const discardPendingReset = async () => {
    if (!discardConfirmation) {
      setDiscardConfirmation(true);
      return;
    }
    const completed = await runVoidTask("discard-reset-credit", api.discardPendingResetCredit);
    setDiscardConfirmation(false);
    if (completed) {
      setDialog(null);
      setNotice({ kind: "success", text: t("notice.resetDiscarded") });
    }
  };

  const removeSavedAccount = async () => {
    if (!removeAccount) {
      return;
    }
    setRemoveError(null);
    setBusy("remove:" + removeAccount.id);
    try {
      await api.removeSavedAccount(removeAccount.id);
      await loadSnapshot();
      setNotice({ kind: "success", text: t("notice.removed", { name: accountPrimaryName(removeAccount) }) });
      setRemoveAccount(null);
      setDialog(null);
    } catch (error) {
      setRemoveError(removeFailureMessage(t, error));
    } finally {
      setBusy(null);
    }
  };

  const openMigrationRelease = async () => {
    try {
      await api.openStorageMigrationRelease();
    } catch {
      setNotice({ kind: "error", text: t("recovery.openMigrationReleaseFailed"), target: "storage-recovery" });
    }
  };

  const resetDamagedAccountStore = async () => {
    const completed = await runVoidTask(
      "reset-damaged-store",
      api.resetDamagedAccountStore,
    );
    if (completed) {
      confirm.disarm();
      setDialog(null);
      setNotice({
        kind: "success",
        text: t("notice.storageReset"),
      });
    }
  };

  const recoverSavedCredentials = async () => {
    clearDialogError("recover-credentials");
    setBusy("recover-credentials");
    try {
      const count = await api.recoverPendingCredentials();
      const synced = await loadSnapshot();
      setDiscardCredentialsConfirmation(false);
      setDialog(null);
      setNotice({
        kind: synced ? "success" : "error",
        text: t(synced ? "notice.credentialsRecovered" : "error.credentialsSavedStateUnavailable", { count: formatNumber(count, locale.formatLocale) }),
      });
    } catch (error) {
      await loadSnapshot();
      setNotice({ kind: "error", text: friendlyError(t, error), target: "recover-credentials" });
    } finally {
      setBusy(null);
    }
  };

  const discardSavedCredentials = async () => {
    if (!discardCredentialsConfirmation) {
      setDiscardCredentialsConfirmation(true);
      return;
    }
    const result = await runTask("discard-credentials", api.discardPendingCredentials);
    setDiscardCredentialsConfirmation(false);
    if (result !== undefined) {
      setDialog(null);
      setNotice({ kind: "success", text: t("notice.credentialsDiscarded", { count: formatNumber(result, locale.formatLocale) }) });
    } else {
      await loadSnapshot();
    }
  };

  const currentActiveId = live?.account?.id;
  const chatGptAccounts = accounts.filter((account) => account.kind === "chat_gpt");
  const selectedChatGptCount = accounts.filter(
    (account) => account.kind === "chat_gpt" && selectedAccountIds.includes(account.id),
  ).length;
  const resetCredits = resetAccount ? quotas[resetAccount.id]?.snapshot?.reset_credits : undefined;
  const resetDialogName = (account: AccountView) => {
    const name = accountPrimaryName(account);
    const sameEmail = account.email
      ? accounts.filter((saved) => saved.email === account.email).length
      : 1;
    return sameEmail > 1 && account.workspace_name ? `${name} · ${account.workspace_name}` : name;
  };
  const pendingResetAccount = pendingReset
    ? accounts.find((account) => account.id === pendingReset.account_id)
    : undefined;
  const storageRecovery = storage?.status === "recovery_required";
  // Accounts saved by 1.0.30 or earlier that only 1.0.31 and 1.0.32 can move.
  const legacyVault = storageRecovery && storage?.reason === "legacy_vault";
  const accountGridBusy = accountGridHasGlobalMutation(busy);
  // A dialog stays closable while unrelated work runs; only its own operation
  // holds it open. A key ending in ":" matches that operation for any account.
  const runningAny = (...keys: string[]) =>
    busy !== null && keys.some((key) => (key.endsWith(":") ? busy.startsWith(key) : busy === key));

  const safetyNotice = (() => {
    if (storage?.status === "recovery_required") {
      return {
        icon: <ShieldAlert size={20} />,
        title: t("safety.storageTitle"),
        body: t("safety.storageBody"),
        action: t("safety.reviewRecovery"),
        onAction: () => {
          confirm.disarm();
          setDialog("storage-recovery");
        },
      };
    }
    if (pendingCredentials) {
      return {
        icon: <CircleAlert size={20} />,
        title: t("safety.credentialsTitle"),
        body: t("safety.credentialsBody", { count: formatNumber(pendingCredentials, locale.formatLocale) }),
        action: t("recovery.finishSave"),
        onAction: () => setDialog("recover-credentials"),
      };
    }
    if (pendingResetCredit) {
      return {
        icon: <CircleAlert size={20} />,
        title: t("safety.resetTitle"),
        body: t("safety.resetBody"),
        action: t("safety.reviewReset"),
        onAction: () => setDialog("recover-reset-credit"),
      };
    }
    if (!live) {
      return null;
    }
    if (live.status === "unknown_account") {
      return {
        icon: <ShieldAlert size={20} />,
        title: t("safety.currentTitle"),
        body: t("safety.currentBody"),
        action: t("safety.saveCurrent"),
        onAction: () =>
          void runTask("save-current", api.saveCurrentAccount).then((account) => {
            if (account) {
              setNotice({ kind: "success", text: t("notice.savedCurrent", { name: accountPrimaryName(account) }) });
            }
          }),
      };
    }
    if (live.status === "file_store_required") {
      return {
        icon: <ShieldAlert size={20} />,
        title: t("safety.fileTitle"),
        body: t("safety.fileBody"),
        action: t("safety.enable"),
        onAction: () => setDialog("enable-switching"),
      };
    }
    if (["recovery_required", "credential_unreadable", "identity_unverified", "state_unavailable"].includes(live.status)) {
      return {
        icon: <CircleAlert size={20} />,
        title: t("safety.currentUnavailable"),
        body: t(
          live.status === "credential_unreadable"
            ? "safety.credentialUnreadable"
            : live.status === "identity_unverified"
              ? "safety.identityUnverified"
              : "safety.stateUnavailable",
        ),
        action: t("common.refresh"),
        onAction: () => void refreshAll(),
      };
    }
    return null;
  })();

  const wakeQuotaStatus = (id: string): string | undefined => {
    const result = wake?.results.find((entry) => entry.account_id === id);
    if (!result || !needsWakeQuotaRefresh(result)) {
      return undefined;
    }
    const state = wakeFlow.quotaStates[id] ?? "pending";
    if (state === "not_applicable") {
      return undefined;
    }
    if (state === "updated") {
      return t("wake.quotaUpdated");
    }
    if (state === "failed") {
      return t("wake.quotaFailed");
    }
    return t("wake.quotaPending");
  };

  const wakeFeedback = (id: string) => {
    const result = wake?.results.find((entry) => entry.account_id === id);
    if (!result || result.result === "cancelled") {
      return undefined;
    }
    const quotaFailed = wakeFlow.quotaStates[id] === "failed";
    if (result.result === "reply_received" && !quotaFailed) {
      return undefined;
    }
    return {
      text: wakeResultLabel(result, wake?.alternate_model === true, t),
      quota: wakeQuotaStatus(id),
    };
  };

  const dialogError = dialog !== null && notice?.kind === "error" && notice.target === dialog ? notice.text : undefined;
  const showToast = Boolean(
    notice &&
      !(dialog !== null && notice.kind === "error" && (notice.target === dialog || (dialog === "wake" && wakeFlow.stateSyncFailed))),
  );

  return (
    <main className="app-shell">
      <header className="toolbar">
        <div className="brand-lockup">
          <img alt="" aria-hidden="true" className="brand-mark" src="/gswitch-icon.svg" />
          <h1>GSwitch</h1>
        </div>
        <div className="toolbar-actions">
          <button className="button button-quiet" disabled={loading || busy !== null || refreshProgress !== null || refreshingWorkspace || storageRecovery} onClick={() => void refreshAll()} type="button">
            <RefreshCw className={refreshProgress || refreshingWorkspace ? "spin" : ""} size={16} />
            {refreshProgress
              ? t("toolbar.refreshing", {
                done: formatNumber(refreshProgress.done, locale.formatLocale),
                total: formatNumber(refreshProgress.total, locale.formatLocale),
              })
              : t(refreshingWorkspace ? "toolbar.syncing" : "common.refresh")}
          </button>
          <button
            className="button button-secondary"
            disabled={busy !== null || loading || storageRecovery || chatGptAccounts.length === 0}
            onClick={() => wake?.status === "running" ? setDialog("wake") : void startWake()}
            type="button"
          >
            {wake?.status === "running" ? <LoaderCircle className="spin" size={16} /> : <Zap size={16} />}
            {wake?.status === "running"
              ? t("wake.progress", { count: formatNumber(wake.results.length, locale.formatLocale) })
              : t("toolbar.wakeAll")}
          </button>
          <button
            className="button button-primary"
            disabled={loading || busy !== null || storageRecovery}
            onClick={() => openAddDialog()}
            type="button"
          >
            <Plus size={16} />
            {t("common.addAccount")}
          </button>
          <PopoverMenu
            className="language-menu"
            icon={<span aria-hidden="true" className="language-menu-icon" />}
            label={t("toolbar.language")}
            popoverLabel={t("settings.language")}
            title={t("toolbar.language")}
          >
            {(["system", "zh-CN", "en"] as const).map((preference) => (
              <button
                aria-pressed={languagePreference === preference}
                key={preference}
                onClick={() => changeLanguage(preference)}
                type="button"
              >
                <span>{t(preference === "system" ? "settings.system" : preference === "en" ? "settings.english" : "settings.chinese")}</span>
                {languagePreference === preference ? <Check size={15} /> : null}
              </button>
            ))}
          </PopoverMenu>
        </div>
      </header>

      <div className="content">
        <UpdateNotice flow={updateFlow} language={locale.language} t={t} />

        {showToast && notice ? (
          <div className={"toast toast-" + notice.kind} role={notice.kind === "error" ? "alert" : "status"}>
            {notice.kind === "success" ? <CircleCheck size={17} /> : <CircleAlert size={17} />}
            <span>{notice.text}</span>
            <button aria-label={t("common.dismissMessage")} onClick={() => setNotice(null)} type="button"><X size={15} /></button>
          </div>
        ) : null}

        {safetyNotice ? (
          <section className="safety-notice">
            <div className="safety-icon">{safetyNotice.icon}</div>
            <div>
              <h2>{safetyNotice.title}</h2>
              <p>{safetyNotice.body}</p>
            </div>
            <button className="button button-secondary" disabled={busy !== null} onClick={safetyNotice.onAction} type="button">
              {safetyNotice.action}
            </button>
          </section>
        ) : null}

        {!safetyNotice && live?.status === "not_signed_in" && accounts.length > 0 ? (
          <p className="signed-out-notice" role="status">{t("safety.signedOut")}</p>
        ) : null}

        <section className="accounts-section" aria-labelledby="accounts-heading">
          <div className="section-heading">
            <div className="section-heading-main">
              <h2 id="accounts-heading">
                {loading
                  ? t("accounts.loading")
                  : accounts.length === 1
                    ? t("accounts.savedOne")
                    : t("accounts.savedMany", { count: formatNumber(accounts.length, locale.formatLocale) })}
              </h2>
              {accounts.length && !storageRecovery ? (
                <button
                  aria-pressed={selectionMode}
                  className="button button-secondary section-select-button"
                  disabled={loading || busy !== null}
                  onClick={() => {
                    setSelectionMode((current) => !current);
                    setSelectedAccountIds([]);
                  }}
                  type="button"
                >
                  <ListChecks aria-hidden="true" size={15} />
                  {selectionMode ? t("accounts.doneSelecting") : t("accounts.select")}
                </button>
              ) : null}
            </div>
            {storageRecovery ? (
              <div className="section-heading-actions">
                <p>{t("accounts.recoveryDescription")}</p>
              </div>
            ) : wake && wake.status !== "running" ? (
              <button className="text-button" onClick={() => setDialog("wake")} type="button">{t("wake.viewResults")}</button>
            ) : null}
          </div>

          {selectionMode && accounts.length ? (
            <div className="account-selection-bar" aria-label={t("accounts.selectionActions")}>
              <span>{t("accounts.selected", { count: formatNumber(selectedAccountIds.length, locale.formatLocale) })}</span>
              <div className="account-selection-controls">
                <button
                  className="text-button"
                  disabled={busy !== null || selectedAccountIds.length === accounts.length}
                  onClick={() => setSelectedAccountIds(accounts.map((account) => account.id))}
                  type="button"
                >
                  {t("accounts.selectAll")}
                </button>
                <button
                  className="text-button"
                  disabled={busy !== null || selectedAccountIds.length === 0}
                  onClick={() => setSelectedAccountIds([])}
                  type="button"
                >
                  {t("accounts.clearSelection")}
                </button>
                <button
                  className="button button-secondary"
                  disabled={busy !== null || selectedChatGptCount === 0 || wake?.status === "running"}
                  onClick={() => void startSelectedWake()}
                  type="button"
                >
                  <Zap size={15} />
                  {t("common.wake")}
                </button>
                <button
                  className="button button-primary"
                  disabled={busy !== null || selectedAccountIds.length === 0}
                  onClick={() => {
                    confirm.disarm();
                    setDialog("export");
                  }}
                  type="button"
                >
                  <Download size={15} />
                  {t("common.export")}
                </button>
              </div>
            </div>
          ) : null}

          {loading ? (
            <div className="loading-state"><LoaderCircle className="spin" size={24} />{t("accounts.reading")}</div>
          ) : storageRecovery ? (
            <section className="storage-recovery-state" aria-labelledby="storage-recovery-title">
              <ShieldAlert size={28} />
              <div>
                <h3 id="storage-recovery-title">{t("accounts.protectedTitle")}</h3>
                <p>{t(legacyVault ? "accounts.legacyVaultBody" : "accounts.protectedBody")}</p>
              </div>
              <button
                className="button button-primary"
                onClick={() => {
                  confirm.disarm();
                  setDialog("storage-recovery");
                }}
                type="button"
              >
                {t("safety.reviewRecovery")}
              </button>
            </section>
          ) : accounts.length ? (
            <div className="account-grid">
              {accounts.map((account) => (
                <AccountCard
                  account={account}
                  active={account.id === currentActiveId}
                  busyAction={wakeFlow.startingAccount === account.id ? "wake" : accountBusy[account.id] ?? (busy === "switch:" + account.id ? "switch" : undefined)}
                  waking={wakeFlow.startingAccount === account.id || (wake?.status === "running" && wake.current_account_id === account.id)}
                  formatLocale={locale.formatLocale}
                  now={clock}
                  globalBusy={accountGridBusy}
                  key={account.id}
                  onCopyEmail={() => void copyAccountEmail(account)}
                  onReauthenticate={() => void startOAuth(account)}
                  onApply={() => void switchAccount(account)}
                  onRefresh={() => void refreshAccount(account)}
                  onRemove={() => {
                    setRemoveAccount(account);
                    setRemoveError(null);
                    setDialog("remove");
                  }}
                  onReset={() => {
                    if (pendingResetCredit) {
                      setDialog("recover-reset-credit");
                      return;
                    }
                    setResetAccount(account);
                    confirm.disarm();
                    setDialog("reset");
                  }}
                  resetRecoveryRequired={pendingResetCredit}
                  onSwitch={() => void switchAccount(account)}
                  onWake={() => void startWake(account.id)}
                  wakeFeedback={wakeFeedback(account.id)}
                  onWakeDetails={() => setDialog("wake")}
                  onSelectionChange={() => {
                    setSelectedAccountIds((current) =>
                      current.includes(account.id)
                        ? current.filter((id) => id !== account.id)
                        : [...current, account.id],
                    );
                  }}
                  quota={quotas[account.id]}
                  quotaFailure={quotaFailures[account.id]}
                  reauthenticationAvailable={account.kind === "chat_gpt" && (account.sign_in_required === true || quotaFailures[account.id] === "authentication" || accountSignInNeeded[account.id] === true)}
                  selected={selectedAccountIds.includes(account.id)}
                  selectionMode={selectionMode}
                  t={t}
                />
              ))}
            </div>
          ) : (
            <FirstRun
              busy={loading || busy !== null}
              onSignIn={() => void startOAuth()}
              onImport={() => void chooseImportFile()}
              onSelectMethod={openAddDialog}
              t={t}
            />
          )}
        </section>
      </div>

      {dialog === "add" ? <AccountIntakeDialog busy={busy} error={dialogError} flow={intake} t={t} /> : null}

      {dialog === "export" ? (
        <Modal
          dismissible={!runningAny("export-accounts")}
          error={dialogError}
          onClose={() => {
            confirm.disarm();
            setDialog(null);
          }}
          t={t}
          title={t(selectedAccountIds.length === 1 ? "export.headingOne" : "export.headingMany", { count: formatNumber(selectedAccountIds.length, locale.formatLocale) })}
        >
          <div className="confirm-panel">
            <ShieldAlert size={26} />
            <p>{t("export.body")}</p>
            <div className="modal-actions">
              <button
                className="button button-secondary"
                disabled={busy !== null}
                onClick={() => {
                  confirm.disarm();
                  setDialog(null);
                }}
                type="button"
              >
                {t("common.cancel")}
              </button>
              <button
                className="button button-danger"
                data-confirm="export"
                disabled={busy !== null || selectedAccountIds.length === 0}
                onClick={() => confirm.click("export", () => void exportSelectedAccounts())}
                type="button"
              >
                {busy === "export-accounts" ? <LoaderCircle className="spin" size={16} /> : <Download size={16} />}
                {confirm.armed === "export" ? t("export.confirm") : t("export.write")}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {dialog === "storage-recovery" ? (
        <Modal
          dismissible={!runningAny("reset-damaged-store")}
          error={dialogError}
          onClose={() => {
            confirm.disarm();
            setDialog(null);
          }}
          t={t}
          title={t("recovery.storageTitle")}
        >
          <div className="confirm-panel">
            <ShieldAlert size={26} />
            <p>{t(legacyVault ? "recovery.legacyVaultBody" : "recovery.storageBody")}</p>
            <div className="modal-actions">
              {legacyVault ? (
                <button className="button button-primary" onClick={() => void openMigrationRelease()} type="button">
                  <Download size={16} />
                  {t("recovery.openMigrationRelease")}
                </button>
              ) : null}
              <button
                className="button button-secondary"
                disabled={busy !== null}
                onClick={() => {
                  confirm.disarm();
                  setDialog(null);
                }}
                type="button"
              >
                {t("common.cancel")}
              </button>
              <button
                className="button button-danger"
                data-confirm="reset-storage"
                disabled={busy !== null}
                onClick={() => confirm.click("reset-storage", () => void resetDamagedAccountStore())}
                type="button"
              >
                {busy === "reset-damaged-store" ? <LoaderCircle className="spin" size={16} /> : <ShieldAlert size={16} />}
                {confirm.armed === "reset-storage" ? t("recovery.confirmResetStorage") : t("recovery.resetStorage")}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {dialog === "enable-switching" ? (
        <Modal dismissible={!runningAny("enable-switching")} error={dialogError} onClose={() => setDialog(null)} t={t} title={t("switching.title")}>
          <div className="confirm-panel">
            <ShieldAlert size={26} />
            <p>{t("switching.body")}</p>
            <div className="modal-actions">
              <button className="button button-secondary" disabled={busy !== null} onClick={() => setDialog(null)} type="button">{t("common.cancel")}</button>
              <button
                className="button button-primary"
                disabled={busy !== null}
                onClick={() =>
                  void runTask("enable-switching", api.enableAccountSwitching).then((enabled) => {
                    if (enabled) {
                      setDialog(null);
                      setNotice({ kind: "success", text: t("notice.switchingReady") });
                    }
                  })
                }
                type="button"
              >
                {t("switching.enable")}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {dialog === "recover-credentials" ? (
        <Modal
          dismissible={!runningAny("recover-credentials", "discard-credentials")}
          error={dialogError}
          onClose={() => {
            setDiscardCredentialsConfirmation(false);
            setDialog(null);
          }}
          t={t}
          title={t("safety.credentialsTitle")}
        >
          <div className="confirm-panel">
            <CircleAlert size={26} />
            <p>{t("recovery.credentialsBody")}</p>
            {discardCredentialsConfirmation ? <p>{t("recovery.credentialsDiscardWarning")}</p> : null}
            <div className="modal-actions">
              <button
                className="button button-secondary"
                disabled={busy !== null}
                onClick={() => {
                  setDiscardCredentialsConfirmation(false);
                  setDialog(null);
                }}
                type="button"
              >
                {t("common.cancel")}
              </button>
              {pendingCredentialsDiscardable ? (
                <button
                  className="button button-danger"
                  disabled={busy !== null}
                  onClick={() => void discardSavedCredentials()}
                  type="button"
                >
                  {busy === "discard-credentials" ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}
                  {discardCredentialsConfirmation ? t("recovery.confirmDiscard") : t("recovery.discard")}
                </button>
              ) : null}
              <button className="button button-primary" disabled={busy !== null} onClick={() => void recoverSavedCredentials()} type="button">
                {busy === "recover-credentials" ? <LoaderCircle className="spin" size={16} /> : null}
                {t("recovery.finishSave")}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {dialog === "recover-reset-credit" ? (
        <Modal
          dismissible={!runningAny("recover-reset-credit", "discard-reset-credit")}
          error={dialogError}
          onClose={() => {
            setDiscardConfirmation(false);
            setDialog(null);
          }}
          t={t}
          title={t("recovery.resetTitle")}
        >
          <div className="confirm-panel">
            <CircleAlert size={26} />
            <p>{t("recovery.resetBody", { name: pendingResetAccount ? accountPrimaryName(pendingResetAccount) : t("recovery.removedAccount") })}</p>
            {discardConfirmation ? <p>{t("recovery.discardWarning")}</p> : null}
            <div className="modal-actions">
              {pendingReset?.discardable ? (
                <button className="button button-danger" disabled={busy !== null} onClick={() => void discardPendingReset()} type="button">
                  {busy === "discard-reset-credit" ? <LoaderCircle className="spin" size={16} /> : <Trash2 size={16} />}
                  {discardConfirmation ? t("recovery.confirmDiscard") : t("recovery.discard")}
                </button>
              ) : null}
              {pendingResetAccount ? (
                <button
                  className="button button-primary"
                  disabled={busy !== null}
                  onClick={() => void recoverPendingResetCredit()}
                  type="button"
                >
                  {busy === "recover-reset-credit" ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}
                  {t("recovery.retry")}
                </button>
              ) : null}
            </div>
          </div>
        </Modal>
      ) : null}

      {dialog === "reset" && resetAccount ? (
        <Modal
          dismissible={!runningAny("reset:")}
          error={dialogError}
          onClose={() => {
            confirm.disarm();
            setDialog(null);
          }}
          t={t}
          title={t("reset.title", { name: resetDialogName(resetAccount) })}
        >
          <div className="reset-details">
            <div className="credit-list-head">
              <span className="badge badge-active">{t("reset.availableCount", { count: formatNumber(resetCredits?.available_count ?? 0, locale.formatLocale) })}</span>
            </div>
            {!resetCredits?.details_available ? (
              <div className="inline-warning"><CircleAlert size={17} />{t("reset.detailsUnavailable")}</div>
            ) : resetCredits.usable_credits.length ? (
              <ul className="credit-list">
                {resetCredits.usable_credits.map((credit, index) => {
                  const pick = `reset-${credit.expires_at ?? "none"}-${credit.granted_at ?? "none"}-${index}`;
                  const expiry = credit.expires_at ? formatDateTime(credit.expires_at, locale.formatLocale) : undefined;
                  const armed = confirm.armed === pick;
                  return (
                    <li key={pick}>
                      <span className="credit-copy">
                        <strong>{credit.title ?? t("reset.creditTitleFallback")}</strong>
                        <small>
                          {credit.expires_at
                            ? t("reset.expiresAt", { date: expiry!, relative: formatRelativeTime(credit.expires_at, locale.formatLocale) })
                            : t("reset.expiryUnknown")}
                        </small>
                      </span>
                      <button
                        aria-label={expiry
                          ? t(armed ? "reset.confirmLabel" : "reset.useLabel", { date: expiry })
                          : t(armed ? "reset.confirmLabelUndated" : "reset.useLabelUndated")}
                        className={"button " + (armed ? "button-danger" : "button-secondary")}
                        data-confirm={pick}
                        disabled={busy !== null}
                        onClick={() => confirm.click(pick, () => void redeemReset(credit, pick))}
                        type="button"
                      >
                        {redeemingCredit === pick ? <LoaderCircle className="spin" size={15} /> : null}
                        {armed ? t("reset.confirm") : t("reset.use")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="inline-warning"><CircleAlert size={17} />{t("reset.noneUsable")}</div>
            )}
            {resetCredits?.details_available && resetCredits.available_count > resetCredits.usable_credits.length ? (
              <p className="credit-unlisted">
                {t("reset.unlisted", { count: formatNumber(resetCredits.available_count - resetCredits.usable_credits.length, locale.formatLocale) })}
              </p>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {dialog === "remove" && removeAccount ? (
        <Modal
          dismissible={!runningAny("remove:")}
          onClose={() => {
            setDialog(null);
            setRemoveError(null);
          }}
          t={t}
          title={t("remove.title", { name: accountPrimaryName(removeAccount) })}
        >
          <div className="confirm-panel">
            <Trash2 size={26} />
            <p>{t("remove.body")}</p>
            <div className="remove-account-identity">
              <strong>{accountPrimaryName(removeAccount)}</strong>
              {accountSecondaryName(removeAccount, accountPrimaryName(removeAccount), t) ? (
                <span>{accountSecondaryName(removeAccount, accountPrimaryName(removeAccount), t)}</span>
              ) : null}
            </div>
            {removeError ? <p className="remove-error" role="alert">{removeError}</p> : null}
            <div className="modal-actions">
              <button className="button button-secondary" disabled={busy !== null} onClick={() => { setDialog(null); setRemoveError(null); }} type="button">{t("common.cancel")}</button>
              <button className="button button-danger" disabled={busy !== null} onClick={() => void removeSavedAccount()} type="button"><Trash2 size={16} />{t("remove.confirm")}</button>
            </div>
          </div>
        </Modal>
      ) : null}

      {dialog === "wake" ? (
        <WakeDialog
          accounts={accounts}
          busy={busy}
          error={dialogError}
          flow={wakeFlow}
          quotaStatus={wakeQuotaStatus}
          startOAuth={startOAuth}
          t={t}
        />
      ) : null}
    </main>
  );
}
