# Releasing

Only the maintainer releases, or an agent the maintainer has asked to.

1. Set the same version in `manifest.json` and `package.json`, add it to `versions.json` with its `minAppVersion`, and move the `[Unreleased]` notes in `CHANGELOG.md` under the new version and date.
2. Run `./scripts/check.sh` and merge through a pull request.
3. Make a clean clone of `main`, run `npm ci` and `./scripts/check.sh` there, and tag that commit with exactly the manifest version, without a `v`.
4. Create the release for the tag with `main.js`, `manifest.json` and `styles.css` from that clone, then run `./scripts/check.sh --release`.

GitHub Actions is not used for now, so there is no build attestation. A published version stays as it is; a fix gets a new version.

The repository is private. Making it public and submitting it to the community directory are separate decisions of the maintainer.
