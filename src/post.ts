// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { DefaultArtifactClient } from "@actions/artifact";
import * as core from "@actions/core";
import * as exec from "@actions/exec";
import { reportUnexpected } from "./fail.js";
import { pitEnv } from "./run.js";

/**
 * Report a post-step error using strict mode or a warning annotation.
 */
function handleFailure(err: unknown, strict: boolean): void {
  const message = err instanceof Error ? err.message : String(err);
  if (strict) {
    core.setFailed(message);
  } else {
    core.warning(message);
  }
}

/**
 * Run the PitCrew summary command and optionally upload the results file.
 */
export async function post(): Promise<void> {
  const pitPath = core.getState("pit-path");
  if (!pitPath) {
    return;
  }

  const resultsFile = core.getState("results-file");
  const pitDir = core.getState("pit-dir") || (resultsFile ? path.dirname(resultsFile) : "");
  const runSummary = core.getState("summary") === "true";
  const uploadResults = core.getState("upload-results") === "true";
  const strict = core.getState("strict") === "true";

  if (runSummary) {
    try {
      await exec.exec(pitPath, ["summary"], { env: pitEnv(pitDir) });
    } catch (err) {
      handleFailure(err, strict);
    }
  }

  if (uploadResults && resultsFile && fs.existsSync(resultsFile)) {
    const job = process.env.GITHUB_JOB || "job";
    const attempt = process.env.GITHUB_RUN_ATTEMPT || "1";
    const custom = core.getState("results-name");
    const artifactName =
      custom || `pitcrew-results-${job}-${attempt}-${randomBytes(3).toString("hex")}`;

    try {
      const client = new DefaultArtifactClient();
      await client.uploadArtifact(artifactName, [resultsFile], path.dirname(resultsFile));
      core.info(`Uploaded results artifact: ${artifactName}`);
      core.setOutput("results-artifact", artifactName);
    } catch (err) {
      handleFailure(err, strict);
    }
  }

  // Remove the database container that the input start started.
  if (core.getState("start") === "true") {
    try {
      await exec.exec(pitPath, ["garage", "start", "--stop"], { env: pitEnv(pitDir) });
    } catch (err) {
      handleFailure(err, strict);
    }
  }

  // Undo the host changes that undercut recorded. The command takes no other
  // option. A failure is a warning, and it fails the job only in strict mode.
  if (core.getState("undercut") === "true") {
    try {
      await exec.exec(pitPath, ["undercut", "--revert"], { env: pitEnv(pitDir) });
    } catch (err) {
      handleFailure(err, strict);
    }
  }
}

if (!process.env.VITEST) {
  post().catch((err) => reportUnexpected(err, core.getState("strict") === "true"));
}
