// SPDX-License-Identifier: Apache-2.0

import { PIT_VERSION } from "./version.js";

export type UndercutProfile = "" | "fast" | "durable";
export type NosyncMode = "skip" | "count" | "off";

export interface Inputs {
  version: string;
  undercut: UndercutProfile;
  nosync: NosyncMode;
  tmpfs: string[];
  hygiene: boolean;
  telemetry: boolean;
  summary: boolean;
  uploadResults: boolean;
  allowFork: boolean;
  strict: boolean;
}

const VALID_UNDERCUT = new Set<string>(["", "fast", "durable"]);
const VALID_NOSYNC = new Set<string>(["skip", "count", "off"]);

/**
 * Parse a boolean input string with a fallback default.
 */
function parseBoolean(name: string, raw: string, fallback: boolean): boolean {
  const value = raw.trim().toLowerCase();
  if (value === "") {
    return fallback;
  }
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  throw new Error(
    `Invalid boolean value for ${name}: "${raw}". Use "true" or "false".`
  );
}

/**
 * Parse and validate all action inputs from a getter function.
 */
export function readInputs(get: (name: string) => string): Inputs {
  const version = get("version").trim() || PIT_VERSION;

  const undercutRaw = get("undercut").trim();
  if (!VALID_UNDERCUT.has(undercutRaw)) {
    throw new Error(
      `Invalid undercut profile: "${undercutRaw}". Use "fast", "durable", or an empty string.`
    );
  }

  const nosyncRaw = get("nosync").trim() || "skip";
  if (!VALID_NOSYNC.has(nosyncRaw)) {
    throw new Error(
      `Invalid nosync mode: "${nosyncRaw}". Use "skip", "count", or "off".`
    );
  }

  const tmpfs = get("tmpfs")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return {
    version,
    undercut: undercutRaw as UndercutProfile,
    nosync: nosyncRaw as NosyncMode,
    tmpfs,
    hygiene: parseBoolean("hygiene", get("hygiene"), false),
    telemetry: parseBoolean("telemetry", get("telemetry"), false),
    summary: parseBoolean("summary", get("summary"), true),
    uploadResults: parseBoolean("upload-results", get("upload-results"), false),
    allowFork: parseBoolean("allow-fork", get("allow-fork"), false),
    strict: parseBoolean("strict", get("strict"), false),
  };
}
