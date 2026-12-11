import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build } from "vite";
import {
  isStableVersionTag,
  parseReleaseAssetVersion,
  releaseAssetName,
  releaseMarker,
  stageGithubReleases,
  stageReleaseAssets,
} from "../scripts/stage-releases.mjs";
import { ensureReleaseAsset } from "../scripts/ensure-release-asset.mjs";
import { validateReleaseTag } from "../scripts/verify-release-tag.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const sassBin = join(root, "node_modules", ".bin", "sass");
const sourceEntry = join(root, "src", "scss", "solstice.scss");
const distDir = join(root, "dist");
const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";

function workflowJobSection(workflow, jobName, nextJobName) {
  const start = workflow.indexOf(`\n  ${jobName}:`);
  assert.notEqual(start, -1, `Missing workflow job ${jobName}`);
  const section = workflow.slice(start + 1);
  if (!nextJobName) return section;

  const end = section.indexOf(`\n  ${nextJobName}:`);
  assert.notEqual(end, -1, `Missing workflow job ${nextJobName}`);
  return section.slice(0, end);
}

test("source SCSS compiles with representative theme styles", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "solstice-source-"));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));

  const outputPath = join(tempDir, "solstice.css");
  execFileSync(
    sassBin,
    [
      "--load-path=./node_modules/",
      sourceEntry,
      outputPath,
      "--style=compressed",
      "--no-source-map",
    ],
    { cwd: root, stdio: "pipe" },
  );

  const css = readFileSync(outputPath, "utf8");
  assert.match(css, /\.btn-primary\{/);
});
test("npm run build emits exactly the demo HTML and minified theme CSS", () => {
  execFileSync(npmBin, ["run", "build"], { cwd: root, stdio: "pipe" });

  assert.deepEqual(readdirSync(distDir).sort(), [
    "index.html",
    "solstice.min.css",
  ]);

  const html = readFileSync(join(distDir, "index.html"), "utf8");
  assert.match(html, /href="[^"]*solstice\.min\.css"/);
  assert.doesNotMatch(html, /src\/scss/);
  assert.ok(!html.includes("__SOLSTICE_VERSION__"));

  const { version } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const versionedCdnUrl = `https://white-pond-06f7a571e.5.azurestaticapps.net/solstice-theme@${version}/solstice.min.css`;
  assert.ok(html.includes(versionedCdnUrl));
  assert.ok(
    html.includes(`npm install github:uw-it-aca/solstice-theme#${version}`),
  );
  assert.doesNotMatch(
    html,
    /https:\/\/white-pond-06f7a571e\.5\.azurestaticapps\.net\/solstice\.min\.css/,
  );

  const css = readFileSync(join(distDir, "solstice.min.css"), "utf8");
  assert.match(css, /\.btn-primary\{/);
  assert.doesNotMatch(css, /sourceMappingURL/);
});
test("packed theme supports the legacy Vite SCSS import and CSS export", async (t) => {
  execFileSync(npmBin, ["run", "build"], { cwd: root, stdio: "pipe" });

  const packDir = mkdtempSync(join(tmpdir(), "solstice-pack-"));
  t.after(() => rmSync(packDir, { recursive: true, force: true }));

  execFileSync(
    npmBin,
    ["pack", "--ignore-scripts", "--pack-destination", packDir],
    { cwd: root, stdio: "pipe" },
  );

  const packageJson = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const tarballPath = join(
    packDir,
    `${packageJson.name}-${packageJson.version}.tgz`,
  );
  assert.ok(existsSync(tarballPath), "npm pack did not create the tarball");

  const archiveEntries = execFileSync("tar", ["-tf", tarballPath], {
    encoding: "utf8",
  });
  const packedPaths = new Set(
    archiveEntries
      .split(/\r?\n/)
      .filter(Boolean)
      .map((entry) => entry.replace(/^package\//, "")),
  );

  for (const expectedPath of [
    "src/scss/solstice.scss",
    "src/scss/_colors.scss",
    "src/scss/_variables.scss",
    "src/scss/_utilities.scss",
    "src/scss/_custom.scss",
    "dist/solstice.min.css",
  ]) {
    assert.ok(
      packedPaths.has(expectedPath),
      `Missing ${expectedPath} from package`,
    );
  }
  assert.ok(!packedPaths.has("dist/index.html"));
  assert.ok(!packedPaths.has("dist/solstice.css.map"));

  const consumerDir = mkdtempSync(join(root, ".solstice-consumer-"));
  t.after(() => rmSync(consumerDir, { recursive: true, force: true }));
  writeFileSync(
    join(consumerDir, "package.json"),
    JSON.stringify({
      name: "solstice-consumer",
      private: true,
      type: "module",
    }),
  );

  execFileSync(
    npmBin,
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", tarballPath],
    { cwd: consumerDir, stdio: "pipe" },
  );

  const consumerRequire = createRequire(join(consumerDir, "package.json"));
  assert.equal(
    consumerRequire.resolve("solstice-theme/dist/solstice.scss"),
    join(
      consumerDir,
      "node_modules",
      "solstice-theme",
      "src",
      "scss",
      "solstice.scss",
    ),
  );
  assert.equal(
    consumerRequire.resolve("solstice-theme/dist/solstice.min.css"),
    join(
      consumerDir,
      "node_modules",
      "solstice-theme",
      "dist",
      "solstice.min.css",
    ),
  );

  mkdirSync(join(consumerDir, "src"));
  writeFileSync(
    join(consumerDir, "src", "main.js"),
    'import "solstice-theme/dist/solstice.scss";\n',
  );
  writeFileSync(
    join(consumerDir, "index.html"),
    '<!doctype html><html><head><title>Consumer</title></head><body><script type="module" src="/src/main.js"></script></body></html>\n',
  );

  await build({
    root: consumerDir,
    configFile: false,
    logLevel: "silent",
    build: {
      outDir: "dist",
      emptyOutDir: true,
    },
  });

  const consumerDist = join(consumerDir, "dist");
  const cssFile = readdirSync(consumerDist, { recursive: true }).find((file) =>
    file.endsWith(".css"),
  );
  assert.ok(cssFile, "The consumer build did not emit CSS");
  const css = readFileSync(join(consumerDist, cssFile), "utf8");
  assert.match(css, /\.btn-primary\{/);
});
test("versioned CSS is created only by the release build", (t) => {
  execFileSync(npmBin, ["run", "build"], { cwd: root, stdio: "pipe" });
  assert.deepEqual(readdirSync(distDir).sort(), [
    "index.html",
    "solstice.min.css",
  ]);

  execFileSync(npmBin, ["run", "build:release"], {
    cwd: root,
    stdio: "pipe",
  });

  const { version } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const versionedDir = `solstice-theme@${version}`;
  assert.deepEqual(
    readdirSync(distDir).sort(),
    ["index.html", "solstice.min.css", versionedDir].sort(),
  );
  assert.deepEqual(
    readFileSync(join(distDir, versionedDir, "solstice.min.css")),
    readFileSync(join(distDir, "solstice.min.css")),
  );
  assert.ok(
    !readdirSync(distDir).some((entry) =>
      /^solstice-.*\.min\.css$/.test(entry),
    ),
    "The old versioned CSS filename must not be emitted",
  );

  const packDir = mkdtempSync(join(tmpdir(), "solstice-release-pack-"));
  t.after(() => rmSync(packDir, { recursive: true, force: true }));
  execFileSync(
    npmBin,
    ["pack", "--ignore-scripts", "--pack-destination", packDir],
    { cwd: root, stdio: "pipe" },
  );
  const tarballPath = join(packDir, `solstice-theme-${version}.tgz`);
  const packedPaths = new Set(
    execFileSync("tar", ["-tf", tarballPath], { encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean)
      .map((entry) => entry.replace(/^package\//, "")),
  );
  assert.ok(packedPaths.has(`dist/${versionedDir}/solstice.min.css`));
  assert.ok(!packedPaths.has("dist/index.html"));

  execFileSync(process.execPath, [join(root, "scripts", "prepare.mjs")], {
    cwd: root,
    env: { ...process.env, npm_command: "pack" },
    stdio: "pipe",
  });
  assert.ok(
    existsSync(join(distDir, versionedDir, "solstice.min.css")),
    "npm pack preparation must preserve release artifacts",
  );

  execFileSync(npmBin, ["run", "build"], { cwd: root, stdio: "pipe" });
  assert.deepEqual(readdirSync(distDir).sort(), [
    "index.html",
    "solstice.min.css",
  ]);
});
test("package.json and package-lock.json versions stay together", () => {
  const packageJson = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const packageLock = JSON.parse(
    readFileSync(join(root, "package-lock.json"), "utf8"),
  );
  const gitignore = readFileSync(join(root, ".gitignore"), "utf8");

  assert.doesNotMatch(
    gitignore,
    /^package-lock\.json$/m,
    "The lockfile must be tracked so release versions stay reproducible",
  );
  assert.equal(packageLock.version, packageJson.version);
  assert.equal(packageLock.packages[""].version, packageJson.version);
  assert.equal(packageLock.packages[""].name, packageJson.name);
});

test("release assets restore version directories without changing stable files", (t) => {
  const outputDir = mkdtempSync(join(tmpdir(), "solstice-stage-output-"));
  const assetDir = mkdtempSync(join(tmpdir(), "solstice-stage-assets-"));
  t.after(() => {
    rmSync(outputDir, { recursive: true, force: true });
    rmSync(assetDir, { recursive: true, force: true });
  });

  writeFileSync(join(outputDir, "index.html"), "stable demo");
  writeFileSync(join(outputDir, "solstice.min.css"), "stable css");
  writeFileSync(
    join(assetDir, "solstice-theme@1.0.8.min.css"),
    "release 1.0.8",
  );
  writeFileSync(
    join(assetDir, "solstice-theme@1.0.9.min.css"),
    "release 1.0.9",
  );

  assert.deepEqual(stageReleaseAssets({ assetDir, outputDir }), [
    "1.0.8",
    "1.0.9",
  ]);
  assert.deepEqual(readdirSync(outputDir).sort(), [
    "index.html",
    "solstice-theme@1.0.8",
    "solstice-theme@1.0.9",
    "solstice.min.css",
  ]);
  assert.equal(
    readFileSync(
      join(outputDir, "solstice-theme@1.0.8", "solstice.min.css"),
      "utf8",
    ),
    "release 1.0.8",
  );
  assert.equal(
    readFileSync(
      join(outputDir, "solstice-theme@1.0.9", "solstice.min.css"),
      "utf8",
    ),
    "release 1.0.9",
  );
  assert.equal(
    readFileSync(join(outputDir, "solstice.min.css"), "utf8"),
    "stable css",
  );
  assert.equal(
    readFileSync(join(outputDir, "index.html"), "utf8"),
    "stable demo",
  );

  assert.deepEqual(stageReleaseAssets({ assetDir, outputDir }), [
    "1.0.8",
    "1.0.9",
  ]);
});

test("release asset names accept only stable versions and prevent unsafe paths", () => {
  assert.equal(isStableVersionTag("1.0.9"), true);
  assert.equal(isStableVersionTag("v1.0.9"), false);
  assert.equal(isStableVersionTag("1.0"), false);
  assert.equal(isStableVersionTag("1.0.9-rc.1"), false);
  assert.equal(releaseAssetName("1.0.9"), "solstice-theme@1.0.9.min.css");

  for (const fileName of [
    "solstice-theme@1.0.min.css",
    "solstice-theme@v1.0.9.min.css",
    "solstice-theme@../../evil.min.css",
    "solstice-theme@1.0.9/evil.min.css",
    "solstice-theme@1.0.9.min.css/evil",
  ]) {
    assert.throws(
      () => parseReleaseAssetVersion(fileName),
      /Invalid release asset name/,
    );
  }
});

test("invalid or incomplete release assets fail before changing output", (t) => {
  const outputDir = mkdtempSync(join(tmpdir(), "solstice-stage-output-"));
  const assetDir = mkdtempSync(join(tmpdir(), "solstice-stage-assets-"));
  t.after(() => {
    rmSync(outputDir, { recursive: true, force: true });
    rmSync(assetDir, { recursive: true, force: true });
  });

  writeFileSync(join(outputDir, "solstice.min.css"), "stable css");
  const resetAssets = () => {
    rmSync(assetDir, { recursive: true, force: true });
    mkdirSync(assetDir);
  };

  writeFileSync(
    join(assetDir, "solstice-theme@1.0.9.min.css"),
    "valid release",
  );
  writeFileSync(join(assetDir, "solstice-theme@1.0.min.css"), "invalid");
  assert.throws(
    () => stageReleaseAssets({ assetDir, outputDir }),
    /Invalid release asset name/,
  );
  assert.deepEqual(readdirSync(outputDir), ["solstice.min.css"]);

  resetAssets();
  writeFileSync(join(assetDir, "solstice-theme@1.0.9.min.css"), "");
  assert.throws(
    () => stageReleaseAssets({ assetDir, outputDir }),
    /Release asset is empty/,
  );

  resetAssets();
  mkdirSync(join(assetDir, "duplicate"));
  writeFileSync(join(assetDir, "solstice-theme@1.0.9.min.css"), "first copy");
  writeFileSync(
    join(assetDir, "duplicate", "solstice-theme@1.0.9.min.css"),
    "second copy",
  );
  assert.throws(
    () => stageReleaseAssets({ assetDir, outputDir }),
    /Duplicate release asset/,
  );

  resetAssets();
  assert.throws(
    () => stageReleaseAssets({ assetDir, outputDir }),
    /No release assets found/,
  );
  assert.deepEqual(readdirSync(outputDir), ["solstice.min.css"]);
});

test("GitHub release staging rejects a published release without its CSS asset", (t) => {
  const outputDir = mkdtempSync(join(tmpdir(), "solstice-stage-output-"));
  t.after(() => rmSync(outputDir, { recursive: true, force: true }));
  writeFileSync(join(outputDir, "solstice.min.css"), "stable css");

  const runGhCommand = (args) => {
    if (args[0] === "release" && args[1] === "list") {
      return JSON.stringify([
        {
          tagName: "1.0.9",
          isDraft: false,
          isPrerelease: false,
        },
      ]);
    }
    if (args[0] === "release" && args[1] === "view") {
      return JSON.stringify({
        body: releaseMarker,
        isDraft: false,
        isPrerelease: false,
        assets: [],
      });
    }
    if (args[0] === "release" && args[1] === "download") {
      return "";
    }
    throw new Error(`Unexpected gh invocation: ${args.join(" ")}`);
  };

  assert.throws(
    () => stageGithubReleases({ outputDir, runGhCommand }),
    /Published release 1\.0\.9 must include the asset solstice-theme@1\.0\.9\.min\.css/,
  );
  assert.deepEqual(readdirSync(outputDir), ["solstice.min.css"]);
});

test("legacy GitHub releases without the release marker are ignored", (t) => {
  const outputDir = mkdtempSync(join(tmpdir(), "solstice-stage-output-"));
  t.after(() => rmSync(outputDir, { recursive: true, force: true }));
  writeFileSync(join(outputDir, "solstice.min.css"), "stable css");

  const runGhCommand = (args) => {
    if (args[0] === "release" && args[1] === "list") {
      return JSON.stringify([
        { tagName: "1.0.8", isDraft: false, isPrerelease: false },
      ]);
    }
    if (args[0] === "release" && args[1] === "view") {
      return JSON.stringify({
        body: "",
        isDraft: false,
        isPrerelease: false,
        assets: [],
      });
    }
    throw new Error(`Unexpected gh invocation: ${args.join(" ")}`);
  };

  assert.deepEqual(stageGithubReleases({ outputDir, runGhCommand }), []);
  assert.deepEqual(readdirSync(outputDir), ["solstice.min.css"]);
});
test("release tags must be stable and match the package version", () => {
  assert.equal(validateReleaseTag({ tag: "1.0.9", version: "1.0.9" }), "1.0.9");
  assert.throws(
    () => validateReleaseTag({ tag: "v1.0.9", version: "1.0.9" }),
    /stable semantic versioning/,
  );
  assert.throws(
    () => validateReleaseTag({ tag: "1.0.9-rc.1", version: "1.0.9-rc.1" }),
    /stable semantic versioning/,
  );
  assert.throws(
    () => validateReleaseTag({ tag: "1.0.10", version: "1.0.9" }),
    /does not match package\.json version 1\.0\.9/,
  );
});

test("published releases are adopted with an immutable asset and archive marker", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "solstice-adopt-"));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));
  const cssPath = join(tempDir, "solstice.min.css");
  writeFileSync(cssPath, "release css");

  const releaseBody = "# 1.0.9\n\nManual release notes.\n";
  let uploadedAsset;
  let editedNotes;
  const runGhCommand = (args) => {
    if (args[0] === "release" && args[1] === "list") {
      return JSON.stringify([
        { tagName: "1.0.9", isDraft: false, isPrerelease: false },
      ]);
    }
    if (args[0] === "release" && args[1] === "view") {
      return JSON.stringify({ body: releaseBody, assets: [] });
    }
    if (args[0] === "release" && args[1] === "upload") {
      uploadedAsset = {
        args,
        contents: readFileSync(args[3], "utf8"),
      };
      return "";
    }
    if (args[0] === "release" && args[1] === "edit") {
      const notesFlag = args.indexOf("--notes-file");
      assert.notEqual(notesFlag, -1, "Release notes must be updated in place");
      editedNotes = readFileSync(args[notesFlag + 1], "utf8");
      return "";
    }
    throw new Error(`Unexpected gh invocation: ${args.join(" ")}`);
  };

  assert.deepEqual(
    ensureReleaseAsset({ tag: "1.0.9", cssPath, runGhCommand }),
    {
      assetName: "solstice-theme@1.0.9.min.css",
      assetAdded: true,
      markerAdded: true,
    },
  );

  assert.deepEqual(uploadedAsset.args.slice(0, 3), [
    "release",
    "upload",
    "1.0.9",
  ]);
  assert.equal(basename(uploadedAsset.args[3]), "solstice-theme@1.0.9.min.css");
  assert.equal(uploadedAsset.contents, "release css");
  assert.ok(!uploadedAsset.args.includes("--clobber"));
  assert.equal(
    editedNotes,
    `${releaseBody}\n${releaseMarker}\n`,
    "Existing release notes must be preserved and the marker appended once",
  );
});

test("release adoption only adds the missing asset or marker", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "solstice-adopt-"));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));
  const cssPath = join(tempDir, "solstice.min.css");
  writeFileSync(cssPath, "release css");

  const release = (body, assets) => {
    const calls = [];
    const runGhCommand = (args) => {
      if (args[0] === "release" && args[1] === "list") {
        return JSON.stringify([
          { tagName: "1.0.9", isDraft: false, isPrerelease: false },
        ]);
      }
      if (args[0] === "release" && args[1] === "view") {
        return JSON.stringify({ body, assets });
      }
      if (
        args[0] === "release" &&
        (args[1] === "upload" || args[1] === "edit")
      ) {
        calls.push(args[1]);
        return "";
      }
      throw new Error(`Unexpected gh invocation: ${args.join(" ")}`);
    };
    return { calls, runGhCommand };
  };

  const missingAsset = release(`Notes\n\n${releaseMarker}\n`, []);
  assert.deepEqual(
    ensureReleaseAsset({
      tag: "1.0.9",
      cssPath,
      runGhCommand: missingAsset.runGhCommand,
    }),
    {
      assetName: "solstice-theme@1.0.9.min.css",
      assetAdded: true,
      markerAdded: false,
    },
  );
  assert.deepEqual(missingAsset.calls, ["upload"]);

  const missingMarker = release("Notes", [
    { name: "solstice-theme@1.0.9.min.css" },
  ]);
  assert.deepEqual(
    ensureReleaseAsset({
      tag: "1.0.9",
      cssPath,
      runGhCommand: missingMarker.runGhCommand,
    }),
    {
      assetName: "solstice-theme@1.0.9.min.css",
      assetAdded: false,
      markerAdded: true,
    },
  );
  assert.deepEqual(missingMarker.calls, ["edit"]);

  const complete = release(`Notes\n\n${releaseMarker}\n`, [
    { name: "solstice-theme@1.0.9.min.css" },
  ]);
  assert.deepEqual(
    ensureReleaseAsset({
      tag: "1.0.9",
      cssPath,
      runGhCommand: complete.runGhCommand,
    }),
    {
      assetName: "solstice-theme@1.0.9.min.css",
      assetAdded: false,
      markerAdded: false,
    },
  );
  assert.deepEqual(complete.calls, []);
});

