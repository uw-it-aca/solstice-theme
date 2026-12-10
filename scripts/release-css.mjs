import { copyFileSync, readFileSync } from "node:fs";

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

const source = new URL("../dist/solstice.min.css", import.meta.url);
const destination = new URL(
  `../dist/solstice-${packageJson.version}.min.css`,
  import.meta.url,
);

copyFileSync(source, destination);
console.log(`Created dist/solstice-${packageJson.version}.min.css`);
