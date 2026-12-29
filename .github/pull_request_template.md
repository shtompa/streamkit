## Summary

<!-- Briefly describe what this PR changes and why. -->

## Type of Change

- [ ] Bug fix (`fix`)
- [ ] New feature (`feat`)
- [ ] Refactor / performance (`refactor` / `perf`)
- [ ] Documentation (`docs`)
- [ ] CI / tooling / security (`ci` / `chore`)

## Quality & Cross-Platform Parity

- [ ] `npm test` and `npm run bench` pass locally (or note why not applicable)
- [ ] Behavior changes to the parser or healer are updated in `spec/schema.md` and `fixtures/streaming-cases.json`
- [ ] Affected platform ports are updated (`core`, `compose`, `flutter`, `swift`) or tracked in a follow-up issue
- [ ] No unintended formatting churn or unrelated changes

## Security Checklist

- [ ] No secrets, tokens, credentials, or `.env*` files included
- [ ] No new runtime dependencies added (or justification provided above)
- [ ] Untrusted LLM/markdown input edge cases considered (no ReDoS, injection, or unbounded memory growth)
- [ ] Any workflow changes use least-privilege `permissions:` and SHA-pinned actions
