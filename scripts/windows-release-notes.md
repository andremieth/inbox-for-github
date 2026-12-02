Inbox for GitHub {{upstream}} for Windows, as an installer. The app is developed for macOS in [{{upstreamRepository}}](https://github.com/{{upstreamRepository}}); this repository adds what it needs to run on Windows.

## Installing

- **What you need:** Windows 10 or 11 on x64, and the [GitHub CLI](https://cli.github.com/), signed in with `gh auth login`. The app reads GitHub with the CLI's token and needs the scopes `repo`, `read:org` and `project`; when one is missing, it says so and shows the command that adds it (`gh auth refresh -s repo,read:org,project`).
- **Install:** download `{{installer}}` below and run it. It installs for your account alone and asks for no administrator rights. If Microsoft's WebView2 runtime is missing, the installer downloads it.
- **The SmartScreen warning:** the installer is not signed, so Windows SmartScreen stops its first start with a warning. Choose "More info", then "Run anyway"; check the download first, as described below.
- **Updating:** the app does not update itself, so watch this repository's releases. A later release's installer replaces the installed app: it offers to uninstall the older version first, which is fine to accept. Your statuses, notes and settings are stored apart from the program and stay either way, unless you tick the uninstaller's box that deletes the application data.

Report what goes wrong only on Windows [here](https://github.com/{{repository}}/issues), everything else [upstream](https://github.com/{{upstreamRepository}}/issues).

## What this build holds

{{holds}}

## Checking the download

A GitHub Actions workflow built the installer from this repository's `main`; nobody built or uploaded it by hand. Two checks show that your download is that file. Neither changes what SmartScreen says: it looks for a publisher's signature, and this installer has none.

- **Build provenance**, with the GitHub CLI: `gh attestation verify {{installer}} --repo {{repository}}` in the folder of the download. It succeeds only for a file that a workflow of this repository attested, and names that workflow.
- **SHA-256**, in PowerShell: `(Get-FileHash {{installer}}).Hash` prints the file's checksum. It has to equal this one, upper or lower case alike, which is also in `{{installer}}.sha256`:
