import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { open } from "@tauri-apps/plugin-dialog";

import App from "./App";
import type { AccountView, QuotaRefreshFailureCode, QuotaView, SwitchFailureCode } from "./types";

// The second click of a two-click confirmation is ignored for 300 ms.
const pastConfirmGuard = () => new Promise((resolve) => window.setTimeout(resolve, 320));

async function confirmResetRow(row = 0) {
  await userEvent.click(await screen.findByRole("button", { name: "Details" }));
  const use = (await screen.findAllByRole("button", { name: /^Use the reset credit expiring/ }))[row]!;
  await userEvent.click(use);
  await pastConfirmGuard();
  await userEvent.click(screen.getByRole("button", { name: /^Confirm the reset credit expiring/ }));
}

async function openWakeDetails() {
  expect(screen.queryByRole("dialog", { name: /^(Wake|唤醒)$/ })).not.toBeInTheDocument();
  await userEvent.click(await screen.findByRole("button", { name: /^Waking \(|^Wake results$|^正在唤醒（|^唤醒结果$/ }));
}

const mocks = vi.hoisted(() => ({
  runtimeInfo: vi.fn(),
  appSnapshot: vi.fn(),
  listAccounts: vi.fn(),
  resetDamagedAccountStore: vi.fn(),
  liveAccount: vi.fn(),
  startOAuth: vi.fn(),
  oauthStatus: vi.fn(),
  retryOAuth: vi.fn(),
  cancelOAuth: vi.fn(),
  openOAuth: vi.fn(),
  importAuthJson: vi.fn(),
  importAuthFiles: vi.fn(),
  exportAccounts: vi.fn(),
  discoverLocalAccounts: vi.fn(),
  importLocalAccounts: vi.fn(),
  importApiKey: vi.fn(),
  saveCurrentAccount: vi.fn(),
  enableAccountSwitching: vi.fn(),
  switchAccount: vi.fn(),
  recoverPendingCredentials: vi.fn(),
  discardPendingCredentials: vi.fn(),
  removeSavedAccount: vi.fn(),
  accountQuota: vi.fn(),
  refreshAccountQuota: vi.fn(),
  redeemResetCredit: vi.fn(),
  recoverPendingResetCredit: vi.fn(),
  discardPendingResetCredit: vi.fn(),
  startWake: vi.fn(),
  startWakeAll: vi.fn(),
  startWakeSelected: vi.fn(),
  wakeOperation: vi.fn(),
  cancelWake: vi.fn(),
  updateDelivery: vi.fn(),
  openLatestRelease: vi.fn(),
  openStorageMigrationRelease: vi.fn(),
}));

const updaterMocks = vi.hoisted(() => ({
  check: vi.fn(),
  relaunch: vi.fn(),
}));

const webviewMocks = vi.hoisted(() => ({
  onDragDropEvent: vi.fn(),
}));

vi.mock("./api", () => ({
  api: mocks,
}));

vi.mock("./updater", () => ({
  updater: updaterMocks,
}));

vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: webviewMocks.onDragDropEvent }),
}));

const chatAccount: AccountView = {
  id: "account-1",
  label: "Personal",
  kind: "chat_gpt",
  email: "person@example.com",
  workspace_name: "Personal",
  plan_type: "Plus",
  active: false,
};

const staleQuota: QuotaView = {
  account_id: "account-1",
  status: "stale",
  snapshot: {
    fetched_at_unix_ms: Date.now(),
    buckets: [
      {
        limit_id: "codex",
        kind: "codex",
        windows: [
          {
            kind: "five_hour",
            remaining_percent: 30,
            used_percent: 70,
            window_duration_mins: 300,
            resets_at: 1893456000,
          },
          {
            kind: "weekly",
            remaining_percent: 85,
            used_percent: 15,
            window_duration_mins: 10080,
            resets_at: 1894060800,
          },
        ],
      },
    ],
    reset_credits: {
      available_count: 2,
      nearest_expiry: 1893456000,
      details_available: true,
      can_redeem: true,
      usable_credits: [{ expires_at: 1893456000 }, { expires_at: 1894060800 }],
    },
  },
};

// A current reading whose five-hour window has the given remaining percent.
function currentQuota(fiveHourRemaining: number, fetchedAt = Date.now()): QuotaView {
  const bucket = staleQuota.snapshot!.buckets[0]!;
  return {
    ...staleQuota,
    status: "fresh",
    snapshot: {
      ...staleQuota.snapshot!,
      fetched_at_unix_ms: fetchedAt,
      buckets: [{
        ...bucket,
        windows: bucket.windows.map((window) => window.kind === "five_hour"
          ? { ...window, remaining_percent: fiveHourRemaining, used_percent: 100 - fiveHourRemaining }
          : window),
      }],
    },
  };
}

function prepareDefaults() {
  mocks.runtimeInfo.mockResolvedValue({
    codex_home: "C:\\Codex",
    auth_file_exists: false,
    credential_store: "file",
  });
  mocks.listAccounts.mockResolvedValue([]);
  mocks.liveAccount.mockResolvedValue({
    status: "not_signed_in",
    credential_store: "file",
  });
  mocks.appSnapshot.mockImplementation(async () => ({
    storage: { status: "ready" },
    accounts: await mocks.listAccounts(),
    runtime: await mocks.runtimeInfo(),
    live: await mocks.liveAccount(),
  }));
  mocks.resetDamagedAccountStore.mockResolvedValue(undefined);
  mocks.accountQuota.mockResolvedValue({
    account_id: "unused",
    status: "unknown",
  });
  mocks.startOAuth.mockResolvedValue({
    login_id: "login-1",
    auth_url: "https://auth.openai.com/example",
  });
  mocks.oauthStatus.mockResolvedValue({ status: "pending" });
  mocks.cancelOAuth.mockResolvedValue(undefined);
  mocks.retryOAuth.mockResolvedValue(undefined);
  mocks.openOAuth.mockResolvedValue(undefined);
  mocks.importAuthJson.mockResolvedValue(chatAccount);
  mocks.importAuthFiles.mockResolvedValue({
    imported: [chatAccount],
    duplicate_count: 0,
    unsupported_count: 0,
    failed_count: 0,
  });
  mocks.exportAccounts.mockResolvedValue({ exported_count: 1, cancelled: false });
  mocks.discoverLocalAccounts.mockResolvedValue({ candidates: [] });
  mocks.importLocalAccounts.mockResolvedValue({
    imported: [chatAccount],
    duplicate_count: 0,
    unsupported_count: 0,
    failed_count: 0,
  });
  mocks.importApiKey.mockResolvedValue({
    id: "api-1",
    label: "Key",
    kind: "api_key",
    active: false,
  });
  mocks.saveCurrentAccount.mockResolvedValue(chatAccount);
  mocks.enableAccountSwitching.mockResolvedValue(true);
  mocks.switchAccount.mockResolvedValue({ account: chatAccount });
  mocks.recoverPendingCredentials.mockResolvedValue(1);
  mocks.discardPendingCredentials.mockResolvedValue(1);
  mocks.removeSavedAccount.mockResolvedValue(undefined);
  mocks.refreshAccountQuota.mockResolvedValue(staleQuota);
  mocks.redeemResetCredit.mockResolvedValue({
    account_id: "account-1",
    outcome: "reset",
  });
  mocks.discardPendingResetCredit.mockResolvedValue(undefined);
  mocks.recoverPendingResetCredit.mockResolvedValue({
    account_id: "account-1",
    outcome: "nothing_to_reset",
  });
  mocks.startWake.mockResolvedValue({ operation_id: "wake-1" });
  mocks.startWakeAll.mockResolvedValue({ operation_id: "wake-all" });
  mocks.startWakeSelected.mockResolvedValue({ operation_id: "wake-selected" });
  mocks.wakeOperation.mockResolvedValue({
    id: "wake-1",
    status: "completed",
    results: [],
  });
  mocks.cancelWake.mockResolvedValue(undefined);
  mocks.updateDelivery.mockResolvedValue("installer_exits");
  mocks.openLatestRelease.mockResolvedValue(undefined);
  mocks.openStorageMigrationRelease.mockResolvedValue(undefined);
  updaterMocks.check.mockResolvedValue(null);
  updaterMocks.relaunch.mockResolvedValue(undefined);
  webviewMocks.onDragDropEvent.mockResolvedValue(() => undefined);
}

