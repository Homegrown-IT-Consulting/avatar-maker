# Releasing Avatar Maker

One standard for all Homegrown IT tools (tool standard in the `homegrown-ops` repo), adapted to this repository:
Avatar Maker is free software (EUPL-1.2). `build.py` builds the tool, the landing page and the release assets in one go.

## Files

| File | Purpose |
|---|---|
| `VERSION` | current version `X.Y.Z` (written by the release workflow) |
| `CHANGELOG.md` | `## Unreleased` + `## X.Y.Z — YYYY-MM-DD` blocks, each with `### nl`, `### en`, `### de` bullets |
| `tool.json` | name, slug, tool file, stamped files, licence, landing URL, Pages project (read by `scripts/release.py`) |
| `LICENSE.txt` | the EUPL-1.2 text (shipped with every release and on the site) |
| `scripts/release.py` | `check` / `bump` / `stamp` / `notes` / `info` (shared with the other tools) |
| `scripts/check_site.py` | guard on the built site: file allow-list, CSP hashes, no network in the tool |
| `build.py` | tool + landing + release assets + checksums + release notes + CSP headers into `dist/` |
| `.github/workflows/release.yml` | create a new version, or redeploy an existing one |
| `.github/workflows/deploy-landing.yml` | PR checks; deploy of the site on push to `main` |
| `tests/test_*.py`, `tests/engine.test.js` | fast tests (Python stdlib + Node), run in CI; browser tests: `docs/TESTING.md` |

Version and date in the tool: `src/app.html` carries `data-hg-version` / `data-hg-date` elements and
`<meta name="version">` / `<meta name="release-date">`. `scripts/release.py stamp` writes them (the release workflow
does it), and `release.py check` fails when they are out of date. The date is the one of the newest released changelog block.

## Day to day

1. Change the tool or the site. Add one bullet per user-visible change under `## Unreleased` in `CHANGELOG.md`
   (`### nl` and `### en` required, `### de` falls back to en). Create the block if it is not there. Landing-only
   changes need no changelog entry.
2. Open a pull request. CI runs `release.py check`, the unit tests, `build.py` and `check_site.py` (no deploy).
3. Merge to `main`. The site is deployed to Cloudflare Pages when the deployment settings exist (see below);
   otherwise CI prints a notice and skips the deploy.

## New version

Actions > **Release** > Run workflow, branch `main`, leave `tag` empty, then choose:

- `bump`: `patch`, `minor`, `major` or `current`, or type an explicit `version` such as `1.0.0` (it wins over `bump`).
- **First release:** the committed `VERSION` is `0.1.0` with a dated changelog block, so choose `current`.
- The workflow checks the deployment settings (nothing is changed when one is missing) → `release.py bump`
  (rolls `## Unreleased` into `## X.Y.Z — <today>`, writes `VERSION`, stamps the tool) → `release.py check` →
  commit "Release vX.Y.Z" and tag → one atomic push of `main` + tag → unit tests → `build.py` + `check_site.py` →
  build-provenance attestation → GitHub Release (tool file `avatar-maker-vX.Y.Z.html`, `LICENSE.txt`,
  `SHA256SUMS.txt`, notes from the changelog) → deploy of `dist/site` to Cloudflare Pages → live check.
- For patch/minor/major a `## Unreleased` block with nl and en bullets is required. `current` needs none.
- The release is published before the site goes live. Releases are immutable: fix mistakes with a new patch version.
- If `main` is protected so that the workflow cannot push, allow GitHub Actions to bypass it, or bump in a PR and
  use `bump: current` after merging (or push the tag yourself).

Pushing a tag `vX.Y.Z` (equal to `VERSION`) runs the same workflow without the bump.

### Redeploy or resume

Run the workflow with `tag` = an existing tag (e.g. `v0.1.0`). It rebuilds that tag and deploys + checks the site only.
If that tag has no GitHub Release yet (an earlier run stopped half-way), the release is published first.
Do not use "Re-run jobs" on a failed bump run; use `tag` instead.

Locally, before opening a PR:

```bash
python3 scripts/release.py check
python3 -m unittest discover -s tests -p "test_*.py" -v
node --test tests/engine.test.js tests/i18n.test.js
python3 build.py && python3 scripts/check_site.py dist/site
```

## One-time setup

Repository secrets `CLOUDFLARE_API_TOKEN` (Account · Cloudflare Pages · Edit) and `CLOUDFLARE_ACCOUNT_ID`;
repository variable `CF_PAGES_PROJECT` = `avatar-maker`. The Pages project, the custom domain
`avatar-maker.homegrown-it.cloud` and its proxied CNAME are created once (not by the workflows).
The release workflow stops early with a clear message when a setting is missing; the landing workflow skips the deploy.

## Cloudflare notes

- Email Address Obfuscation is on for the `homegrown-it.cloud` zone: never put an address or `mailto:` literal in the
  HTML; assemble it in script (CSP hash-pinned).
- Pages serves `index.html` with HTTP 200 for unknown paths (SPA fallback): check content, not status codes.
