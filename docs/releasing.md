# Building and releasing

A release is a decision, not a side effect of a merge: a workflow prepares it, you approve it by
merging a PR, and a macOS runner builds the app. The tag `v<version>` only exists once that build
passed, since a published tag cannot be taken back.

## This repository: the Windows edition

The steps under "Releasing" are upstream's and describe its macOS build. They do not run here:
this repository is a fork that follows upstream's versions. It never changes the version files,
`.release-please-manifest.json` or `CHANGELOG.md`, upstream's tags are the version tags, and the
`Release` workflow, which is upstream's file, is switched off in the repository's Actions
settings. The `Shell` workflow is upstream's file as it is: it compiles the shell on macOS for
the pull requests that touch it. `Shell (Windows)` (`shell-windows.yml`) is this repository's
own and compiles it on Windows for every pull request.

A prerelease of the checkout: `npm run build:local:windows` builds the installer, installs it
for the current user and starts the app (`-- --dry-run` only prints the version). It follows the
version rule of `build:local` below and counts from upstream's last tag, never from a Windows
release's. Upstream's `build:local` knows no such tags: on a Mac it would count from one in this
repository. The installer is unsigned, see
[`windows.md`](reference/windows.md#installer-and-releases).

### Releasing the Windows edition

The workflow `Windows release` (`.github/workflows/windows-release.yml`) is this repository's
own. It is started by hand, as a rule once a release of upstream's is merged, and the start is
the decision that upstream makes by merging its release PR:

```sh
gh workflow run windows-release.yml -R andremieth/inbox-for-github                 # a trial
gh workflow run windows-release.yml -R andremieth/inbox-for-github -f publish=true # the release
```

1. **The plan** (`scripts/windows-release.mjs`, on `ubuntu-latest`) names the version and
   refuses a commit that must not be released. The version files and upstream's tag
   `v<version>` say which upstream release the commit holds; the release is
   `<version>-windows.<n>`, with `<n>` one above the highest tag `v<version>-windows.<n>`, so
   no file keeps the count. A release is cut from `main` alone, and only while `main` holds
   nothing of upstream's that is newer than that tag: the workflow fetches upstream's `main` to
   tell its commits from this repository's. `-f unreleased=true` releases such a commit all the
   same, and the notes then list upstream's commits by name.
2. **The notes** are `scripts/windows-release-notes.md`, the part for users that is the same
   every time, with a list of what the build holds: upstream's release, its unreleased commits
   if any, the merged pull requests labelled `downstream-patch`, and the `feat` and `fix`
   commits of this repository since the Windows release before. The label has to be right for
   that, see [`fork.md`](fork.md#a-change-needed-here-before-upstream-has-it).
3. **The build** runs on `windows-latest`: Node from `.node-version`, Rust from
   `rust-toolchain.toml`, `npm ci`, typecheck, lint and tests, then `tauri build --bundles nsis`
   with `--locked`, the version as a config file and the path remaps of the local build. It
   checks that the installer exists under Tauri's name for that version, which names x64 as
   well, that the program and the installer carry the version, that the program holds no path
   into a drive's `Users` folder or two folders deep, as bytes or as UTF-16, and that `dist/`
   holds neither the runner's home, workspace or temporary folder nor any `C:\Users\` path. The
   installer is kept as the artifact `installer` under the name
   `Inbox-for-GitHub-<version>-x64-setup.exe`, together with the same installer zipped
   (`…-x64-setup.zip`, see [`windows.md`](reference/windows.md#installer-and-releases) for why)
   and a SHA-256 file for each.
4. **Only a green build of `main` publishes,** and only with `publish=true`. The last job checks
   that the tag is free and that the installer and the zip still have their checksums, attests
   the provenance of both (`actions/attest`: a signed statement, stored by GitHub, that this
   workflow built these files from this commit) and creates the release with
   `gh release create`: the tag on the commit that was built, the notes, the installer, the zip
   and the two checksum files. It is the only job that
   may write, and it runs nothing from the repository. A failed build leaves no tag and no
   release; so does a failed upload, since `gh` keeps the release a draft without a tag until
   the files are attached and deletes the draft when that fails (read in its source, v2.101.0,
   2026-12-01).

**A trial** is every run without `publish=true`: the plan, the notes and the build run as for a
release, nothing is attested, tagged or published. The run's summary shows the notes and the
checksum, and the installer is an artifact for three days. Its version is
`<version>-trial.<run>.<attempt>`, so no installer but a release's carries a release's version.
A trial also runs on another branch (`--ref <branch>`), which is how a change to the workflow is
tried before it is merged; GitHub offers that only once the file is on `main`.

**The release is published at once, not as a draft.** GitHub creates a draft's tag only when
the draft is published (read 2026-12-01 in release-please's `docs/manifest-releaser.md`, under
`force-tag-creation`), so the tag would be made by a click and the count of `<n>` would not
see a waiting draft. The trial is the look beforehand. A release that turns out wrong is not
deleted or changed: the next run publishes `<n>` plus one.

**When the last job fails:** before the release exists, "Re-run failed jobs" repeats it with
the same version and the same installer, as long as the artifact is kept; a second attestation
of the same file does no harm. Once the tag exists, a re-run stops at "Check that the tag is
free", and the release is there. Two cases `gh` cannot tidy up, both read in its source: a job
cancelled or a runner lost during the upload leaves a draft, which has no tag and is not
public, to delete by hand; and a publishing call that GitHub carried out but answered with an
error makes `gh` delete the release while its tag stays, so that the next run takes `<n>` plus
one.

**After upstream changes its pins:** Dependabot opens no version updates in this repository
(none since it was forked, seen 2026-12-01), and upstream's merges move the pins of upstream's
files only. Set the same pins in `shell-windows.yml` and `windows-release.yml` then;
`actions/attest` is used only here and is updated by hand.

**Signing is not set up,** and the installer is unsigned. The step would go where the workflow
marks it: after "Check the build" and before the checksum and the zip, since the checksum, the
zip and the attestation have to be of the signed file. What SignPath, which signs open-source projects for
free, would need (read 2026-12-01 in its
[GitHub documentation](https://docs.signpath.io/trusted-build-systems/github), its
[file format table](https://docs.signpath.io/artifact-configuration/reference) and the
[Foundation's terms](https://signpath.org/terms)):

- A file reaches SignPath as a workflow artifact: uploaded with `actions/upload-artifact`, then
  handed over by its artifact id to `signpath/github-action-submit-signing-request`, which waits
  and fetches the signed file. The action takes an API token, kept as a repository secret, the
  organization id and the slugs of the project and its signing policy.
- The format table lists no NSIS installer among the containers whose content can be signed in
  one request, only a program file as a whole. So the program would be signed before it is
  bundled (`tauri build --no-bundle`, the signing, then `tauri bundle --bundles nsis`) and the
  installer in a second request. That order is concluded from the table, not stated there. The
  uninstaller, which NSIS writes while bundling, stays unsigned: Tauri signs it only through a
  sign command of its own (`tauri-bundler`, `nsis/mod.rs`).
- For an open-source project, every job up to the signing request has to run on a GitHub-hosted
  runner; the signing policy names the branches it accepts, and a re-run can be ruled out.
- The Foundation's terms ask for an OSI-approved license without commercial dual licensing, a
  "Code signing policy" on the project's home page that names the team's roles and holds a
  privacy statement, multi-factor authentication for every team member on GitHub and SignPath,
  and an approval by hand for each release's signing request. The certificate names SignPath
  Foundation as the publisher.
- The terms let a team sign its own source code only. A modified version of another project's
  software may be signed when that project publishes signed builds itself, the fork is visibly
  one, and its release branches rest on upstream branches that are usually signed. Upstream's
  macOS app is signed ad hoc and not notarized, so whether this fork qualifies is the first
  thing to ask SignPath before applying.

### Merging upstream

`git fetch upstream`, merge `upstream/main` on a branch and open a PR in this repository. Set the
remote up once per clone, so that nothing is ever pushed there by accident:

```sh
git remote add upstream https://github.com/julian-wendt/inbox-for-github.git
git remote set-url --push upstream no_push
```

Merge that PR with a merge commit (`gh pr merge --merge`), not a squash, as the one exception
to the squash merges of `CONTRIBUTING.md`: only then are
upstream's commits ancestors of `main`, and the next merge brings just what is new. After a
squash the next merge starts from the old base again and conflicts wherever this repository
changed what upstream wrote (seen 2026-11-10 with a branch stacked on a squashed one). The
"Sync fork" button is not a way either: its "Discard commits" would drop everything this
repository adds, which the ruleset on `main` refuses.

What needs a look in upstream's changes, as Windows keeps it apart:

- A new key in the window entry of `tauri.conf.json` does not reach Windows, whose
  `tauri.windows.conf.json` replaces that entry as a whole. Add it there when Windows supports
  it; [`windows.md`](reference/windows.md#the-shell) lists what was left out and why.
- A new text that names the Mac or, in the help, the calendar needs its Windows wording;
  `npm test` fails until it has one.
- A text upstream rewrote keeps its old Windows wording, and no test notices: compare the keys
  of `enWindows` and `deWindows` with upstream's new texts by hand (seen 2026-11-16 with
  `settings.intro.rules`).
- A shortcut a new component shows by its glyphs without `t()` (`<kbd>⌘↵</kbd>`) needs `tKey`,
  and a Mac tool named in code instead of a text (`brew install gh`) its Windows counterpart;
  the tests read the dictionaries only (seen 2026-12-08 with the first start's page).
- New code in `src-tauri/src/lib.rs` that starts a program with `Command::new` or goes through
  upstream's `GH_CANDIDATES` takes `platform::command` and `platform::gh_candidates()` here.
- `.github/workflows/shell.yml` is upstream's and comes in as it is. What upstream changes in
  its steps belongs in `shell-windows.yml` as well, where it applies to Windows.
- A changed version of `tauri` in `src-tauri/Cargo.toml` needs the same version in the entry
  under `[target.'cfg(windows)'.dependencies]`, and `Cargo.lock` written once more by a
  `cargo check` without `--locked`.

The version files, the manifest and the changelog come in from upstream as they are, its
release commits included. After merging one of its releases, push its tag here as well
(`git push origin v<version>`): the local build counts from it, and the Windows release is
named after it. That copies a tag upstream made; it tags nothing of this repository's own,
which only the `Windows release` workflow does.

For a Windows release of an upstream version, merge that release itself when upstream's `main`
has moved past it: `git merge v<version>` instead of `upstream/main`, then the release, then
the rest of its `main` in a second merge. A `main` that holds newer commits of upstream's is
released only with `unreleased=true`. Remove the label `downstream-patch` from the pull
requests whose change the merge brought in upstream's version.

## Releasing

1. **Merge your PRs into `main` as usual.** The `Release` workflow (`.github/workflows/release.yml`,
   release-please) reads the conventional commits since the last release and keeps one release PR
   up to date. `fix:` bumps the patch, `feat:` the minor, a breaking change the major (minor while
   below 1.0); `docs:`, `chore:`, `refactor:`, `test:` and `ci:` alone release nothing. The PR carries
   the version in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`,
   `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`, and the changelog.
2. **Merge the release PR when you want a release.** Its checks wait for an "Approve and run"
   click in the PR, since it is opened with the workflow's own token (seen with 0.3.0,
   2026-10-29); the ruleset on `main` requires them like on any PR. The build in the next step
   runs typecheck, lint and tests once more on the merged commit before anything is tagged.
3. **The workflow builds the app** on `macos-latest` when the version in
   `.release-please-manifest.json` has no tag yet: Node from `.node-version`, Rust from
   `rust-toolchain.toml`, the checks, then `tauri build --locked` with `--remap-path-prefix`, so
   no path of the runner ends up in the binary, and the short commit as the bundle version, so
   About reads "Version 0.3.1 (01d877d)" instead of repeating the version. It checks that the
   bundle carries the version and the commit, is arm64, has a complete signature, and that neither
   the binary nor `dist/` holds a `/Users/` or `/home/` path, and keeps the zip as an artifact.
4. **Only a green build tags.** release-please then creates the tag and a draft release with the
   notes, the zip is attached and the release published. A failed build leaves the version bump on
   `main` without a tag; the next push to `main`, usually the fix, runs the build again.

**Fallback, for a draft without its download** (the publish job failed after tagging): neither a
re-run nor the next push repairs it, since "Check the release" then finds no newly created
release and `pending` finds the tag. Attach the zip the build kept as the artifact `app`:

```sh
gh run download <run id> -n app                      # the failed run of "Release"
gh release upload v<version> Inbox-for-GitHub-<version>.zip
gh release edit v<version> --draft=false
```

The artifact is kept for three days. After that, re-run the build job of that run for a fresh
one; its publish job fails at the same check again, which leaves the draft as it is.

Apple Silicon only, signed ad hoc but not notarized (first start of a download: System Settings ›
Privacy & Security › "Open Anyway"). Release PRs may change the version
fields in the two lockfiles; other lockfile changes still need approval.

`release-please-config.json` has the settings; `.release-please-manifest.json` holds the last released
version. The `Checks` workflow runs typecheck, lint and tests on every PR. The `Shell` workflow compiles
the Rust shell on macOS (`cargo check --locked`) for every PR that touches `src-tauri/` or the
toolchain, so a broken shell shows up there instead of in the release build.

**`Cargo.lock` needs `.value` in its filter** (verified 2026-10-27, release-please 17.6.0): the `toml`
updater parses with a tagging parser that wraps every string in an object with its position, so
`@.name=='…'` never matches and the lockfile stays behind (the first release PR left it at
0.1.0, and `cargo build --locked` then fails). The filter in `release-please-config.json` is
`@.name.value=='inbox-for-github'`. `Cargo.toml` (`$.package.version`) works as is. Check on each
release PR that `src-tauri/Cargo.lock` is among the changed files.

**The bundle is signed ad hoc as a whole** (`bundle.macOS.signingIdentity: "-"` in
`tauri.conf.json`; verified 2026-10-29 with 0.3.0, macOS on Apple Silicon). Without it only the
binary carries the linker's ad hoc signature, which binds neither `Info.plist` nor the resources:
`codesign --verify --deep --strict` reports "code has no resources but signature indicates they
must be present", and a downloaded copy opens as "damaged" with no way past it. Signed as a whole,
Gatekeeper only rejects it as not notarized, and "Open Anyway" works.

## Building the app

```sh
export PATH=/opt/homebrew/opt/rustup/bin:$PATH   # when rustup comes from Homebrew; it installs the Rust of rust-toolchain.toml
npm ci                                           # installs exactly package-lock.json
npm run tauri build -- --bundles app -- --locked # --locked: Cargo fails instead of changing Cargo.lock
```

The result is `src-tauri/target/release/bundle/macos/Inbox for GitHub.app`, signed ad hoc and
not notarized: a build of your own opens directly. Copy it to `/Applications` to install.

Before a build, go through [`TESTING.md`](../TESTING.md) for what the change touched.

### A prerelease of the checkout

```sh
npm run build:local              # build, replace /Applications/Inbox for GitHub.app, start it
npm run build:local -- --dry-run # only print the version
```

`scripts/build-local.mjs` builds the checkout as the next patch's alpha, e.g. `0.3.2-alpha.2`
two commits after v0.3.1, so it ranks above the release it follows. The short commit (`.dirty`
with uncommitted changes) is the bundle version; About shows "Version 0.3.2-alpha.2 (e9d4fb3)".
Both reach Tauri as `--config` overrides; no file changes. It runs `npm ci` first when `package-lock.json` is newer than `node_modules`, then
quits the installed app, replaces it and starts it again; the dev window keeps running, and the
bundle identifier and so the data stay the same.

Each ad hoc signature is new, so macOS may treat every build as a new app and ask for
notification permission again. A self-signed certificate keeps the identity: in Keychain Access,
Certificate Assistant › Create a Certificate…, identity type "Self-Signed Root", certificate type
"Code Signing", then `export INBOX_SIGNING_IDENTITY="<its name>"` before the build.

**`stripping debug info with rust-objcopy failed: signal: 6`** (verified 2026-10-27, Rust 1.99.1
on aarch64): since Rust 1.98 `rust-objcopy` loads `libLLVM.dylib` through `@loader_path/../lib`,
where the `rustc` component does not ship it ([rust-lang/rust#164063](https://github.com/rust-lang/rust/issues/164063)).
The build still succeeds, but the binary keeps its debug info (8.7 instead of 7.0 MB).
The `llvm-tools` component puts the library there; `rust-toolchain.toml` installs it.

## Regenerating the app icon

The source is `src-tauri/icons/icon.svg`.

1. Render the SVG to a 1024×1024 PNG with a **transparent** background. Headless Edge or Chrome
   works (`--headless --screenshot --window-size=1024,1024` on an HTML page that shows the SVG
   with a transparent body); `qlmanage` adds a white background, so do not use it.
2. `npx tauri icon <that png>` writes every size into `src-tauri/icons/`.
3. Delete the generated `android/` and `ios/` folders there; the app is macOS only.

## Data and identifiers

The bundle identifier `inbox-for-github` decides where the app stores its database. Changing it
moves the data and needs a migration like `migrate_data_dir` in `src-tauri/src/lib.rs`; see
[`architecture.md`](reference/architecture.md#local-data).