describe("GSwitch account workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    Object.defineProperty(window.navigator, "language", { configurable: true, value: "en-US" });
    prepareDefaults();
  });

  afterEach(() => {
    delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("uses the Simplified Chinese system locale and keeps the main account flow localized", async () => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: "zh-CN" });
    render(<App />);

    expect(await screen.findByRole("heading", { name: "已保存 0 个账户" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "添加账户" }));
    const dialog = await screen.findByRole("dialog", { name: "添加 Codex 账户" });
    await userEvent.click(within(dialog).getByText("其他方式"));
    expect(within(dialog).getByRole("button", { name: /粘贴 auth JSON/ })).toBeVisible();
  });

  it("applies and remembers a manual language choice immediately", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    const first = render(<App />);
    await screen.findByRole("heading", { name: "1 saved account" });

    await userEvent.click(screen.getAllByLabelText("Language")[0]);
    await userEvent.click(screen.getByRole("button", { name: "简体中文" }));
    expect(screen.getByRole("button", { name: "添加账户" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "已保存 1 个账户" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "批量选择" })).toHaveAttribute("aria-pressed", "false");
    expect(window.localStorage.getItem("gswitch.language")).toBe("zh-CN");

    first.unmount();
    render(<App />);
    expect(await screen.findByRole("heading", { name: "已保存 1 个账户" })).toBeInTheDocument();
    const selectButton = screen.getByRole("button", { name: "批量选择" });
    await userEvent.click(selectButton);
    expect(screen.getByRole("button", { name: "完成" })).toHaveAttribute("aria-pressed", "true");
  });

  it("offers the same sign-in and import choices on first use and in Add account", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: "0 saved accounts" })).toBeInTheDocument();
    const firstRun = screen.getByRole("heading", { name: "Add your Codex accounts" }).closest("section")!;
    expect(within(firstRun).getAllByRole("button").slice(0, 3).map((button) => button.querySelector("strong")?.textContent))
      .toEqual(["Sign in", "Find on this computer", "Choose files"]);
    expect(within(firstRun).getByText("Paste auth JSON")).not.toBeVisible();
    expect(screen.queryByText("Add manually")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Add account" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a Codex account" });
    expect(within(dialog).getAllByRole("button").slice(1, 4).map((button) => button.querySelector("strong")?.textContent))
      .toEqual(["Sign in", "Find on this computer", "Choose files"]);
    expect(within(dialog).getByText("Paste auth JSON")).not.toBeVisible();
    await userEvent.click(within(dialog).getByText("Other methods"));
    expect(within(dialog).getByRole("button", { name: /Paste auth JSON/ })).toBeInTheDocument();
    expect(within(dialog).queryByText("Import existing")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Add new")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /Choose files/ })).toBeInTheDocument();
    expect(within(dialog).getByText(/Select one or more account files/i)).toBeInTheDocument();
  });

  it("starts browser sign-in directly from first use and blocks another start while pending", async () => {
    let finishStart!: (value: { login_id: string; auth_url: string }) => void;
    mocks.startOAuth.mockImplementation(() => new Promise((resolve) => { finishStart = resolve; }));
    render(<App />);
    const signIn = await screen.findByRole("button", { name: /^Sign in / });
    await userEvent.dblClick(signIn);
    expect(mocks.startOAuth).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(signIn).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Find on this computer/ })).toBeDisabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    finishStart({ login_id: "login-1", auth_url: "https://example.com/sign-in" });
    expect(await screen.findByText("Finish sign-in in your browser")).toBeInTheDocument();
    expect(mocks.openOAuth).not.toHaveBeenCalled();
    expect(mocks.discoverLocalAccounts).not.toHaveBeenCalled();
    expect(mocks.importAuthFiles).not.toHaveBeenCalled();
  });

  it("keeps first-use choices available when browser sign-in cannot start", async () => {
    mocks.startOAuth.mockRejectedValue("network");
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: /^Sign in / }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Sign in / })).toBeEnabled();
    expect(screen.getByRole("button", { name: /^Choose files/ })).toBeEnabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens other methods directly from the Chinese first-use screen", async () => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: "zh-CN" });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "添加你的 Codex 账户" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^登录 / })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^从本机查找/ })).toBeInTheDocument();
    await userEvent.click(screen.getByText("其他方式"));
    await userEvent.click(screen.getByRole("button", { name: /^粘贴 auth JSON/ }));
    const dialog = await screen.findByRole("dialog", { name: "添加 Codex 账户" });
    expect(within(dialog).getByRole("textbox", { name: "auth.json" })).toBeInTheDocument();
    expect(mocks.startOAuth).not.toHaveBeenCalled();
    expect(mocks.discoverLocalAccounts).not.toHaveBeenCalled();
  });

  it("keeps keyboard focus in a dialog and returns it to the launcher", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "0 saved accounts" });
    const launcher = screen.getByRole("button", { name: "Add account" });
    await user.click(launcher);
    const dialog = screen.getByRole("dialog", { name: "Add a Codex account" });
    expect(dialog).toHaveFocus();

    await user.tab();
    expect(within(dialog).getByRole("button", { name: "Close Add a Codex account" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(within(dialog).getByText("Other methods")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(launcher).toHaveFocus();
  });

  it("ignores a double-click on a two-click confirmation and disarms on an outside click", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("person@example.com");
    await user.click(screen.getByRole("button", { name: "Select accounts" }));
    await user.click(screen.getByRole("button", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: "Export" }));
    const dialog = screen.getByRole("dialog", { name: "Export 1 account" });

    await user.dblClick(within(dialog).getByRole("button", { name: "Export" }));
    expect(mocks.exportAccounts).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: "Confirm export" })).toBeInTheDocument();

    await user.click(within(dialog).getByText(/The exported file isn't encrypted/));
    expect(within(dialog).getByRole("button", { name: "Export" })).toBeInTheDocument();
    expect(mocks.exportAccounts).not.toHaveBeenCalled();
  });

  it("keeps an export confirmation open while its save operation is pending", async () => {
    let finishExport!: (value: { exported_count: number; cancelled: boolean }) => void;
    mocks.exportAccounts.mockImplementation(() => new Promise((resolve) => { finishExport = resolve; }));
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    const user = userEvent.setup();
    render(<App />);
    await screen.findByText("person@example.com");
    await user.click(screen.getByRole("button", { name: "Select accounts" }));
    await user.click(screen.getByRole("button", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: "Export" }));
    const dialog = screen.getByRole("dialog", { name: "Export 1 account" });
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await pastConfirmGuard();
    await user.click(within(dialog).getByRole("button", { name: "Confirm export" }));
    await waitFor(() => expect(mocks.exportAccounts).toHaveBeenCalledOnce());
    expect(within(dialog).getByRole("button", { name: "Close Export 1 account" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();
    finishExport({ exported_count: 1, cancelled: false });
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
  });

  it("shows the current account on its card without repeating it in the toolbar", async () => {
    const account = { ...chatAccount, email: "a-very-long-account-name-that-must-truncate@example.com", active: true };
    mocks.listAccounts.mockResolvedValue([account]);
    mocks.liveAccount.mockResolvedValue({
      status: "ready",
      credential_store: "file",
      account,
    });
    const { container } = render(<App />);

    const card = (await screen.findByRole("heading", { name: account.email })).closest("article")!;
    expect(within(card).getByText("Current", { selector: ".badge-active" })).toBeInTheDocument();
    expect(container.querySelector("header")).not.toHaveTextContent(account.email);
    expect(within(container.querySelector("header")!).getByRole("heading", { name: "GSwitch" })).toBeInTheDocument();
  });

  it("shows a signed-out notice with saved accounts and no extra action", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    render(<App />);
    const notice = await screen.findByText("Codex is signed out");
    expect(notice).toHaveAttribute("role", "status");
    expect(notice.querySelector("button")).toBeNull();
    expect(screen.getByRole("button", { name: "Switch to person@example.com" })).toBeInTheDocument();
  });

  it("uses the empty state without a duplicate signed-out notice", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: "0 saved accounts" });
    expect(screen.getByRole("heading", { name: "Add your Codex accounts" })).toBeInTheDocument();
    expect(screen.queryByText("Codex is signed out")).not.toBeInTheDocument();
  });

  it("does not scan local account sources at startup or when the method row opens", async () => {
    render(<App />);

    expect(await screen.findByRole("heading", { name: "0 saved accounts" })).toBeInTheDocument();
    expect(mocks.discoverLocalAccounts).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: /Find on this computer/ }));
    expect(screen.getByText(/Nothing is imported until you select accounts/i)).toBeInTheDocument();
    expect(mocks.discoverLocalAccounts).not.toHaveBeenCalled();
  });

  it("shows a sanitized migration preview and imports only selected new candidates", async () => {
    mocks.discoverLocalAccounts.mockResolvedValue({
      candidates: [
        {
          id: "new-id",
          source: "official_codex",
          email: "person@example.com",
          workspace_name: "Personal",
          plan_type: "Plus",
          state: "new",
        },
        {
          id: "existing-id",
          source: "cockpit_tools",
          email: "saved@example.com",
          state: "already_present",
        },
        {
          id: "unsupported-id",
          source: "cockpit_tools",
          email: "unknown@example.com",
          state: "unsupported",
        },
      ],
    });
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: /Find on this computer/ }));
    await userEvent.click(screen.getByRole("button", { name: "Scan supported locations" }));

    expect(await screen.findByText("person@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Official Codex · New/)).toBeInTheDocument();
    expect(screen.getByText(/Already in GSwitch/)).toBeInTheDocument();
    expect(screen.getByText(/Unsupported/)).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
    expect(screen.getAllByRole("checkbox")[1]).toBeDisabled();
    expect(screen.getAllByRole("checkbox")[2]).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Import selected" }));
    await waitFor(() => expect(mocks.importLocalAccounts).toHaveBeenCalledWith(undefined, ["new-id"]));
  });

  it("uses the explicit folder choice only for a migration scan", async () => {
    vi.mocked(open).mockResolvedValue("C:\\custom\\cockpit");
    mocks.discoverLocalAccounts.mockResolvedValue({ candidates: [] });
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: /Find on this computer/ }));
    await userEvent.click(screen.getByRole("button", { name: "Choose another Cockpit folder" }));

    await waitFor(() => expect(mocks.discoverLocalAccounts).toHaveBeenCalledWith("C:\\custom\\cockpit"));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ directory: true, multiple: false }));
  });

  it("opens the native picker for multiple account files and reports one summary", async () => {
    vi.mocked(open).mockResolvedValue(["C:\\exports\\one.json", "C:\\exports\\two.json"]);
    mocks.importAuthFiles.mockResolvedValue({
      imported: [chatAccount, { ...chatAccount, id: "account-2", email: "other@example.com" }],
      duplicate_count: 1,
      unsupported_count: 1,
      failed_count: 1,
    });
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: /^Choose files/ }));
    await waitFor(() =>
      expect(mocks.importAuthFiles).toHaveBeenCalledWith([
        "C:\\exports\\one.json",
        "C:\\exports\\two.json",
      ]),
    );
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ multiple: true }));
    expect(await screen.findByText("Import results — added: 2; already present or duplicate: 1; unsupported or failed: 2.")).toBeInTheDocument();
  });

  it("uses the same bounded batch command for one selected file", async () => {
    vi.mocked(open).mockResolvedValue(["C:\\exports\\one.json"]);
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: /^Choose files/ }));
    await waitFor(() => expect(mocks.importAuthFiles).toHaveBeenCalledWith(["C:\\exports\\one.json"]));
  });

  it("keeps a saved batch account when its later quota refresh fails", async () => {
    const imported = { ...chatAccount, id: "batch-account" };
    vi.mocked(open).mockResolvedValue(["C:\\exports\\one.json"]);
    mocks.importAuthFiles.mockImplementation(async () => {
      mocks.listAccounts.mockResolvedValue([imported]);
      return {
        imported: [imported],
        duplicate_count: 0,
        unsupported_count: 0,
        failed_count: 0,
      };
    });
    mocks.accountQuota.mockResolvedValue({ account_id: imported.id, status: "unknown" });
    mocks.refreshAccountQuota.mockRejectedValue(new Error("quota cache unavailable"));
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: /^Choose files/ }));
    expect(await screen.findByRole("heading", { name: "person@example.com" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch to person@example.com" })).toBeEnabled();
  });

  it("passes every dropped path to the bounded batch command", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    render(<App />);

    await waitFor(() => expect(webviewMocks.onDragDropEvent).toHaveBeenCalledOnce());
    const onEvent = webviewMocks.onDragDropEvent.mock.calls[0][0] as (event: unknown) => void;
    onEvent({ payload: { type: "drop", paths: ["C:\\exports\\one.json", "C:\\exports\\two.json"] } });
    await waitFor(() =>
      expect(mocks.importAuthFiles).toHaveBeenCalledWith([
        "C:\\exports\\one.json",
        "C:\\exports\\two.json",
      ]),
    );
  });

  it("contains a damaged account library until the user explicitly resets only GSwitch storage", async () => {
    mocks.appSnapshot.mockResolvedValue({
      storage: {
        status: "recovery_required",
        message: "GSwitch could not safely read its saved account library. Codex credentials were not changed.",
      },
      accounts: [],
    });
    render(<App />);

    expect(await screen.findByText("Saved accounts are protected until recovery")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add account" })).toBeDisabled();
    expect(screen.queryByText("Add your first Codex account")).not.toBeInTheDocument();

    await userEvent.click(screen.getAllByRole("button", { name: "Review recovery" })[0]);
    expect(await screen.findByRole("dialog", { name: "Recover GSwitch account storage" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Get GSwitch 1.0.32" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear and rebuild" }));
    expect(mocks.resetDamagedAccountStore).not.toHaveBeenCalled();

    await pastConfirmGuard();
    await userEvent.click(screen.getByRole("button", { name: "Confirm clear" }));
    await waitFor(() => expect(mocks.resetDamagedAccountStore).toHaveBeenCalledOnce());
  });

  it("sends accounts saved by 1.0.30 or earlier to the release that moves them", async () => {
    mocks.appSnapshot.mockResolvedValue({
      storage: { status: "recovery_required", reason: "legacy_vault" },
      accounts: [],
    });
    mocks.openStorageMigrationRelease.mockRejectedValueOnce(new Error("no browser"));
    render(<App />);

    expect(await screen.findByText(/still in the format of GSwitch 1.0.30 or earlier/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add account" })).toBeDisabled();
    await userEvent.click(screen.getAllByRole("button", { name: "Review recovery" })[0]);
    const dialog = await screen.findByRole("dialog", { name: "Recover GSwitch account storage" });
    expect(within(dialog).getByText(/Install GSwitch 1.0.32 and open it once/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Get GSwitch 1.0.32" }));
    expect(await screen.findByText(/Couldn't open the release page/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Get GSwitch 1.0.32" }));
    await waitFor(() => expect(mocks.openStorageMigrationRelease).toHaveBeenCalledTimes(2));
    expect(within(dialog).getByRole("button", { name: "Clear and rebuild" })).toBeEnabled();
    expect(mocks.resetDamagedAccountStore).not.toHaveBeenCalled();
  });

  it("clears pasted auth JSON before the import request completes", async () => {
    let resolveImport: ((account: AccountView) => void) | undefined;
    mocks.importAuthJson.mockImplementation(
      () =>
        new Promise<AccountView>((resolve) => {
          resolveImport = resolve;
        }),
    );
    render(<App />);
    await screen.findByRole("heading", { name: "0 saved accounts" });

    await userEvent.click(screen.getByRole("button", { name: /^Add account$/ }));
    const dialog = await screen.findByRole("dialog", { name: "Add a Codex account" });
    await userEvent.click(within(dialog).getByRole("button", { name: /Paste auth JSON/ }));
    const input = screen.getByLabelText("auth.json");
    fireEvent.change(input, { target: { value: '{"tokens":{"access_token":"secret"}}' } });
    await userEvent.click(within(dialog).getByRole("button", { name: /^Add account$/ }));

    expect(input).toHaveValue("");
    expect(mocks.importAuthJson).toHaveBeenCalledWith(
      '{"tokens":{"access_token":"secret"}}',
      undefined,
    );

    resolveImport?.(chatAccount);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("lists each reset credit with its own button that needs a second click", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    const withTitles: QuotaView = {
      ...staleQuota,
      snapshot: {
        ...staleQuota.snapshot!,
        reset_credits: {
          ...staleQuota.snapshot!.reset_credits!,
          usable_credits: [
            { expires_at: 1893456000, title: "Full reset (Weekly + 5 hr)" },
            { expires_at: 1894060800 },
          ],
        },
      },
    };
    mocks.accountQuota.mockResolvedValue(withTitles);
    mocks.refreshAccountQuota.mockResolvedValue(withTitles);
    render(<App />);

    expect(await screen.findByText("Personal")).toBeInTheDocument();
    expect(screen.queryByText("Stale")).not.toBeInTheDocument();
    expect(await screen.findByText("Last 30%")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog", { name: "Reset credits · person@example.com" });
    expect(within(dialog).getByText("2 available")).toBeInTheDocument();
    expect(within(dialog).getByText("Full reset (Weekly + 5 hr)")).toBeInTheDocument();
    expect(within(dialog).getByText("Usage limit reset")).toBeInTheDocument();
    expect(within(dialog).queryByText("Personal")).not.toBeInTheDocument();

    const [first] = within(dialog).getAllByRole("button", { name: /^Use the reset credit expiring/ });
    await userEvent.click(first!);
    expect(mocks.redeemResetCredit).not.toHaveBeenCalled();
    expect(within(dialog).getByRole("button", { name: /^Confirm the reset credit expiring/ })).toHaveTextContent("Confirm");

    await pastConfirmGuard();
    await userEvent.click(within(dialog).getByRole("button", { name: /^Confirm the reset credit expiring/ }));
    await waitFor(() =>
      expect(mocks.redeemResetCredit).toHaveBeenCalledWith("account-1", { expires_at: 1893456000, title: "Full reset (Weekly + 5 hr)" }),
    );
  });

  it("redeems the credit on the row the user picks, not the earliest", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    render(<App />);

    await confirmResetRow(1);

    await waitFor(() =>
      expect(mocks.redeemResetCredit).toHaveBeenCalledWith("account-1", { expires_at: 1894060800 }),
    );
  });

  it("adds the workspace to the reset title only when the email alone is ambiguous", async () => {
    const teamAccount = { ...chatAccount, id: "account-2", workspace_name: "Team" };
    mocks.listAccounts.mockResolvedValue([chatAccount, teamAccount]);
    mocks.accountQuota.mockImplementation(async (accountId: string) => ({ ...staleQuota, account_id: accountId }));
    render(<App />);

    const [details] = await screen.findAllByRole("button", { name: "Details" });
    await userEvent.click(details!);

    expect(await screen.findByRole("dialog", { name: "Reset credits · person@example.com · Personal" })).toBeInTheDocument();
  });

  it("shows the quota a reset returns on the card without a manual refresh", async () => {
    const quotaAfterReset: QuotaView = {
      account_id: "account-1",
      status: "fresh",
      snapshot: {
        ...staleQuota.snapshot!,
        fetched_at_unix_ms: Date.now(),
        reset_credits: {
          available_count: 1,
          nearest_expiry: 1894060800,
          details_available: true,
          can_redeem: true,
          usable_credits: [{ expires_at: 1894060800 }],
        },
      },
    };
    let redeemed = false;
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockImplementation(async () => (redeemed ? quotaAfterReset : staleQuota));
    mocks.redeemResetCredit.mockImplementation(async () => {
      redeemed = true;
      return { account_id: "account-1", outcome: "reset", quota: quotaAfterReset };
    });
    const { container } = render(<App />);

    expect(await screen.findByText("Personal")).toBeInTheDocument();
    await waitFor(() =>
      expect(container.querySelector(".credit-count strong")?.textContent).toBe("2"),
    );

    await confirmResetRow();

    await waitFor(() =>
      expect(container.querySelector(".credit-count strong")?.textContent).toBe("1"),
    );
    expect(mocks.refreshAccountQuota).not.toHaveBeenCalledWith("account-1", false);
  });

  it("keeps the confirmed reading current when a reset changes the account revision", async () => {
    // Rust advances an account's revision whenever its saved reset credits change.
    const before = currentQuota(30, Date.now() - 60_000);
    let afterReset: QuotaView | undefined;
    let cacheReadsAfterReset = 0;
    mocks.listAccounts.mockImplementation(async () => [{ ...chatAccount, revision: afterReset ? 2 : 1 }]);
    mocks.accountQuota.mockImplementation(async () => {
      if (!afterReset) return before;
      cacheReadsAfterReset += 1;
      return afterReset;
    });
    mocks.redeemResetCredit.mockImplementation(async () => {
      const reading = currentQuota(100);
      afterReset = {
        ...reading,
        snapshot: {
          ...reading.snapshot!,
          reset_credits: { available_count: 1, nearest_expiry: 1894060800, details_available: true, can_redeem: true, usable_credits: [{ expires_at: 1894060800 }] },
        },
      };
      return { account_id: "account-1", outcome: "reset", quota: afterReset };
    });
    render(<App />);
    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest("article")!;
    await within(card).findByText("30%");

    await confirmResetRow();
    expect(await screen.findByText("Used a reset credit for person@example.com.")).toBeInTheDocument();
    await waitFor(() => expect(cacheReadsAfterReset).toBeGreaterThan(0));
    // Let the reloaded cache read reach its automatic refresh check.
    await act(() => new Promise((resolve) => window.setTimeout(resolve, 20)));

    expect(within(card).getByText("100%")).toBeInTheDocument();
    expect(within(card).queryByText(/^Last \d/)).not.toBeInTheDocument();
    expect(card.querySelector(".quota-meter-stale, .quota-alert")).toBeNull();
    expect(card.querySelectorAll("time.quota-reset-time")).toHaveLength(2);
    expect(mocks.refreshAccountQuota).not.toHaveBeenCalled();
  });

  it("marks the last reading unread when a confirmed reset returns no reading", async () => {
    const before = currentQuota(30, Date.now() - 60_000);
    let redeemed = false;
    mocks.listAccounts.mockImplementation(async () => [{ ...chatAccount, revision: redeemed ? 2 : 1 }]);
    // Rust keeps the pre-reset reading but marks it unread with time zero.
    mocks.accountQuota.mockImplementation(async () => redeemed
      ? { ...before, status: "stale", snapshot: { ...before.snapshot!, fetched_at_unix_ms: 0 } }
      : before);
    mocks.redeemResetCredit.mockImplementation(async () => {
      redeemed = true;
      return { account_id: "account-1", outcome: "reset", refresh_warning: "The refreshed quota is not available yet" };
    });
    let resolveRead!: (quota: QuotaView) => void;
    mocks.refreshAccountQuota.mockImplementation(() => new Promise<QuotaView>((resolve) => { resolveRead = resolve; }));
    render(<App />);
    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest("article")!;
    await within(card).findByText("30%");

    await confirmResetRow();
    expect(await screen.findByText("The reset went through, but the updated quota isn't available yet. It will update shortly.")).toBeInTheDocument();
    expect(await within(card).findByText("Last 30%")).toBeInTheDocument();
    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));

    await act(async () => { resolveRead(currentQuota(100)); });
    expect(await within(card).findByText("100%")).toBeInTheDocument();
    expect(card.querySelector(".quota-meter-stale")).toBeNull();
    expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(1);
  });

  it("names the account and the credit a reset used", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    mocks.redeemResetCredit.mockResolvedValue({
      account_id: "account-1",
      outcome: "reset",
      used_expires_at: 1893456000,
    });
    render(<App />);

    await confirmResetRow();

    expect(await screen.findByText(/^Used the reset credit expiring .+ for person@example.com\.$/)).toBeInTheDocument();
  });

  it("says when an account did not need a reset and no credit was used", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    mocks.redeemResetCredit.mockResolvedValue({ account_id: "account-1", outcome: "nothing_to_reset" });
    render(<App />);

    await confirmResetRow();

    expect(await screen.findByText("person@example.com doesn't need a reset right now. No credit was used.")).toBeInTheDocument();
  });

  it("explains an unconfirmed reset without claiming a credit was or was not used", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    mocks.redeemResetCredit.mockRejectedValue({ code: "result_unknown" });
    render(<App />);

    await confirmResetRow();

    expect(await screen.findByText(
      "GSwitch couldn't confirm whether the reset went through. The request is saved; retrying uses the same credit and won't use another.",
    )).toBeInTheDocument();
  });

  it("keeps the reset dialog closable while a full refresh runs", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.refreshAccountQuota.mockImplementation(() => new Promise(() => undefined));
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });

    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await userEvent.click(screen.getByRole("button", { name: "Details" }));
    const dialog = await screen.findByRole("dialog", { name: "Reset credits · person@example.com" });

    expect(within(dialog).queryByText("Working…")).not.toBeInTheDocument();
    const close = within(dialog).getByRole("button", { name: /^Close / });
    expect(close).toBeEnabled();
    await userEvent.click(close);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows reset recovery after a reset request fails", async () => {
    let failed = false;
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    mocks.appSnapshot.mockImplementation(async () => ({
      storage: { status: "ready" },
      accounts: [chatAccount],
      pending_reset: failed ? { account_id: "account-1", discardable: false } : undefined,
      runtime: await mocks.runtimeInfo(),
      live: await mocks.liveAccount(),
    }));
    mocks.redeemResetCredit.mockImplementation(async () => {
      failed = true;
      throw "Codex App Server did not respond";
    });
    render(<App />);

    expect(await screen.findByText("Personal")).toBeInTheDocument();
    await confirmResetRow();

    expect(await screen.findByText("A reset hasn't been confirmed")).toBeInTheDocument();
  });

  it("shows the provider-supplied five-week free quota and reset time", async () => {
    const freeAccount = { ...chatAccount, plan_type: "free" };
    const resetAt = Math.floor(Date.now() / 1000) + 21 * 24 * 60 * 60;
    mocks.listAccounts.mockResolvedValue([freeAccount]);
    mocks.accountQuota.mockResolvedValue({
      account_id: freeAccount.id,
      status: "fresh",
      snapshot: {
        fetched_at_unix_ms: Date.now(),
        buckets: [{
          limit_id: "codex",
          kind: "codex",
          windows: [{ kind: "other", window_duration_mins: 50_400, remaining_percent: 100, used_percent: 0, resets_at: resetAt }],
        }],
      },
    });
    render(<App />);

    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest(".account-card");
    await waitFor(() => expect(card).toHaveTextContent("5 weeks"));
    expect(card).toHaveTextContent("100%");
    const resetTime = card?.querySelector("time.quota-reset-time");
    expect(resetTime).toHaveTextContent(/\d+d/);
    expect(resetTime).toHaveAttribute("aria-label", expect.stringContaining("Resets"));
    expect(resetTime).toHaveAttribute("data-full-time", expect.any(String));
    expect(card).not.toHaveTextContent(/Resets \d/);
    expect(card).not.toHaveTextContent("5-hour");
    expect(card).not.toHaveTextContent("Reset time unavailable");
    expect(screen.getByRole("button", { name: "Wake person@example.com" })).toBeEnabled();
  });

  it("shows a short Chinese reset time with keyboard access to the exact date", async () => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: "zh-CN" });
    const resetAt = Math.floor(Date.now() / 1000) + 5 * 60 * 60;
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({
      account_id: chatAccount.id,
      status: "fresh",
      snapshot: {
        fetched_at_unix_ms: Date.now(),
        buckets: [{
          limit_id: "codex",
          kind: "codex",
          windows: [{ kind: "five_hour", window_duration_mins: 300, remaining_percent: 50, used_percent: 50, resets_at: resetAt }],
        }],
      },
    });
    render(<App />);

    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest(".account-card");
    await waitFor(() => expect(card?.querySelector("time.quota-reset-time")).toHaveTextContent(/4小时59分 · \d{2}\/\d{2} \d{2}:\d{2}/));
    const resetTime = card?.querySelector("time.quota-reset-time");
    expect(resetTime).toHaveAttribute("aria-label", expect.stringContaining("重置于"));
    expect(resetTime).toHaveAttribute("tabindex", "0");
    expect(card).not.toHaveTextContent("重置于");
    expect(screen.getByRole("button", { name: "唤醒 person@example.com" })).toBeEnabled();
  });

  it.each([
    ["en-US", "Not started · starts on next use", "Wake person@example.com"],
    ["zh-CN", "未开始 · 下次使用时开始计时", "唤醒 person@example.com"],
  ])("shows an unstarted five-hour window without a countdown (%s)", async (language, text, wake) => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: language });
    const resetAt = Math.floor(Date.now() / 1000) + 5 * 60 * 60;
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({
      account_id: chatAccount.id,
      status: "fresh",
      snapshot: {
        fetched_at_unix_ms: Date.now(),
        buckets: [{
          limit_id: "codex",
          kind: "codex",
          windows: [
            { kind: "five_hour", window_duration_mins: 300, remaining_percent: 100, used_percent: 0, resets_at: resetAt, not_started: true },
            { kind: "weekly", window_duration_mins: 10_080, remaining_percent: 84, used_percent: 16, resets_at: resetAt + 86_400 },
          ],
        }],
      },
    });
    render(<App />);

    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest(".account-card");
    await waitFor(() => expect(card).toHaveTextContent(text));
    expect(card?.querySelectorAll("time.quota-reset-time")).toHaveLength(1);
    expect(screen.getByRole("button", { name: wake })).toBeEnabled();
  });

  describe("quota countdown updates", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 9, 5, 12, 10));
      Object.defineProperty(window.navigator, "language", { configurable: true, value: "zh-CN" });
      mocks.listAccounts.mockResolvedValue([chatAccount]);
    });

    afterEach(() => {
      cleanup();
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    function quotaAt(resetsAt: number): QuotaView {
      return {
        account_id: chatAccount.id,
        status: "fresh",
        snapshot: {
          fetched_at_unix_ms: Date.now(),
          buckets: [{
            limit_id: "codex",
            kind: "codex",
            windows: [{ kind: "five_hour", window_duration_mins: 300, remaining_percent: 100, used_percent: 0, resets_at: resetsAt }],
          }],
        },
      };
    }

    it.each(["refresh", "wake"] as const)("synchronizes a new reset time after %s while preserving focus and one timer", async (action) => {
      const setInterval = vi.spyOn(window, "setInterval");
      const clearInterval = vi.spyOn(window, "clearInterval");
      const activeCountdownTimers = () => setInterval.mock.calls.flatMap(([, delay], index) => {
        const id = setInterval.mock.results[index]!.value as number;
        return delay === 60_000 && !clearInterval.mock.calls.some(([cleared]) => cleared === id) ? [id] : [];
      });
      mocks.accountQuota.mockResolvedValue(quotaAt(Date.now() / 1000 + 30 * 60));
      let resolveRefresh!: (quota: QuotaView) => void;
      mocks.refreshAccountQuota.mockImplementation(() => new Promise<QuotaView>((resolve) => { resolveRefresh = resolve; }));
      mocks.wakeOperation.mockResolvedValue({
        id: "wake-1",
        status: "completed",
        results: [{ account_id: chatAccount.id, result: "reply_received", request_state: "sent" }],
      });
      let view!: ReturnType<typeof render>;
      await act(async () => { view = render(<StrictMode><App /></StrictMode>); });
      const card = screen.getByRole("heading", { name: "person@example.com" }).closest(".account-card")!;
      const resetTime = card.querySelector<HTMLTimeElement>("time.quota-reset-time")!;
      expect(resetTime).toHaveTextContent(/^30分 · /);
      expect(activeCountdownTimers()).toHaveLength(1);

      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: `${action === "wake" ? "唤醒" : "刷新"} person@example.com` }));
      });
      if (action === "wake") {
        await act(async () => { await vi.advanceTimersByTimeAsync(500); });
        expect(screen.queryByRole("dialog", { name: "唤醒" })).not.toBeInTheDocument();
      }
      expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(1);
      resetTime.focus();
      const resetAt = Math.floor(Date.now() / 1000) + 5 * 60 * 60 + 30;
      await act(async () => { resolveRefresh(quotaAt(resetAt)); });

      expect(card.querySelector("time.quota-reset-time")).toBe(resetTime);
      expect(resetTime).toHaveFocus();
      expect(resetTime).toHaveTextContent(/^5小时 · /);
      expect(resetTime).toHaveAttribute("datetime", new Date(resetAt * 1000).toISOString());
      expect(activeCountdownTimers()).toHaveLength(1);

      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(resetTime).toHaveTextContent(/^4小时59分 · /);
      expect(resetTime).toHaveFocus();
      view.unmount();
      expect(activeCountdownTimers()).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("immediately marks a replacement reset time that has already passed", async () => {
      mocks.accountQuota.mockResolvedValue(quotaAt(Date.now() / 1000 + 30 * 60));
      await act(async () => { render(<App />); });
      const card = screen.getByRole("heading", { name: "person@example.com" }).closest(".account-card")!;
      const resetTime = card.querySelector<HTMLTimeElement>("time.quota-reset-time")!;
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
      const resetAt = Date.now() / 1000 - 1;
      mocks.refreshAccountQuota.mockResolvedValue(quotaAt(resetAt));
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "刷新 person@example.com" })); });

      expect(card.querySelector("time.quota-reset-time")).toBe(resetTime);
      expect(resetTime).toHaveTextContent("待刷新");
      expect(resetTime).toHaveAttribute("datetime", new Date(resetAt * 1000).toISOString());
      expect(resetTime).toHaveAttribute("aria-label", expect.stringContaining("待刷新"));
    });
  });

  it("allows the same account to Wake again after an earlier completed request", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.wakeOperation.mockResolvedValue({
      id: "wake-1",
      status: "completed",
      results: [{ account_id: chatAccount.id, label: "Personal", result: "reply_received", request_state: "sent" }],
    });
    render(<App />);
    const wakeButton = await screen.findByRole("button", { name: "Wake person@example.com" });
    await userEvent.click(wakeButton);
    expect(screen.queryByRole("dialog", { name: "Wake" })).not.toBeInTheDocument();
    await screen.findByRole("button", { name: "Wake results" });
    expect(wakeButton).toBeEnabled();
    await userEvent.click(wakeButton);
    expect(mocks.startWake).toHaveBeenCalledTimes(2);
  });

  it("does not show a past reset time as a current countdown", async () => {
    const resetAt = Math.floor(Date.now() / 1000) - 60;
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({
      account_id: chatAccount.id,
      status: "fresh",
      snapshot: {
        fetched_at_unix_ms: Date.now(),
        buckets: [{
          limit_id: "codex",
          kind: "codex",
          windows: [{ kind: "five_hour", window_duration_mins: 300, remaining_percent: 50, used_percent: 50, resets_at: resetAt }],
        }],
      },
    });
    render(<App />);

    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest(".account-card");
    await waitFor(() => expect(card?.querySelector("time.quota-reset-time")).toHaveTextContent("Refresh to update"));
  });
  it("uses ChatGPT email as the primary identity and workspace as context", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "person@example.com" })).toBeInTheDocument();
    expect(screen.getByText("Personal")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh person@example.com" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Wake person@example.com" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Switch to person@example.com" })).toBeEnabled();
  });

  it("localizes ChatGPT card actions in Simplified Chinese", async () => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: "zh-CN" });
    mocks.listAccounts.mockResolvedValue([{ ...chatAccount, plan_type: "team" }]);
    render(<App />);

    expect(await screen.findByRole("button", { name: "切换到 person@example.com" })).toBeEnabled();
    expect(screen.getByText("团队")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "唤醒 person@example.com" })).toBeEnabled();
  });

  it("identifies the current account in its disabled action", async () => {
    const activeAccount = { ...chatAccount, active: true };
    mocks.listAccounts.mockResolvedValue([activeAccount]);
    mocks.liveAccount.mockResolvedValue({
      status: "ready",
      credential_store: "file",
      account: activeAccount,
    });
    render(<App />);

    const current = await screen.findByRole("button", { name: "Current account: person@example.com" });
    expect(current).toBeDisabled();
  });

  it("keeps same-workspace ChatGPT accounts distinct by email", async () => {
    mocks.listAccounts.mockResolvedValue([
      chatAccount,
      { ...chatAccount, id: "account-2", email: "other@example.com" },
    ]);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "person@example.com" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "other@example.com" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch to person@example.com" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Switch to other@example.com" })).toBeEnabled();
  });

  it("omits a duplicate workspace and falls back to a distinct legacy label", async () => {
    mocks.listAccounts.mockResolvedValue([
      { ...chatAccount, workspace_name: "person@example.com", label: "person@example.com" },
      { ...chatAccount, id: "account-2", workspace_name: undefined, label: "Legacy workspace" },
    ]);
    const { container } = render(<App />);

    expect(await screen.findAllByRole("heading", { name: "person@example.com" })).toHaveLength(2);
    expect(container.querySelectorAll(".account-copy p")).toHaveLength(1);
    expect(screen.getByText("Legacy workspace")).toBeInTheDocument();
  });

  it("keeps API-key cards label-first", async () => {
    mocks.listAccounts.mockResolvedValue([
      { id: "api-1", label: "Build key", kind: "api_key", active: false },
    ]);
    render(<App />);

    expect(await screen.findByRole("heading", { name: "Build key" })).toBeInTheDocument();
    expect(screen.getByText("Stored locally")).toBeInTheDocument();
  });

  it("requires a deliberate recovery of the original pending reset request", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    mocks.appSnapshot.mockImplementation(async () => ({
      storage: { status: "ready" },
      accounts: await mocks.listAccounts(),
      pending_reset: { account_id: "account-1", discardable: false },
      runtime: await mocks.runtimeInfo(),
      live: await mocks.liveAccount(),
    }));
    render(<App />);

    expect(await screen.findByText("A reset hasn't been confirmed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Review" }));
    const dialog = await screen.findByRole("dialog", { name: "Unfinished reset" });
    expect(within(dialog).getByText(/The last reset for person@example.com wasn't confirmed/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Discard this record" })).not.toBeInTheDocument();
    expect(mocks.recoverPendingResetCredit).not.toHaveBeenCalled();
    expect(mocks.redeemResetCredit).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(mocks.recoverPendingResetCredit).toHaveBeenCalledOnce());
    expect(mocks.redeemResetCredit).not.toHaveBeenCalled();
  });

  it("discards an unrecoverable pending reset only after a second click", async () => {
    let pending: { account_id: string; discardable: boolean } | undefined = {
      account_id: "removed-account",
      discardable: true,
    };
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    mocks.discardPendingResetCredit.mockImplementation(async () => {
      pending = undefined;
    });
    mocks.appSnapshot.mockImplementation(async () => ({
      storage: { status: "ready" },
      accounts: await mocks.listAccounts(),
      pending_reset: pending,
      runtime: await mocks.runtimeInfo(),
      live: await mocks.liveAccount(),
    }));
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "Review" }));
    const dialog = await screen.findByRole("dialog", { name: "Unfinished reset" });
    expect(within(dialog).getByText(/The last reset for a removed account/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Discard this record" }));
    expect(mocks.discardPendingResetCredit).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/can't confirm whether this request went through/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm discard" }));
    await waitFor(() => expect(mocks.discardPendingResetCredit).toHaveBeenCalledOnce());
    expect(await screen.findByText("The unfinished reset was discarded.")).toBeInTheDocument();
    expect(screen.queryByText("A reset hasn't been confirmed")).not.toBeInTheDocument();
  });

  it("keeps account actions available when a local quota projection cannot be read", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockRejectedValue(new Error("quota cache unavailable"));
    render(<App />);

    expect(await screen.findByText("Personal")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch to person@example.com" })).toBeEnabled();
    expect(screen.getAllByText("Not available")).toHaveLength(1);
  });

  it("saves the current account and refreshes its unknown quota in the background", async () => {
    mocks.liveAccount.mockResolvedValue({
      status: "unknown_account",
      credential_store: "file",
      message: "Save the current Codex account before replacing its credentials",
    });
    mocks.accountQuota.mockResolvedValue({ account_id: "account-1", status: "unknown" });
    mocks.saveCurrentAccount.mockImplementation(async () => {
      mocks.listAccounts.mockResolvedValue([chatAccount]);
      mocks.liveAccount.mockResolvedValue({
        status: "ready",
        credential_store: "file",
        account: { ...chatAccount, active: true },
      });
      return chatAccount;
    });
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "Save current account" }));
    await waitFor(() => expect(mocks.saveCurrentAccount).toHaveBeenCalledOnce());
    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));
    expect(await screen.findByText("person@example.com was saved safely.")).toBeInTheDocument();
  });

  it("coalesces a manual refresh with the background quota refresh", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ account_id: "account-1", status: "unknown" });
    let resolveRefresh: ((quota: QuotaView) => void) | undefined;
    mocks.refreshAccountQuota.mockImplementation(
      () => new Promise<QuotaView>((resolve) => { resolveRefresh = resolve; }),
    );
    render(<App />);

    await screen.findByText("Personal");
    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledOnce());
    await userEvent.click(screen.getByRole("button", { name: "Refresh person@example.com" }));
    expect(mocks.refreshAccountQuota).toHaveBeenCalledOnce();

    mocks.accountQuota.mockResolvedValue(staleQuota);
    resolveRefresh?.(staleQuota);
    expect(await screen.findByText("Last 30%")).toBeInTheDocument();
  });

  it("shows how long ago each card's quota was read", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({
      ...staleQuota,
      status: "fresh",
      snapshot: { ...staleQuota.snapshot!, fetched_at_unix_ms: Date.now() - 3 * 60_000 },
    });
    render(<App />);

    expect(await screen.findByText("Updated 3 minutes ago")).toBeInTheDocument();
    expect(mocks.refreshAccountQuota).not.toHaveBeenCalled();
  });

  it("reads the current account again when the window regains focus after a minute", async () => {
    const active = { ...chatAccount, active: true };
    mocks.listAccounts.mockResolvedValue([active]);
    mocks.liveAccount.mockResolvedValue({ status: "ready", credential_store: "file", account: active });
    mocks.accountQuota.mockResolvedValue({
      ...staleQuota,
      status: "fresh",
      snapshot: { ...staleQuota.snapshot!, fetched_at_unix_ms: Date.now() - 90_000 },
    });
    render(<App />);

    expect(await screen.findByText("Updated 1 minute ago")).toBeInTheDocument();
    // Under two minutes old, so startup leaves the current account alone.
    expect(mocks.refreshAccountQuota).not.toHaveBeenCalled();

    fireEvent.focus(window);

    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));
  });

  it("spaces automatic retries from the actual queued attempt instead of its enqueue time", async () => {
    vi.useFakeTimers();
    try {
      const started = Date.now();
      const second = { ...chatAccount, id: "account-2", email: "queued@example.com" };
      mocks.listAccounts.mockResolvedValue([chatAccount, second]);
      mocks.accountQuota.mockImplementation(async (id: string) => ({ account_id: id, status: "unknown" }));
      let releaseFirst!: (quota: QuotaView) => void;
      mocks.refreshAccountQuota.mockImplementation((id: string) => id === chatAccount.id
        ? new Promise<QuotaView>((resolve) => { releaseFirst = resolve; })
        : Promise.reject({ code: "network" }));
      await act(async () => { render(<App />); });
      expect(mocks.refreshAccountQuota.mock.calls).toEqual([[chatAccount.id, true]]);
      vi.setSystemTime(started + 31 * 60_000);
      await act(async () => { releaseFirst({ ...staleQuota, status: "fresh", snapshot: { ...staleQuota.snapshot!, fetched_at_unix_ms: Date.now() } }); });
      expect(mocks.refreshAccountQuota.mock.calls).toEqual([[chatAccount.id, true], [second.id, true]]);
      await act(async () => { fireEvent.focus(window); fireEvent.focus(window); });
      expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(2);
      // User intent bypasses automatic spacing and remains usable.
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Refresh queued@example.com" })); });
      expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(3);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("starts a user's refresh without waiting behind automatic refreshes", async () => {
    const secondAccount = { ...chatAccount, id: "account-2", email: "other@example.com" };
    mocks.listAccounts.mockResolvedValue([chatAccount, secondAccount]);
    mocks.accountQuota.mockImplementation(async (accountId: string) => ({ account_id: accountId, status: "unknown" }));
    mocks.refreshAccountQuota.mockImplementation((accountId: string) =>
      accountId === "account-1"
        ? new Promise<QuotaView>(() => undefined)
        : Promise.resolve({ ...staleQuota, account_id: accountId, status: "fresh" }),
    );
    render(<App />);

    await screen.findByRole("heading", { name: "other@example.com" });
    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));
    expect(mocks.refreshAccountQuota).not.toHaveBeenCalledWith("account-2", true);

    await userEvent.click(screen.getByRole("button", { name: "Refresh other@example.com" }));

    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-2", true));
    expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(2);
  });

  it("uses the official sign-in refresh only after a read shows the saved sign-in needs it", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.refreshAccountQuota.mockImplementation(async (_accountId: string, background: boolean) => {
      if (background) {
        throw { code: "manual_refresh_needed" };
      }
      return { ...staleQuota, status: "fresh" };
    });
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "Refresh person@example.com" }));

    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", false));
    expect(mocks.refreshAccountQuota.mock.calls).toEqual([["account-1", true], ["account-1", false]]);
    expect(screen.queryByRole("button", { name: "Quota update failed for person@example.com" })).not.toBeInTheDocument();
  });

  it("shows full-refresh progress on the toolbar without locking the workspace", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.refreshAccountQuota.mockImplementation(() => new Promise<QuotaView>(() => undefined));
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("button", { name: "Refreshing 0/1" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Wake person@example.com" })).toBeEnabled();
  });

  it("refreshes up to three accounts at once and continues after one quota failure", async () => {
    const accounts = Array.from({ length: 6 }, (_, index) => ({
      ...chatAccount,
      id: `account-${index + 1}`,
      email: `person${index + 1}@example.com`,
      label: `Personal ${index + 1}`,
      workspace_name: `Personal ${index + 1}`,
    }));
    mocks.listAccounts.mockResolvedValue(accounts);
    mocks.accountQuota.mockImplementation(async (accountId: string) => ({
      ...staleQuota,
      account_id: accountId,
      status: "fresh",
    }));
    let activeRequests = 0;
    let maximumConcurrentRequests = 0;
    mocks.refreshAccountQuota.mockImplementation(async (accountId: string) => {
      activeRequests += 1;
      maximumConcurrentRequests = Math.max(maximumConcurrentRequests, activeRequests);
      try {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 2));
        if (accountId === "account-3") {
          throw new Error("provider unavailable");
        }
        return { ...staleQuota, account_id: accountId, status: "fresh" };
      } finally {
        activeRequests -= 1;
      }
    });
    render(<App />);

    await screen.findByRole("heading", { name: "person1@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "Refresh" }));

    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(6));
    expect(maximumConcurrentRequests).toBe(3);
    expect(mocks.refreshAccountQuota.mock.calls.map(([id]) => id)).toEqual(
      accounts.map((account) => account.id),
    );
    expect(await screen.findByText("Could not refresh quota for 1 of your accounts. See the affected cards for their latest result.")).toBeInTheDocument();
    const failedCard = screen.getByRole("heading", { name: "person3@example.com" }).closest(".account-card");
    expect(failedCard).not.toHaveTextContent("Last result is stale");
    expect(within(failedCard as HTMLElement).getByRole("button", { name: "Quota update failed for person3@example.com" })).toBeInTheDocument();
    expect(failedCard).toHaveTextContent("GSwitch could not update this quota. Try again later.");
    expect(failedCard).toHaveTextContent("Last 30%");
    expect(mocks.appSnapshot).toHaveBeenCalledTimes(2);
  });

  it("keeps failed quota values visibly historical and makes sign-in the primary action for a rejected sign-in", async () => {
    const copyEmail = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText: copyEmail } });
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    mocks.refreshAccountQuota.mockRejectedValue({ code: "authentication" });
    render(<App />);

    const alert = await screen.findByRole("button", { name: "Quota update failed for person@example.com" });
    expect(alert).toHaveAttribute("aria-describedby", "quota-error-account-1");
    expect(screen.getByText("Last 30%")).toBeInTheDocument();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    await userEvent.click(alert);
    const details = screen.getByRole("tooltip");
    expect(details).toHaveTextContent("This saved sign-in was rejected. Sign in to this account again.");
    expect(details).toHaveTextContent(/Last successful update:/);
    expect(within(details).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Quota could not be refreshed. The last result is shown when available.")).not.toBeInTheDocument();

    await userEvent.click(screen.getByLabelText("More actions for person@example.com"));
    await userEvent.click(screen.getByRole("button", { name: "Copy email" }));
    expect(copyEmail).toHaveBeenCalledWith("person@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    await waitFor(() => expect(mocks.startOAuth).toHaveBeenCalledWith("account-1"));
    expect(mocks.openOAuth).not.toHaveBeenCalled();
    expect(await screen.findByRole("dialog", { name: "Sign in again · person@example.com" })).toBeInTheDocument();
  });

  it("shows one compact warning for a failed cached reading and opens it by hover, click, or keyboard focus", async () => {
    const user = userEvent.setup();
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    mocks.refreshAccountQuota.mockRejectedValue({ code: "network", message: "private provider payload" });
    render(<App />);

    const warning = await screen.findByRole("button", { name: "Quota update failed for person@example.com" });
    const card = warning.closest("article")!;
    expect(within(card).getAllByRole("button", { name: /Quota update failed/ })).toHaveLength(1);
    expect(card).toHaveTextContent("Last 30%");
    expect(card).toHaveTextContent("Last 85%");
    expect(card).not.toHaveTextContent(/Stale|Last result is stale|private provider payload/);
    expect(card.querySelectorAll(".quota-meter small")).toHaveLength(0);
    expect(within(card).queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    await user.hover(warning);
    expect(screen.getByRole("tooltip")).toHaveTextContent("The quota service could not be reached. Check your connection.");
    await user.unhover(warning);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    await user.click(warning);
    expect(screen.getByRole("tooltip")).toHaveTextContent(/Last successful update:/);
    await user.keyboard("{Escape}");
    expect(warning).toHaveFocus();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    await user.click(warning);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    await user.tab();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    await user.tab({ shift: true });
    expect(warning).toHaveFocus();
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    await user.click(screen.getByRole("heading", { name: "GSwitch" }));
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    mocks.refreshAccountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    await user.click(screen.getByRole("button", { name: "Refresh person@example.com" }));
    expect(await within(card).findByText("30%")).toBeInTheDocument();
    expect(within(card).queryByText(/^Last \d/)).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: /Quota update failed|Quota awaiting update/ })).not.toBeInTheDocument();
  });

  it("keeps quota details inside the window when the warning is near an edge or the page scrolls", async () => {
    vi.stubGlobal("innerWidth", 700);
    vi.stubGlobal("innerHeight", 520);
    let anchor = new DOMRect(665, 480, 22, 22);
    const originalRect = HTMLElement.prototype.getBoundingClientRect;
    const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("quota-alert")) return anchor;
      if (this.classList.contains("quota-alert-tooltip")) {
        return new DOMRect(anchor.x + parseFloat(this.style.left || "-4"), anchor.y + parseFloat(this.style.top || "26"), 250, 130);
      }
      return originalRect.call(this);
    });
    try {
      mocks.listAccounts.mockResolvedValue([chatAccount]);
      mocks.accountQuota.mockResolvedValue(staleQuota);
      mocks.refreshAccountQuota.mockRejectedValue({ code: "network" });
      render(<App />);
      await userEvent.click(await screen.findByRole("button", { name: "Quota update failed for person@example.com" }));
      const details = screen.getByRole("tooltip");
      let bounds = details.getBoundingClientRect();
      expect(bounds.bottom).toBeLessThan(anchor.top);
      expect(bounds.right).toBeLessThanOrEqual(window.innerWidth - 8);
      expect(bounds.left).toBeGreaterThanOrEqual(8);

      anchor = new DOMRect(16, 16, 22, 22);
      fireEvent.scroll(window);
      bounds = details.getBoundingClientRect();
      expect(bounds.top).toBeGreaterThan(anchor.bottom);
      expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight - 8);
      expect(bounds.left).toBeGreaterThanOrEqual(8);

      anchor = new DOMRect(665, 480, 22, 22);
      fireEvent.resize(window);
      bounds = details.getBoundingClientRect();
      expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight - 8);
      expect(bounds.right).toBeLessThanOrEqual(window.innerWidth - 8);
    } finally {
      measure.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("describes stale data without a failure as awaiting an update and omits an invalid last-success time", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({
      ...staleQuota,
      snapshot: { ...staleQuota.snapshot!, fetched_at_unix_ms: 0 },
    });
    mocks.refreshAccountQuota.mockImplementation(() => new Promise<QuotaView>(() => undefined));
    render(<App />);

    const warning = await screen.findByRole("button", { name: "Quota awaiting update for person@example.com" });
    expect(screen.queryByRole("button", { name: /Quota update failed/ })).not.toBeInTheDocument();
    await userEvent.click(warning);
    const details = screen.getByRole("tooltip");
    expect(details).toHaveTextContent("Quota awaiting update");
    expect(details).not.toHaveTextContent(/failed|Last successful update/);
    expect(screen.getByText("Last 30%")).toBeInTheDocument();
  });

  it("keeps a failed quota without a cache unknown and clears its warning after a successful retry", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.refreshAccountQuota.mockRejectedValueOnce({ code: "network" });
    render(<App />);

    const warning = await screen.findByRole("button", { name: "Quota update failed for person@example.com" });
    const card = warning.closest("article")!;
    expect(within(card).getByText("Not available")).toBeInTheDocument();
    expect(within(card).queryByText(/^Last \d/)).not.toBeInTheDocument();
    expect(card.querySelector(".quota-heading > strong")).toHaveTextContent("—");
    await userEvent.click(warning);
    expect(screen.getByRole("tooltip")).not.toHaveTextContent("Last successful update");

    mocks.refreshAccountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    await userEvent.click(screen.getByRole("button", { name: "Refresh person@example.com" }));
    expect(await within(card).findByText("30%")).toBeInTheDocument();
    expect(within(card).getAllByRole("progressbar")).toHaveLength(2);
    expect(within(card).queryByRole("button", { name: /Quota update failed|Quota awaiting update/ })).not.toBeInTheDocument();
    expect(within(card).queryByText(/^Last \d/)).not.toBeInTheDocument();
  });

  it("does not turn a successful reading older than five minutes into stale data on reopening", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({
      ...staleQuota,
      status: "fresh",
      snapshot: { ...staleQuota.snapshot!, fetched_at_unix_ms: Date.now() - 10 * 60_000 },
    });
    render(<App />);

    expect(await screen.findByText("30%")).toBeInTheDocument();
    expect(screen.getAllByRole("progressbar")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /Quota update failed|Quota awaiting update/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Last 30%|Last result is stale|Stale/)).not.toBeInTheDocument();
    expect(mocks.refreshAccountQuota).not.toHaveBeenCalled();
  });

  it("shows a direct recovery action with the saved email and without its workspace", async () => {
    mocks.listAccounts.mockResolvedValue([{ ...chatAccount, sign_in_required: true }]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    render(<App />);
    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest("article");
    expect(card).toHaveTextContent("Sign in required");
    await userEvent.click(within(card as HTMLElement).getByRole("button", { name: "Sign in again" }));
    expect(mocks.startOAuth).toHaveBeenCalledWith("account-1");
    const dialog = await screen.findByRole("dialog", { name: "Sign in again · person@example.com" });
    expect(dialog).toHaveTextContent("Account: person@example.com");
    expect(dialog).not.toHaveTextContent("Workspace");
    expect(dialog).not.toHaveTextContent("Personal");
  });

  it("reports sign-in copies on their own buttons because the dialog covers the notice", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText } });
      mocks.listAccounts.mockResolvedValue([{ ...chatAccount, sign_in_required: true }]);
      render(<App />);
      const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest("article");
      await act(async () => { fireEvent.click(within(card as HTMLElement).getByRole("button", { name: "Sign in again" })); });
      const dialog = await screen.findByRole("dialog", { name: "Sign in again · person@example.com" });

      await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Copy email" })); });
      expect(writeText).toHaveBeenLastCalledWith("person@example.com");
      expect(within(dialog).getByRole("button", { name: "Copied" })).toBeInTheDocument();
      expect(screen.queryByText("Email copied.")).not.toBeInTheDocument();
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(within(dialog).getByRole("button", { name: "Copy email" })).toBeInTheDocument();

      await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Copy link" })); });
      expect(writeText).toHaveBeenLastCalledWith("https://auth.openai.com/example");
      expect(within(dialog).getByRole("button", { name: "Copied" })).toBeInTheDocument();
      await act(async () => { vi.advanceTimersByTime(2000); });
      expect(within(dialog).getByRole("button", { name: "Copy link" })).toBeInTheDocument();

      writeText.mockRejectedValueOnce(new Error("denied"));
      await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Copy email" })); });
      expect(within(dialog).getByRole("button", { name: "Copy failed" })).toBeInTheDocument();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("updates one account quota without reloading the account workspace", async () => {
    const secondAccount = { ...chatAccount, id: "account-2", email: "other@example.com" };
    mocks.listAccounts.mockResolvedValue([chatAccount, secondAccount]);
    mocks.accountQuota.mockImplementation(async (accountId: string) => ({
      ...staleQuota,
      account_id: accountId,
      status: "fresh",
    }));
    render(<App />);

    await screen.findByRole("heading", { name: "person@example.com" });
    expect(await screen.findByRole("heading", { name: "other@example.com" })).toBeInTheDocument();
    expect(mocks.appSnapshot).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Refresh person@example.com" }));

    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));
    expect(mocks.appSnapshot).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: "person@example.com" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "other@example.com" })).toBeInTheDocument();
  });

  it("keeps unrelated account actions interactive during a point refresh", async () => {
    const secondAccount = { ...chatAccount, id: "account-2", email: "other@example.com" };
    mocks.listAccounts.mockResolvedValue([chatAccount, secondAccount]);
    mocks.accountQuota.mockImplementation(async (accountId: string) => ({
      ...staleQuota,
      account_id: accountId,
      status: "fresh",
      snapshot: accountId === "account-2" ? {
        ...staleQuota.snapshot!,
        buckets: [{
          ...staleQuota.snapshot!.buckets[0]!,
          windows: staleQuota.snapshot!.buckets[0]!.windows.map((window) => window.kind === "five_hour"
            ? { ...window, remaining_percent: 0, used_percent: 100 }
            : window),
        }],
      } : staleQuota.snapshot,
    }));
    let resolveRefresh: ((quota: QuotaView) => void) | undefined;
    mocks.refreshAccountQuota.mockImplementation(
      () => new Promise<QuotaView>((resolve) => { resolveRefresh = resolve; }),
    );
    render(<App />);

    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "Refresh person@example.com" }));
    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));

    expect(screen.getByRole("button", { name: "Refresh person@example.com" })).toBeDisabled();
    const otherWake = screen.getByRole("button", { name: "Wake other@example.com" });
    expect(otherWake).toBeEnabled();
    await userEvent.click(otherWake);
    await waitFor(() => expect(mocks.startWake).toHaveBeenCalledWith("account-2", false));

    resolveRefresh?.(staleQuota);
  });

  it("lets a card start Wake while its own refresh is still running", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    let resolveRefresh: ((quota: QuotaView) => void) | undefined;
    mocks.refreshAccountQuota.mockImplementation(
      () => new Promise<QuotaView>((resolve) => { resolveRefresh = resolve; }),
    );
    render(<App />);

    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "Refresh person@example.com" }));
    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));

    const wake = screen.getByRole("button", { name: "Wake person@example.com" });
    expect(wake).toBeEnabled();
    await userEvent.click(wake);
    await waitFor(() => expect(mocks.startWake).toHaveBeenCalledWith("account-1", false));
    // Starting Wake does not end the refresh that is still running.
    expect(screen.getByRole("button", { name: "Refresh person@example.com" })).toBeDisabled();

    resolveRefresh?.(staleQuota);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Refresh person@example.com" })).toBeEnabled());
  });

  it("keeps account actions available when the live Codex account cannot be identified", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ account_id: "account-1", status: "unknown" });
    mocks.refreshAccountQuota.mockRejectedValue({ code: "codex_account_unknown" });
    render(<App />);

    expect(await screen.findByText(/Codex is running, but its account cannot be identified/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch to person@example.com" })).toBeEnabled();
  });

  it.each([
    ["operation_busy", /Another GSwitch operation is in progress/],
    ["codex_open", /Quit the other Codex session/],
    ["account_needs_sign_in", /needs sign-in again/],
    ["file_store_required", /Enable file-backed Codex credentials/],
    ["credentials_changed", /Codex credentials changed during the switch/],
    ["recovery_required", /Resolve the recovery notice above/],
    ["codex_app_server_unavailable", /could not start the Codex CLI service/],
    ["codex_config_unavailable", /could not finish checking Codex settings/],
    ["codex_config_cleanup_failed", /could not finish the local Codex check/],
    ["current_credential_unreadable", /could not read the current Codex sign-in/],
    ["current_account_not_saved", /Save the current Codex account/],
    ["local_verification_failed", /could not read its local account state/],
    ["target_check_unavailable", /could not check .* with ChatGPT/],
    ["target_workspace_mismatch", /do not match the selected workspace/],
    ["post_write_verification_failed", /restored the previous Codex account/],
    ["verification_failed", /could not verify/],
  ] satisfies Array<[SwitchFailureCode, RegExp]>)(
    "shows an actionable %s switch failure for the selected account",
    async (code, message) => {
      mocks.listAccounts.mockResolvedValue([chatAccount]);
      mocks.switchAccount.mockRejectedValue({ code });
      render(<App />);

      await userEvent.click(
        await screen.findByRole("button", { name: "Switch to person@example.com" }),
      );
      const notice = await screen.findByRole("alert");
      expect(notice).toHaveTextContent(message);
      expect(notice).toHaveTextContent("person@example.com");
    },
  );

  it("uses the account label in a structured switch failure when email is unavailable", async () => {
    const account = { ...chatAccount, email: undefined, label: "Fallback account" };
    mocks.listAccounts.mockResolvedValue([account]);
    mocks.switchAccount.mockRejectedValue({ code: "verification_failed" });
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "Switch to Fallback account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not verify Fallback account");
  });

  it("localizes a structured switch failure in Simplified Chinese", async () => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: "zh-CN" });
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.switchAccount.mockRejectedValue({ code: "account_needs_sign_in" });
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "切换到 person@example.com" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "person@example.com 需要重新登录。请登录或重新导入该账户后重试。",
    );
  });

  // Whether each failure makes Sign in again the card's primary action. The
  // account menu must offer it after every failure, so recovery never depends
  // on GSwitch having diagnosed the failure correctly.
  const switchFailurePromotesSignIn = {
    operation_busy: false,
    codex_open: false,
    account_needs_sign_in: true,
    file_store_required: false,
    credentials_changed: false,
    recovery_required: false,
    local_verification_failed: false,
    codex_app_server_unavailable: false,
    codex_config_unavailable: false,
    codex_config_cleanup_failed: false,
    current_credential_unreadable: false,
    current_account_not_saved: false,
    target_check_unavailable: false,
    target_workspace_mismatch: false,
    post_write_verification_failed: false,
    verification_failed: false,
  } satisfies Record<SwitchFailureCode, boolean>;

  const quotaFailurePromotesSignIn = {
    operation_busy: false,
    codex_account_unknown: false,
    authentication: true,
    manual_refresh_needed: false,
    rate_limited: false,
    network: false,
    service: false,
    invalid_response: false,
    identity_mismatch: false,
    unavailable: false,
  } satisfies Record<QuotaRefreshFailureCode, boolean>;

  async function expectSignInAgainReachable(promoted: boolean) {
    const card = screen.getByRole("heading", { name: "person@example.com" }).closest("article") as HTMLElement;
    expect(within(card).queryAllByRole("button", { name: "Sign in again" })).toHaveLength(promoted ? 1 : 0);
    expect(within(card).queryAllByRole("button", { name: "Switch to person@example.com" })).toHaveLength(promoted ? 0 : 1);

    await userEvent.click(within(card).getByRole("button", { name: "More actions for person@example.com" }));
    const menu = card.querySelector<HTMLElement>(".card-menu-popover")!;
    await userEvent.click(within(menu).getByRole("button", { name: "Sign in again" }));
    await waitFor(() => expect(mocks.startOAuth).toHaveBeenCalledWith("account-1"));
    expect(await screen.findByRole("dialog", { name: "Sign in again · person@example.com" })).toBeInTheDocument();
  }

  it.each(Object.entries(switchFailurePromotesSignIn) as Array<[SwitchFailureCode, boolean]>)(
    "keeps Sign in again reachable after a %s switch failure",
    async (code, promoted) => {
      mocks.listAccounts.mockResolvedValue([chatAccount]);
      mocks.switchAccount.mockRejectedValue({ code });
      render(<App />);

      await userEvent.click(await screen.findByRole("button", { name: "Switch to person@example.com" }));
      await screen.findByRole("alert");
      await expectSignInAgainReachable(promoted);
    },
  );

  it.each(Object.entries(quotaFailurePromotesSignIn) as Array<[QuotaRefreshFailureCode, boolean]>)(
    "keeps Sign in again reachable after a %s quota failure",
    async (code, promoted) => {
      mocks.listAccounts.mockResolvedValue([chatAccount]);
      mocks.accountQuota.mockResolvedValue(staleQuota);
      mocks.refreshAccountQuota.mockRejectedValue({ code });
      render(<App />);

      await screen.findByRole("button", { name: "Quota update failed for person@example.com" });
      await expectSignInAgainReachable(promoted);
    },
  );

  it("does not offer browser sign-in for an API-key account", async () => {
    mocks.listAccounts.mockResolvedValue([{ id: "api-1", label: "Key", kind: "api_key", active: false }]);
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "More actions for Key" }));
    expect(screen.getByRole("button", { name: "Remove Key" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign in again" })).not.toBeInTheDocument();
  });

  it("updates the active account without reloading the workspace or adding a banner", async () => {
    const currentAccount: AccountView = {
      id: "account-2",
      label: "Current",
      kind: "chat_gpt",
      email: "current@example.com",
      active: true,
    };
    const activatedTarget = { ...chatAccount, active: true };
    mocks.listAccounts
      .mockResolvedValueOnce([currentAccount, chatAccount])
      .mockResolvedValue([{ ...currentAccount, active: false }, activatedTarget]);
    mocks.liveAccount
      .mockResolvedValueOnce({
        status: "ready",
        credential_store: "file",
        account: currentAccount,
      })
      .mockResolvedValue({
        status: "ready",
        credential_store: "file",
        account: activatedTarget,
      });
    mocks.switchAccount.mockResolvedValue({ account: activatedTarget });
    const { container } = render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "Switch to person@example.com" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Current account: person@example.com" })).toBeDisabled());
    expect(mocks.appSnapshot).toHaveBeenCalledOnce();
    expect(screen.queryByText("person@example.com is now the active Codex account.")).not.toBeInTheDocument();
    const cards = container.querySelectorAll<HTMLElement>(".account-card");
    expect(within(cards[0]!).getByText("person@example.com")).toBeInTheDocument();
  });

  it("lets a switch complete while startup quota refresh is still pending", async () => {
    const target = { ...chatAccount, id: "account-2", email: "other@example.com" };
    mocks.listAccounts.mockResolvedValue([chatAccount, target]);
    mocks.accountQuota.mockImplementation(async (id: string) => ({ account_id: id, status: "unknown" }));
    mocks.refreshAccountQuota.mockImplementation(() => new Promise<QuotaView>(() => undefined));
    mocks.switchAccount.mockResolvedValue({ account: { ...target, active: true } });
    render(<App />);

    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));
    await userEvent.click(screen.getByRole("button", { name: "Switch to other@example.com" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Current account: other@example.com" })).toBeDisabled());
    expect(mocks.appSnapshot).toHaveBeenCalledOnce();
  });

  it.each(["switch", "wake"] as const)("keeps a card's reading current while it is reread after a %s saves refreshed tokens", async (action) => {
    const reading = currentQuota(30, Date.now() - 60_000);
    let saved = false;
    mocks.listAccounts.mockImplementation(async () => [{ ...chatAccount, revision: saved ? 2 : 1 }]);
    mocks.accountQuota.mockResolvedValue(reading);
    mocks.switchAccount.mockImplementation(async () => {
      saved = true;
      return { account: { ...chatAccount, revision: 2, active: true } };
    });
    mocks.wakeOperation.mockImplementation(async () => {
      saved = true;
      return { id: "wake-1", status: "completed", results: [{ account_id: chatAccount.id, label: chatAccount.label, result: "reply_received", request_state: "sent" }] };
    });
    let resolveRead!: (quota: QuotaView) => void;
    mocks.refreshAccountQuota.mockImplementation(() => new Promise<QuotaView>((resolve) => { resolveRead = resolve; }));
    render(<App />);
    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest("article")!;
    await within(card).findByText("30%");

    await userEvent.click(screen.getByRole("button", { name: `${action === "switch" ? "Switch to" : "Wake"} person@example.com` }));
    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true), { timeout: 2500 });
    expect(within(card).getByText("30%")).toBeInTheDocument();
    expect(within(card).queryByText(/^Last \d/)).not.toBeInTheDocument();
    expect(card.querySelector(".quota-meter-stale, .quota-alert")).toBeNull();

    await act(async () => { resolveRead(currentQuota(80)); });
    expect(await within(card).findByText("80%")).toBeInTheDocument();
    expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(1);
  });

  it("rereads an account that signs in again while keeping its reading current", async () => {
    const reading = currentQuota(30, Date.now() - 60_000);
    let signedIn = false;
    mocks.listAccounts.mockImplementation(async () => [{ ...chatAccount, revision: signedIn ? 2 : 1 }]);
    mocks.accountQuota.mockResolvedValue(reading);
    mocks.oauthStatus.mockImplementation(async () => {
      signedIn = true;
      return { status: "complete", account: { ...chatAccount, revision: 2 } };
    });
    let resolveRead!: (quota: QuotaView) => void;
    mocks.refreshAccountQuota.mockImplementation(() => new Promise<QuotaView>((resolve) => { resolveRead = resolve; }));
    render(<App />);
    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest("article")!;
    await within(card).findByText("30%");

    await userEvent.click(within(card).getByRole("button", { name: "More actions for person@example.com" }));
    await userEvent.click(within(card).getByRole("button", { name: "Sign in again" }));
    expect(await screen.findByText("person@example.com was signed in again.", undefined, { timeout: 2500 })).toBeInTheDocument();
    await waitFor(() => expect(mocks.refreshAccountQuota).toHaveBeenCalledWith("account-1", true));
    expect(within(card).getByText("30%")).toBeInTheDocument();
    expect(within(card).queryByText(/^Last \d/)).not.toBeInTheDocument();

    await act(async () => { resolveRead(currentQuota(80)); });
    expect(await within(card).findByText("80%")).toBeInTheDocument();
    expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(1);
  });

  it("lets the user cancel a browser OAuth flow", async () => {
    mocks.cancelOAuth.mockImplementation(async () => {
      mocks.oauthStatus.mockResolvedValue({ status: "cancelled" });
    });
    render(<App />);
    await screen.findByRole("heading", { name: "0 saved accounts" });

    await userEvent.click(screen.getByRole("button", { name: /^Add account$/ }));
    const dialog = await screen.findByRole("dialog", { name: "Add a Codex account" });
    await userEvent.click(within(dialog).getByRole("button", { name: /^Sign in / }));
    expect(await screen.findByText("Finish sign-in in your browser")).toBeInTheDocument();
    expect(mocks.openOAuth).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Cancel sign-in" }));
    await waitFor(() => expect(mocks.cancelOAuth).toHaveBeenCalledWith("login-1"));
    expect(await screen.findByText("Sign-in cancelled")).toBeInTheDocument();
  });

  it("cancels a pending sign-in when its dialog closes", async () => {
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: /^Add account$/ }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Sign in / }));
    await userEvent.click(screen.getByRole("button", { name: "Close Add a Codex account" }));
    expect(mocks.cancelOAuth).toHaveBeenCalledWith("login-1");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("finishes saving after the OAuth dialog is dismissed", async () => {
    mocks.oauthStatus.mockResolvedValue({ status: "finishing" });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: /^Add account$/ }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Sign in / }));
    await screen.findByText("Finishing sign-in…");
    await userEvent.click(screen.getByRole("button", { name: "Close Add a Codex account" }));
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.oauthStatus.mockResolvedValue({ status: "complete", account: chatAccount });
    await screen.findByRole("heading", { name: "person@example.com" }, { timeout: 2500 });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.cancelOAuth).not.toHaveBeenCalled();
  });

  it("keeps the OAuth polling interval across same-phase status renders", async () => {
    vi.useFakeTimers();
    try {
      await act(async () => { render(<App />); });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^Add account$/ })); });
      await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Sign in / })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(mocks.oauthStatus).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(mocks.oauthStatus).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(mocks.oauthStatus).toHaveBeenCalledTimes(2);
    } finally { cleanup(); vi.useRealTimers(); }
  });

  it("keeps a browser sign-in pending after a temporary status read failure", async () => {
    mocks.oauthStatus
      .mockRejectedValueOnce(new Error("temporary status outage"))
      .mockResolvedValue({ status: "complete", account: chatAccount });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: /^Add account$/ }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Sign in / }));

    expect(await screen.findByText(/cannot check the sign-in result right now/i)).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Add a Codex account" })).toBeInTheDocument();
    expect(mocks.startOAuth).toHaveBeenCalledOnce();
    expect(mocks.cancelOAuth).not.toHaveBeenCalled();
    expect(await screen.findByText("person@example.com was imported safely.", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(mocks.oauthStatus).toHaveBeenCalledTimes(2);
  });

  it("finishes a completed browser sign-in and retries saving without a new authorization", async () => {
    mocks.oauthStatus
      .mockResolvedValueOnce({ status: "finishing" })
      .mockResolvedValueOnce({ status: "failed", code: "save_failed", retryable: true })
      .mockResolvedValue({ status: "complete", account: { ...chatAccount, needs_apply: true }, cleanup_warning: false });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: /^Add account$/ }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Sign in / }));
    expect(await screen.findByText("Finishing sign-in…")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Retry saving" }));
    expect(mocks.retryOAuth).toHaveBeenCalledWith("login-1");
    expect(mocks.startOAuth).toHaveBeenCalledOnce();
    expect(await screen.findByText(/Sign-in saved. Switch to this account/)).toBeInTheDocument();
  });

  it("removes a non-current saved account while keeping the identity and inline retry error clear", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.removeSavedAccount.mockRejectedValueOnce(
      new Error("Another GSwitch operation is already in progress"),
    );
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });

    await userEvent.click(screen.getByLabelText("More actions for person@example.com"));
    await userEvent.click(screen.getByRole("button", { name: "Remove person@example.com" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove person@example.com?" });
    expect(within(dialog).getByText("person@example.com")).toBeInTheDocument();
    expect(within(dialog).getByText("Personal")).toBeInTheDocument();
    expect(within(dialog).getByText(/removes only the copy saved in GSwitch/)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Another GSwitch operation is in progress. Wait for it to finish, then try again.",
    );
    expect(within(dialog).getByRole("button", { name: "Remove" })).toBeEnabled();
    expect(mocks.removeSavedAccount).toHaveBeenCalledWith("account-1");
  });

  it("explains that an account with an unfinished reset cannot be removed yet", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.removeSavedAccount.mockRejectedValueOnce(
      "This account has an unfinished reset; resolve it before removing the account",
    );
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });

    await userEvent.click(screen.getByLabelText("More actions for person@example.com"));
    await userEvent.click(screen.getByRole("button", { name: "Remove person@example.com" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove person@example.com?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "This account has an unfinished reset. Resolve it before removing the account.",
    );
  });

  it("keeps the current account protected from removal", async () => {
    const activeAccount = { ...chatAccount, active: true };
    mocks.listAccounts.mockResolvedValue([activeAccount]);
    mocks.liveAccount.mockResolvedValue({
      status: "ready",
      credential_store: "file",
      account: activeAccount,
    });
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    render(<App />);

    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByLabelText("More actions for person@example.com"));
    expect(screen.getByRole("button", { name: "Remove person@example.com" })).toBeDisabled();
    expect(mocks.removeSavedAccount).not.toHaveBeenCalled();
  });

  it("closes an account menu on an outside press, Escape, or another menu", async () => {
    const otherAccount = { ...chatAccount, id: "account-2", email: "other@example.com" };
    mocks.listAccounts.mockResolvedValue([chatAccount, otherAccount]);
    const user = userEvent.setup();
    render(<App />);
    const trigger = await screen.findByRole("button", { name: "More actions for person@example.com" });
    const menuItem = () => screen.queryByRole("button", { name: "Remove person@example.com" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(menuItem()).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(menuItem()).toBeInTheDocument();
    await user.click(screen.getByRole("heading", { name: "2 saved accounts" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(menuItem()).not.toBeInTheDocument();

    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(menuItem()).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "More actions for other@example.com" }));
    expect(menuItem()).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove other@example.com" })).toBeInTheDocument();
  });

  it("closes an account menu when keyboard focus leaves it or an action is chosen", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    // userEvent.setup() installs its own clipboard, so stub it afterwards.
    const user = userEvent.setup();
    const copyEmail = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "clipboard", { configurable: true, value: { writeText: copyEmail } });
    render(<App />);
    const trigger = await screen.findByRole("button", { name: "More actions for person@example.com" });

    trigger.focus();
    await user.keyboard("{Enter}");
    await user.tab();
    expect(screen.getByRole("button", { name: "Copy email" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Sign in again" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Remove person@example.com" })).toHaveFocus();
    await user.tab();
    expect(screen.queryByRole("button", { name: "Copy email" })).not.toBeInTheDocument();

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Copy email" }));
    expect(copyEmail).toHaveBeenCalledWith("person@example.com");
    expect(screen.queryByRole("button", { name: "Copy email" })).not.toBeInTheDocument();

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Remove person@example.com" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove person@example.com?" });
    expect(screen.queryByRole("button", { name: "Copy email" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(trigger).toHaveFocus();
  });

  it("closes the language menu on an outside press", async () => {
    const user = userEvent.setup();
    render(<App />);
    const heading = await screen.findByRole("heading", { name: "0 saved accounts" });
    const trigger = screen.getByRole("button", { name: "Language" });

    await user.click(trigger);
    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
    await user.click(heading);
    expect(screen.queryByRole("button", { name: "English" })).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("localizes the remove-operation retry prompt in Simplified Chinese", async () => {
    window.localStorage.setItem("gswitch.language", "zh-CN");
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.removeSavedAccount.mockRejectedValueOnce(
      new Error("Another GSwitch operation is already in progress"),
    );
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });

    await userEvent.click(screen.getByLabelText("person@example.com 的更多操作"));
    await userEvent.click(screen.getByRole("button", { name: "移除 person@example.com" }));
    const dialog = await screen.findByRole("dialog", { name: "移除 person@example.com？" });
    await userEvent.click(within(dialog).getByRole("button", { name: "移除" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "GSwitch 正在执行其他操作。请等待完成后重试。",
    );
  });

  it("opens batch Wake details on demand and shows only this operation's result", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    let resolveWake: ((result: { id: string; status: "completed"; results: Array<{ account_id: string; label: string; result: "failed"; request_state: "not_sent"; message: string }> }) => void) | undefined;
    mocks.wakeOperation.mockImplementation(() => new Promise((resolve) => { resolveWake = resolve; }));
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });

    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(within(dialog).queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /Close Wake/ })).toBeEnabled();
    expect(within(dialog).getByText("Waking…")).toBeInTheDocument();
    expect(within(dialog).getByText("Processed 0")).toBeInTheDocument();
    expect(within(dialog).queryByText("Working…")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Sending a Codex request/)).not.toBeInTheDocument();
    await waitFor(() => expect(resolveWake).toBeDefined());
    resolveWake?.({
      id: "wake-all",
      status: "completed",
      results: [{ account_id: "account-1", label: "Legacy label", result: "failed", request_state: "not_sent", message: "raw provider error text" }],
    });
    const resultDialog = dialog;
    expect(await within(resultDialog).findByText("person@example.com")).toBeInTheDocument();
    expect(within(resultDialog).getByText("Personal")).toBeInTheDocument();
    expect(within(resultDialog).getByText("Not sent · Could not complete Wake.")).toBeInTheDocument();
    expect(within(resultDialog).getByText(/1 failed/)).toBeInTheDocument();
    expect(within(resultDialog).queryByText("raw provider error text")).not.toBeInTheDocument();
    await userEvent.click(within(resultDialog).getByRole("button", { name: "Done" }));
    expect(await screen.findByRole("button", { name: "Wake all" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Last result" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Wake" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();
    expect(await screen.findByRole("dialog", { name: "Wake" })).toBeInTheDocument();
    expect(mocks.startWakeAll).toHaveBeenCalledTimes(2);
  });

  it("distinguishes confirmed replies, rejected requests and uncertain delivery", async () => {
    const saved = [chatAccount,
      { ...chatAccount, id: "account-2", email: "other@example.com" },
      { ...chatAccount, id: "account-3", email: "third@example.com" }];
    mocks.listAccounts.mockResolvedValue(saved);
    mocks.accountQuota.mockImplementation(async (id: string) => ({ ...staleQuota, account_id: id, status: "fresh" }));
    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all",
      status: "completed",
      results: [
        { account_id: "account-1", label: "Personal", result: "reply_received", request_state: "sent" },
        { account_id: "account-2", label: "Other", result: "rate_limited", request_state: "sent" },
        { account_id: "account-3", label: "Third", result: "sent_not_confirmed", request_state: "may_have_sent" },
      ],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "3 saved accounts" });
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(await within(dialog).findByText("1 succeeded · 1 unconfirmed · 1 failed")).toBeInTheDocument();
    expect(within(dialog).getByText("Unconfirmed. The request may have been sent.")).toBeInTheDocument();
    expect(within(dialog).getByText("Succeeded")).toBeInTheDocument();
    expect(within(dialog).getByText("Limit reached. Try later.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Request sent/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: /Retry Wake/ })).not.toBeInTheDocument();
  });

  it("shows stopped accounts without implying their requests were sent", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all",
      status: "cancelled",
      results: [{ account_id: "account-1", label: "Personal", result: "cancelled", request_state: "not_sent" }],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(await within(dialog).findByText("Stopped")).toBeInTheDocument();
    expect(within(dialog).getByText("1 not run")).toBeInTheDocument();
    expect(within(dialog).getByText("Not run.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Not sent · Not run/)).not.toBeInTheDocument();
  });

  it("shows a sanitized Wake request failure and its HTTP status", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all",
      status: "completed",
      results: [{ account_id: "account-1", label: "Personal", result: "invalid_request", request_state: "sent", http_status: 400, message: "private provider details" }],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(await within(dialog).findByText("Request parameters were rejected. (HTTP 400)")).toBeInTheDocument();
    expect(within(dialog).queryByText(/private provider details/)).not.toBeInTheDocument();
  });

  it("explains the same Wake request failure in Chinese", async () => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: "zh-CN" });
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all",
      status: "completed",
      results: [{ account_id: "account-1", label: "Personal", result: "invalid_request", request_state: "sent", http_status: 400 }],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "唤醒全部" }));
    await openWakeDetails();
    expect(await screen.findByText("请求参数未被接受。 (HTTP 400)")).toBeInTheDocument();
  });

  it("shows concise Chinese Wake results for a confirmed reply and a failure", async () => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: "zh-CN" });
    mocks.listAccounts.mockResolvedValue([
      chatAccount,
      { ...chatAccount, id: "account-2", email: "other@example.com" },
    ]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all",
      status: "completed",
      results: [
        { account_id: "account-1", label: "Personal", result: "reply_received", request_state: "sent" },
        { account_id: "account-2", label: "Other", result: "needs_sign_in", request_state: "not_sent" },
      ],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "唤醒全部" }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "唤醒" });
    expect(await within(dialog).findByText("已唤醒 1 · 失败 1")).toBeInTheDocument();
    expect(within(dialog).getByText("已唤醒")).toBeInTheDocument();
    expect(within(dialog).getByText("未发送 · 请重新登录。")).toBeInTheDocument();
  });

  it("offers a manual older-model retry only after a definite model rejection", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.startWake.mockResolvedValue({ operation_id: "wake-alternate" });
    mocks.wakeOperation.mockImplementation(async (operationId: string) => ({
      id: operationId,
      status: "completed",
      alternate_model: operationId === "wake-alternate",
      results: [{
        account_id: "account-1",
        label: "Personal",
        result: "model_unavailable",
        request_state: "sent",
      }],
    }));
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(await within(dialog).findByText("GPT-6 Luna unavailable.")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Retry Wake for person@example.com with GPT-5.6 Luna" }));
    expect(mocks.startWake).toHaveBeenCalledWith("account-1", true);
    await within(dialog).findByText("GPT-5.6 Luna unavailable.");
    await waitFor(() => expect(within(dialog).queryByRole("button", { name: /Retry Wake/ })).not.toBeInTheDocument());
  });

  it("retains a running Wake operation when a status read briefly fails", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.wakeOperation
      .mockRejectedValueOnce(new Error("temporary status outage"))
      .mockResolvedValue({
        id: "wake-all",
        status: "completed",
        results: [{ account_id: "account-1", label: "Personal", result: "reply_received", request_state: "sent" }],
      });
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();

    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(await within(dialog).findByText(/cannot check the Wake result right now/i)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
    expect(await within(dialog).findByText("1 succeeded", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(mocks.startWakeAll).toHaveBeenCalledOnce();
    expect(mocks.wakeOperation).toHaveBeenCalledTimes(2);
  });

  it("reports one reply per account even when all five have available quota", async () => {
    const saved = Array.from({ length: 5 }, (_, index) => ({
      ...chatAccount,
      id: `account-${index + 1}`,
      email: `person${index + 1}@example.com`,
    }));
    mocks.listAccounts.mockResolvedValue(saved);
    mocks.accountQuota.mockImplementation(async (id: string) => ({ ...staleQuota, account_id: id, status: "fresh" }));
    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all",
      status: "completed",
      results: saved.map((account) => ({ account_id: account.id, label: account.label, result: "reply_received", request_state: "sent" })),
    });
    render(<App />);
    await screen.findByRole("heading", { name: "5 saved accounts" });
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(await within(dialog).findByText("5 succeeded")).toBeInTheDocument();
    expect(within(dialog).getAllByText("Succeeded")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Wake results" })).toBeEnabled();
  });

  it("opens the affected saved account from a Wake sign-in failure", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all", status: "completed",
      results: [{ account_id: chatAccount.id, label: chatAccount.label, result: "needs_sign_in", request_state: "sent" }],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    await userEvent.click(await within(dialog).findByRole("button", { name: "Sign in again" }));
    expect(mocks.startOAuth).toHaveBeenCalledWith(chatAccount.id);
    expect(await screen.findByRole("dialog", { name: "Sign in again · person@example.com" })).toBeInTheDocument();
  });

  it("keeps batch Wake in the background while switching, refreshing, and other dialogs remain usable", async () => {
    vi.useFakeTimers();
    try {
      const currentAccount = { ...chatAccount, id: "account-2", email: "current@example.com", active: true };
      const switchedAccount = { ...chatAccount, active: true };
      const result = { account_id: chatAccount.id, label: chatAccount.label, result: "reply_received", request_state: "sent" };
      mocks.liveAccount.mockResolvedValue({ status: "ready", credential_store: "file", account: currentAccount });
      mocks.listAccounts.mockResolvedValue([chatAccount, currentAccount]);
      mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
      mocks.wakeOperation.mockResolvedValue({ id: "wake-all", status: "running", results: [] });
      mocks.switchAccount.mockImplementation(async () => {
        mocks.listAccounts.mockResolvedValue([switchedAccount, { ...currentAccount, active: false }]);
        mocks.liveAccount.mockResolvedValue({ status: "ready", credential_store: "file", account: switchedAccount });
        return { account: switchedAccount };
      });
      await act(async () => { render(<App />); });
      const wakeControl = screen.getByRole("button", { name: "Wake all" });
      await act(async () => { fireEvent.click(wakeControl); });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(wakeControl).toHaveAccessibleName("Waking (0)");

      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Refresh person@example.com" })); });
      expect(mocks.refreshAccountQuota).toHaveBeenCalledWith(chatAccount.id, true);
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Switch to person@example.com" })); });
      expect(mocks.switchAccount).toHaveBeenCalledWith(chatAccount.id);

      wakeControl.focus();
      await act(async () => { fireEvent.click(wakeControl); });
      let dialog = screen.getByRole("dialog", { name: "Wake" });
      await act(async () => { fireEvent.keyDown(dialog, { key: "Escape" }); });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(wakeControl).toHaveFocus();
      mocks.wakeOperation.mockResolvedValue({ id: "wake-all", status: "running", results: [result] });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(wakeControl).toHaveAccessibleName("Waking (1)");

      // Reopening the operation does not submit another request, including from a card.
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Wake person@example.com" })); });
      dialog = screen.getByRole("dialog", { name: "Wake" });
      expect(within(dialog).getByText("Processed 1")).toBeInTheDocument();
      expect(mocks.startWake).not.toHaveBeenCalled();
      await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Run in background" })); });
      expect(mocks.cancelWake).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Add account" })); });
      const addDialog = screen.getByRole("dialog", { name: "Add a Codex account" });
      const focused = document.activeElement;
      mocks.wakeOperation.mockResolvedValue({ id: "wake-all", status: "completed", results: [result] });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(mocks.wakeOperation).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(350); });
      expect(screen.getByRole("dialog", { name: "Add a Codex account" })).toBe(addDialog);
      expect(document.activeElement).toBe(focused);
      expect(screen.queryByRole("dialog", { name: "Wake" })).not.toBeInTheDocument();
      expect(wakeControl).toHaveAccessibleName("Wake all");
      expect(screen.getByRole("button", { name: "Wake results" })).toBeInTheDocument();
      expect(mocks.startWakeAll).toHaveBeenCalledOnce();
      expect(mocks.wakeOperation).toHaveBeenCalledTimes(2);

      await act(async () => { fireEvent.keyDown(addDialog, { key: "Escape" }); });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Wake results" })); });
      dialog = screen.getByRole("dialog", { name: "Wake" });
      expect(within(dialog).getByText("1 succeeded")).toBeInTheDocument();
      await act(async () => { fireEvent.click(within(dialog).getByRole("button", { name: "Close Wake" })); });
      expect(wakeControl).toHaveAccessibleName("Wake all");
      expect(screen.queryByRole("button", { name: "Wake results" })).not.toBeInTheDocument();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("cancels the remaining Wake queue from reopened details without blocking the workspace", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue({ ...staleQuota, status: "fresh" });
    mocks.wakeOperation.mockResolvedValue({ id: "wake-all", status: "running", results: [] });
    render(<App />);
    await screen.findByText("Personal");

    await userEvent.click(screen.getByRole("button", { name: /^Wake all$/ }));
    await openWakeDetails();
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Stop remaining" }));
    expect(mocks.cancelWake).toHaveBeenCalledWith("wake-all");
    await userEvent.click(within(dialog).getByRole("button", { name: "Close Wake" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh person@example.com" })).toBeEnabled();
    expect(mocks.startWakeAll).toHaveBeenCalledOnce();
  });

  it("selects saved accounts, wakes only selected ChatGPT accounts, and exports through a warning", async () => {
    const apiAccount: AccountView = {
      id: "api-1",
      label: "Key",
      kind: "api_key",
      active: false,
    };
    mocks.listAccounts.mockResolvedValue([chatAccount, apiAccount]);
    mocks.accountQuota.mockResolvedValue(staleQuota);
    render(<App />);
    await screen.findByText("Personal");

    const heading = screen.getByRole("heading", { name: "2 saved accounts" });
    expect(heading.closest("section")?.querySelector(".eyebrow")).not.toBeInTheDocument();
    const selectButton = screen.getByRole("button", { name: "Select accounts" });
    expect(selectButton).toHaveClass("button-secondary", "section-select-button");
    expect(selectButton).toHaveAttribute("aria-pressed", "false");
    selectButton.focus();
    expect(selectButton).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Done" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    for (const checkbox of screen.getAllByRole("checkbox")) {
      expect(checkbox).toBeChecked();
    }
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    const accountChoice = screen.getByRole("checkbox", { name: "Select person@example.com" });
    expect(accountChoice).not.toBeChecked();
    await userEvent.click(accountChoice);
    await userEvent.click(screen.getByRole("button", { name: "Wake" }));
    await waitFor(() => expect(mocks.startWakeSelected).toHaveBeenCalledWith(["account-1"]));
    await openWakeDetails();
    expect(await screen.findByRole("dialog", { name: "Wake" })).toBeInTheDocument();
    const wakeDialog = await screen.findByRole("dialog", { name: "Wake" });
    await userEvent.click(await within(wakeDialog).findByRole("button", { name: "Done" }));

    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    const exportDialog = await screen.findByRole("dialog", { name: "Export 1 account" });
    expect(within(exportDialog).getByText(/The exported file isn't encrypted/)).toBeInTheDocument();
    await userEvent.click(within(exportDialog).getByRole("button", { name: "Export" }));
    expect(mocks.exportAccounts).not.toHaveBeenCalled();
    await pastConfirmGuard();
    await userEvent.click(within(exportDialog).getByRole("button", { name: "Confirm export" }));
    await waitFor(() => expect(mocks.exportAccounts).toHaveBeenCalledWith(["account-1"]));
    expect(await screen.findByText("Export complete: 1 selected. Keep this unencrypted file private.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Select accounts" })).toHaveAttribute("aria-pressed", "false");
  });

  it("offers a signed update once and keeps Later local to the current session", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    updaterMocks.check.mockResolvedValue({ version: "1.0.2" });
    render(<App />);

    expect(await screen.findByText("GSwitch 1.0.2 is available")).toBeInTheDocument();
    expect(screen.queryByText(/signed update never touches/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(screen.queryByText("GSwitch 1.0.2 is available")).not.toBeInTheDocument();
  });

  it("shows the release notes for the UI language as plain text", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const english = "- First change\n- <b>Not markup</b>";
    updaterMocks.check.mockResolvedValue({
      version: "1.0.2",
      body: english,
      rawJson: { localized_notes: { en: english, "zh-CN": "- 第一项改动" } },
    });
    const first = render(<App />);

    const notes = await screen.findByRole("list", { name: "What's new" });
    expect(within(notes).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["First change", "<b>Not markup</b>"]);
    expect(notes.querySelector("b")).toBeNull();
    first.unmount();

    window.localStorage.setItem("gswitch.language", "zh-CN");
    const second = render(<App />);
    expect(within(await screen.findByRole("list", { name: "更新内容" })).getByRole("listitem")).toHaveTextContent("第一项改动");
    second.unmount();

    updaterMocks.check.mockResolvedValue({ version: "1.0.2", body: "- First change", rawJson: {} });
    render(<App />);
    expect(within(await screen.findByRole("list", { name: "更新内容" })).getByRole("listitem")).toHaveTextContent("First change");
  });

  it("omits the notes list when a release has no notes", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    updaterMocks.check.mockResolvedValue({ version: "1.0.2", body: "", rawJson: {} });
    render(<App />);

    expect(await screen.findByText("GSwitch 1.0.2 is available")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "What's new" })).not.toBeInTheDocument();
  });

  it("caps release notes at twelve lines of 300 characters", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const lines = Array.from({ length: 13 }, (_, index) => `- Change ${index + 1}`);
    lines[0] = `- ${"x".repeat(301)}`;
    updaterMocks.check.mockResolvedValue({ version: "1.0.2", body: lines.join("\n"), rawJson: {} });
    render(<App />);

    const items = within(await screen.findByRole("list", { name: "What's new" })).getAllByRole("listitem");
    expect(items).toHaveLength(12);
    expect(items[0].textContent).toHaveLength(300);
    expect(items[11]).toHaveTextContent("Change 12");
  });

  it("keeps installing the offered release when a check finds a newer one meanwhile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
      const started = Date.now();
      const downloadAndInstall = vi.fn(() => new Promise<void>(() => undefined));
      updaterMocks.check.mockResolvedValue({ version: "1.0.2", downloadAndInstall });
      await act(async () => { render(<App />); });
      const install = await screen.findByRole("button", { name: "Update GSwitch" });

      let deliver: (value: string) => void = () => undefined;
      mocks.updateDelivery.mockReturnValueOnce(new Promise((resolve) => { deliver = resolve; }));
      updaterMocks.check.mockResolvedValue({ version: "1.0.3", downloadAndInstall: vi.fn() });
      vi.setSystemTime(started + 61 * 60_000);
      await act(async () => { fireEvent.focus(window); });
      await waitFor(() => expect(mocks.updateDelivery).toHaveBeenCalledTimes(2));

      await act(async () => { fireEvent.click(install); });
      await act(async () => { deliver("installer_exits"); });
      expect(downloadAndInstall).toHaveBeenCalledOnce();
      expect(screen.getByText("Downloading GSwitch 1.0.2")).toBeInTheDocument();
      expect(screen.queryByText("GSwitch 1.0.3 is available")).not.toBeInTheDocument();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("keeps a failed install's retry when a later check finds the same release", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
      const started = Date.now();
      const downloadAndInstall = vi.fn().mockRejectedValue(new Error("offline"));
      updaterMocks.check.mockResolvedValue({ version: "1.0.2", downloadAndInstall });
      await act(async () => { render(<App />); });
      await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Update GSwitch" })); });
      expect(await screen.findByText("GSwitch update did not finish")).toBeInTheDocument();

      vi.setSystemTime(started + 61 * 60_000);
      await act(async () => { fireEvent.focus(window); });
      await waitFor(() => expect(mocks.updateDelivery).toHaveBeenCalledTimes(2));
      await act(async () => { await Promise.resolve(); });
      expect(screen.getByText("GSwitch update did not finish")).toBeInTheDocument();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("finds a new release when GSwitch returns to the foreground an hour later", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
      const started = Date.now();
      await act(async () => { render(<App />); });
      await waitFor(() => expect(updaterMocks.check).toHaveBeenCalledTimes(1));

      updaterMocks.check.mockResolvedValue({ version: "1.0.2" });
      vi.setSystemTime(started + 30 * 60_000);
      await act(async () => { fireEvent.focus(window); });
      expect(updaterMocks.check).toHaveBeenCalledTimes(1);

      vi.setSystemTime(started + 61 * 60_000);
      await act(async () => { fireEvent.focus(window); });
      expect(await screen.findByText("GSwitch 1.0.2 is available")).toBeInTheDocument();
      expect(updaterMocks.check).toHaveBeenCalledTimes(2);

      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Later" })); });
      vi.setSystemTime(started + 125 * 60_000);
      await act(async () => { fireEvent.focus(window); });
      await waitFor(() => expect(updaterMocks.check).toHaveBeenCalledTimes(3));
      expect(screen.queryByText("GSwitch 1.0.2 is available")).not.toBeInTheDocument();
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("retries a failed update check after five minutes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
      updaterMocks.check.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ version: "1.0.2" });
      await act(async () => { render(<App />); });
      await waitFor(() => expect(updaterMocks.check).toHaveBeenCalledTimes(1));
      expect(updaterMocks.check).toHaveBeenCalledWith({ timeout: 30_000 });
      expect(screen.queryByText("GSwitch 1.0.2 is available")).not.toBeInTheDocument();

      await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
      expect(await screen.findByText("GSwitch 1.0.2 is available")).toBeInTheDocument();
      expect(updaterMocks.check).toHaveBeenCalledTimes(2);
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("uses the release page fallback for a Debian package without touching accounts", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    updaterMocks.check.mockResolvedValue({ version: "1.0.2" });
    mocks.updateDelivery.mockResolvedValue("release_download");
    render(<App />);

    expect(await screen.findByText("This Linux package updates from the GSwitch release page.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open release" }));
    await waitFor(() => expect(mocks.openLatestRelease).toHaveBeenCalledOnce());
    expect(mocks.switchAccount).not.toHaveBeenCalled();
  });

  it("restarts only after a macOS or AppImage update finishes", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const downloadAndInstall = vi.fn().mockResolvedValue(undefined);
    updaterMocks.check.mockResolvedValue({ version: "1.0.2", downloadAndInstall });
    mocks.updateDelivery.mockResolvedValue("relaunch_required");
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "Update GSwitch" }));
    await waitFor(() => expect(downloadAndInstall).toHaveBeenCalledOnce());
    expect(await screen.findByText("Restart GSwitch to finish updating")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Restart now" }));
    expect(updaterMocks.relaunch).toHaveBeenCalledOnce();
  });

  it.each([
    ["credential_unreadable", /current sign-in file could not be read/],
    ["identity_unverified", /could not be matched to a supported account identity/],
    ["state_unavailable", /could not finish checking local account state/],
  ] as const)(
    "surfaces a %s live-account notice and refreshes state on demand",
    async (status, expectedBody) => {
      mocks.listAccounts.mockResolvedValue([{ ...chatAccount, active: true }]);
      mocks.liveAccount
        .mockResolvedValueOnce({ status, credential_store: "file" })
        .mockResolvedValue({ status: "ready", credential_store: "file", account: { ...chatAccount, active: true } });
      mocks.accountQuota.mockResolvedValue(currentQuota(75));
      mocks.refreshAccountQuota.mockImplementation(async () => currentQuota(80, Date.now()));
      render(<App />);

      expect(await screen.findByText("Current Codex account could not be confirmed")).toBeInTheDocument();
      expect(screen.getByText(expectedBody)).toBeInTheDocument();
      // A stale stored active flag must not mark the card active while live state is unavailable.
      expect(screen.getByRole("button", { name: "Switch to person@example.com" })).toBeEnabled();

      const safety = screen.getByText("Current Codex account could not be confirmed").closest(".safety-notice") as HTMLElement;
      await userEvent.click(within(safety).getByRole("button", { name: "Refresh" }));

      await waitFor(() =>
        expect(screen.queryByText("Current Codex account could not be confirmed")).not.toBeInTheDocument(),
      );
      expect(screen.getByRole("button", { name: "Current account: person@example.com" })).toBeDisabled();
      expect(await screen.findByText("Refreshed account state and quota (1).")).toBeInTheDocument();
    },
  );

  it("recovers pending saved credentials through the safety banner and keeps modal errors visible inside the dialog", async () => {
    let pendingCount = 2;
    mocks.appSnapshot.mockImplementation(async () => ({
      storage: { status: "ready" },
      accounts: [chatAccount],
      pending_credentials: pendingCount,
      runtime: await mocks.runtimeInfo(),
      live: await mocks.liveAccount(),
    }));
    mocks.accountQuota.mockResolvedValue(currentQuota(50));
    mocks.recoverPendingCredentials
      .mockRejectedValueOnce(new Error("Account store lock is unavailable"))
      .mockImplementation(async () => {
        pendingCount = 0;
        return 2;
      });
    render(<App />);

    expect(await screen.findByText("Unfinished sign-in save")).toBeInTheDocument();
    expect(screen.getByText(/kept a recovery copy of validated sign-in credentials \(2\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Finish saving" }));

    const dialog = await screen.findByRole("dialog", { name: "Unfinished sign-in save" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Finish saving" }));

    const modalAlert = await within(dialog).findByRole("alert");
    expect(modalAlert).toHaveTextContent("GSwitch could not complete this action.");
    expect(document.querySelector(".toast")).toBeNull();

    await userEvent.click(within(dialog).getByRole("button", { name: "Finish saving" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Unfinished sign-in save" })).not.toBeInTheDocument());
    expect(screen.queryByText("Unfinished sign-in save")).not.toBeInTheDocument();
    expect(await screen.findByText("Saved recovered credentials (2).")).toBeInTheDocument();
  });

  it("syncs appSnapshot on window focus when idle and reloads snapshot immediately after a failed switch", async () => {
    const secondAccount = { ...chatAccount, id: "account-2", email: "second@example.com", active: false };
    mocks.listAccounts
      .mockResolvedValueOnce([chatAccount])
      .mockResolvedValue([chatAccount, secondAccount]);
    mocks.accountQuota.mockImplementation(async (id: string) => ({ ...currentQuota(60), account_id: id }));
    render(<App />);

    await screen.findByRole("heading", { name: "person@example.com" });
    expect(screen.queryByRole("heading", { name: "second@example.com" })).not.toBeInTheDocument();

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findByRole("heading", { name: "second@example.com" })).toBeInTheDocument();

    mocks.liveAccount.mockResolvedValue({ status: "unknown_account", credential_store: "file" });
    mocks.switchAccount.mockRejectedValueOnce({ code: "credentials_changed" });
    await userEvent.click(screen.getByRole("button", { name: "Switch to second@example.com" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Codex credentials changed during the switch/);
    expect(await screen.findByText("This Codex account is not saved")).toBeInTheDocument();
  });

  it("keeps Wake all ready for a second run after completion, separates Wake reply from quota status, and surfaces per-card problem details", async () => {
    const secondAccount = { ...chatAccount, id: "account-2", email: "second@example.com" };
    const initialFetchedAt = Date.now() - 10_000;
    mocks.listAccounts.mockResolvedValue([chatAccount, secondAccount]);
    mocks.accountQuota.mockImplementation(async (id: string) => ({ ...currentQuota(50, initialFetchedAt), account_id: id }));
    mocks.refreshAccountQuota.mockImplementation(async (id: string) => {
      if (id === "account-1") {
        return { ...currentQuota(90, Date.now() + 1_000), account_id: id };
      }
      throw { code: "network" };
    });

    let resolveSnapshotSync: (() => void) | undefined;
    let syncBarrierActive = false;
    mocks.appSnapshot.mockImplementation(async () => {
      if (syncBarrierActive) {
        await new Promise<void>((resolve) => { resolveSnapshotSync = resolve; });
      }
      return {
        storage: { status: "ready" },
        accounts: await mocks.listAccounts(),
        runtime: await mocks.runtimeInfo(),
        live: await mocks.liveAccount(),
      };
    });

    let resolvePoll: ((value: unknown) => void) | undefined;
    mocks.wakeOperation.mockImplementationOnce(
      () => new Promise((resolve) => { resolvePoll = resolve; }),
    );

    render(<App />);
    await screen.findByRole("heading", { name: "2 saved accounts" });

    const toolbarWake = screen.getByRole("button", { name: "Wake all" });
    await userEvent.click(toolbarWake);
    expect(toolbarWake).toHaveAccessibleName("Waking (0)");

    syncBarrierActive = true;
    await waitFor(() => expect(resolvePoll).toBeDefined());
    resolvePoll?.({
      id: "wake-all",
      status: "completed",
      results: [
        { account_id: "account-1", label: "Personal", result: "reply_received", request_state: "sent" },
        { account_id: "account-2", label: "Second", result: "rate_limited", request_state: "sent", http_status: 429 },
      ],
    });

    // Completion waits for appSnapshot sync before restoring Wake all or firing completion notice.
    await waitFor(() => expect(resolveSnapshotSync).toBeDefined());
    expect(toolbarWake).toHaveAccessibleName("Waking (0)");
    syncBarrierActive = false;
    resolveSnapshotSync?.();

    await waitFor(() => expect(toolbarWake).toHaveAccessibleName("Wake all"));
    expect(await screen.findByRole("button", { name: "Wake results" })).toBeInTheDocument();

    const problemCard = screen.getByRole("heading", { name: "second@example.com" }).closest("article") as HTMLElement;
    await waitFor(() =>
      expect(problemCard).toHaveTextContent("Limit reached. Try later. (HTTP 429) · Quota update failed"),
    );
    const cleanCard = screen.getByRole("heading", { name: "person@example.com" }).closest("article") as HTMLElement;
    expect(cleanCard.querySelector(".card-wake-feedback")).toBeNull();

    const feedbackStrip = problemCard.querySelector(".card-wake-feedback") as HTMLElement;
    await userEvent.click(within(feedbackStrip).getByRole("button", { name: "Details" }));

    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(within(dialog).getByText("Succeeded")).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByText("Quota updated")).toBeInTheDocument());
    expect(within(dialog).getByText("Quota update failed")).toBeInTheDocument();

    // Closing when an account had an issue keeps the card strip and Wake results available,
    // while clicking toolbar Wake all starts a fresh Wake instead of reopening old results.
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog", { name: "Wake" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Wake results" })).toBeInTheDocument();
    expect(problemCard.querySelector(".card-wake-feedback")).not.toBeNull();

    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all-2",
      status: "running",
      current_account_id: "account-2",
      results: [],
    });
    mocks.startWakeAll.mockResolvedValueOnce({ operation_id: "wake-all-2" });
    await userEvent.click(toolbarWake);
    expect(mocks.startWakeAll).toHaveBeenCalledTimes(2);
    const secondWakeButton = within(problemCard).getByRole("button", { name: "Wake second@example.com" });
    await waitFor(() => expect(secondWakeButton.querySelector(".spin")).not.toBeNull());
    // While actively waking, card Refresh, Switch, and Wake (reopen progress) stay enabled.
    expect(secondWakeButton).toBeEnabled();
    expect(within(problemCard).getByRole("button", { name: "Refresh second@example.com" })).toBeEnabled();
    expect(within(problemCard).getByRole("button", { name: "Switch to second@example.com" })).toBeEnabled();
    await userEvent.click(secondWakeButton);
    expect(await screen.findByRole("dialog", { name: "Wake" })).toBeInTheDocument();
    expect(mocks.startWake).not.toHaveBeenCalled();
  });

  it("offers two-click discard only for permanently obsolete pending credentials", async () => {
    let pendingCount = 1;
    let discardable = true;
    mocks.appSnapshot.mockImplementation(async () => ({
      storage: { status: "ready" },
      accounts: [chatAccount],
      pending_credentials: pendingCount,
      pending_credentials_discardable: discardable,
      runtime: await mocks.runtimeInfo(),
      live: await mocks.liveAccount(),
    }));
    mocks.accountQuota.mockResolvedValue(currentQuota(50));
    mocks.discardPendingCredentials.mockImplementation(async () => {
      pendingCount = 0;
      discardable = false;
      return 1;
    });
    render(<App />);

    await userEvent.click(await screen.findByRole("button", { name: "Finish saving" }));
    const dialog = await screen.findByRole("dialog", { name: "Unfinished sign-in save" });
    const discard = within(dialog).getByRole("button", { name: "Discard this record" });
    await userEvent.click(discard);
    expect(mocks.discardPendingCredentials).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/can no longer be applied/i)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Confirm discard" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Unfinished sign-in save" })).not.toBeInTheDocument());
    expect(mocks.discardPendingCredentials).toHaveBeenCalledOnce();
    expect(await screen.findByText("Discarded obsolete recovery records (1).")).toBeInTheDocument();
  });

  it("runs a fresh post-Wake quota read after an in-flight pre-Wake refresh, avoids pre-Wake error flashes, and skips needs_sign_in or cancelled rows", async () => {
    const secondAccount = { ...chatAccount, id: "account-2", email: "second@example.com" };
    const thirdAccount = { ...chatAccount, id: "account-3", email: "third@example.com" };
    mocks.listAccounts.mockResolvedValue([chatAccount, secondAccount, thirdAccount]);
    mocks.accountQuota.mockImplementation(async (id: string) => ({ ...currentQuota(50, Date.now() - 10_000), account_id: id }));

    let resolveInflightPreWake: ((quota: QuotaView) => void) | undefined;
    let resolvePostWakeRefresh: ((quota: QuotaView) => void) | undefined;
    let account1Calls = 0;
    mocks.refreshAccountQuota.mockImplementation(async (id: string) => {
      if (id === "account-1") {
        account1Calls += 1;
        if (account1Calls === 1) {
          throw { code: "network" };
        }
        if (account1Calls === 2) {
          return await new Promise<QuotaView>((resolve) => { resolveInflightPreWake = resolve; });
        }
        return await new Promise<QuotaView>((resolve) => { resolvePostWakeRefresh = resolve; });
      }
      return { ...currentQuota(80, Date.now()), account_id: id };
    });

    mocks.wakeOperation.mockResolvedValue({
      id: "wake-all",
      status: "completed",
      results: [
        { account_id: "account-1", label: "Personal", result: "reply_received", request_state: "sent" },
        { account_id: "account-2", label: "Second", result: "needs_sign_in", request_state: "sent", http_status: 401 },
        { account_id: "account-3", label: "Third", result: "cancelled", request_state: "not_sent" },
      ],
    });

    render(<App />);
    await screen.findByRole("heading", { name: "3 saved accounts" });

    // 1) Populate pre-Wake quotaFailures["account-1"] with a failed manual refresh.
    const firstCard = screen.getByRole("heading", { name: "person@example.com" }).closest("article") as HTMLElement;
    await userEvent.click(within(firstCard).getByRole("button", { name: "Refresh person@example.com" }));
    await waitFor(() => expect(account1Calls).toBe(1));
    await waitFor(() => expect(within(firstCard).getByRole("button", { name: "Refresh person@example.com" })).toBeEnabled());

    // 2) Start an in-flight pre-Wake refresh and keep it pending while Wake runs and completes.
    await userEvent.click(within(firstCard).getByRole("button", { name: "Refresh person@example.com" }));
    await waitFor(() => expect(resolveInflightPreWake).toBeDefined());

    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await screen.findByRole("button", { name: "Wake results" });

    // Pre-Wake quotaFailures["account-1"] must not flash an error strip while the post-Wake refresh is pending.
    expect(firstCard.querySelector(".card-wake-feedback")).toBeNull();

    // needs_sign_in and cancelled accounts must not receive redundant post-Wake quota refreshes.
    expect(mocks.refreshAccountQuota).not.toHaveBeenCalledWith("account-2", expect.anything());
    expect(mocks.refreshAccountQuota).not.toHaveBeenCalledWith("account-3", expect.anything());

    await userEvent.click(screen.getByRole("button", { name: "Wake results" }));
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(within(dialog).getByText("Quota update pending")).toBeInTheDocument();
    expect(within(dialog).queryByText("Quota update failed")).not.toBeInTheDocument();

    // 3) Finishing the pre-Wake refresh must trigger a fresh post-Wake read (call #3) rather than reusing call #2.
    resolveInflightPreWake?.({ ...currentQuota(55, Date.now() - 5_000), account_id: "account-1" });
    await waitFor(() => expect(resolvePostWakeRefresh).toBeDefined());
    expect(account1Calls).toBe(3);
    expect(within(dialog).getByText("Quota update pending")).toBeInTheDocument();

    resolvePostWakeRefresh?.({ ...currentQuota(95, Date.now()), account_id: "account-1" });
    await waitFor(() => expect(within(dialog).getByText("Quota updated")).toBeInTheDocument());
  });

  it("keeps background Wake errors out of unrelated dialogs and clears Add-account validation errors when navigating back", async () => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(currentQuota(60));
    let failSnapshot = false;
    mocks.appSnapshot.mockImplementation(async () => {
      if (failSnapshot) throw new Error("snapshot unavailable");
      return {
        storage: { status: "ready" },
        accounts: [chatAccount],
        runtime: await mocks.runtimeInfo(),
        live: await mocks.liveAccount(),
      };
    });
    let resolvePoll: ((value: unknown) => void) | undefined;
    mocks.wakeOperation.mockImplementationOnce(
      () => new Promise((resolve) => { resolvePoll = resolve; }),
    );

    render(<App />);
    await screen.findByRole("heading", { name: "person@example.com" });

    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await userEvent.click(screen.getByRole("button", { name: "Add account" }));
    const addDialog = await screen.findByRole("dialog", { name: "Add a Codex account" });

    // Trigger an Add-account form error, verify it shows inside Add dialog and clears on Back.
    await userEvent.click(within(addDialog).getByText("Other methods"));
    await userEvent.click(within(addDialog).getByRole("button", { name: /Paste auth JSON/i }));
    fireEvent.submit(within(addDialog).getByLabelText("auth.json").closest("form") as HTMLFormElement);
    expect(await within(addDialog).findByRole("alert")).toHaveTextContent("Paste a complete auth JSON document before adding it.");

    await userEvent.click(within(addDialog).getByRole("button", { name: /All methods/i }));
    expect(within(addDialog).queryByRole("alert")).not.toBeInTheDocument();

    // Now let background Wake finish with a snapshot-sync error while Add dialog is still open.
    failSnapshot = true;
    await waitFor(() => expect(resolvePoll).toBeDefined());
    resolvePoll?.({
      id: "wake-all",
      status: "completed",
      results: [{ account_id: "account-1", label: "Personal", result: "reply_received", request_state: "sent" }],
    });

    // The unrelated Add dialog must NOT display Wake's background error.
    await waitFor(() => expect(screen.getByRole("button", { name: "Wake results" })).toBeInTheDocument());
    expect(within(addDialog).queryByRole("alert")).not.toBeInTheDocument();

    // Closing the Add dialog leaves Wake's background error toast visible.
    await userEvent.click(within(addDialog).getByRole("button", { name: "Close Add a Codex account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Wake finished, but GSwitch could not refresh local account state/i);
  });

  it.each(["card", "toolbar"] as const)("clears a failed Wake quota follow-up after a successful %s refresh", async (action) => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(currentQuota(50));
    mocks.refreshAccountQuota.mockRejectedValueOnce({ code: "network" }).mockResolvedValue(currentQuota(75, Date.now() + 1000));
    mocks.wakeOperation.mockResolvedValue({ id: "wake-all", status: "completed", results: [
      { account_id: chatAccount.id, label: chatAccount.label, result: "reply_received", request_state: "sent" },
    ] });
    render(<App />);
    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest("article")!;
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await waitFor(() => expect(card.querySelector(".card-wake-feedback")).toHaveTextContent("Quota update failed"));
    await userEvent.click(action === "card"
      ? within(card).getByRole("button", { name: "Refresh person@example.com" })
      : screen.getByRole("button", { name: "Refresh" }));
    await within(card).findByText("75%");
    expect(mocks.refreshAccountQuota).toHaveBeenCalledTimes(2);
    expect(card.querySelector(".card-wake-feedback")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Wake results" }));
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(within(dialog).getByText("Quota updated")).toBeInTheDocument();
    expect(within(dialog).queryByText("Quota update failed")).not.toBeInTheDocument();
    expect(mocks.startWakeAll).toHaveBeenCalledOnce();
  });

  it.each(["Done", "Close Wake"])("keeps pending Wake results after %s and surfaces a later quota failure", async (closeLabel) => {
    mocks.listAccounts.mockResolvedValue([chatAccount]);
    mocks.accountQuota.mockResolvedValue(currentQuota(50));
    let rejectQuota!: (error: unknown) => void;
    mocks.refreshAccountQuota.mockImplementation(() => new Promise((_resolve, reject) => { rejectQuota = reject; }));
    mocks.wakeOperation.mockResolvedValue({ id: "wake-all", status: "completed", results: [
      { account_id: chatAccount.id, label: chatAccount.label, result: "reply_received", request_state: "sent" },
    ] });
    render(<App />);
    const card = (await screen.findByRole("heading", { name: "person@example.com" })).closest("article")!;
    await userEvent.click(screen.getByRole("button", { name: "Wake all" }));
    await userEvent.click(await screen.findByRole("button", { name: "Wake results" }));
    const dialog = await screen.findByRole("dialog", { name: "Wake" });
    expect(within(dialog).getByText("Quota update pending")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: closeLabel }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Wake results" })).toBeInTheDocument();
    await act(async () => { rejectQuota({ code: "network" }); });
    expect(card.querySelector(".card-wake-feedback")).toHaveTextContent("Quota update failed");
    await userEvent.click(screen.getByRole("button", { name: "Wake results" }));
    const reopened = await screen.findByRole("dialog", { name: "Wake" });
    expect(within(reopened).getByText("Quota update failed", { exact: true })).toBeInTheDocument();
    expect(mocks.startWakeAll).toHaveBeenCalledOnce();
  });

  it.each(["en-US", "zh-CN"])("keeps a failed state check visible after credentials were saved (%s)", async (language) => {
    Object.defineProperty(window.navigator, "language", { configurable: true, value: language });
    const chinese = language === "zh-CN";
    let pending = 1;
    let failSnapshot = false;
    mocks.accountQuota.mockResolvedValue(currentQuota(50));
    mocks.appSnapshot.mockImplementation(async () => {
      if (failSnapshot) throw new Error("local state unavailable");
      return { storage: { status: "ready" }, accounts: [chatAccount], pending_credentials: pending,
        live: { status: "not_signed_in", credential_store: "file" } };
    });
    mocks.recoverPendingCredentials.mockImplementation(async () => { pending = 0; failSnapshot = true; return 1; });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: chinese ? "完成保存" : "Finish saving" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: chinese ? "完成保存" : "Finish saving" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(chinese
      ? "已保存 1 份登录凭据，但未能刷新账户状态。请点击“刷新”重新检查，无需再次保存。"
      : "Saved credentials (1), but GSwitch could not refresh account state. Choose Refresh to check; you don't need to save again.");
    expect(screen.queryByText(chinese ? "已恢复并保存 1 份登录凭据。" : "Saved recovered credentials (1).")).not.toBeInTheDocument();
    failSnapshot = false;
    await userEvent.click(screen.getByRole("button", { name: chinese ? "刷新" : "Refresh" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: chinese ? "有未完成保存的登录凭据" : "Unfinished sign-in save" })).not.toBeInTheDocument());
    expect(mocks.recoverPendingCredentials).toHaveBeenCalledOnce();
  });

});
