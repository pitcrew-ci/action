// SPDX-License-Identifier: Apache-2.0

import { PIT_VERSION } from "./version.js";

export type UndercutProfile = "" | "fast" | "durable";
export type NosyncMode = "skip" | "count" | "off";
export type StableMtimeMode = "" | "fixed" | "blob";
export type SeccompMode = "off" | "file";
export type NpmEnvMode = "off" | "quiet";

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
  resultsName: string;
  stableMtime: StableMtimeMode;
  prepull: string[];
  start: string;
  seccomp: SeccompMode;
  npmEnv: NpmEnvMode;
}

// pit checks the tag and the digest. The action checks the database only.
const START_PATTERN = /^postgres([:@][^\s]+)?$/;
const VALID_UNDERCUT = new Set<string>(["", "fast", "durable"]);
const VERSION_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;
const RESULTS_NAME_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * Check a pit version. One leading "v" is removed. Return the clean version.
 * Throw an error when the text is not a strict semantic version.
 */
export function validateVersion(raw: string): string {
  const version = raw.trim().replace(/^v/, "");
  if (!VERSION_PATTERN.test(version)) {
    throw new Error(
      `Invalid version: "${raw}". Use a version such as 0.1.0 or 0.2.0-rc.1.`
    );
  }
  return version;
}

const VALID_STABLE_MTIME = new Set<string>(["", "fixed", "blob"]);
const VALID_NOSYNC = new Set<string>(["skip", "count", "off"]);
const VALID_SECCOMP = new Set<string>(["off", "file"]);
const VALID_NPM_ENV = new Set<string>(["off", "quiet"]);

/**
 * Return true when the version is the same as or later than the minimum.
 * The pre-release part is ignored, so 0.4.1-rc.1 counts as 0.4.1.
 */
export function versionAtLeast(version: string, minimum: [number, number, number]): boolean {
  const parts = version.split("-")[0].split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (parts[i] !== minimum[i]) {
      return parts[i] > minimum[i];
    }
  }
  return true;
}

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
  const versionRaw = get("version").trim();
  const version = versionRaw === "" ? PIT_VERSION : validateVersion(versionRaw);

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

  const stableMtimeRaw = get("stable-mtime").trim();
  if (!VALID_STABLE_MTIME.has(stableMtimeRaw)) {
    throw new Error(
      `Invalid stable-mtime mode: "${stableMtimeRaw}". Use "fixed", "blob", or an empty string.`
    );
  }

  const prepull = get("prepull")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (stableMtimeRaw !== "" || prepull.length > 0) {
    const [major, minor] = version.split(".").map(Number);
    if (major === 0 && minor < 4) {
      throw new Error(
        `The inputs stable-mtime and prepull need pit 0.4.0 or later. The version is ${version}.`
      );
    }
  }

  const start = get("start").trim();
  if (start !== "") {
    if (!START_PATTERN.test(start)) {
      throw new Error(
        `Invalid start: "${start}". Use one PostgreSQL image, for example "postgres:19". For other databases see https://pitcrew-ci.dev/recipes/service-containers-in-step/`
      );
    }
    if (!versionAtLeast(version, [0, 4, 6])) {
      throw new Error(
        `The input start needs pit 0.4.6 or later. The version is ${version}.`
      );
    }
  }

  const seccompRaw = get("seccomp").trim() || "off";
  if (!VALID_SECCOMP.has(seccompRaw)) {
    throw new Error(
      `Invalid seccomp mode: "${seccompRaw}". Use "off" or "file".`
    );
  }
  if (seccompRaw === "file") {
    if (!versionAtLeast(version, [0, 4, 1])) {
      throw new Error(
        `The input seccomp needs pit 0.4.1 or later. The version is ${version}.`
      );
    }
    if (undercutRaw === "") {
      throw new Error(
        `The input seccomp "file" needs an undercut profile. Set undercut to "fast" or "durable".`
      );
    }
    if (nosyncRaw !== "skip") {
      throw new Error(
        `The input seccomp "file" needs nosync "skip". The nosync mode is "${nosyncRaw}".`
      );
    }
  }

  const npmEnvRaw = get("npm-env").trim() || "off";
  if (!VALID_NPM_ENV.has(npmEnvRaw)) {
    throw new Error(
      `Invalid npm-env mode: "${npmEnvRaw}". Use "off" or "quiet".`
    );
  }
  if (npmEnvRaw === "quiet") {
    if (!versionAtLeast(version, [0, 4, 2])) {
      throw new Error(
        `The input npm-env needs pit 0.4.2 or later. The version is ${version}.`
      );
    }
    // Without a profile, the action does not run pit undercut. pit would
    // apply the fast profile when it gets no profile, so the action needs
    // an explicit profile.
    if (undercutRaw === "") {
      throw new Error(
        `The input npm-env "quiet" needs an undercut profile. Set undercut to "fast" or "durable".`
      );
    }
  }

  const resultsName = get("results-name").trim();
  if (resultsName !== "" && !RESULTS_NAME_PATTERN.test(resultsName)) {
    throw new Error(
      `Invalid results-name: "${resultsName}". Use letters, digits, dot, underscore or dash (100 characters at most).`
    );
  }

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
    resultsName,
    stableMtime: stableMtimeRaw as StableMtimeMode,
    prepull,
    start,
    seccomp: seccompRaw as SeccompMode,
    npmEnv: npmEnvRaw as NpmEnvMode,
  };
}
