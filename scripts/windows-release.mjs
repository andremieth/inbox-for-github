/**
 * Plans a release of the Windows edition and writes its notes, for the workflow
 * `.github/workflows/windows-release.yml`. docs/releasing.md has the rules and their reasons.
 *
 * A release is named after the upstream release its commit holds, which the version files and
 * upstream's tag `v<version>` name: `<version>-windows.<n>`, with `<n>` one above the highest
 * tag `v<version>-windows.<n>`. A trial, which publishes nothing, is
 * `<version>-trial.<run>.<attempt>`, so that only a release's installer carries its version.
 *
 * Upstream's commits are told from this repository's by upstream's `main`, which the caller
 * fetches and names in UPSTREAM_REF: what `HEAD` shares with it beyond the tag is not released
 * upstream yet, and a release holding such commits has to be asked for (UNRELEASED).
 *
 *   node scripts/windows-release.mjs plan         # prints the plan, and sets the outputs of a workflow step
 *   node scripts/windows-release.mjs notes <file> # writes the release notes
 *
 * Environment: UPSTREAM_REF (default `upstream/main`), PUBLISH and UNRELEASED (`true` or
 * anything else), and GitHub's GITHUB_REF, GITHUB_RUN_NUMBER, GITHUB_RUN_ATTEMPT,
 * GITHUB_REPOSITORY, GITHUB_OUTPUT and GITHUB_STEP_SUMMARY. `notes` asks `gh` for the merged
 * pull requests labelled `downstream-patch`.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const UPSTREAM_REPOSITORY = "julian-wendt/inbox-for-github";
const FORK_REPOSITORY = "andremieth/inbox-for-github";

/**
 * The number of the next Windows release of an upstream version.
 *
 * @param tags Tag names of the repository; others than `v<upstream>-windows.<n>` are ignored.
 * @param upstream Upstream's version, e.g. `0.8.1`.
 * @returns One above the highest `<n>`, or 1 without such a tag.
 * @example nextBuild(["v0.8.1", "v0.8.1-windows.1", "v0.8.1-windows.2"], "0.8.1") // 3
 */
export function nextBuild(tags, upstream) {
  const prefix = `v${upstream}-windows.`;
  const taken = tags.filter((tag) => tag.startsWith(prefix) && /^[1-9]\d*$/.test(tag.slice(prefix.length))).map((tag) => Number(tag.slice(prefix.length)));
  return Math.max(0, ...taken) + 1;
}

/**
 * The version a build carries: in the installer's name, in the program's properties and in
 * Windows' list of installed apps.
 *
 * @param upstream Upstream's version.
 * @param build What sets this build apart: `{ release: n }`, or `{ run, attempt }` for a trial.
 * @example buildVersion("0.8.1", { release: 2 })          // "0.8.1-windows.2"
 * @example buildVersion("0.8.1", { run: 14, attempt: 1 }) // "0.8.1-trial.14.1"
 */
export function buildVersion(upstream, build) {
  return "release" in build ? `${upstream}-windows.${build.release}` : `${upstream}-trial.${build.run}.${build.attempt}`;
}

/**
 * The name the installer has as a download; GitHub would turn the spaces of Tauri's name into dots.
 *
 * @example installerName("0.8.1-windows.2") // "Inbox-for-GitHub-0.8.1-windows.2-x64-setup.exe"
 */
export function installerName(version) {
  return `Inbox-for-GitHub-${version}-x64-setup.exe`;
}

/**
 * Why a commit must not be released, or null when it may be.
 *
 * @param plan `publish` and `unreleased` as asked for, `ref` the ref the workflow runs on,
 *   `upstream` upstream's version, `beyond` the subjects of upstream's commits newer than it.
 * @returns The reason as a sentence. A trial is never refused.
 * @example refusal({ publish: true, unreleased: false, ref: "refs/heads/main", upstream: "0.8.1", beyond: [] }) // null
 */
