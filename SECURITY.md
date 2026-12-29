# Security Policy

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues, discussions, or pull requests.

Instead, report them privately using **GitHub Private Vulnerability Reporting**:

1. Go to the [Security Advisories](https://github.com/shtompa/streamkit/security/advisories/new) page for this repository.
2. Click **"Report a vulnerability"**.
3. Include a clear description, affected package(s) (`core`, `adapters`, `react`, `react-native`, `compose`, `flutter`, `swift`), reproduction steps, and potential impact.

If you are unable to use GitHub Private Vulnerability Reporting, you may contact the maintainer directly via the email listed on the repository owner's GitHub profile (`@shtompa`).

## Supported Versions

StreamKit is pre-1.0. Security fixes are applied to the latest release line on `main`.

| Version | Supported |
| --- | --- |
| Latest (`main` / latest `v0.x.y` tag) | :white_check_mark: |
| Older `v0.x` releases | :x: |

## Response Targets

- **Acknowledgement:** within 3 business days.
- **Triage & initial assessment:** within 7 business days.
- **Fix & advisory coordination:** as soon as a verified patch is ready, credited to the reporter unless anonymity is requested.

## Security Expectations for StreamKit

- StreamKit packages aim to stay **zero runtime dependencies** across platforms.
- Untrusted LLM output and markdown inputs must be handled safely without introducing XSS, ReDoS, or unbounded memory growth.
- All GitHub Actions workflows use least-privilege permissions and commit-SHA pinning.
