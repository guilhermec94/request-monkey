#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SEMVER_PATTERN =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

/**
 * Parses and validates a semantic version string (with optional leading "v").
 */
export function parseSemver(input) {
  if (typeof input !== "string") {
    throw new Error("Version must be a string.");
  }
  const trimmed = input.trim();
  const match = SEMVER_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(
      `Invalid semantic version "${input}". Expected format: X.Y.Z or X.Y.Z-prerelease.`
    );
  }

  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = Number.parseInt(match[3], 10);
  const prerelease = match[4] ?? "";
  const core = `${major}.${minor}.${patch}`;
  const version = prerelease ? `${core}-${prerelease}` : core;

  return { major, minor, patch, prerelease, core, version };
}

/**
 * Computes the next semantic version from the current version and bump instruction
 * ("patch", "minor", "major", "custom", or a direct semver string).
 */
export function computeNextVersion(currentVersion, bumpType, customVersion = "") {
  const current = parseSemver(currentVersion);
  const normalizedBump = (bumpType ?? "").trim().toLowerCase();

  switch (normalizedBump) {
    case "patch":
      return parseSemver(`${current.major}.${current.minor}.${current.patch + 1}`);
    case "minor":
      return parseSemver(`${current.major}.${current.minor + 1}.0`);
    case "major":
      return parseSemver(`${current.major + 1}.0.0`);
    case "custom":
      if (!customVersion || !customVersion.trim()) {
        throw new Error(
          'Explicit version is required when bump type is "custom".'
        );
      }
      return parseSemver(customVersion);
    default:
      return parseSemver(bumpType);
  }
}

/**
 * Reads the current app version from build/config.yml.
 */
export function readCurrentVersion(rootDir) {
  const configPath = path.join(rootDir, "build", "config.yml");
  const content = fs.readFileSync(configPath, "utf8");
  const match = /^([ \t]+version:\s*)"([^"]+)"/m.exec(content);
  if (!match) {
    throw new Error(`Could not find version field in ${configPath}.`);
  }
  return parseSemver(match[2]).version;
}

function replaceExactly(content, regex, replacement, filePath, label) {
  if (!regex.test(content)) {
    throw new Error(`Could not locate ${label} in ${filePath}.`);
  }
  return content.replace(regex, replacement);
}

function updatePlistFile(filePath, version) {
  let content = fs.readFileSync(filePath, "utf8");
  content = replaceExactly(
    content,
    /(<key>CFBundleVersion<\/key>\r?\n\s*<string>)([^<]*)(<\/string>)/,
    `$1${version}$3`,
    filePath,
    "CFBundleVersion"
  );
  content = replaceExactly(
    content,
    /(<key>CFBundleShortVersionString<\/key>\r?\n\s*<string>)([^<]*)(<\/string>)/,
    `$1${version}$3`,
    filePath,
    "CFBundleShortVersionString"
  );
  fs.writeFileSync(filePath, content, "utf8");
}

function updateJsonVersion(filePath, mutate) {
  const raw = fs.readFileSync(filePath, "utf8");
  const newline = raw.includes("\r\n") ? "\r\n" : "\n";
  const indentMatch = /^\s+/.exec(raw.split(/\r?\n/)[1] ?? "");
  const indent = indentMatch ? indentMatch[0] : "  ";
  const trailingNewline = raw.endsWith("\n");

  const data = JSON.parse(raw);
  mutate(data);

  let serialized = JSON.stringify(data, null, indent);
  if (newline === "\r\n") {
    serialized = serialized.replace(/\n/g, "\r\n");
  }
  if (trailingNewline) {
    serialized += newline;
  }
  fs.writeFileSync(filePath, serialized, "utf8");
}

/**
 * Applies the target semantic version across build config, Windows/macOS/Linux
 * packaging metadata, and frontend package manifests.
 */
