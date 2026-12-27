# Contributing to StreamKit

Thanks for contributing! StreamKit follows a simple, strict workflow so `main` stays green across every platform.

## Branch & PR Rules

1. **Never push directly to `main`.** Always create a branch:
   - `feat/<short-name>` for new features
   - `fix/<short-name>` for bug fixes
   - `chore/<short-name>` or `docs/<short-name>` for maintenance and documentation
2. **Open a Pull Request against `main`.**
3. **All 4 CI checks must pass before merging:**
   - `TypeScript / Node (core, adapters, react, rn)`
   - `Kotlin Multiplatform (compose)`
   - `Dart / Flutter (streamkit_flutter)`
   - `Swift Package Manager (StreamKit)`
4. **Keep cross-language parity.** Behavior changes to the parser or inline healer belong in:
   - `spec/schema.md`
   - `fixtures/streaming-cases.json`
   - All affected platform ports (`core`, `compose`, `flutter`, `swift`)
5. **Squash and merge.** Merged PR branches are deleted automatically.

## Running Checks Locally

```bash
npm test       # TypeScript/Node tests (core, adapters, react, react-native)
npm run bench  # Streaming throughput benchmark
```

Platform-specific suites (when toolchains are installed):

```bash
cd packages/compose && gradle jvmTest
cd packages/flutter && dart pub get && dart test
cd packages/swift && swift test
```

## Releases

Releases are automated via `.github/workflows/release.yml` when a version tag (`vX.Y.Z`) is pushed to `main`.
