// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCore } = vi.hoisted(() => ({
  mockCore: { warning: vi.fn(), setFailed: vi.fn() },
}));
vi.mock("@actions/core", () => mockCore);

import { reportUnexpected } from "../src/fail.js";
import { validateVersion } from "../src/inputs.js";

describe("reportUnexpected", () => {
  beforeEach(() => vi.clearAllMocks());

  it("fails the job when strict is true", () => {
    reportUnexpected(new Error("boom"), true);
    expect(mockCore.setFailed).toHaveBeenCalledWith("boom");
    expect(mockCore.warning).not.toHaveBeenCalled();
  });

  it("warns when strict is false", () => {
    reportUnexpected("oops", false);
    expect(mockCore.warning).toHaveBeenCalledWith("oops");
    expect(mockCore.setFailed).not.toHaveBeenCalled();
  });
});

describe("validateVersion prerelease", () => {
  it("rejects empty prerelease identifiers", () => {
    for (const bad of ["0.1.0-..", "0.1.0-.", "0.1.0-a..b", "0.1.0-"]) {
      expect(() => validateVersion(bad), bad).toThrow(/Invalid version/);
    }
    expect(validateVersion("0.1.0-rc.1")).toBe("0.1.0-rc.1");
  });
});