export function applyVersionToFiles(rootDir, targetVersionInput) {
  const parsed = parseSemver(targetVersionInput);
  const updatedFiles = [];

  // 1. build/config.yml
  const configPath = path.join(rootDir, "build", "config.yml");
  {
    const content = fs.readFileSync(configPath, "utf8");
    const updated = replaceExactly(
      content,
      /^([ \t]+version:\s*)"([^"]+)"/m,
      `$1"${parsed.version}"`,
      configPath,
      "info.version"
    );
    fs.writeFileSync(configPath, updated, "utf8");
    updatedFiles.push("build/config.yml");
  }

  // 2. build/windows/info.json (fixed.* must remain numeric X.Y.Z for syso)
  const winInfoPath = path.join(rootDir, "build", "windows", "info.json");
  updateJsonVersion(winInfoPath, (data) => {
    if (!data.fixed || !data.info?.["0409"]) {
      throw new Error(`Unexpected structure in ${winInfoPath}.`);
    }
    data.fixed.file_version = parsed.core;
    data.fixed.product_version = parsed.core;
    data.info["0409"].FileVersion = parsed.version;
    data.info["0409"].ProductVersion = parsed.version;
  });
  updatedFiles.push("build/windows/info.json");

  // 3. build/windows/nsis/wails_tools.nsh (VIProductVersion requires numeric X.Y.Z)
  const nsisToolsPath = path.join(
    rootDir,
    "build",
    "windows",
    "nsis",
    "wails_tools.nsh"
  );
  {
    const content = fs.readFileSync(nsisToolsPath, "utf8");
    const updated = replaceExactly(
      content,
      /(!define INFO_PRODUCTVERSION\s+)"([^"]+)"/,
      `$1"${parsed.core}"`,
      nsisToolsPath,
      "INFO_PRODUCTVERSION"
    );
    fs.writeFileSync(nsisToolsPath, updated, "utf8");
    updatedFiles.push("build/windows/nsis/wails_tools.nsh");
  }

  // 4 & 5. build/darwin/Info.plist and Info.dev.plist
  for (const rel of [
    "build/darwin/Info.plist",
    "build/darwin/Info.dev.plist",
  ]) {
    updatePlistFile(path.join(rootDir, ...rel.split("/")), parsed.version);
    updatedFiles.push(rel);
  }

  // 6. build/linux/nfpm/nfpm.yaml
  const nfpmPath = path.join(rootDir, "build", "linux", "nfpm", "nfpm.yaml");
  {
    const content = fs.readFileSync(nfpmPath, "utf8");
    const updated = replaceExactly(
      content,
      /^(version:\s*)"([^"]+)"/m,
      `$1"${parsed.version}"`,
      nfpmPath,
      "version"
    );
    fs.writeFileSync(nfpmPath, updated, "utf8");
    updatedFiles.push("build/linux/nfpm/nfpm.yaml");
  }

  // 7. frontend/package.json (and top-level version in package-lock.json if present)
  const pkgPath = path.join(rootDir, "frontend", "package.json");
  updateJsonVersion(pkgPath, (data) => {
    data.version = parsed.version;
  });
  updatedFiles.push("frontend/package.json");

  const lockPath = path.join(rootDir, "frontend", "package-lock.json");
  if (fs.existsSync(lockPath)) {
    updateJsonVersion(lockPath, (data) => {
      data.version = parsed.version;
      if (data.packages && data.packages[""]) {
        data.packages[""].version = parsed.version;
      }
    });
    updatedFiles.push("frontend/package-lock.json");
  }

  return { ...parsed, updatedFiles };
}

function runCli(argv) {
  const args = argv.slice(2);
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, "..");

  let dryRun = false;
  let printCurrent = false;
  const positional = [];

  for (const arg of args) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--print-current") {
      printCurrent = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log(
        "Usage: node scripts/bump-version.mjs [--dry-run] <patch|minor|major|custom <ver>|X.Y.Z>\n" +
          "       node scripts/bump-version.mjs --print-current"
      );
      return;
    } else {
      positional.push(arg);
    }
  }

  const current = readCurrentVersion(rootDir);
  if (printCurrent) {
    console.log(current);
    return;
  }

  if (positional.length === 0) {
    throw new Error(
      "Missing bump argument. Pass patch, minor, major, custom <version>, or an explicit version (e.g. 1.0.0)."
    );
  }

  const next = computeNextVersion(current, positional[0], positional[1]);
  if (!dryRun) {
    applyVersionToFiles(rootDir, next.version);
  }
  console.log(next.version);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    runCli(process.argv);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
