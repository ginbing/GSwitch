import { CircleAlert, Info, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./api";
import { accountPrimaryName, accountSecondaryName } from "./AccountCard";
import { friendlyError, type Notice } from "./feedback";
import type { Translator } from "./i18n";
import { Modal } from "./Modal";
import type { AccountView, WakeOperationView, WakeStart } from "./types";

export type WakeQuotaState = "not_applicable" | "pending" | "updated" | "failed";

interface Input {
  t: Translator;
  dialogOpen: boolean;
  clearDialogError: () => void;
  notify: (notice: Notice) => void;
  onChanged: () => Promise<boolean>;
  onRefreshed: (id: string) => Promise<boolean>;
  onShow: (visible: boolean) => void;
}

export function needsWakeQuotaRefresh(result: WakeOperationView["results"][number]): boolean {
  return (
    result.result !== "cancelled" &&
    result.result !== "needs_sign_in" &&
    result.request_state !== "not_sent"
  );
}
export function wakeResultLabel(result: WakeOperationView["results"][number], alternateModel: boolean, t: Translator) {
  const labels = {
    reply_received: "wake.replyReceived",
    rate_limited: "wake.rateLimited",
    needs_sign_in: "wake.needsSignIn",
    sent_not_confirmed: "wake.sentNotConfirmed",
    model_unavailable: "wake.modelUnavailable",
    invalid_request: "wake.invalidRequest",
    service_unavailable: "wake.serviceUnavailable",
    request_rejected: "wake.requestRejected",
    failed: "wake.failed",
    cancelled: "wake.cancelled",
  } as const;
  const label = t(result.result === "model_unavailable" && alternateModel
    ? "wake.alternateModelUnavailable"
    : labels[result.result]);
  const requestState = result.request_state === "not_sent" && result.result !== "cancelled"
    ? `${t("wake.requestNotSent")} · `
    : "";
  const status = result.http_status ? ` (HTTP ${result.http_status})` : "";
  return `${requestState}${label}${status}`;
}

export function wakeSummary(wake: WakeOperationView, t: Translator) {
  const counts = { replied: 0, unconfirmed: 0, failed: 0, cancelled: 0 };
  for (const { result } of wake.results) {
    if (result === "reply_received") counts.replied++;
    else if (result === "sent_not_confirmed") counts.unconfirmed++;
    else if (result === "cancelled") counts.cancelled++;
    else counts.failed++;
  }
  return ([
    ["wake.summaryReplied", counts.replied],
    ["wake.summaryUnconfirmed", counts.unconfirmed],
    ["wake.summaryFailed", counts.failed],
    ["wake.summaryCancelled", counts.cancelled],
  ] as const).filter(([, count]) => count > 0).map(([key, count]) => t(key, { count })).join(" · ");
}

export function useWake(input: Input) {
  const inputs = useRef(input);
  useLayoutEffect(() => { inputs.current = input; });
  const [wake, setWake] = useState<WakeOperationView | null>(null);
  const [wakeStatusUnavailable, setWakeStatusUnavailable] = useState(false);
  const [quotaStates, setQuotaStates] = useState<Record<string, WakeQuotaState>>({});
  const [stateSyncFailed, setStateSyncFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startingAccount, setStartingAccount] = useState<string>();
  const [cancelling, setCancelling] = useState(false);
  const running = useRef(false);
  const latestOpId = useRef<string | null>(null);
  const setDialog = useCallback((dialog: "wake" | null) => inputs.current.onShow(dialog === "wake"), []);
  const begin = async (task: () => Promise<WakeStart>, accountId?: string) => {
    if (running.current) return;
    running.current = true; setStarting(true); setStartingAccount(accountId);
    try { return await task(); }
    catch (error) {
      const text = friendlyError(inputs.current.t, error);
      await inputs.current.onChanged();
      inputs.current.notify({ kind: "error", text });
    }
    finally { running.current = false; setStarting(false); setStartingAccount(undefined); }
  };
  const wakeOperationId = wake?.id;
  const wakePhase = wake?.status;
  useEffect(() => {
    if (!wakeOperationId || wakePhase !== "running") {
      return;
    }
    let closed = false;
    let timer: number | undefined;
    const poll = async () => {
      let next: WakeOperationView;
      try {
        next = await api.wakeOperation(wakeOperationId);
      } catch {
        if (!closed) {
          setWakeStatusUnavailable(true);
          timer = window.setTimeout(poll, 2500);
        }
        return;
      }
      if (closed) {
        return;
      }
      setWakeStatusUnavailable(false);
      if (next.status === "running") {
        setWake(next);
        timer = window.setTimeout(poll, 850);
        return;
      }
      // Keep this operation running until its local-state check finishes, so
      // another click cannot race its completion feedback or resend a request.
      let synced = false;
      try {
        synced = await inputs.current.onChanged();
      } catch {
        // Reported below.
      }
      if (closed) {
        return;
      }
      setStateSyncFailed(!synced);
      const initialQuotaStates: Record<string, WakeQuotaState> = {};
      for (const result of next.results) {
        initialQuotaStates[result.account_id] = needsWakeQuotaRefresh(result)
          ? "pending"
          : "not_applicable";
      }
      setQuotaStates(initialQuotaStates);
      setWake(next);
      for (const result of next.results) {
        if (!needsWakeQuotaRefresh(result)) {
          continue;
        }
        void inputs.current.onRefreshed(result.account_id).then((ok) => {
          if (latestOpId.current === wakeOperationId) {
            setQuotaStates((current) => ({
              ...current,
              [result.account_id]: ok ? "updated" : "failed",
            }));
          }
        });
      }
      const t = inputs.current.t;
      if (!synced) {
        inputs.current.notify({ kind: "error", text: t("error.wakeState") });
      } else if (next.results.length) {
        inputs.current.notify({
          kind: next.results.every((result) => result.result === "reply_received") ? "success" : "info",
          text: t("notice.wakeSummary", { summary: wakeSummary(next, t) }),
        });
      }
    };
    timer = window.setTimeout(poll, 500);
    return () => {
      closed = true;
      if (timer) {
        window.clearTimeout(timer);
      }
    };
  }, [wakeOperationId, wakePhase]);

  const startWake = async (accountId?: string, alternateModel = false) => {
    if (wake?.status === "running") {
      setDialog("wake");
      return;
    }
    const result = accountId
      ? await begin(() => api.startWake(accountId, alternateModel), accountId)
      : await begin(api.startWakeAll);
    if (result) {
      latestOpId.current = result.operation_id;
      setWake({ id: result.operation_id, status: "running", alternate_model: alternateModel, current_account_id: accountId, results: [] });
      setWakeStatusUnavailable(false);
      setQuotaStates({});
      setStateSyncFailed(false);
    }
  };

  const startSelectedWake = async (selectedChatGptIds: string[]) => {
    if (wake?.status === "running") {
      setDialog("wake");
      return;
    }
    const result = await begin(() => api.startWakeSelected(selectedChatGptIds));
    if (result) {
      latestOpId.current = result.operation_id;
      setWake({ id: result.operation_id, status: "running", alternate_model: false, results: [] });
      setWakeStatusUnavailable(false);
      setQuotaStates({});
      setStateSyncFailed(false);
    }
  };

  const cancel = async () => {
    if (!wake || cancelling) return;
    const target = inputs.current.dialogOpen ? "wake" : undefined;
    if (target) inputs.current.clearDialogError();
    setCancelling(true);
    try { await api.cancelWake(wake.id); }
    catch (error) { inputs.current.notify({ kind: "error", text: friendlyError(inputs.current.t, error), target }); }
    finally { setCancelling(false); }
  };
  // Only an accepted fresh reading can resolve a failed quota follow-up.
  // Cached, discarded, and still-pending reads leave the outcome unchanged.
  const quotaRefreshed = useCallback((id: string) => {
    setQuotaStates((current) => current[id] === "failed" ? { ...current, [id]: "updated" } : current);
  }, []);
  const close = (clearCompleted = false) => {
    setDialog(null);
    if (clearCompleted && wake?.status !== "running") {
      latestOpId.current = null;
      setWake(null);
      setQuotaStates({});
    }
  };
  return { wake, wakeStatusUnavailable, quotaStates, stateSyncFailed, startingAccount, busy: starting && !startingAccount ? "wake-all" : cancelling ? "cancel-wake" : null, startWake, startSelectedWake, cancel, close, quotaRefreshed };
}

export function WakeDialog({ flow, accounts, busy, startOAuth, quotaStatus, error, t }: {
  flow: ReturnType<typeof useWake>;
  accounts: AccountView[];
  busy: string | null;
  startOAuth: (account: AccountView) => Promise<void>;
  quotaStatus: (id: string) => string | undefined;
  error?: string;
  t: Translator;
}) {
  const { wake, wakeStatusUnavailable, startWake } = flow;
  if (!wake) return null;
  const cleanCompletion =
    wake.status === "completed" &&
    !flow.stateSyncFailed &&
    wake.results.every((result) => result.result === "reply_received" && flow.quotaStates[result.account_id] === "updated");
  const handleClose = () => flow.close(cleanCompletion);
  return (
        <Modal error={error ?? (flow.stateSyncFailed ? t("error.wakeState") : undefined)} onClose={handleClose} t={t} title={t("wake.title")}>
          <div className="wake-panel">
            <div className="wake-status">
              {wake.status === "running" ? <LoaderCircle className="spin" size={21} /> : wake.status === "completed" ? <Info size={21} /> : <CircleAlert size={21} />}
              <div>
                <strong>{wake.status === "running" ? t("wake.running") : wake.status === "completed" ? t("wake.resultsTitle") : t("wake.stopped")}</strong>
                <p>{wake.status === "running" ? t("wake.processed", { count: wake.results.length }) : wakeSummary(wake, t)}</p>
                {wake.status === "running" && wakeStatusUnavailable ? <p role="status">{t("error.wakeStatus")}</p> : null}
              </div>
            </div>
            {wake.results.length > 0 ? <ul className="wake-results">
              {wake.results.map((result, index) => {
                const account = accounts.find((saved) => saved.id === result.account_id);
                const primary = account ? accountPrimaryName(account) : result.label;
                const secondary = account ? accountSecondaryName(account, primary, t) : undefined;
                const quotaLabel = quotaStatus(result.account_id);
                return (
                  <li key={result.account_id + "-" + result.result + "-" + index}>
                    <span className={"wake-result-dot wake-" + result.result} />
                    <div>
                      <div className="wake-result-identity">
                        <strong>{primary}</strong>
                        {secondary ? <span>{secondary}</span> : null}
                      </div>
                      <p>{wakeResultLabel(result, wake.alternate_model === true, t)}</p>
                      {quotaLabel ? <p>{quotaLabel}</p> : null}
                      {result.result === "needs_sign_in" && account ? (
                        <button className="wake-retry" onClick={() => void startOAuth(account)} type="button">{t("account.signInAgain")}</button>
                      ) : null}
                      {wake.status !== "running" && result.result === "model_unavailable" && !wake.alternate_model ? (
                        <button
                          className="wake-retry"
                          disabled={busy !== null}
                          onClick={() => void startWake(result.account_id, true)}
                          aria-label={t("wake.retryAlternateFor", { name: primary })}
                          type="button"
                        >
                          {t("wake.retryAlternate")}
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul> : null}
            <div className="modal-actions">
              {wake.status === "running" ? (
                <>
                  <button className="button button-secondary" disabled={busy !== null} onClick={() => void flow.cancel()} type="button">{t("wake.cancelRemaining")}</button>
                  <button className="button button-primary" onClick={() => flow.close(false)} type="button">{t("wake.runInBackground")}</button>
                </>
              ) : null}
              {wake.status !== "running" ? <button className="button button-primary" disabled={busy !== null} onClick={handleClose} type="button">{t("common.done")}</button> : null}
            </div>
          </div>
        </Modal>
  );
}
