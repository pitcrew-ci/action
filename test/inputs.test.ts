// SPDX-License-Identifier: Apache-2.0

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
    });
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
