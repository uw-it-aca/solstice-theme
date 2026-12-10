# solstice-theme

UW-IT Solstice theme for Bootstrap

## Source layout

Editable theme source lives in `src/scss/`. The public SCSS entry point is
`src/scss/solstice.scss`; `dist/` is generated output and should not be edited.

## Local development

```sh
npm install
npm run dev
```

This starts Vite and opens `index.html` in your browser. Edit the SCSS files in
`src/scss/` to customize the theme; Vite compiles the SCSS and reloads the page
on save.

## Build

```sh
npm run build
```

The build cleans `dist/` and produces exactly:

- `dist/index.html` — the theme demo
- `dist/solstice.min.css` — the compiled, minified Bootstrap theme

`dist/` is generated and gitignored. Builds run automatically through npm's
`prepare` lifecycle when installing from a Git tag.

## Use the theme

Install the package from a Git tag:

```json
{
  "dependencies": {
    "solstice-theme": "github:uw-it-aca/solstice-theme#<tag>"
  }
}
```

For Vite applications that compile the theme SCSS, keep the existing import:

```js
import "solstice-theme/dist/solstice.scss";
```

The `dist/solstice.scss` subpath is a stable package export backed by
`src/scss/solstice.scss`.

For consumers that only need compiled CSS:

```js
import "solstice-theme/dist/solstice.min.css";
```

CDN consumers can use the stable `solstice.min.css` file or a versioned file
from an explicit release build.

## Test and format

```sh
npm test
npm run oxfmt:check
```

The tests compile the source, verify the exact build output, inspect the packed
package, and build a temporary Vite consumer using the legacy SCSS import.

## Release

Versioned CSS is not part of a normal build. To create it:

```sh
npm version <version> --no-git-tag-version
npm run build:release
```

This produces `dist/solstice-<version>.min.css` alongside the stable CSS.
Verify the artifacts, commit the version change, create and push the
corresponding Git tag, and publish the versioned CSS through the existing
CDN/release process. Existing release tags are never modified.
