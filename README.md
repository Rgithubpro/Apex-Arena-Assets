# Apex Arena Assets

Assets and downloadable content used by [Apex Arena](https://github.com/Rgithubpro/Apex-Arena). The client loads this repo at runtime through jsDelivr (`Rgithubpro/apex-arena-assets@<assets_version>`), versioned by the `assets_version` row in the database server.

This repository contains the project's static content: images, fonts, maps, logos, icons, profile-picture bundles, page markup, styles, scripts and the generated download manifest.

- **Client:** https://github.com/Rgithubpro/Apex-Arena
- **Database server:** https://github.com/Rgithubpro/Apex-Arena-Database-Server
- **Authentication server:** https://github.com/Rgithubpro/Apex-Arena-Auth-Server

## Repository layout

- `assets/`: images, fonts, maps, logos (`logos/logo-<service>.png` for login buttons), icons, ranks and asset bundles (zips)
- `html/pages/`: page markup (one file per screen)
- `css/pages/`: page styles (injected at runtime by the client's cache engine, not `@import`ed)
- `js/pages/`: **core page scripts only** (`welcome`, `home`, `settings`, `admin`, `match`, and placeholders for the other screens); each registers `{ start(), stop() }` with `Router.register()`
- `js/admin/`: extra staff-panel scripts (for example `admin-sections.js`), registered as `script` in `manifest.config.json`
- `js/data/`: shared modules. `auth.js` (login state, tokens, key-bound sessions; listed as `module` in the manifest config) and `dev-key.js` (**local only, gitignored**, see the auth server README)
- `manifest.json`: generated content hashes and download sizes
- `manifest.config.json`: hand-maintained list of JS (`script` / `module`) and HTML (`page`) entries
- `generate-manifest.js`: manifest generator

Most pages beyond `welcome`, `home`, `settings` and `admin` are still placeholders.

## Updating assets

1. Add or modify files in `assets/`, `html/`, `css/` or `js/`.
2. Add new JavaScript or HTML entries to `manifest.config.json`.
3. Run `node generate-manifest.js` (also needed for new asset files).
4. Commit the changed files together with `manifest.json`.
5. Bump `assets_version` in the database server's `general-data` table so clients pick up the new release.

## License

See [LICENCE](LICENCE). All rights reserved.