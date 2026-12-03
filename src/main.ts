// SPDX-License-Identifier: Apache-2.0

import * as os from "node:os";
import * as path from "node:path";
import * as core from "@actions/core";
import { install, type InstallOptions } from "./install.js";
import { binaryName } from "./platform.js";
import { PIT_VERSION } from "./version.js";

export interface RunOptions {
  installOpts?: InstallOptions;
}

/**
 * Resolve the directory where pit stores results.
 */
export function resolvePitDir(): string {
  if (process.env.PIT_DIR) {
    return process.env.PIT_DIR;
  }
  const baseTemp = process.env.RUNNER_TEMP || os.tmpdir();
  return path.join(baseTemp, "pitcrew");
}

/**
 * Install pit, update PATH, and publish action outputs.
 */
export async function run(opts?: RunOptions): Promise<void> {
  const version = core.getInput("version").trim() || PIT_VERSION;
  const strict = core.getInput("strict").trim().toLowerCase() === "true";

  try {
    const dir = await install(version, opts?.installOpts);
    core.addPath(dir);

    const platform = opts?.installOpts?.platform ?? process.platform;
    const pitPath = path.join(dir, binaryName(platform));
    const pitDir = resolvePitDir();
    const resultsFile = path.join(pitDir, "results.otlp.jsonl");

    core.setOutput("pit-path", pitPath);
    core.setOutput("results-file", resultsFile);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (strict) {
      core.setFailed(message);
    } else {
      core.warning(message);
    }
  }
}

if (!process.env.VITEST) {
  void run();
}
