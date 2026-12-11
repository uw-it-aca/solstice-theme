import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const stableVersionPattern =
  "(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)";
const stableVersionRegex = new RegExp(`^${stableVersionPattern}$`);
const releaseAssetRegex = new RegExp(
  `^solstice-theme@(${stableVersionPattern})\\.min\\.css$`,
);

export const releaseMarker = "<!-- solstice-theme-release:1 -->";

export function isStableVersionTag(tag) {
  return stableVersionRegex.test(tag);
}

export function parseReleaseAssetVersion(fileName) {
  const match = releaseAssetRegex.exec(fileName);
  if (!match) {
    throw new Error(`Invalid release asset name: ${fileName}`);
  }

  return match[1];
}

export function releaseAssetName(version) {
  if (!isStableVersionTag(version)) {
    throw new Error(`Invalid stable release version: ${version}`);
  }

  return `solstice-theme@${version}.min.css`;
}

function isCandidateAsset(fileName) {
  return (
    fileName.startsWith("solstice-theme@") && fileName.endsWith(".min.css")
  );
}

function collectAssetFiles(directory) {
  const files = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectAssetFiles(path));
    } else if (entry.isFile()) {
      files.push(path);
    } else {
      throw new Error(`Unsupported release asset entry: ${path}`);
    }
  }

  return files;
}

export function stageReleaseAssets({ assetDir, outputDir }) {
  if (!existsSync(assetDir)) {
    throw new Error(`Release asset directory does not exist: ${assetDir}`);
  }
  if (!existsSync(outputDir)) {
    throw new Error(`Build output directory does not exist: ${outputDir}`);
  }

  const assets = new Map();
  for (const path of collectAssetFiles(assetDir)) {
    const fileName = basename(path);
    if (!isCandidateAsset(fileName)) continue;

    const version = parseReleaseAssetVersion(fileName);
    if (assets.has(version)) {
      throw new Error(`Duplicate release asset for version ${version}`);
    }
    if (readFileSync(path).length === 0) {
      throw new Error(`Release asset is empty: ${path}`);
    }

    assets.set(version, path);
  }

  if (assets.size === 0) {
    throw new Error(`No release assets found in ${assetDir}`);
  }

  for (const [version, source] of [...assets.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    const destinationDirectory = join(outputDir, `solstice-theme@${version}`);
    mkdirSync(destinationDirectory, { recursive: true });
    copyFileSync(source, join(destinationDirectory, "solstice.min.css"));
  }

  return [...assets.keys()].sort();
}

function runGh(args) {
  return execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function downloadGithubReleaseAssets(assetDir, repo, runGhCommand = runGh) {
  const repoArgs = repo ? ["--repo", repo] : [];
  const releases = JSON.parse(
    runGhCommand([
      "release",
      "list",
      "--limit",
      "1000",
      "--json",
      "tagName,isDraft,isPrerelease",
      ...repoArgs,
    ]),
  );

  if (!Array.isArray(releases)) {
    throw new Error("GitHub release list did not return an array");
  }

  const releaseTags = releases
    .filter(
      (release) =>
        !release.isDraft &&
        !release.isPrerelease &&
        isStableVersionTag(release.tagName),
    )
    .map((release) => release.tagName)
    .sort();

  const stagedTags = [];
  for (const tag of releaseTags) {
    const assetName = releaseAssetName(tag);
    const destination = join(assetDir, tag);
    const release = JSON.parse(
      runGhCommand([
        "release",
        "view",
        tag,
        "--json",
        "body,isDraft,isPrerelease,assets",
        ...repoArgs,
      ]),
    );

    if (!release.body?.includes(releaseMarker)) {
      console.log(`Skipping legacy release ${tag}`);
      continue;
    }
    if (
      !Array.isArray(release.assets) ||
      !release.assets.some((asset) => asset.name === assetName)
    ) {
      throw new Error(
        `Published release ${tag} must include the asset ${assetName}`,
      );
    }

    mkdirSync(destination, { recursive: true });

    try {
      runGhCommand([
        "release",
        "download",
        tag,
        "--pattern",
        assetName,
        "--dir",
        destination,
        ...repoArgs,
      ]);
    } catch (error) {
      throw new Error(
        `Published release ${tag} must include the asset ${assetName}`,
        { cause: error },
      );
    }

    if (!existsSync(join(destination, assetName))) {
      throw new Error(
        `Published release ${tag} must include the asset ${assetName}`,
      );
    }

    stagedTags.push(tag);
  }

  return stagedTags;
}

export function stageGithubReleases({ outputDir, repo, runGhCommand = runGh }) {
  const assetDir = mkdtempSync(join(tmpdir(), "solstice-release-assets-"));

  try {
    const releaseTags = downloadGithubReleaseAssets(
      assetDir,
      repo,
      runGhCommand,
    );
    if (releaseTags.length === 0) {
      console.log("No managed stable releases to stage");
      return [];
    }

    return stageReleaseAssets({ assetDir, outputDir });
  } finally {
    rmSync(assetDir, { recursive: true, force: true });
  }
}

function isMainModule() {
  return (
    process.argv[1] &&
    resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
  );
}

if (isMainModule()) {
  const { values } = parseArgs({
    options: {
      "asset-dir": { type: "string" },
      "output-dir": { type: "string", default: "dist" },
      "from-github": { type: "boolean", default: false },
      repo: { type: "string" },
    },
  });

  const outputDir = resolve(values["output-dir"]);
  let versions;

  if (values["asset-dir"]) {
    if (values["from-github"]) {
      throw new Error("Use either --asset-dir or --from-github, not both");
    }
    versions = stageReleaseAssets({
      assetDir: resolve(values["asset-dir"]),
      outputDir,
    });
  } else {
    versions = stageGithubReleases({
      outputDir,
      repo: values.repo ?? process.env.GH_REPO ?? process.env.GITHUB_REPOSITORY,
    });
  }

  if (versions.length > 0) {
    console.log(`Staged ${versions.length} release(s): ${versions.join(", ")}`);
  }
}
