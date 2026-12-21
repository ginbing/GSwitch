import { relaunch } from "@tauri-apps/plugin-process";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";

// The native updater downloads and verifies signed releases outside the account API.
export type AvailableUpdate = Update;
export type UpdateProgressEvent = DownloadEvent;

export const updater = {
  check,
  relaunch,
};
