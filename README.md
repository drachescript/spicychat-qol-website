# SpicyChat QoL website

Source for https://spicychatqol.drache.uk/.

The public site is mostly static and reads current SpicyChat QoL information from the public GitHub repositories whenever possible. The Cloudflare Worker resolves the latest stable browser release, rolling `dev-build`, selected source files, and Android release metadata.

The current public Android version is resolved from the latest GitHub release. Normal compatible QoL updates can update inside the app; a new APK is only required for Android-app changes.

Main projects:

- Extension: https://github.com/drachescript/spicychat-qol-extension
- Android: https://github.com/drachescript/spicychat-qol-android
- Website: https://github.com/drachescript/spicychat-qol-website

The interactive demo uses SFW public creator cards plus fabricated private/account data and never connects to a visitor's SpicyChat account. Its Settings UI and feature registry load automatically from the public extension source.

See `AUTOMATION.md` for the release/manifest flow used by the site and `DEMO.md` for the playground architecture.

## Reviews / creator feedback

`/reviews/` explains the moderation/abuse context behind SpicyChat not having an open public chatbot review wall and records DragonGraf's plan for a more structured creator-feedback system later. The two Discord screenshots on that page are stored locally under `assets/reviews/` and open at full size when clicked.

- `/bot/` explains QoL Bot user installs, public commands, creator-follow DMs, and links back to the QoL Discord community.

The interactive demo's real extension Settings source is automatically mirrored from the public extension repository by `.github/workflows/sync-demo-source.yml`, avoiding a runtime dependency on multiple raw-GitHub requests for every visitor.

## Changelog and release documentation

`/changelog/` reads `CHANGELOG.md` and `CHANGELOG-LEGACY.md` from the published Stable tag or Development main. Older combined files remain compatible. The existing demo sync also refreshes bundled release documentation and version metadata, and refuses to commit if numbered historical entries disappear. See `AUTOMATION.md` for the release review checklist.
