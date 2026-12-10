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
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const sassBin = join(root, "node_modules", ".bin", "sass");
const sourceEntry = join(root, "src", "scss", "solstice.scss");
const distDir = join(root, "dist");
const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";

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
test("versioned CSS is created only by the release build", () => {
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
  const versionedFile = `solstice-${version}.min.css`;
  assert.deepEqual(
    readdirSync(distDir).sort(),
    ["index.html", "solstice.min.css", versionedFile].sort(),
  );
  assert.deepEqual(
    readFileSync(join(distDir, versionedFile)),
    readFileSync(join(distDir, "solstice.min.css")),
  );

  execFileSync(npmBin, ["run", "build"], { cwd: root, stdio: "pipe" });
  assert.deepEqual(readdirSync(distDir).sort(), [
    "index.html",
    "solstice.min.css",
  ]);
});