export function refusal({ publish, unreleased, ref, upstream, beyond }) {
  if (!publish) return null;
  if (ref !== "refs/heads/main") return `A release is cut from main, not from ${ref}.`;
  if (beyond.length > 0 && !unreleased) {
    return `This commit holds ${beyond.length} of upstream's commits newer than v${upstream}. Merge upstream's release instead of its main, or ask for the release with "unreleased".`;
  }
  return null;
}

/**
 * A subject as plain text in the notes, where GitHub would turn a package scope into the mention
 * of an account.
 *
 * @example plain("chore: bump @octo-org/markdown to 2.1.0") // "chore: bump `@octo-org/markdown` to 2.1.0"
 */
export function plain(subject) {
  return subject.replace(/(?<![\w`])@[\w-]+(?:\/[\w.-]+)?/g, "`$&`");
}

/**
 * A subject of upstream's with its pull request number pointing there; in this repository's
 * notes a bare `#201` would link here.
 *
 * @example upstreamSubject("feat: add a board filter (#201)") // "feat: add a board filter (julian-wendt/inbox-for-github#201)"
 */
export function upstreamSubject(subject) {
  return plain(subject).replace(/\(#(\d+)\)$/, `(${UPSTREAM_REPOSITORY}#$1)`);
}

/**
 * What the Windows edition changed for its users: the `feat` and `fix` subjects, as in
 * upstream's release notes, without the downstream patches, which the notes list apart.
 *
 * @param subjects Subjects of this repository's own commits, e.g. `fix: keep the tray icon (#12)`.
 * @param patches Numbers of the pull requests labelled `downstream-patch`.
 * @example ownChanges(["fix: keep the tray icon (#12)", "docs: name the installer (#14)"], []) // ["fix: keep the tray icon (#12)"]
 */
export function ownChanges(subjects, patches) {
  return subjects.filter((subject) => /^(feat|fix)(\([^)]*\))?!?: /.test(subject)).filter((subject) => !patches.some((number) => subject.endsWith(`(#${number})`)));
}

/**
 * The part of the notes that says what a build holds beyond upstream's release.
 *
 * @param holds `upstream` its version, `beyond` the subjects of its unreleased commits,
 *   `patches` the downstream patches as `{ number, title }`, `previous` the tag of the Windows
 *   release before this one or null, `own` the subjects from `ownChanges` since then.
 * @returns Markdown list items, one per line.
 * @example holdsList({ upstream: "0.8.1", beyond: [], patches: [], previous: "v0.8.1-windows.1", own: [] })
 */
export function holdsList({ upstream, beyond, patches, previous, own }) {
  const nested = (items) => items.map((item) => `  - ${item}`);
  const lines = [`- The app as upstream released it: [v${upstream}](https://github.com/${UPSTREAM_REPOSITORY}/releases/tag/v${upstream}), whose notes say what is new in the app.`];
  if (beyond.length > 0) lines.push("- From upstream's `main`, not released there yet:", ...nested(beyond.map(upstreamSubject)));
  if (patches.length > 0) lines.push("- Ahead of upstream, until its own version arrives:", ...nested(patches.map(({ number, title }) => `${plain(title)} (#${number})`)));
  if (previous === null) lines.push("- What the app needs to run on Windows; this is the first release that holds it.");
  else if (own.length > 0) lines.push(`- Changes of the Windows edition since ${previous}:`, ...nested(own.map(plain)));
  else lines.push(`- No changes of the Windows edition's own since ${previous}.`);
  return lines.join("\n");
}

/**
 * Fills the `{{name}}` places of a template; a place without a value is an error, so a typo
 * cannot reach a release.
 *
 * @example fill("Version {{version}}", { version: "0.8.1-windows.1" }) // "Version 0.8.1-windows.1"
 */
export function fill(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (!(name in values)) throw new Error(`The template names {{${name}}}, which has no value.`);
    return values[name];
  });
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const lines = (text) => text.split("\n").filter(Boolean);
const isAncestor = (older, newer) => {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", older, newer]);
    return true;
  } catch {
    return false;
  }
};
const fail = (message) => {
  console.error(`windows-release: ${message}`);
  process.exit(1);
};

/** Reads the checkout: which upstream release it holds, what else of upstream's, and the build this run makes. */
function plan() {
  const env = process.env;
  const upstreamRef = env.UPSTREAM_REF ?? "upstream/main";
  const publish = env.PUBLISH === "true";
  const { version: upstream } = JSON.parse(readFileSync("package.json", "utf8"));
  const { version: bundled } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  if (upstream !== bundled) fail(`package.json says ${upstream}, tauri.conf.json ${bundled}.`);
  if (!/^\d+\.\d+\.\d+$/.test(upstream)) fail(`${upstream} is not a release version.`);

  const tag = `v${upstream}`;
  if (git("tag", "--list", tag) === "") fail(`Upstream's tag ${tag} is not in this repository. Push it first (docs/releasing.md).`);
  if (!isAncestor(tag, "HEAD")) fail(`This commit does not hold ${tag}.`);
  if (!isAncestor(tag, upstreamRef)) fail(`${tag} is not on upstream's main.`);
  const beyond = lines(git("log", "--reverse", "--format=%s", `${tag}..${git("merge-base", "HEAD", upstreamRef)}`));

  const refused = refusal({ publish, unreleased: env.UNRELEASED === "true", ref: env.GITHUB_REF, upstream, beyond });
  if (refused) fail(refused);
  const build = publish ? { release: nextBuild(lines(git("tag", "--list", `${tag}-windows.*`)), upstream) } : { run: env.GITHUB_RUN_NUMBER ?? 0, attempt: env.GITHUB_RUN_ATTEMPT ?? 0 };
  const version = buildVersion(upstream, build);
  return { publish, upstream, beyond, version, tag: `v${version}`, installer: installerName(version) };
}

/** The Windows release before this commit and what the notes list since: nothing for the first. */
function history(repository) {
  let previous = null;
  try {
    previous = execFileSync("git", ["describe", "--tags", "--abbrev=0", "--match", "v*-windows.*"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    // no Windows release yet
  }
  const labelled = JSON.parse(execFileSync("gh", ["pr", "list", "--repo", repository, "--state", "merged", "--label", "downstream-patch", "--limit", "100", "--json", "number,title,mergeCommit"], { encoding: "utf8" }));
  const patches = labelled.filter((pr) => pr.mergeCommit && isAncestor(pr.mergeCommit.oid, "HEAD")).sort((a, b) => a.number - b.number);
  const subjects = previous === null ? [] : lines(git("log", "--first-parent", "--no-merges", "--reverse", "--format=%s", `${previous}..HEAD`));
  return { previous, patches, own: ownChanges(subjects, patches.map((pr) => pr.number)) };
}

function main([command, file]) {
  const made = plan();
  if (command === "plan") {
    const kind = made.publish ? `Release ${made.tag}` : `Trial ${made.version}, which publishes nothing`;
    const summary = [`${kind}: upstream's ${made.upstream}${made.beyond.length > 0 ? ` and ${made.beyond.length} of its commits not released yet` : ""}, as ${made.installer}.`, ...made.beyond.map((subject) => `- ${upstreamSubject(subject)}`)].join("\n");
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, ["upstream", "version", "tag", "installer"].map((name) => `${name}=${made[name]}\n`).join(""));
  } else if (command === "notes" && file) {
    const repository = process.env.GITHUB_REPOSITORY ?? FORK_REPOSITORY;
    const template = readFileSync(new URL("windows-release-notes.md", import.meta.url), "utf8");
    const holds = holdsList({ upstream: made.upstream, beyond: made.beyond, ...history(repository) });
    writeFileSync(file, fill(template, { upstream: made.upstream, version: made.version, installer: made.installer, repository, upstreamRepository: UPSTREAM_REPOSITORY, holds }));
  } else {
    fail("say what to do: plan, or notes <file>.");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
