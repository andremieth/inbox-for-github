import { describe, expect, it } from "vitest";
import { buildVersion, fill, holdsList, installerName, nextBuild, ownChanges, plain, refusal, upstreamSubject } from "./windows-release.mjs";

describe("nextBuild", () => {
  it("starts at 1 for an upstream version without a Windows release", () => {
    expect(nextBuild(["v0.8.0", "v0.8.1", "v0.8.0-windows.3"], "0.8.1")).toBe(1);
  });

  it("goes one above the highest number, counted as a number and with gaps left alone", () => {
    expect(nextBuild(["v0.8.1-windows.2", "v0.8.1-windows.10", "v0.8.1-windows.9"], "0.8.1")).toBe(11);
  });

  it("ignores tags that only start like a Windows release", () => {
    expect(nextBuild(["v0.8.1-windows.1", "v0.8.1-windows.x", "v0.8.1-windows.2.1", "v0.8.10-windows.7"], "0.8.1")).toBe(2);
  });
});

describe("buildVersion", () => {
  it("names a release after upstream's version and its number", () => {
    expect(buildVersion("0.8.1", { release: 2 })).toBe("0.8.1-windows.2");
  });

  it("gives a trial a version no release carries", () => {
    expect(buildVersion("0.8.1", { run: 14, attempt: 2 })).toBe("0.8.1-trial.14.2");
  });

  it("names the download without spaces", () => {
    expect(installerName("0.8.1-windows.2")).toBe("Inbox-for-GitHub-0.8.1-windows.2-x64-setup.exe");
  });
});

describe("refusal", () => {
  const plan = { publish: true, unreleased: false, ref: "refs/heads/main", upstream: "0.8.1", beyond: [] };

  it("lets main be released when it holds nothing of upstream's beyond the release", () => {
    expect(refusal(plan)).toBeNull();
  });

  it("refuses a release from another branch", () => {
    expect(refusal({ ...plan, ref: "refs/heads/ci/windows-release" })).toMatch(/cut from main/);
  });

  it("refuses unreleased commits of upstream's until they are asked for", () => {
    const beyond = ["feat: add a board filter (#201)"];
    expect(refusal({ ...plan, beyond })).toMatch(/1 of upstream's commits newer than v0\.8\.1/);
    expect(refusal({ ...plan, beyond, unreleased: true })).toBeNull();
  });

  it("never refuses a trial", () => {
    expect(refusal({ ...plan, publish: false, ref: "refs/heads/ci/windows-release", beyond: ["feat: add a board filter (#201)"] })).toBeNull();
  });
});

describe("the notes", () => {
  it("points a pull request number of upstream's at upstream", () => {
    expect(upstreamSubject("feat: add a board filter (#201)")).toBe("feat: add a board filter (julian-wendt/inbox-for-github#201)");
    expect(upstreamSubject("docs: explain rule #3 of the inbox")).toBe("docs: explain rule #3 of the inbox");
  });

  it("keeps a package scope from mentioning an account, and leaves the rest alone", () => {
    expect(plain("chore(deps): bump @octo-org/markdown from 2.0.0 to 2.1.0")).toBe("chore(deps): bump `@octo-org/markdown` from 2.0.0 to 2.1.0");
    expect(plain("fix: thank @octocat, keep name@version and `@types/node`")).toBe("fix: thank `@octocat`, keep name@version and `@types/node`");
    expect(upstreamSubject("chore: bump @octo-org/markdown (#201)")).toBe("chore: bump `@octo-org/markdown` (julian-wendt/inbox-for-github#201)");
  });

  it("lists the Windows edition's features and fixes, without the downstream patches", () => {
    const subjects = ["fix: keep the tray icon after sleep (#12)", "ci: release the Windows edition (#8)", "fix(search): read smaller pages (#9)", "feat!: drop the desktop shortcut (#13)", "docs: name the installer (#14)"];
    expect(ownChanges(subjects, [9])).toEqual(["fix: keep the tray icon after sleep (#12)", "feat!: drop the desktop shortcut (#13)"]);
  });

  it("says for a first release only what it is built on", () => {
    expect(holdsList({ upstream: "0.8.1", beyond: [], patches: [], previous: null, own: [] }).split("\n")).toEqual([
      "- The app as upstream released it: [v0.8.1](https://github.com/julian-wendt/inbox-for-github/releases/tag/v0.8.1), whose notes say what is new in the app.",
      "- What the app needs to run on Windows; this is the first release that holds it.",
    ]);
  });

  it("lists what a later release holds beyond upstream's", () => {
    const list = holdsList({
      upstream: "0.9.0",
      beyond: ["feat: add a board filter (#201)"],
      patches: [{ number: 9, title: "fix(search): read smaller pages" }],
      previous: "v0.8.1-windows.2",
      own: ["fix: keep the tray icon after sleep (#12)"],
    });
    expect(list.split("\n").slice(1)).toEqual([
      "- From upstream's `main`, not released there yet:",
      "  - feat: add a board filter (julian-wendt/inbox-for-github#201)",
      "- Ahead of upstream, until its own version arrives:",
      "  - fix(search): read smaller pages (#9)",
      "- Changes of the Windows edition since v0.8.1-windows.2:",
      "  - fix: keep the tray icon after sleep (#12)",
    ]);
  });

  it("says so when the Windows edition changed nothing since the last release", () => {
    expect(holdsList({ upstream: "0.9.0", beyond: [], patches: [], previous: "v0.8.1-windows.2", own: [] })).toMatch(/No changes of the Windows edition's own since v0\.8\.1-windows\.2\.$/);
  });

  it("fills a template and fails on a place it has no value for", () => {
    expect(fill("{{version}} as {{installer}}, {{version}}", { version: "0.8.1-windows.1", installer: "setup.exe" })).toBe("0.8.1-windows.1 as setup.exe, 0.8.1-windows.1");
    expect(() => fill("{{verison}}", { version: "0.8.1-windows.1" })).toThrow(/verison/);
  });
});
