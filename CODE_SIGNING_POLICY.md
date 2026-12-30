# Code Signing Policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by **SignPath Foundation** ([signpath.org](https://signpath.org/)) *(pending SignPath Foundation open-source approval during early beta releases)*.

A digital code signature establishes a verifiable chain of trust between our public open-source source code and the official Windows binaries distributed to users, ensuring that release executables have not been tampered with.

## Scope of Signed Artifacts

Under this policy, once SignPath Foundation approval is granted, Razored signs only official versioned release executables built from public source on GitHub-hosted runners via automated **GitHub Actions** workflows (`.github/workflows/release.yml`) from tagged commits (`v*`) on the public repository.

- **Signed artifacts (once approved):** `Razored-portable-x64.exe`
- **Unsigned artifacts included in beta releases:** `Razored-setup-x64.exe` (NSIS installer; not submitted to SignPath under the initial `portable-exe` artifact configuration)
- **Excluded:** Local developer builds, pull request previews, untagged branch builds, and third-party dependencies.
- **Publisher displayed by Windows (once approved):** `SignPath Foundation`

Every release also publishes a `SHA256SUMS.txt` checksum file computed over the final distributed release artifacts so users can independently verify download integrity.

## Team Roles and Responsibilities

In accordance with SignPath Foundation security requirements, all privileged accounts on GitHub and SignPath enforce Multi-Factor Authentication (MFA) and follow clear role separation:

- **Committers and Reviewers:** Project maintainers and contributors who author changes and peer-review all pull requests prior to merging into the `main` branch.
- **Approvers:** Designated project maintainers who verify automated GitHub Actions build provenance, review release tags, and manually approve each signing request in SignPath before a signed release is published.

## Build and Signing Process

1. All changes are committed and reviewed publicly on GitHub before tagging a release (`v*`).
2. GitHub Actions verifies that the tag matches the repository version metadata and builds `Razored-portable-x64.exe` and `Razored-setup-x64.exe` from scratch on a clean GitHub-hosted `windows-latest` runner with no manual local build artifacts involved.
3. Once SignPath Foundation approval is active, the unsigned portable build artifact is submitted directly from GitHub Actions to SignPath via `signpath/github-action-submit-signing-request` using the verified GitHub Artifact ID.
4. An Approver manually reviews and approves the signing request in SignPath.
5. The signed `Razored-portable-x64.exe`, `Razored-setup-x64.exe`, and freshly computed `SHA256SUMS.txt` are published directly to the corresponding GitHub Release.

## Privacy Policy and Telemetry

This program will **not** transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

- Razored is a **100% offline native Windows desktop application** with **zero network requests, zero open ports, zero telemetry, analytics, crash reporting, advertisements, or hidden background services**.
- All device configuration is performed locally over native Win32 USB HID and written directly to device onboard memory or local user settings (`%APPDATA%\Razored\`).
- The only external navigation occurs if the user explicitly clicks the **"Report this device"** button in the UI, which opens a prefilled GitHub issue URL in the user's default web browser.

## License and Disclaimer

Razored is free and open-source software licensed under the **GNU General Public License v3.0** ([LICENSE](./LICENSE)).

*Razored is an independent community project and is not affiliated with, sponsored by, or endorsed by Razer Inc.*
