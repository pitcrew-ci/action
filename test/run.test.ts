// SPDX-License-Identifier: Apache-2.0

import * as path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Inputs } from "../src/inputs.js";

const { mockCore, mockExec, mockInstall } = vi.hoisted(() => ({
  mockCore: {
    getInput: vi.fn<(name: string) => string>(),
    addPath: vi.fn(),
    setOutput: vi.fn(),
    saveState: vi.fn(),
    warning: vi.fn(),
    setFailed: vi.fn(),
  },
  mockExec: {
    exec: vi.fn(),
  },
  mockInstall: vi.fn(),
}));

vi.mock("@actions/core", () => mockCore);
vi.mock("@actions/exec", () => mockExec);
vi.mock("../src/install.js", () => ({
  install: (...args: unknown[]) => mockInstall(...args),
}));

import { run } from "../src/main.js";
import { commands } from "../src/run.js";

function baseInputs(overrides: Partial<Inputs> = {}): Inputs {
  return {
    version: "0.1.0",
    undercut: "",
    nosync: "skip",
    tmpfs: [],
    hygiene: false,
    telemetry: false,
    summary: true,
    uploadResults: false,
    resultsName: "",
    allowFork: false,
    strict: false,
    stableMtime: "",
    prepull: [],
    ...overrides,
  };
}

describe("commands", () => {
  it("puts prepull first and stable-mtime after undercut", () => {
    expect(commands(baseInputs({ undercut: "fast", stableMtime: "blob", prepull: ["postgres:17", "redis:8"], telemetry: true, strict: true }))).toEqual([
      ["garage", "prepull", "--", "postgres:17", "redis:8"],
      ["undercut", "--profile", "fast", "--nosync", "skip", "--strict"],
      ["undercut", "stable-mtime", "--time", "blob", "--strict"],
      ["telemetry", "--strict"],
    ]);
  });

  it("runs stable-mtime and prepull without the undercut input", () => {
    expect(commands(baseInputs({ stableMtime: "fixed", prepull: ["redis:8"] }))).toEqual([
      ["garage", "prepull", "--", "redis:8"],
      ["undercut", "stable-mtime", "--time", "fixed"],
    ]);
  });

  it("gives prepull no strict flag", () => {
    expect(commands(baseInputs({ prepull: ["redis:8"], strict: true }))).toEqual([
      ["garage", "prepull", "--", "redis:8"],
    ]);
  });

  it("install only returns an empty command list", () => {
    expect(commands(baseInputs())).toEqual([]);
  });

  it("undercut with tmpfs lines builds the expected arguments", () => {
    const result = commands(
      baseInputs({
        undercut: "fast",
        nosync: "skip",
        tmpfs: ["/var/lib/postgresql:2g"],
        telemetry: true,
      })
    );

    expect(result).toEqual([
      [
        "undercut",
        "--profile",
        "fast",
        "--nosync",
        "skip",
        "--tmpfs",
        "/var/lib/postgresql:2g",
      ],
      ["telemetry"],
    ]);
  });

  it("includes multiple tmpfs lines and hygiene when set", () => {
    const result = commands(
      baseInputs({
        undercut: "fast",
        nosync: "off",
        tmpfs: ["/var/lib/postgresql:2g", "/var/lib/mysql:1g"],
        hygiene: true,
      })
    );

    expect(result).toEqual([
      [
        "undercut",
        "--profile",
        "fast",
        "--nosync",
        "off",
        "--tmpfs",
        "/var/lib/postgresql:2g",
        "--tmpfs",
        "/var/lib/mysql:1g",
        "--hygiene",
      ],
    ]);
  });

  it("telemetry gets --strict only when strict is true", () => {
    expect(commands(baseInputs({ telemetry: true, strict: true }))).toEqual([
      ["telemetry", "--strict"],
    ]);
    expect(commands(baseInputs({ telemetry: true, strict: false }))).toEqual([
      ["telemetry"],
    ]);
  });

  it("allow-fork and strict flags passed to undercut only", () => {
    const result = commands(
      baseInputs({
        undercut: "durable",
        nosync: "count",
        allowFork: true,
        strict: true,
        telemetry: true,
      })
    );

    expect(result).toEqual([
      [
        "undercut",
        "--profile",
        "durable",
        "--nosync",
        "count",
        "--allow-fork",
        "--strict",
      ],
      ["telemetry", "--strict"],
    ]);
  });
});

