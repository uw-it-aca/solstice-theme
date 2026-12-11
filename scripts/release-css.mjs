import { copyFileSync, mkdirSync, readFileSync } from "node:fs";

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

const source = new URL("../dist/solstice.min.css", import.meta.url);
const versionedDirectory = new URL(
  `../dist/solstice-theme@${packageJson.version}/`,
  import.meta.url,
);
const destination = new URL("solstice.min.css", versionedDirectory);

mkdirSync(versionedDirectory, { recursive: true });
copyFileSync(source, destination);
console.log(
  `Created dist/solstice-theme@${packageJson.version}/solstice.min.css`,
);
