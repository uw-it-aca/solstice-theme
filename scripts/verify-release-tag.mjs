import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isStableVersionTag } from "./stage-releases.mjs";

export function validateReleaseTag({ tag, version }) {
  if (!isStableVersionTag(tag)) {
    throw new Error(
      `Release tag ${tag} must use stable semantic versioning, for example 1.0.9`,
    );
  }
  if (tag !== version) {
    throw new Error(
      `Release tag ${tag} does not match package.json version ${version}`,
    );
  }

  return tag;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
) {
  const { version } = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  );
  const tag =
    process.argv[2] ?? process.env.RELEASE_TAG ?? process.env.GITHUB_REF_NAME;
  validateReleaseTag({ tag, version });
  console.log(`Release tag ${tag} matches package.json`);
}