test("release adoption requires an existing published stable release", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "solstice-adopt-"));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));
  const cssPath = join(tempDir, "solstice.min.css");
  writeFileSync(cssPath, "release css");

  const missingReleaseRun = (args) => {
    if (args[0] === "release" && args[1] === "list") {
      return JSON.stringify([]);
    }
    throw new Error(`Unexpected gh invocation: ${args.join(" ")}`);
  };
  assert.throws(
    () =>
      ensureReleaseAsset({
        tag: "1.0.9",
        cssPath,
        runGhCommand: missingReleaseRun,
      }),
    /was not found; create and publish/,
  );

  for (const release of [
    { tagName: "1.0.9", isDraft: true, isPrerelease: false },
    { tagName: "1.0.9", isDraft: false, isPrerelease: true },
  ]) {
    const releaseRun = () => JSON.stringify([release]);
    assert.throws(
      () =>
        ensureReleaseAsset({ tag: "1.0.9", cssPath, runGhCommand: releaseRun }),
      /draft or prerelease/,
    );
  }

  assert.throws(
    () =>
      ensureReleaseAsset({
        tag: "v1.0.9",
        cssPath,
        runGhCommand: missingReleaseRun,
      }),
    /Invalid release tag/,
  );
});
test("an adopted release is staged while legacy releases stay ignored", (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), "solstice-release-flow-"));
  t.after(() => rmSync(tempDir, { recursive: true, force: true }));

  const cssPath = join(tempDir, "solstice.min.css");
  writeFileSync(cssPath, "release css");
  const outputDir = join(tempDir, "dist");
  mkdirSync(outputDir);
  writeFileSync(join(outputDir, "solstice.min.css"), "stable css");

  const releases = [
    { tagName: "1.0.8", isDraft: false, isPrerelease: false },
    { tagName: "1.0.9", isDraft: false, isPrerelease: false },
  ];
  const releaseDetails = {
    "1.0.8": {
      body: "",
      isDraft: false,
      isPrerelease: false,
      assets: [{ name: "solstice-theme@1.0.8.min.css" }],
    },
    "1.0.9": {
      body: "Manual release notes",
      isDraft: false,
      isPrerelease: false,
      assets: [],
    },
  };
  let uploadedCss;

  const runGhCommand = (args) => {
    const [command, action, tag] = args;
    if (command === "release" && action === "list") {
      return JSON.stringify(releases);
    }
    if (command === "release" && action === "view") {
      return JSON.stringify(releaseDetails[tag]);
    }
    if (command === "release" && action === "upload") {
      assert.equal(tag, "1.0.9");
      uploadedCss = readFileSync(args[3], "utf8");
      releaseDetails[tag].assets.push({ name: basename(args[3]) });
      return "";
    }
    if (command === "release" && action === "edit") {
      const notesFlag = args.indexOf("--notes-file");
      assert.notEqual(notesFlag, -1);
      releaseDetails[tag].body = readFileSync(args[notesFlag + 1], "utf8");
      return "";
    }
    if (command === "release" && action === "download") {
      assert.equal(tag, "1.0.9");
      const destination = args[args.indexOf("--dir") + 1];
      mkdirSync(destination, { recursive: true });
      writeFileSync(
        join(destination, "solstice-theme@1.0.9.min.css"),
        uploadedCss,
      );
      return "";
    }
    throw new Error(`Unexpected gh invocation: ${args.join(" ")}`);
  };

  assert.deepEqual(
    ensureReleaseAsset({ tag: "1.0.9", cssPath, runGhCommand }),
    {
      assetName: "solstice-theme@1.0.9.min.css",
      assetAdded: true,
      markerAdded: true,
    },
  );
  assert.deepEqual(stageGithubReleases({ outputDir, runGhCommand }), ["1.0.9"]);
  assert.equal(
    readFileSync(
      join(outputDir, "solstice-theme@1.0.9", "solstice.min.css"),
      "utf8",
    ),
    "release css",
  );
  assert.ok(!existsSync(join(outputDir, "solstice-theme@1.0.8")));
});

