// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { install } from "../src/install.js";
import { run } from "../src/main.js";
import { assetName, binaryName } from "../src/platform.js";
import { PIT_VERSION } from "../src/version.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const CACHE_ROOT = path.join(REPO_ROOT, ".cache", "test-install");

interface FakeServer {
  baseUrl: string;
  requests: string[];
  close: () => Promise<void>;
}

/**
 * Compute the CRC-32 checksum for a buffer.
 */
function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Create a stored ZIP archive in memory with the given file entries.
 */
function createZipBuffer(entries: Array<{ name: string; content: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const data = entry.content;
    const crc = crc32(data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + data.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDir.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, endRecord]);
}

/**
 * Create a gzipped tar archive from files in a temporary directory.
 */
function createTarGzBuffer(
  workDir: string,
  entries: Array<{ name: string; content: Buffer }>
): Buffer {
  const stageDir = path.join(workDir, "tar-stage");
  fs.mkdirSync(stageDir, { recursive: true });
  const topNames: string[] = [];

  for (const entry of entries) {
    const filePath = path.join(stageDir, entry.name);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, entry.content, { mode: 0o755 });
    const top = entry.name.split("/")[0];
    if (!topNames.includes(top)) {
      topNames.push(top);
    }
  }

  const outPath = path.join(workDir, "archive.tar.gz");
  execFileSync("tar", ["-czf", outPath, "-C", stageDir, ...topNames]);
  return fs.readFileSync(outPath);
}

/**
 * Return the lowercase hexadecimal SHA-256 hash of a buffer.
 */
function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Start a local HTTP server that serves static files from a map.
 */
