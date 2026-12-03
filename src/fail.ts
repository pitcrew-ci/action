// SPDX-License-Identifier: Apache-2.0

import * as core from "@actions/core";

/**
 * Report an unexpected error. Fail the job in strict mode, else warn.
 */
export function reportUnexpected(err: unknown, strict: boolean): void {
  const message = err instanceof Error ? err.message : String(err);
  if (strict) {
    core.setFailed(message);
  } else {
    core.warning(message);
  }
}
