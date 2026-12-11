import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
const releaseAssetPath = fileURLToPath(
  new URL(
    `../dist/solstice-theme@${version}/solstice.min.css`,
    import.meta.url,
  ),
);

// npm 10 runs `prepare` during `npm pack`, even with --ignore-scripts. Preserve
// a release built by `npm run build:release` instead of rebuilding `dist/` and
// deleting its versioned directories.
const preserveReleaseArtifact =
  process.env.npm_command === "pack" && existsSync(releaseAssetPath);

if (!preserveReleaseArtifact) {
  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  execFileSync(npmBin, ["run", "build"], { stdio: "inherit" });
}
