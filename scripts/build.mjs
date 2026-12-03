// SPDX-License-Identifier: Apache-2.0

import * as esbuild from "esbuild";

const banner = [
  "// SPDX-License-Identifier: Apache-2.0",
  'import { createRequire as __pitCreateRequire } from "node:module";',
  "const require = __pitCreateRequire(import.meta.url);",
].join("\n");

await esbuild.build({
  entryPoints: ["src/main.ts", "src/post.ts"],
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  sourcemap: false,
  legalComments: "none",
  banner: { js: banner },
});
