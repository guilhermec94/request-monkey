import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const POSTINSTALL_PATH = path.join(
  REPO_ROOT,
  "build",
  "linux",
  "nfpm",
  "scripts",
  "postinstall.sh"
);
const POSTREMOVE_PATH = path.join(
  REPO_ROOT,
  "build",
  "linux",
  "nfpm",
  "scripts",
  "postremove.sh"
);
const NFPM_YAML_PATH = path.join(REPO_ROOT, "build", "linux", "nfpm", "nfpm.yaml");

function findPosixSh() {
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Git\\bin\\sh.exe",
          "C:\\Program Files\\Git\\usr\\bin\\sh.exe",
          "sh",
        ]
      : ["/bin/sh", "sh"];

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && !fs.existsSync(candidate)) {
      continue;
    }
    const probe = spawnSync(candidate, ["-c", "exit 0"], { encoding: "utf8" });
    if (probe.status === 0) {
      return candidate;
    }
  }
  throw new Error("Could not locate a POSIX sh binary for script verification.");
}

function toPosixPath(filePath) {
  if (process.platform !== "win32") {
    return filePath;
  }
  const normalized = filePath.replace(/\\/g, "/");
  const driveMatch = /^([A-Za-z]):\/(.*)$/.exec(normalized);
  if (!driveMatch) {
    return normalized;
  }
  return `/${driveMatch[1].toLowerCase()}/${driveMatch[2]}`;
}

function createFakeBinDir(commands, logFile) {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), "rm-nfpm-bin-"));
  const posixLog = toPosixPath(logFile);

  for (const cmd of commands) {
    const scriptPath = path.join(binDir, cmd);
    const body = [
      "#!/bin/sh",
      `printf '%s %s\\n' '${cmd}' "$*" >> '${posixLog}'`,
      "exit 0",
      "",
    ].join("\n");
    fs.writeFileSync(scriptPath, body, { encoding: "utf8", mode: 0o755 });
  }
  return binDir;
}

function runScript(shPath, scriptPath, args, fakeCommands) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rm-nfpm-run-"));
  const logFile = path.join(tmpDir, "invocations.log");
  const fakeBinDir = createFakeBinDir(fakeCommands, logFile);

  try {
    const posixFakeBin = toPosixPath(fakeBinDir);
    const posixScript = toPosixPath(scriptPath);
    const escapedArgs = args.map((arg) => `'${arg.replace(/'/g, "'\\''")}'`).join(" ");

    // Isolate PATH to fakeBinDir so host binaries (e.g. /usr/bin/gtk-update-icon-cache
    // on Linux CI runners) never leak into script fallback tests.
    const cmdLine = `SH_BIN="$(command -v sh)"; PATH="${posixFakeBin}" "$SH_BIN" '${posixScript}'${
      escapedArgs ? ` ${escapedArgs}` : ""
    }`;

    const result = spawnSync(shPath, ["-c", cmdLine], { encoding: "utf8" });
    const calls = fs.existsSync(logFile)
      ? fs
          .readFileSync(logFile, "utf8")
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
      : [];

    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      calls,
    };
  } finally {
    fs.rmSync(fakeBinDir, { recursive: true, force: true });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

describe("Linux nfpm packaging scripts", () => {
  const shPath = findPosixSh();

  it("use LF line endings and pass POSIX sh syntax checks (sh -n)", () => {
    for (const scriptPath of [POSTINSTALL_PATH, POSTREMOVE_PATH]) {
      const content = fs.readFileSync(scriptPath, "utf8");
      assert.equal(
        content.includes("\r\n"),
        false,
        `${path.basename(scriptPath)} must use LF line endings`
      );
      assert.match(
        content,
        /^#!\/bin\/sh\n/,
        `${path.basename(scriptPath)} must start with #!/bin/sh`
      );

      const syntax = spawnSync(shPath, ["-n", toPosixPath(scriptPath)], {
        encoding: "utf8",
      });
      assert.equal(
        syntax.status,
        0,
        `sh -n failed for ${scriptPath}: ${syntax.stderr}`
      );
    }
  });

  it("registers both postinstall and postremove scripts and legacy replacement in nfpm.yaml", () => {
    const nfpm = fs.readFileSync(NFPM_YAML_PATH, "utf8");
    assert.match(nfpm, /^name:\s*"rogue-monkey"/m);
    assert.match(nfpm, /^replaces:\s*\r?\n\s*-\s*request-monkey/m);
    assert.match(nfpm, /^conflicts:\s*\r?\n\s*-\s*request-monkey/m);
    assert.match(nfpm, /^\s*postinstall:\s*"\.\/build\/linux\/nfpm\/scripts\/postinstall\.sh"/m);
    assert.match(nfpm, /^\s*postremove:\s*"\.\/build\/linux\/nfpm\/scripts\/postremove\.sh"/m);
  });

  it("postinstall refreshes desktop database, hicolor icon cache, and MIME database", () => {
    const res = runScript(
      shPath,
      POSTINSTALL_PATH,
      ["configure"],
      ["update-desktop-database", "gtk-update-icon-cache", "update-mime-database"]
    );
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(res.calls, [
      "update-desktop-database -q /usr/share/applications",
      "gtk-update-icon-cache -f -t -q /usr/share/icons/hicolor",
      "update-mime-database -n /usr/share/mime",
    ]);
  });

  it("postinstall falls back to gtk4-update-icon-cache when gtk-update-icon-cache is absent", () => {
    const res = runScript(
      shPath,
      POSTINSTALL_PATH,
      ["configure"],
      ["update-desktop-database", "gtk4-update-icon-cache", "update-mime-database"]
    );
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(res.calls, [
      "update-desktop-database -q /usr/share/applications",
      "gtk4-update-icon-cache -f -t -q /usr/share/icons/hicolor",
      "update-mime-database -n /usr/share/mime",
    ]);
  });

  it("postremove skips removal-only cleanup on .deb upgrades and .rpm upgrades ($1 >= 1)", () => {
    const upgradeArgs = ["upgrade", "failed-upgrade", "abort-upgrade", "1", "2"];
    for (const arg of upgradeArgs) {
      const res = runScript(
        shPath,
        POSTREMOVE_PATH,
        [arg],
        ["update-desktop-database", "gtk-update-icon-cache", "update-mime-database"]
      );
      assert.equal(res.status, 0, `postremove ${arg} failed: ${res.stderr}`);
      assert.deepEqual(
        res.calls,
        [],
        `postremove ${arg} should skip removal cleanup on upgrade`
      );
    }
  });

  it("postremove refreshes caches on .deb remove/purge and .rpm final removal ($1 == 0)", () => {
    const removalArgs = ["remove", "purge", "0", "1.2.0-1"];
    for (const arg of removalArgs) {
      const res = runScript(
        shPath,
        POSTREMOVE_PATH,
        [arg],
        ["update-desktop-database", "gtk-update-icon-cache", "update-mime-database"]
      );
      assert.equal(res.status, 0, `postremove ${arg} failed: ${res.stderr}`);
      assert.deepEqual(res.calls, [
        "update-desktop-database -q /usr/share/applications",
        "gtk-update-icon-cache -f -t -q /usr/share/icons/hicolor",
        "update-mime-database -n /usr/share/mime",
      ]);
    }
  });
});
