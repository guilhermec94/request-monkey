import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  applyVersionToFiles,
  computeNextVersion,
  parseSemver,
  readCurrentVersion,
} from "./bump-version.mjs";

function createTempRepoFixture(version = "0.1.0") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rm-bump-test-"));

  const files = {
    "build/config.yml": [
      "version: '3'",
      "info:",
      '  productName: "RequestMonkey"',
      `  version: "${version}" # The application version`,
      "",
    ].join("\n"),
    "build/windows/info.json": JSON.stringify(
      {
        fixed: {
          file_version: version,
          product_version: version,
        },
        info: {
          "0409": {
            FileVersion: version,
            ProductVersion: version,
            ProductName: "RequestMonkey",
          },
        },
      },
      null,
      "\t"
    ),
    "build/windows/nsis/wails_tools.nsh": [
      "!ifndef INFO_PRODUCTVERSION",
      `    !define INFO_PRODUCTVERSION "${version}"`,
      "!endif",
      "",
    ].join("\n"),
    "build/darwin/Info.plist": [
      "<plist>",
      "  <dict>",
      "    <key>CFBundleVersion</key>",
      `      <string>${version}</string>`,
      "    <key>CFBundleShortVersionString</key>",
      `      <string>${version}</string>`,
      "  </dict>",
      "</plist>",
    ].join("\n"),
    "build/darwin/Info.dev.plist": [
      "<plist>",
      "  <dict>",
      "    <key>CFBundleVersion</key>",
      `      <string>${version}</string>`,
      "    <key>CFBundleShortVersionString</key>",
      `      <string>${version}</string>`,
      "  </dict>",
      "</plist>",
    ].join("\n"),
    "build/linux/nfpm/nfpm.yaml": [
      'name: "request-monkey"',
      `version: "${version}"`,
      "",
    ].join("\n"),
    "frontend/package.json":
      JSON.stringify(
        {
          name: "request-monkey-frontend",
          version,
        },
        null,
        2
      ) + "\n",
    "frontend/package-lock.json":
      JSON.stringify(
        {
          name: "request-monkey-frontend",
          version,
          lockfileVersion: 3,
          packages: {
            "": {
              name: "request-monkey-frontend",
              version,
            },
          },
        },
        null,
        2
      ) + "\n",
  };

  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(dir, ...relPath.split("/"));
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, "utf8");
  }

  return dir;
}

describe("parseSemver", () => {
  it("parses plain, v-prefixed, and prerelease semver strings", () => {
    assert.deepEqual(parseSemver("1.2.3"), {
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: "",
      core: "1.2.3",
      version: "1.2.3",
    });
    assert.deepEqual(parseSemver("v2.0.0-beta.1"), {
      major: 2,
      minor: 0,
      patch: 0,
      prerelease: "beta.1",
      core: "2.0.0",
      version: "2.0.0-beta.1",
    });
  });

  it("rejects malformed versions", () => {
    assert.throws(() => parseSemver("1.2"), /Invalid semantic version/);
    assert.throws(() => parseSemver("01.2.3"), /Invalid semantic version/);
    assert.throws(() => parseSemver("latest"), /Invalid semantic version/);
    assert.throws(() => parseSemver(""), /Invalid semantic version/);
  });
});

describe("computeNextVersion", () => {
  it("computes patch, minor, major, custom, and direct versions", () => {
    assert.equal(computeNextVersion("0.1.0", "patch").version, "0.1.1");
    assert.equal(computeNextVersion("0.1.9", "minor").version, "0.2.0");
    assert.equal(computeNextVersion("0.9.4", "major").version, "1.0.0");
    assert.equal(
      computeNextVersion("0.1.0", "custom", "v1.0.0-rc.1").version,
      "1.0.0-rc.1"
    );
    assert.equal(computeNextVersion("0.1.0", "1.5.0").version, "1.5.0");
  });

  it("rejects missing custom version", () => {
    assert.throws(
      () => computeNextVersion("0.1.0", "custom", ""),
      /Explicit version is required/
    );
  });
});

describe("applyVersionToFiles", () => {
  it("updates all build and frontend manifests consistently, including prereleases", () => {
    const dir = createTempRepoFixture("0.1.0");
    try {
      assert.equal(readCurrentVersion(dir), "0.1.0");

      const result = applyVersionToFiles(dir, "v1.2.3-rc.1");
      assert.equal(result.version, "1.2.3-rc.1");
      assert.equal(result.core, "1.2.3");
      assert.equal(readCurrentVersion(dir), "1.2.3-rc.1");

      const winInfo = JSON.parse(
        fs.readFileSync(path.join(dir, "build/windows/info.json"), "utf8")
      );
      assert.equal(winInfo.fixed.file_version, "1.2.3");
      assert.equal(winInfo.fixed.product_version, "1.2.3");
      assert.equal(winInfo.info["0409"].FileVersion, "1.2.3-rc.1");
      assert.equal(winInfo.info["0409"].ProductVersion, "1.2.3-rc.1");

      const nsisTools = fs.readFileSync(
        path.join(dir, "build/windows/nsis/wails_tools.nsh"),
        "utf8"
      );
      assert.match(nsisTools, /!define INFO_PRODUCTVERSION "1\.2\.3"/);

      const plist = fs.readFileSync(
        path.join(dir, "build/darwin/Info.plist"),
        "utf8"
      );
      assert.match(plist, /<key>CFBundleVersion<\/key>\s*<string>1\.2\.3-rc\.1<\/string>/);
      assert.match(
        plist,
        /<key>CFBundleShortVersionString<\/key>\s*<string>1\.2\.3-rc\.1<\/string>/
      );

      const nfpm = fs.readFileSync(
        path.join(dir, "build/linux/nfpm/nfpm.yaml"),
        "utf8"
      );
      assert.match(nfpm, /^version: "1\.2\.3-rc\.1"$/m);

      const pkg = JSON.parse(
        fs.readFileSync(path.join(dir, "frontend/package.json"), "utf8")
      );
      assert.equal(pkg.version, "1.2.3-rc.1");

      const lock = JSON.parse(
        fs.readFileSync(path.join(dir, "frontend/package-lock.json"), "utf8")
      );
      assert.equal(lock.version, "1.2.3-rc.1");
      assert.equal(lock.packages[""].version, "1.2.3-rc.1");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("matches and updates copies of the actual repository manifest files", () => {
    const repoRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      ".."
    );
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rm-bump-real-"));
    const relFiles = [
      "build/config.yml",
      "build/windows/info.json",
      "build/windows/nsis/wails_tools.nsh",
      "build/darwin/Info.plist",
      "build/darwin/Info.dev.plist",
      "build/linux/nfpm/nfpm.yaml",
      "frontend/package.json",
      "frontend/package-lock.json",
    ];

    try {
      for (const rel of relFiles) {
        const src = path.join(repoRoot, ...rel.split("/"));
        const dst = path.join(tempDir, ...rel.split("/"));
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      }

      const result = applyVersionToFiles(tempDir, "1.0.0");
      assert.equal(result.version, "1.0.0");
      assert.equal(readCurrentVersion(tempDir), "1.0.0");
      assert.deepEqual(result.updatedFiles, relFiles);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