test("CI tests develop and main pushes and deploys only staging and PR previews", () => {
  const siteWorkflow = readFileSync(
    join(root, ".github", "workflows", "preview.yml"),
    "utf8",
  );

  assert.match(siteWorkflow, /push:\n\s+branches: \[main, develop\]/);
  assert.match(siteWorkflow, /pull_request:\n\s+branches: \[main, develop\]/);

  const testJob = workflowJobSection(siteWorkflow, "test", "deploy_staging");
  assert.match(testJob, /npm run oxfmt:check/);
  assert.match(testJob, /npm test/);

  const staging = workflowJobSection(
    siteWorkflow,
    "deploy_staging",
    "deploy_preview",
  );
  assert.match(staging, /needs: test/);
  assert.match(
    staging,
    /if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/,
  );
  assert.match(staging, /npm run build/);
  assert.match(staging, /npm run release:stage/);
  assert.match(staging, /GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.match(staging, /GH_REPO: \$\{\{ github\.repository \}\}/);
  assert.match(staging, /Azure\/static-web-apps-deploy@v1/);
  assert.match(staging, /deployment_environment: staging/);

  const preview = workflowJobSection(
    siteWorkflow,
    "deploy_preview",
    "close_pull_request_job",
  );
  assert.match(preview, /needs: test/);
  assert.match(
    preview,
    /if: github\.event_name == 'pull_request' && github\.base_ref == 'main' && github\.event\.action != 'closed'/,
  );
  assert.match(preview, /pull-requests: write/);
  assert.match(preview, /Azure\/static-web-apps-deploy@v1/);
  assert.doesNotMatch(preview, /deployment_environment:/);

  assert.match(siteWorkflow, /close_pull_request_job:/);
  assert.match(siteWorkflow, /action: "close"/);
  assert.doesNotMatch(preview, /npm run release:stage/);
});

test("stable tag pushes validate, test, and build without releasing or deploying", () => {
  const validationWorkflow = readFileSync(
    join(root, ".github", "workflows", "release-validate.yml"),
    "utf8",
  );
  const releaseWorkflow = readFileSync(
    join(root, ".github", "workflows", "release.yml"),
    "utf8",
  );

  assert.match(validationWorkflow, /push:\n\s+tags: \["\*\.\*\.\*"\]/);
  assert.match(validationWorkflow, /permissions:\n\s+contents: read/);
  assert.doesNotMatch(releaseWorkflow, /^\s+push:/m);

  const validate = workflowJobSection(validationWorkflow, "validate_tag");
  assert.match(validate, /TAG_NAME: \$\{\{ github\.ref_name \}\}/);
  assert.match(validate, /node scripts\/verify-release-tag\.mjs "\$TAG_NAME"/);
  assert.match(validate, /npm run oxfmt:check/);
  assert.match(validate, /npm test/);
  assert.match(validate, /npm run build:release/);
  assert.doesNotMatch(validate, /Azure\/static-web-apps-deploy/);
  assert.doesNotMatch(validate, /ensure-release-asset/);
  assert.doesNotMatch(validate, /npm run release:stage/);
  assert.doesNotMatch(validate, /gh release/);
  assert.doesNotMatch(validationWorkflow, /contents: write/);
});

test("published stable releases alone are adopted and deployed to production", () => {
  const releaseWorkflow = readFileSync(
    join(root, ".github", "workflows", "release.yml"),
    "utf8",
  );

  assert.match(releaseWorkflow, /release:\n\s+types: \[published\]/);

  const publish = workflowJobSection(releaseWorkflow, "publish_and_deploy");
  assert.match(publish, /if:.*github\.event_name == 'release'/);
  assert.match(publish, /github\.event\.action == 'published'/);
  assert.match(publish, /!github\.event\.release\.draft/);
  assert.match(publish, /!github\.event\.release\.prerelease/);
  assert.match(publish, /permissions:\n\s+contents: write/);
  assert.match(
    publish,
    /concurrency:[\s\S]*group: solstice-deploy-refs\/heads\/main/,
  );
  assert.match(publish, /cancel-in-progress: false/);
  assert.match(
    publish,
    /RELEASE_TAG: \$\{\{ github\.event\.release\.tag_name \}\}/,
  );
  assert.match(publish, /ref: refs\/tags\/\$\{\{ env\.RELEASE_TAG \}\}/);
  assert.match(
    publish,
    /node scripts\/verify-release-tag\.mjs "\$RELEASE_TAG"/,
  );
  assert.match(
    publish,
    /node scripts\/ensure-release-asset\.mjs --tag "\$RELEASE_TAG"/,
  );
  assert.doesNotMatch(
    publish,
    /run:[^\n]*\$\{\{ github\.event\.release\.tag_name \}\}/,
  );
  assert.match(publish, /npm run build:release/);
  assert.match(publish, /npm run release:stage/);
  assert.match(publish, /Azure\/static-web-apps-deploy@v1/);
  assert.match(publish, /skip_app_build: true/);
  assert.doesNotMatch(publish, /app_build_command/);
  assert.doesNotMatch(publish, /deployment_environment:/);

  assert.ok(
    publish.indexOf("node scripts/ensure-release-asset.mjs") <
      publish.indexOf("npm run release:stage"),
    "The release must be adopted before staging the archive",
  );
  assert.ok(
    publish.indexOf("npm run release:stage") <
      publish.indexOf("Azure/static-web-apps-deploy"),
    "The archive must be staged before deployment",
  );
});

test("release staging CLI restores local assets into a build directory", (t) => {
  const outputDir = mkdtempSync(join(tmpdir(), "solstice-stage-output-"));
  const assetDir = mkdtempSync(join(tmpdir(), "solstice-stage-assets-"));
  t.after(() => {
    rmSync(outputDir, { recursive: true, force: true });
    rmSync(assetDir, { recursive: true, force: true });
  });

  writeFileSync(join(outputDir, "solstice.min.css"), "stable css");
  writeFileSync(join(assetDir, "solstice-theme@1.0.9.min.css"), "release css");

  execFileSync(
    process.execPath,
    [
      join(root, "scripts", "stage-releases.mjs"),
      "--asset-dir",
      assetDir,
      "--output-dir",
      outputDir,
    ],
    { cwd: root, stdio: "pipe" },
  );

  assert.equal(
    readFileSync(
      join(outputDir, "solstice-theme@1.0.9", "solstice.min.css"),
      "utf8",
    ),
    "release css",
  );
});
