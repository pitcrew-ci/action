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
});
