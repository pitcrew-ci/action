// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readInputs } from "../src/inputs.js";
import { PIT_VERSION } from "../src/version.js";

function makeGetter(values: Record<string, string>): (name: string) => string {
  return (name: string) => values[name] ?? "";
}

describe("readInputs", () => {
  it("applies default values when all inputs are empty", () => {
    const inputs = readInputs(makeGetter({}));
    expect(inputs).toEqual({
      version: PIT_VERSION,
      undercut: "",
      nosync: "skip",
      tmpfs: [],
      hygiene: false,
      telemetry: false,
      summary: true,
      uploadResults: false,
      allowFork: false,
      strict: false,
      resultsName: "",
      stableMtime: "",
      prepull: [],
      start: "",
      seccomp: "off",
      npmEnv: "off",
    });
  });

  it("parses valid inputs and trims multi-line tmpfs entries", () => {
    const inputs = readInputs(
      makeGetter({
        version: "0.2.0",
        undercut: "fast",
        nosync: "count",
        tmpfs: "\n  /var/lib/postgresql:2g \n\n/tmp/build:1g\r\n",
        hygiene: "true",
        telemetry: "true",
        summary: "false",
        "upload-results": "true",
        "allow-fork": "true",
        strict: "true",
      })
    );

    expect(inputs).toEqual({
      version: "0.2.0",
      undercut: "fast",
      nosync: "count",
      tmpfs: ["/var/lib/postgresql:2g", "/tmp/build:1g"],
      hygiene: true,
      telemetry: true,
      summary: false,
      uploadResults: true,
      allowFork: true,
      strict: true,
      resultsName: "",
      stableMtime: "",
      prepull: [],
      start: "",
      seccomp: "off",
      npmEnv: "off",
    });
  });

  it("parses stable-mtime and the multi-line prepull list", () => {
    const inputs = readInputs(makeGetter({ version: "0.4.0", "stable-mtime": " blob ", prepull: "\n postgres:17 \n\nredis:8\r\n" }));
    expect(inputs.stableMtime).toBe("blob");
    expect(inputs.prepull).toEqual(["postgres:17", "redis:8"]);
  });

  it("throws on an invalid stable-mtime mode", () => {
    expect(() => readInputs(makeGetter({ "stable-mtime": "commit" }))).toThrow(/invalid stable-mtime/i);
  });

  it("refuses the new inputs with a pit version before 0.4.0", () => {
    expect(() => readInputs(makeGetter({ version: "0.3.2", "stable-mtime": "blob" }))).toThrow(/need pit 0\.4\.0/);
    expect(() => readInputs(makeGetter({ version: "0.3.2", prepull: "redis:8" }))).toThrow(/need pit 0\.4\.0/);
    expect(readInputs(makeGetter({ version: "0.4.0-rc.1", prepull: "redis:8" })).prepull).toEqual(["redis:8"]);
    expect(readInputs(makeGetter({ version: "1.0.0", "stable-mtime": "fixed" })).stableMtime).toBe("fixed");
    expect(readInputs(makeGetter({ version: "0.3.2" })).version).toBe("0.3.2");
  });

  it("accepts the exact 0.4.0 boundary and refuses a 0.3 pre-release", () => {
    expect(readInputs(makeGetter({ version: "0.4.0", "stable-mtime": "blob", prepull: "redis:8" })).stableMtime).toBe("blob");
    expect(() => readInputs(makeGetter({ version: "0.3.9-rc.1", "stable-mtime": "blob" }))).toThrow(/need pit 0\.4\.0/);
    expect(readInputs(makeGetter({ version: "0.3.2", "stable-mtime": "" })).stableMtime).toBe("");
  });

  it("invalid profile throws an input error", () => {
    expect(() => readInputs(makeGetter({ undercut: "turbo" }))).toThrow(
      /invalid undercut/i
    );
  });

  it("throws on an invalid nosync mode", () => {
    expect(() => readInputs(makeGetter({ nosync: "always" }))).toThrow(
      /invalid nosync/i
    );
  });

  it("throws on an invalid boolean input", () => {
    expect(() => readInputs(makeGetter({ strict: "maybe" }))).toThrow(
      /invalid boolean/i
    );
  });

  it("invalid version is rejected before any use", () => {
    for (const bad of ["..", "../x", "0.1.0/../..", "a/b", "%2e%2e", "0.1.0%2f..", "0.1", "latest", "v", "0.1.0 ", "1.2.3/"]) {
      if (bad === "0.1.0 ") continue; // trimmed: valid
      expect(() => readInputs(makeGetter({ version: bad })), bad).toThrow(/Invalid version/);
    }
  });

  it("parses start and accepts PostgreSQL only", () => {
    const digest = `postgres:19@sha256:${"a".repeat(64)}`;
    expect(readInputs(makeGetter({ version: "0.4.6", start: " postgres:19 " })).start).toBe("postgres:19");
    expect(readInputs(makeGetter({ version: "0.4.6", start: digest })).start).toBe(digest);
    for (const bad of ["mysql:9.7", "postgresql:17", "postgres:17\npostgres:18", "postgres:17 --name x", "--wait"]) {
      expect(() => readInputs(makeGetter({ version: "0.4.6", start: bad }))).toThrow(/Invalid start.*service-containers-in-step/s);
    }
    expect(() => readInputs(makeGetter({ version: "0.4.5", start: "postgres:19" }))).toThrow(/needs pit 0\.4\.6/);
  });

  it("pins pit 0.4.6 as the default and in action.yml", () => {
    expect(PIT_VERSION).toBe("0.4.6");
    expect(readFileSync(new URL("../action.yml", import.meta.url), "utf8")).toContain("default: '0.4.6'");
  });

  it("sets the Marketplace branding in action.yml", () => {
    const yml = readFileSync(new URL("../action.yml", import.meta.url), "utf8");
    expect(yml).toContain("icon: tool");
    expect(yml).toContain("color: orange");
  });

  it("parses the seccomp input: empty is off, file is kept", () => {
    expect(readInputs(makeGetter({ seccomp: "" })).seccomp).toBe("off");
    expect(readInputs(makeGetter({ seccomp: " off " })).seccomp).toBe("off");
    expect(readInputs(makeGetter({ undercut: "fast", seccomp: " file " })).seccomp).toBe("file");
  });

  it("throws on an invalid seccomp mode", () => {
    expect(() => readInputs(makeGetter({ undercut: "fast", seccomp: "on" }))).toThrow(/invalid seccomp/i);
    expect(() => readInputs(makeGetter({ undercut: "fast", seccomp: "FILE" }))).toThrow(/invalid seccomp/i);
  });

  it("refuses seccomp file with a pit version before 0.4.1", () => {
    expect(() => readInputs(makeGetter({ version: "0.4.0", undercut: "fast", seccomp: "file" }))).toThrow(/needs pit 0\.4\.1/);
    expect(() => readInputs(makeGetter({ version: "0.3.2", undercut: "fast", seccomp: "file" }))).toThrow(/needs pit 0\.4\.1/);
    expect(readInputs(makeGetter({ version: "0.4.1", undercut: "fast", seccomp: "file" })).seccomp).toBe("file");
    expect(readInputs(makeGetter({ version: "0.4.1-rc.1", undercut: "fast", seccomp: "file" })).seccomp).toBe("file");
    expect(readInputs(makeGetter({ version: "0.5.0", undercut: "fast", seccomp: "file" })).seccomp).toBe("file");
    expect(readInputs(makeGetter({ version: "1.0.0", undercut: "fast", seccomp: "file" })).seccomp).toBe("file");
    expect(readInputs(makeGetter({ version: "0.4.0", seccomp: "off" })).seccomp).toBe("off");
  });

  it("refuses seccomp file without undercut or with a nosync mode other than skip", () => {
    expect(() => readInputs(makeGetter({ seccomp: "file" }))).toThrow(/needs an undercut profile/);
    expect(() => readInputs(makeGetter({ undercut: "fast", nosync: "count", seccomp: "file" }))).toThrow(/needs nosync "skip"/);
    expect(() => readInputs(makeGetter({ undercut: "fast", nosync: "off", seccomp: "file" }))).toThrow(/needs nosync "skip"/);
    expect(readInputs(makeGetter({ undercut: "durable", seccomp: "file" })).seccomp).toBe("file");
  });

  it("parses the npm-env input: empty is off, quiet is kept", () => {
    expect(readInputs(makeGetter({ "npm-env": "" })).npmEnv).toBe("off");
    expect(readInputs(makeGetter({ "npm-env": " off " })).npmEnv).toBe("off");
    expect(readInputs(makeGetter({ undercut: "fast", "npm-env": " quiet " })).npmEnv).toBe("quiet");
    expect(readInputs(makeGetter({ undercut: "durable", nosync: "off", "npm-env": "quiet" })).npmEnv).toBe("quiet");
  });

  it("throws on an invalid npm-env mode", () => {
    expect(() => readInputs(makeGetter({ undercut: "fast", "npm-env": "on" }))).toThrow(/invalid npm-env/i);
    expect(() => readInputs(makeGetter({ undercut: "fast", "npm-env": "QUIET" }))).toThrow(/invalid npm-env/i);
  });

  it("refuses npm-env quiet with a pit version before 0.4.2", () => {
    expect(() => readInputs(makeGetter({ version: "0.4.1", undercut: "fast", "npm-env": "quiet" }))).toThrow(/needs pit 0\.4\.2/);
    expect(() => readInputs(makeGetter({ version: "0.3.2", undercut: "fast", "npm-env": "quiet" }))).toThrow(/needs pit 0\.4\.2/);
    expect(readInputs(makeGetter({ version: "0.4.2", undercut: "fast", "npm-env": "quiet" })).npmEnv).toBe("quiet");
    expect(readInputs(makeGetter({ version: "0.4.2-rc.1", undercut: "fast", "npm-env": "quiet" })).npmEnv).toBe("quiet");
    expect(readInputs(makeGetter({ version: "0.5.0", undercut: "fast", "npm-env": "quiet" })).npmEnv).toBe("quiet");
    expect(readInputs(makeGetter({ version: "0.4.1", "npm-env": "off" })).npmEnv).toBe("off");
  });

  it("refuses npm-env quiet without an undercut profile", () => {
    expect(() => readInputs(makeGetter({ "npm-env": "quiet" }))).toThrow(/needs an undercut profile/);
  });

  it("empty version uses the pinned default and a leading v is removed", () => {
    expect(readInputs(makeGetter({ version: "" })).version).toBe(PIT_VERSION);
    expect(readInputs(makeGetter({ version: "v0.3.1" })).version).toBe("0.3.1");
    expect(readInputs(makeGetter({ version: "0.3.1-rc.1" })).version).toBe("0.3.1-rc.1");
  });

  it("invalid results-name is rejected", () => {
    expect(() => readInputs(makeGetter({ "results-name": "a/b" }))).toThrow(/results-name/);
    expect(readInputs(makeGetter({ "results-name": "my-results_1" })).resultsName).toBe("my-results_1");
  });
});
