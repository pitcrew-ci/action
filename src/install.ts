// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as tc from "@actions/tool-cache";
import { validateVersion } from "./inputs.js";
import { assetName, binaryName } from "./platform.js";

const DEFAULT_RELEASE_HOST = "https://github.com/pitcrew-ci/pit/releases/download";

export interface InstallOptions {
  baseUrl?: string;
  platform?: NodeJS.Platform;
  arch?: string;
}

/**
 * Return the release download base URL with a trailing slash.
 */
function resolveBaseUrl(version: string, baseUrl?: string): string {
  const raw = baseUrl ?? `${DEFAULT_RELEASE_HOST}/v${version}/`;
  return raw.endsWith("/") ? raw : `${raw}/`;
}

/**
 * Compute the lowercase hexadecimal SHA-256 hash of a file.
 */
async function sha256File(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * Parse a sha256sum checksums file and return the digest for the target asset.
 */
function parseChecksum(content: string, filename: string): string | null {
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) {
      continue;
    }
    const [, digest, name] = match;
    if (name.trim() === filename) {
      return digest.toLowerCase();
    }
  }
  return null;
}

/**
 * Search a directory tree for the named binary file.
 */
function findBinary(rootDir: string, targetName: string): string | null {
  const directPath = path.join(rootDir, targetName);
  if (fs.existsSync(directPath) && fs.statSync(directPath).isFile()) {
    return directPath;
  }

  const queue: string[] = [rootDir];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) {
      continue;
    }
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isFile() && entry.name === targetName) {
        return fullPath;
      }
      if (entry.isDirectory()) {
        queue.push(fullPath);
      }
    }
  }
  return null;
}

/**
 * Install the requested version of pit and return the folder that holds the binary.
 */
export async function install(
  versionInput: string,
  opts?: InstallOptions
): Promise<string> {
  const version = validateVersion(versionInput);
  const platform = opts?.platform ?? process.platform;
  const arch = opts?.arch ?? process.arch;
  const asset = assetName(version, platform, arch);
  if (!asset) {
    throw new Error(`Unsupported platform: ${platform}/${arch}.`);
  }

  const binName = binaryName(platform);
  const cachedDir = tc.find("pit", version, arch);
  if (cachedDir && fs.existsSync(path.join(cachedDir, binName))) {
    return cachedDir;
  }

  const baseUrl = resolveBaseUrl(version, opts?.baseUrl);
  const checksumsPath = await tc.downloadTool(`${baseUrl}checksums.txt`);
  const checksumsContent = fs.readFileSync(checksumsPath, "utf8");
  const expectedChecksum = parseChecksum(checksumsContent, asset);
  if (!expectedChecksum) {
    throw new Error(`Checksum entry not found for ${asset}.`);
  }

  const archivePath = await tc.downloadTool(`${baseUrl}${asset}`);
  const actualChecksum = await sha256File(archivePath);
  fs.rmSync(checksumsPath, { force: true });
  if (actualChecksum !== expectedChecksum) {
    fs.rmSync(archivePath, { force: true });
    throw new Error(
      `Checksum mismatch for ${asset}: expected ${expectedChecksum}, got ${actualChecksum}.`
    );
  }

  const extractedDir = asset.endsWith(".zip")
    ? await tc.extractZip(archivePath)
    : await tc.extractTar(archivePath);

  const binaryPath = findBinary(extractedDir, binName);
  if (!binaryPath) {
    throw new Error(`Binary ${binName} not found in archive ${asset}.`);
  }

  if (platform !== "win32") {
    fs.chmodSync(binaryPath, 0o755);
  }

  const binaryDir = path.dirname(binaryPath);
  return tc.cacheDir(binaryDir, "pit", version, arch);
}