describe("main run", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCore.getInput.mockImplementation(() => "");
    mockInstall.mockResolvedValue("/opt/pit-dir");
    mockExec.exec.mockResolvedValue(0);
  });

  it("fails immediately on invalid profile before any download even when strict is false", async () => {
    const values: Record<string, string> = {
      undercut: "invalid-mode",
      strict: "false",
    };
    mockCore.getInput.mockImplementation((name) => values[name] ?? "");

    await run();

    expect(mockInstall).not.toHaveBeenCalled();
    expect(mockExec.exec).not.toHaveBeenCalled();
    expect(mockCore.setFailed).toHaveBeenCalledWith(expect.stringMatching(/invalid undercut/i));
    expect(mockCore.warning).not.toHaveBeenCalled();
  });

  it("installs pit, saves state, sets outputs, and executes commands with PIT_DIR", async () => {
    const prevTemp = process.env.RUNNER_TEMP;
    const prevPitDir = process.env.PIT_DIR;
    delete process.env.PIT_DIR;
    process.env.RUNNER_TEMP = "/tmp/runner-temp";

    const values: Record<string, string> = {
      version: "0.1.0",
      undercut: "fast",
      nosync: "skip",
      tmpfs: "/var/lib/postgresql:2g",
      telemetry: "true",
      summary: "true",
      "upload-results": "true",
    };
    mockCore.getInput.mockImplementation((name) => values[name] ?? "");

    try {
      await run();

      const expectedPitPath = path.join(
        "/opt/pit-dir",
        process.platform === "win32" ? "pit.exe" : "pit"
      );
      const expectedPitDir = path.join("/tmp/runner-temp", "pitcrew");
      const expectedResults = path.join(expectedPitDir, "results.otlp.jsonl");

      expect(mockInstall).toHaveBeenCalledWith("0.1.0", undefined);
      expect(mockCore.addPath).toHaveBeenCalledWith("/opt/pit-dir");
      expect(mockCore.setOutput).toHaveBeenCalledWith("pit-path", expectedPitPath);
      expect(mockCore.setOutput).toHaveBeenCalledWith("results-file", expectedResults);
      expect(mockCore.saveState).toHaveBeenCalledWith("pit-path", expectedPitPath);
      expect(mockCore.saveState).toHaveBeenCalledWith("results-file", expectedResults);
      expect(mockCore.saveState).toHaveBeenCalledWith("pit-dir", expectedPitDir);
      expect(mockCore.saveState).toHaveBeenCalledWith("summary", "true");
      expect(mockCore.saveState).toHaveBeenCalledWith("upload-results", "true");
      expect(mockCore.saveState).toHaveBeenCalledWith("strict", "false");

      expect(mockExec.exec).toHaveBeenCalledTimes(2);
      expect(mockExec.exec).toHaveBeenNthCalledWith(
        1,
        expectedPitPath,
        [
          "undercut",
          "--profile",
          "fast",
          "--nosync",
          "skip",
          "--tmpfs",
          "/var/lib/postgresql:2g",
        ],
        expect.objectContaining({
          env: expect.objectContaining({ PIT_DIR: expectedPitDir }),
        })
      );
      expect(mockExec.exec).toHaveBeenNthCalledWith(
        2,
        expectedPitPath,
        ["telemetry"],
        expect.objectContaining({
          env: expect.objectContaining({ PIT_DIR: expectedPitDir }),
        })
      );
      expect(mockCore.setFailed).not.toHaveBeenCalled();
    } finally {
      if (prevTemp === undefined) {
        delete process.env.RUNNER_TEMP;
      } else {
        process.env.RUNNER_TEMP = prevTemp;
      }
      if (prevPitDir !== undefined) {
        process.env.PIT_DIR = prevPitDir;
      }
    }
  });

  it("warns and does not fail on command error when strict is false", async () => {
    const values: Record<string, string> = {
      undercut: "fast",
      strict: "false",
    };
    mockCore.getInput.mockImplementation((name) => values[name] ?? "");
    mockExec.exec.mockRejectedValueOnce(new Error("pit undercut failed"));

    await run();

    expect(mockCore.warning).toHaveBeenCalledWith("pit undercut failed");
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });

  it("fails the job on command error when strict is true", async () => {
    const values: Record<string, string> = {
      undercut: "fast",
      strict: "true",
    };
    mockCore.getInput.mockImplementation((name) => values[name] ?? "");
    mockExec.exec.mockRejectedValueOnce(new Error("pit undercut failed"));

    await run();

    expect(mockCore.setFailed).toHaveBeenCalledWith("pit undercut failed");
  });

  it("warns and skips state save when install fails and strict is false", async () => {
    mockInstall.mockRejectedValueOnce(new Error("download failed"));

    await run();

    expect(mockCore.warning).toHaveBeenCalledWith("download failed");
    expect(mockCore.setFailed).not.toHaveBeenCalled();
    expect(mockCore.saveState).not.toHaveBeenCalled();
    expect(mockExec.exec).not.toHaveBeenCalled();
  });
});