async function startFakeServer(files: Record<string, Buffer>): Promise<FakeServer> {
  const requests: string[] = [];
  const server = http.createServer((req, res) => {
    const reqPath = (req.url || "/").replace(/^\/+/, "");
    requests.push(reqPath);
    const body = files[reqPath];
    if (!body) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.end(body);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to bind local test server.");
  }

  return {
    baseUrl: `http://127.0.0.1:${addr.port}/`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe("platform and version", () => {
  it("maps supported platforms and architectures to release asset names", () => {
    const cases: Array<[string, NodeJS.Platform, string, string | null]> = [
      ["0.1.0", "linux", "x64", "pit_0.1.0_linux_amd64.tar.gz"],
      ["0.1.0", "linux", "arm64", "pit_0.1.0_linux_arm64.tar.gz"],
      ["0.1.0", "darwin", "x64", "pit_0.1.0_darwin_amd64.tar.gz"],
      ["0.1.0", "darwin", "arm64", "pit_0.1.0_darwin_arm64.tar.gz"],
      ["0.1.0", "win32", "x64", "pit_0.1.0_windows_amd64.zip"],
      ["0.1.0", "win32", "arm64", "pit_0.1.0_windows_arm64.zip"],
      ["0.1.0", "linux", "arm", null],
      ["0.1.0", "linux", "ia32", null],
      ["0.1.0", "freebsd", "x64", null],
    ];

    for (const [version, platform, arch, expected] of cases) {
      expect(assetName(version, platform, arch)).toBe(expected);
    }
  });

  it("returns the correct binary name for each platform", () => {
    expect(binaryName("linux")).toBe("pit");
    expect(binaryName("darwin")).toBe("pit");
    expect(binaryName("win32")).toBe("pit.exe");
  });

  it("matches action.yml default version to PIT_VERSION", () => {
    const actionYml = fs.readFileSync(path.join(REPO_ROOT, "action.yml"), "utf8");
    const versionBlock = actionYml.match(/^\s*version:\s*\n([\s\S]*?)(?=^\s{2}[a-z-]+:|\noutputs:|\nruns:)/m);
    expect(versionBlock).not.toBeNull();
    const defaultMatch = versionBlock?.[1].match(/^\s*default:\s*['"]?([^'"\s]+)['"]?/m);
    expect(defaultMatch?.[1]).toBe(PIT_VERSION);
  });
});

describe("install", () => {
  let workDir: string;
  let tempDir: string;
  let toolCacheDir: string;
  let prevRunnerTemp: string | undefined;
  let prevToolCache: string | undefined;
  let server: FakeServer | undefined;

  beforeEach(() => {
    fs.mkdirSync(CACHE_ROOT, { recursive: true });
    workDir = fs.mkdtempSync(path.join(CACHE_ROOT, "run-"));
    tempDir = path.join(workDir, "temp");
    toolCacheDir = path.join(workDir, "tool-cache");
    fs.mkdirSync(tempDir, { recursive: true });
    fs.mkdirSync(toolCacheDir, { recursive: true });

    prevRunnerTemp = process.env.RUNNER_TEMP;
    prevToolCache = process.env.RUNNER_TOOL_CACHE;
    process.env.RUNNER_TEMP = tempDir;
    process.env.RUNNER_TOOL_CACHE = toolCacheDir;
  });

  afterEach(async () => {
    if (server) {
      await server.close();
      server = undefined;
    }
    if (prevRunnerTemp === undefined) {
      delete process.env.RUNNER_TEMP;
    } else {
      process.env.RUNNER_TEMP = prevRunnerTemp;
    }
    if (prevToolCache === undefined) {
      delete process.env.RUNNER_TOOL_CACHE;
    } else {
      process.env.RUNNER_TOOL_CACHE = prevToolCache;
    }
    fs.rmSync(workDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("install OK downloads, verifies, extracts, and caches pit", async () => {
    const fakeBin = Buffer.from("#!/bin/sh\necho pit 0.1.0\n", "utf8");
    const archiveName = "pit_0.1.0_linux_amd64.tar.gz";
    const archiveBuf = createTarGzBuffer(workDir, [{ name: "pit", content: fakeBin }]);
    const checksumsBuf = Buffer.from(`${sha256(archiveBuf)}  ${archiveName}\n`, "utf8");

    server = await startFakeServer({
      [archiveName]: archiveBuf,
      "checksums.txt": checksumsBuf,
    });

    const installedDir = await install("0.1.0", {
      baseUrl: server.baseUrl,
      platform: "linux",
      arch: "x64",
    });

    const binPath = path.join(installedDir, "pit");
    expect(fs.existsSync(binPath)).toBe(true);
    expect(fs.readFileSync(binPath)).toEqual(fakeBin);
    expect(server.requests).toContain(archiveName);
    expect(server.requests).toContain("checksums.txt");

    const requestCount = server.requests.length;
    const cachedDir = await install("0.1.0", {
      baseUrl: server.baseUrl,
      platform: "linux",
      arch: "x64",
    });
    expect(cachedDir).toBe(installedDir);
    expect(server.requests.length).toBe(requestCount);
  });

  it("checksum mismatch rejects and does not extract the archive", async () => {
    const fakeBin = Buffer.from("#!/bin/sh\necho bad\n", "utf8");
    const archiveName = "pit_0.1.0_linux_amd64.tar.gz";
    const archiveBuf = createTarGzBuffer(workDir, [{ name: "pit", content: fakeBin }]);
    const wrongHash = "0".repeat(64);
    const checksumsBuf = Buffer.from(`${wrongHash}  ${archiveName}\n`, "utf8");

    server = await startFakeServer({
      [archiveName]: archiveBuf,
      "checksums.txt": checksumsBuf,
    });

    await expect(
      install("0.1.0", {
        baseUrl: server.baseUrl,
        platform: "linux",
        arch: "x64",
      })
    ).rejects.toThrow(/checksum/i);

    expect(fs.readdirSync(toolCacheDir)).toEqual([]);
    const tempEntries = fs.readdirSync(tempDir, { recursive: true }) as string[];
    const hasExtractedBinary = tempEntries.some(
      (entry) => path.basename(entry) === "pit"
    );
    expect(hasExtractedBinary).toBe(false);
  });

  it("unsupported platform throws without downloading and warns in non-strict mode", async () => {
    server = await startFakeServer({});

    await expect(
      install("0.1.0", {
        baseUrl: server.baseUrl,
        platform: "linux",
        arch: "arm",
      })
    ).rejects.toThrow(/unsupported platform/i);

    const chunks: string[] = [];
    const writeSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation((chunk: string | Uint8Array) => {
        chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
        return true;
      });
    const prevExitCode = process.exitCode;
    process.exitCode = undefined;
    try {
      await run({
        installOpts: {
          baseUrl: server.baseUrl,
          platform: "linux",
          arch: "arm",
        },
      });
      expect(process.exitCode).toBeUndefined();
      expect(chunks.join("")).toContain("::warning::Unsupported platform: linux/arm.");
    } finally {
      process.exitCode = prevExitCode;
      writeSpy.mockRestore();
    }

    expect(server.requests).toEqual([]);
  });

  it("windows archive returns the folder that holds pit.exe", async () => {
    const fakeExe = Buffer.from("MZ-fake-pit-exe", "utf8");
    const archiveName = "pit_0.1.0_windows_amd64.zip";
    const archiveBuf = createZipBuffer([
      { name: "pit_0.1.0_windows_amd64/pit.exe", content: fakeExe },
    ]);
    const checksumsBuf = Buffer.from(`${sha256(archiveBuf)}  ${archiveName}\n`, "utf8");

    server = await startFakeServer({
      [archiveName]: archiveBuf,
      "checksums.txt": checksumsBuf,
    });

    const installedDir = await install("0.1.0", {
      baseUrl: server.baseUrl,
      platform: "win32",
      arch: "x64",
    });

    const exePath = path.join(installedDir, "pit.exe");
    expect(fs.existsSync(exePath)).toBe(true);
    expect(fs.readFileSync(exePath)).toEqual(fakeExe);
  });
});

describe("install version check", () => {
  it("rejects a version that is not strict semver before any download", async () => {
    for (const bad of ["../x", "0.1.0/../../evil", "%2e%2e", "", "latest"]) {
      await expect(install(bad, { baseUrl: "http://127.0.0.1:1/" }), bad).rejects.toThrow(/Invalid version/);
    }
  });
});
