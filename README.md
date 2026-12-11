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

CDN consumers can use the stable URL or pin an immutable release:

```text
https://white-pond-06f7a571e.5.azurestaticapps.net/solstice.min.css
https://white-pond-06f7a571e.5.azurestaticapps.net/solstice-theme@1.0.9/solstice.min.css
```

The root URL tracks the latest production deployment. Versioned URLs are
created only by the release workflow and remain available after later
releases.

## Test and format

```sh
npm test
npm run oxfmt:check
```

The tests compile the source, verify the exact build output, inspect the packed
package, and build a temporary Vite consumer using the legacy SCSS import.

## Deployment

- `develop` pushes run the format check and tests only.
- `main` pushes run the format check and tests, then deploy an isolated Azure
  Static Web Apps staging preview using `deployment_environment: staging`.
- Pull requests targeting `main` deploy an Azure preview and are closed when
  the pull request closes.
- Production is deployed only by a published stable GitHub Release. Branch
  pushes, pull requests, and tag pushes never deploy production.

## Release

Versioned CSS is not part of a normal build. Production deploys happen only
when a stable GitHub Release is published.

From an up-to-date `main`, prepare the version and release commit:

```sh
npm version <version> --no-git-tag-version
git add package.json package-lock.json
git commit -m "Release <version>"
git push origin main
```

`npm version --no-git-tag-version` updates both `package.json` and
`package-lock.json`, keeping their versions in lockstep. Commit both files so
the released version and CI dependencies are reproducible. Tags use stable
semantic versions without a `v` prefix, such as `1.0.9`, and must match the
`package.json` version at the tagged commit.

Optionally, push the tag before creating the release to run the release
validation workflow as a separate preflight check:

```sh
git tag <version>
git push origin <version>
```

The validation workflow verifies the tag, runs the format check and tests, and
builds the versioned CSS, but it does not create a GitHub Release or deploy:

```text
dist/
├── index.html
├── solstice.min.css
└── solstice-theme@<version>/
    └── solstice.min.css
```

Publish the release through the GitHub Releases UI:

1. Open **GitHub → Releases → Draft a new release**.
2. Under **Choose a tag**, select the tag if it was pushed already. Otherwise,
   enter `<version>` and select **Create new tag: `<version>` on publish**.
   Target the `main` branch containing the version commit.
3. Enter the release title and notes. Leave **Set as a pre-release** unchecked.
4. Click **Publish release**, not **Save draft**.
5. The `published` release event runs the production workflow, which checks out
   the release tag, validates it against `package.json`, and adopts the
   release:
   - adds `solstice-theme@<version>.min.css` when the asset is absent; do not
     upload the CSS asset manually;
   - appends the Solstice archive marker when the notes do not already contain
     it, preserving the existing release notes;
   - never overwrites an existing asset or rewrites the notes once the marker
     is present.
6. The workflow restores every marked published release into `dist/` and
   deploys the prepared site to Azure Static Web Apps production.

If GitHub creates the tag while publishing the release, the tag-push validation
is not a separate preflight gate. The production workflow still performs the
same validation, tests, and build before deploying. If the tag was pushed
first, wait for the release validation workflow to pass before publishing.

Drafts, prereleases, non-stable tags, and tags that do not match the
`package.json` version do not deploy. Re-running the production workflow is
safe: an adopted release is left unchanged.

GitHub Releases is the permanent release archive. Every production deployment
discovers marked releases, validates their assets, and restores every version,
so older versioned URLs remain available after later releases. Unmarked legacy
releases are ignored. Do not delete or replace release assets, and never move
an existing release tag. To correct a release, publish a new version.

Versions `1.0.0` through `1.0.8` predate this pipeline and were not backfilled.
Their GitHub Releases have no archive marker, so deployments ignore them;
their Git tags and source archives remain unchanged.
