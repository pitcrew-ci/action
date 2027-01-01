// SPDX-License-Identifier: Apache-2.0

import * as fs from "node:fs";
import * as core from "@actions/core";
import * as exec from "@actions/exec";
import type { Inputs } from "./inputs.js";

/**
 * Build the ordered list of pit subcommand argument arrays from action inputs.
 */
export function commands(inputs: Inputs): string[][] {
  const list: string[][] = [];

  // The database starts first, so its image pull and its start run during
  // the other commands and the next steps.
  if (inputs.start !== "") {
    list.push(["garage", "start", inputs.start]);
  }

  // The pull starts early too, so it runs during the other commands.
  if (inputs.prepull.length > 0) {
    list.push(["garage", "prepull", "--", ...inputs.prepull]);
  }

  if (inputs.undercut !== "") {
    const args: string[] = [
      "undercut",
      "--profile",
      inputs.undercut,
      "--nosync",
      inputs.nosync,
    ];
    for (const entry of inputs.tmpfs) {
      args.push("--tmpfs", entry);
    }
    if (inputs.hygiene) {
      args.push("--hygiene");
    }
    if (inputs.allowFork) {
      args.push("--allow-fork");
    }
    if (inputs.seccomp === "file") {
      args.push("--seccomp", "file");
    }
    if (inputs.npmEnv === "quiet") {
      args.push("--npm-env", "quiet");
    }
    if (inputs.strict) {
      args.push("--strict");
    }
    list.push(args);
  }

  if (inputs.stableMtime !== "") {
    const args = ["undercut", "stable-mtime", "--time", inputs.stableMtime];
    if (inputs.strict) {
      args.push("--strict");
    }
    list.push(args);
  }

  if (inputs.telemetry) {
    list.push(inputs.strict ? ["telemetry", "--strict"] : ["telemetry"]);
  }

  return list;
}

/**
 * Build an environment record with PIT_DIR set for pit child processes.
 */
export function pitEnv(pitDir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  env.PIT_DIR = pitDir;
  return env;
}

/**
 * Execute each pit command in sequence and apply the strict error policy.
 */
export async function runCommands(
  pitPath: string,
  commandList: string[][],
  pitDir: string,
  strict: boolean
): Promise<void> {
  const env = pitEnv(pitDir);

  for (const args of commandList) {
    try {
      await exec.exec(pitPath, args, { env });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (strict) {
        core.setFailed(message);
        return;
      }
      core.warning(message);
    }
  }
}

/**
 * Return the last value of a variable in a GITHUB_ENV file, or "" when the
 * file or the variable is not there. pit writes NAME=VALUE lines.
 */
export function envFileValue(file: string | undefined, name: string): string {
  if (!file || !fs.existsSync(file)) {
    return "";
  }
  let value = "";
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (line.startsWith(`${name}=`)) {
      value = line.slice(name.length + 1);
    }
  }
  return value;
}
