# Contributing to Stillbrook

## Contribution terms

Review [SSAL v1.0, Section 5](LICENSE) before intentionally submitting a contribution for inclusion. You retain copyright in your original work and grant the Stillbrook copyright holder a worldwide, perpetual, irrevocable, nonexclusive, royalty-free license to use, reproduce, modify, distribute, sublicense, and relicense it. The maintainer decides what to accept.

You may inspect and fork the official source repository under the applicable terms, develop private improvements for permitted purposes, and submit them through an authorized project review channel. Confirm that you have the right to submit the work. Identify all included third-party material and provide its source, applicable license or permission, and attribution. Keep personal databases, backups, credentials, and signing keys out of the checkout.

## Development and review

Use the master specification and development roadmap to check scope. Keep Windows and the PWA working from the same feature entry points. Use the adapters in src/platform and reviewed migrations for persisted data. Test migrations and destructive actions with isolated profiles and generated fixtures.

Run npm ci, npm run check, npm test and npm run test:e2e. Run cargo test --locked --manifest-path src-tauri/Cargo.toml for native changes. Rebuild Windows with npm run desktop:build or use the separate local NSIS command when testing installation. See the README for toolchain setup.

Document where imported content comes from, what may be redistributed, and how to regenerate the checked-in data. Report meaningful decisions and unresolved issues in the project records. Keep personal databases, backups, credentials and signing keys out of the checkout. See [distribution prerequisites](docs/DISTRIBUTION.md).
