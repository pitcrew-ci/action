// SPDX-License-Identifier: Apache-2.0

import * as os from "node:os";
import * as path from "node:path";
import * as core from "@actions/core";
import { reportUnexpected } from "./fail.js";
import { type Inputs, readInputs } from "./inputs.js";
import { install, type InstallOptions } from "./install.js";
import { binaryName } from "./platform.js";
import { commands, envFileValue, runCommands } from "./run.js";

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
 * Validate inputs, install pit, save state, and run configured commands.
 */
export async function run(opts?: RunOptions): Promise<void> {
  let inputs: Inputs;
  try {
    inputs = readInputs((name) => core.getInput(name));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    core.setFailed(message);
    return;
  }

  let dir: string;
  try {
    dir = await install(inputs.version, opts?.installOpts);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (inputs.strict) {
      core.setFailed(message);
    } else {
      core.warning(message);
    }
    return;
  }

  core.addPath(dir);

  const platform = opts?.installOpts?.platform ?? process.platform;
  const pitPath = path.join(dir, binaryName(platform));
  const pitDir = resolvePitDir();
  const resultsFile = path.join(pitDir, "results.otlp.jsonl");

  core.setOutput("pit-path", pitPath);
  core.setOutput("results-file", resultsFile);

  core.saveState("pit-path", pitPath);
  core.saveState("results-file", resultsFile);
  core.saveState("pit-dir", pitDir);
  core.saveState("summary", String(inputs.summary));
  core.saveState("upload-results", String(inputs.uploadResults));
  core.saveState("strict", String(inputs.strict));
  core.saveState("results-name", inputs.resultsName);
  // The post step reverts the host changes only when this step ran undercut.
  core.saveState("undercut", String(inputs.undercut !== ""));

  // The post step removes the container. A self-hosted runner needs this.
  core.saveState("start", String(inputs.start !== ""));

  await runCommands(pitPath, commands(inputs), pitDir, inputs.strict);

  // pit writes PIT_SECCOMP_PROFILE to GITHUB_ENV. The value is empty when
  // pit did not write the profile file. Later steps read the variable.
  const profile =
    inputs.seccomp === "file" ? envFileValue(process.env.GITHUB_ENV, "PIT_SECCOMP_PROFILE") : "";
  core.setOutput("seccomp-profile", profile);
}

if (!process.env.VITEST) {
  run().catch((err) => reportUnexpected(err, core.getInput("strict").trim().toLowerCase() === "true"));
}
