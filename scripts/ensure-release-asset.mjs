import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  isStableVersionTag,
  releaseAssetName,
  releaseMarker,
} from "./stage-releases.mjs";

function runGh(args) {
  return execFileSync("gh", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function appendReleaseMarker(body) {
  if (body.includes(releaseMarker)) {
    return body;
  }
  if (body.length === 0) {
    return `${releaseMarker}\n`;
  }

  const separator = body.endsWith("\n\n")
    ? ""
    : body.endsWith("\n")
      ? "\n"
      : "\n\n";
  return `${body}${separator}${releaseMarker}\n`;
}

export function ensureReleaseAsset({
  tag,
  cssPath,
  repo,
  runGhCommand = runGh,
}) {
  if (!isStableVersionTag(tag)) {
    throw new Error(`Invalid release tag: ${tag}`);
  }

  const assetName = releaseAssetName(tag);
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

  const existingRelease = releases.find((release) => release.tagName === tag);
  if (!existingRelease) {
    throw new Error(
      `Release ${tag} was not found; create and publish it on GitHub before deploying`,
    );
  }
  if (existingRelease.isDraft || existingRelease.isPrerelease) {
    throw new Error(
      `Release ${tag} is a draft or prerelease; publish a stable release before deploying`,
    );
  }

  const release = JSON.parse(
    runGhCommand([
      "release",
      "view",
      tag,
      "--json",
      "body,assets",
      ...repoArgs,
    ]),
  );
  const body = typeof release.body === "string" ? release.body : "";
  const hasMarker = body.includes(releaseMarker);
  const hasAsset =
    Array.isArray(release.assets) &&
    release.assets.some((asset) => asset.name === assetName);
  const assetAdded = !hasAsset;
  const markerAdded = !hasMarker;

  if (!assetAdded && !markerAdded) {
    console.log(
      `Release ${tag} already has ${assetName} and the archive marker; leaving it unchanged`,
    );
    return { assetName, assetAdded, markerAdded };
  }

  const tempDirectory = mkdtempSync(join(tmpdir(), "solstice-release-"));

  try {
    if (assetAdded) {
      const assetPath = join(tempDirectory, assetName);
      copyFileSync(cssPath, assetPath);
      runGhCommand(["release", "upload", tag, assetPath, ...repoArgs]);
      console.log(`Added ${assetName} to release ${tag}`);
    }

    if (markerAdded) {
      const notesPath = join(tempDirectory, "release-notes.md");
      writeFileSync(notesPath, appendReleaseMarker(body));
      runGhCommand([
        "release",
        "edit",
        tag,
        "--notes-file",
        notesPath,
        ...repoArgs,
      ]);
      console.log(`Appended the Solstice archive marker to release ${tag}`);
    }
  } finally {
    rmSync(tempDirectory, { recursive: true, force: true });
  }

  return { assetName, assetAdded, markerAdded };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
) {
  const { values } = parseArgs({
    options: {
      tag: { type: "string" },
      repo: { type: "string" },
    },
  });

  const tag =
    values.tag ?? process.env.RELEASE_TAG ?? process.env.GITHUB_REF_NAME;
  if (!tag) {
    throw new Error("Usage: node scripts/ensure-release-asset.mjs --tag <tag>");
  }

  ensureReleaseAsset({
    tag,
    cssPath: resolve("dist", `solstice-theme@${tag}`, "solstice.min.css"),
    repo: values.repo ?? process.env.GH_REPO ?? process.env.GITHUB_REPOSITORY,
  });
}
