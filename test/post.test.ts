// SPDX-License-Identifier: Apache-2.0

import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCore, mockExec, mockUploadArtifact } = vi.hoisted(() => ({
  mockCore: {
    getState: vi.fn<(name: string) => string>(),
    warning: vi.fn(),
    info: vi.fn(),
    setOutput: vi.fn(),
    setFailed: vi.fn(),
  },
  mockExec: {
    exec: vi.fn(),
  },
  mockUploadArtifact: vi.fn(),
}));

vi.mock("@actions/core", () => mockCore);
vi.mock("@actions/exec", () => mockExec);
vi.mock("@actions/artifact", () => ({
  DefaultArtifactClient: class {
    uploadArtifact = mockUploadArtifact;
  },
}));

import { post } from "../src/post.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const CACHE_ROOT = path.join(REPO_ROOT, ".cache", "test-post");

describe("post", () => {
  let workDir: string;
  let prevJob: string | undefined;
  let prevAttempt: string | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    fs.mkdirSync(CACHE_ROOT, { recursive: true });
    workDir = fs.mkdtempSync(path.join(CACHE_ROOT, "run-"));
    prevJob = process.env.GITHUB_JOB;
    prevAttempt = process.env.GITHUB_RUN_ATTEMPT;
    mockCore.getState.mockImplementation(() => "");
    mockExec.exec.mockResolvedValue(0);
    mockUploadArtifact.mockResolvedValue({ id: 1, size: 12 });
  });

  afterEach(() => {
    if (prevJob === undefined) {
      delete process.env.GITHUB_JOB;
    } else {
      process.env.GITHUB_JOB = prevJob;
    }
    if (prevAttempt === undefined) {
      delete process.env.GITHUB_RUN_ATTEMPT;
    } else {
      process.env.GITHUB_RUN_ATTEMPT = prevAttempt;
    }
    fs.rmSync(workDir, { recursive: true, force: true });
  });

  it("post without pit exits quietly with no exec and no error", async () => {
    await post();

    expect(mockExec.exec).not.toHaveBeenCalled();
    expect(mockUploadArtifact).not.toHaveBeenCalled();
    expect(mockCore.warning).not.toHaveBeenCalled();
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });

  it("post runs summary with PIT_DIR when summary is true", async () => {
    const pitDir = path.join(workDir, "pitcrew");
    const resultsFile = path.join(pitDir, "results.otlp.jsonl");
    const state: Record<string, string> = {
      "pit-path": "/opt/pit/pit",
      "results-file": resultsFile,
      "pit-dir": pitDir,
      summary: "true",
      "upload-results": "false",
      strict: "false",
    };
    mockCore.getState.mockImplementation((name) => state[name] ?? "");

    await post();

    expect(mockExec.exec).toHaveBeenCalledTimes(1);
    expect(mockExec.exec).toHaveBeenCalledWith(
      "/opt/pit/pit",
      ["summary"],
      expect.objectContaining({
        env: expect.objectContaining({ PIT_DIR: pitDir }),
      })
    );
    expect(mockUploadArtifact).not.toHaveBeenCalled();
    expect(mockCore.warning).not.toHaveBeenCalled();
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });

  it("post warns on summary failure when strict is false", async () => {
    const pitDir = path.join(workDir, "pitcrew");
    const state: Record<string, string> = {
      "pit-path": "/opt/pit/pit",
      "results-file": path.join(pitDir, "results.otlp.jsonl"),
      "pit-dir": pitDir,
      summary: "true",
      "upload-results": "false",
      strict: "false",
    };
    mockCore.getState.mockImplementation((name) => state[name] ?? "");
    mockExec.exec.mockRejectedValueOnce(new Error("summary failed"));

    await post();

    expect(mockCore.warning).toHaveBeenCalledWith("summary failed");
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });

  it("post fails on summary failure when strict is true", async () => {
    const pitDir = path.join(workDir, "pitcrew");
    const state: Record<string, string> = {
      "pit-path": "/opt/pit/pit",
      "results-file": path.join(pitDir, "results.otlp.jsonl"),
      "pit-dir": pitDir,
      summary: "true",
      "upload-results": "false",
      strict: "true",
    };
    mockCore.getState.mockImplementation((name) => state[name] ?? "");
    mockExec.exec.mockRejectedValueOnce(new Error("summary failed"));

    await post();

    expect(mockCore.setFailed).toHaveBeenCalledWith("summary failed");
  });

  it("post uploads when asked and results file exists", async () => {
    process.env.GITHUB_JOB = "build";
    process.env.GITHUB_RUN_ATTEMPT = "2";

    const pitDir = path.join(workDir, "pitcrew");
    fs.mkdirSync(pitDir, { recursive: true });
    const resultsFile = path.join(pitDir, "results.otlp.jsonl");
    fs.writeFileSync(resultsFile, '{"resourceMetrics":[]}\n', "utf8");

    const state: Record<string, string> = {
      "pit-path": "/opt/pit/pit",
      "results-file": resultsFile,
      "pit-dir": pitDir,
      summary: "false",
      "upload-results": "true",
      strict: "false",
    };
    mockCore.getState.mockImplementation((name) => state[name] ?? "");

    await post();

    expect(mockExec.exec).not.toHaveBeenCalled();
    expect(mockUploadArtifact).toHaveBeenCalledTimes(1);
    expect(mockUploadArtifact).toHaveBeenCalledWith(
      expect.stringMatching(/^pitcrew-results-build-2-[0-9a-f]{6}$/),
      [resultsFile],
      pitDir
    );
    expect(mockCore.warning).not.toHaveBeenCalled();
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });

  it("two calls give different artifact names, and results-name overrides", async () => {
    process.env.GITHUB_JOB = "build";
    process.env.GITHUB_RUN_ATTEMPT = "1";
    const pitDir = path.join(workDir, "pitcrew");
    fs.mkdirSync(pitDir, { recursive: true });
    const resultsFile = path.join(pitDir, "results.otlp.jsonl");
    fs.writeFileSync(resultsFile, "{}\n", "utf8");
    const state: Record<string, string> = {
      "pit-path": "/opt/pit/pit",
      "results-file": resultsFile,
      "pit-dir": pitDir,
      summary: "false",
      "upload-results": "true",
      strict: "false",
    };
    mockCore.getState.mockImplementation((name) => state[name] ?? "");

    await post();
    await post();
    const [a, b] = mockUploadArtifact.mock.calls.map((c) => c[0]);
    expect(a).not.toBe(b);

    mockUploadArtifact.mockClear();
    expect(mockCore.setOutput).toHaveBeenCalledWith("results-artifact", a);
    state["results-name"] = "my-name";
    await post();
    expect(mockUploadArtifact.mock.calls[0][0]).toBe("my-name");
  });

  it("post skips upload when results file does not exist", async () => {
    const pitDir = path.join(workDir, "pitcrew");
    const resultsFile = path.join(pitDir, "results.otlp.jsonl");

    const state: Record<string, string> = {
      "pit-path": "/opt/pit/pit",
      "results-file": resultsFile,
      "pit-dir": pitDir,
      summary: "false",
      "upload-results": "true",
      strict: "false",
    };
    mockCore.getState.mockImplementation((name) => state[name] ?? "");

    await post();

    expect(mockUploadArtifact).not.toHaveBeenCalled();
    expect(mockCore.warning).not.toHaveBeenCalled();
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });

  it("removes the started container only when start was set", async () => {
    const state: Record<string, string> = { "pit-path": "/opt/pit/pit", "pit-dir": "/tmp/pit", start: "true" };
    mockCore.getState.mockImplementation((n: string) => state[n] ?? "");
    await post();
    expect(mockExec.exec).toHaveBeenCalledTimes(1);
    expect(mockExec.exec).toHaveBeenCalledWith(
      "/opt/pit/pit",
      ["garage", "start", "--stop"],
      expect.objectContaining({ env: expect.objectContaining({ PIT_DIR: "/tmp/pit" }) })
    );
    mockExec.exec.mockClear();
    state.start = "false";
    await post();
    expect(mockExec.exec).not.toHaveBeenCalled();
  });

  describe("undercut revert", () => {
    const base = { "pit-path": "/opt/pit/pit", "pit-dir": "/tmp/pit" };
    const withState = (extra: Record<string, string>) =>
      mockCore.getState.mockImplementation((n: string) => ({ ...base, ...extra })[n] ?? "");

    it("runs pit undercut --revert with PIT_DIR when undercut ran", async () => {
      withState({ undercut: "true" });
      await post();
      expect(mockExec.exec).toHaveBeenCalledWith(
        "/opt/pit/pit",
        ["undercut", "--revert"],
        expect.objectContaining({ env: expect.objectContaining({ PIT_DIR: "/tmp/pit" }) })
      );
    });

    it("does not run the revert when undercut did not run", async () => {
      withState({ undercut: "false" });
      await post();
      expect(mockExec.exec).not.toHaveBeenCalledWith("/opt/pit/pit", ["undercut", "--revert"], expect.anything());
    });

    it("warns and does not fail when the revert fails and strict is off", async () => {
      withState({ undercut: "true", strict: "false" });
      mockExec.exec.mockRejectedValue(new Error("revert failed"));
      await post();
      expect(mockCore.warning).toHaveBeenCalledWith("revert failed");
      expect(mockCore.setFailed).not.toHaveBeenCalled();
    });

    it("fails the job when the revert fails and strict is on", async () => {
      withState({ undercut: "true", strict: "true" });
      mockExec.exec.mockRejectedValue(new Error("revert failed"));
      await post();
      expect(mockCore.setFailed).toHaveBeenCalledWith("revert failed");
    });
  });
});
