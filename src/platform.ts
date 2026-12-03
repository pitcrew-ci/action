// SPDX-License-Identifier: Apache-2.0

const PLATFORM_MAP: Partial<Record<NodeJS.Platform, string>> = {
  linux: "linux",
  darwin: "darwin",
  win32: "windows",
};

const ARCH_MAP: Record<string, string> = {
  x64: "amd64",
  arm64: "arm64",
};

/**
 * Return the release archive file name for a platform and architecture.
 * Return null when the platform or architecture has no release archive.
 */
export function assetName(
  version: string,
  platform: NodeJS.Platform,
  arch: string
): string | null {
  const osName = PLATFORM_MAP[platform];
  const archName = ARCH_MAP[arch];
  if (!osName || !archName) {
    return null;
  }
  const ext = osName === "windows" ? "zip" : "tar.gz";
  return `pit_${version}_${osName}_${archName}.${ext}`;
}

/**
 * Return the pit executable file name for the given platform.
 */
export function binaryName(platform: NodeJS.Platform): string {
  return platform === "win32" ? "pit.exe" : "pit";
}
