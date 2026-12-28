# Changelog

All notable changes to TheLibrary are listed here, newest first. The French version is
[CHANGELOG.fr.md](CHANGELOG.fr.md); the app shows the summary of a new version in its own language
when it offers the update.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions follow
[Semantic Versioning](https://semver.org/). Each version may have the sections Added, Changed,
Fixed and Removed.

## [Unreleased]

## [0.4.1] - 2026-12-28

### Changed

- The code was simplified: parts written several times (reading the database, checking the answers of deadlock-api, error messages) now exist only once. This changes nothing in how the app is used.

### Fixed

- The comparison of a match with the community could be missing: deadlock-api no longer answered two of its requests in time. The app now asks for lighter ones, and the curves over the match cover the last 14 days instead of 30.
- The figures of the counter pages, and the comparison of the Purchases tab, could be missing for the same reason. The app now waits longer for them.
- Two lines of the log files could copy the text of a validation error. They now only name the field and the kind of problem.

## [0.4.0] - 2026-12-27

### Added

- The Paige tab opens a page on how to counter each hero: what the hero does and the items that help Paige, with how often players from Oracle rank up buy them against that hero. A search field finds a hero.
- The Paige tab opens a page on what counters Paige: the items your opponents answer her with, what each one does to her, and how to adapt.
- A Thanks tab names the players who helped the project with their opinion, their advice or by trying the app.

### Changed

- In the Purchases tab of a match, the advice against an enemy now matches the counter page. The items for that hero come first, then the ones that answer what they did in the match.

### Fixed

- The purchase rates of the Purchases tab were about a tenth too high: a real 70% read as 78%. They are now a share of the real number of matches.

## [0.3.0] - 2026-12-24

### Added

- The Support block of a match opens with your totals over the whole match: the healing and the protection you gave to your allies, clearly apart, and the healing you prevented.
- The Support block also shows the damage of Captivating Read (the more you deal, the more enemies you trapped in it), and the damage and healing of Rallying Charge (more enemies stunned, more allies supported), next to what you usually do.
- The Support block tells your part in the fights: how many of your kills and assists were made with an ally within 25 m, in skirmishes and in team fights. These counts are marked "≈" because they are estimates: the game does not say which kills your assists were for.
- The detail of a build shows the ability order its author wrote.
- The Damage & build tab of a match shows the order you unlocked and upgraded your abilities in, with the times.
- The popular items of the Builds tab name the ability they are most often imbued into, with its share. The other choices show when the item is hovered.

### Changed

- After the update, your archived matches are analysed again once, in the background, to add these figures.

### Fixed

- The database engine is updated to a version that fixes a security flaw in SQLite (CVE-2026-119375).

## [0.2.2] - 2026-12-17

### Added

- The Builds tab names the author of each build, and shows the author's notes on an item in italics after "Author's note:".
- The dashboard lists the items you buy first most often in each phase of your last 20 analysed matches.

### Changed

- Strengths and weaknesses are marked everywhere with the shop's zigzag arrow: rising in green, falling in red.
- Every page loads in one large panel centred in its column.
- In a match, the strengths and the purchases sit in one panel with short titles.
- The neutral rows of the Review tables are tinted, and their header is set apart.
- The description of a build is larger, on a raised panel.
- A match opens faster: its data is read once for all its tabs, and the item catalogue is no longer read again for each of them.
- The dashboard and the Review stay smooth while a synchronisation runs, instead of being recomputed after each match it records.
- The Builds, Purchases and Review pages are lighter: the card of an item is drawn only when you hover it, and pictures load as they come into view.
- The log files no longer contain your Windows user name, your account id or your Steam id, should you attach them to a report.
- The installer is a little smaller.

### Fixed

- In the damage of a match, "Knocked off Zipline" (being knocked off a zipline) had no icon. It now shows the zipline icon of the game.

## [0.2.1] - 2026-12-15

### Added

- Items in the Review, and in the damage table of a match, show their full card when hovered, like in the Builds tab.

### Changed

- In the Deaths and resistance tab of the Review, your resistance items stand on the right, beside your deaths, when the window is wide enough.
- The icons of the game rules, beside the map of a match, are larger.
- The objectives history writes the colour of each lane as a word, in that colour and in the language of the app, instead of a dot.

### Fixed

- The tracks and the legend under the map of a match could show squares and circles instead of the icons of the Guardians, the Walkers and the Mid Boss. They now show the same icons as the map.

## [0.2.0] - 2026-12-14

### Added

- A Support block in the Analysis tab of a match. Phase by phase, it shows your damage to heroes (and to your lane opponents in the early game) and the healing and barrier you gave, to your allies and to yourself, compared with the Paige players of the tier above yours.
- A Purchases tab in each match. It names the enemies who weighed on the match (a carry nobody handled, an unkillable tank, an enemy support) and the items that answer them, from the counters Paige players buy against that hero to anti-heal, resist shred or resists for what the enemy did. Each one says whether you bought it in time, late, not at all, or whether an ally already had it. It also shows the key items of your style, compared with the players who built like you, your personal choices, and your purchases on a time axis. These are leads to consider, not rules.
- Items in the Purchases and Damage & build tabs show their full card when hovered, like in the Builds tab.

### Changed

- The strengths and weaknesses line and the purchases line of the Analysis tab are aligned and easier to read.
- The comparison of your purchases with the community no longer fails on deadlock-api's timeouts, and the Purchases tab says when it is still on its way.
- After the update, your archived matches are analysed again once, in the background, to add the support figures.

## [0.1.9] - 2026-12-08

### Added

- A Builds tab. It shows the items most bought on Paige over the last 7 days, laid out like the game's own popular items page, and her 5 most-played builds. Each build opens on its full content: its categories, the optional ones, the ability to imbue and the author's notes. Every item shows its full card when hovered.

### Changed

- The item catalogues are downloaded again as soon as a new version of the game comes out, instead of waiting for the end of their week.

### Fixed

- The libraries the app is built with are up to date, one of them (`serde_json`) with a security fix.

## [0.1.8] - 2026-12-01

### Changed

- The page the browser shows after the Steam sign-in wears the look of the app (its dark background, its logo, its fonts and colours), with the text centred.

### Fixed

- At the first opening of the Paige tab after a launch, the tab says it is loading until her values of the day are in, instead of showing the old ones for a moment.

## [0.1.7] - 2026-11-27

### Fixed

- The Paige tab could show her values from before a game patch for up to a week. It now downloads them again once at each launch of the app, and shows the new ones as soon as they are in.

## [0.1.6] - 2026-11-27

### Changed

- The icons of the objectives and of the Mid Boss are larger on the map of the match replay.
- A match opens once all its tabs are ready (its replay built, the comparison with your rank downloaded), so that nothing fills in after the loading panel, however long its downloads take.
- When the app downloads several game catalogues at once (heroes, items, ranks, map), each waits for its turn within deadlock-api's request budget instead of being given up.

### Fixed

- The libraries the app is built with are up to date, two of them (`url` and `cookie`) with a security fix.

## [0.1.5] - 2026-11-16

### Changed

- The match replay is smoother and uses less of the processor: the map and its tracks are redrawn once per second of the match instead of at every frame.
- A synchronisation saves only the matches that changed, so it is faster on a long history, and the open match no longer reads its archive again each time a match's details arrive.
- The app and its installer are lighter: the program is optimised as one unit and the fonts keep only the Latin characters.

### Fixed

- A match archive this version of the app cannot read is kept on the PC past the 90 days instead of being deleted when the app starts; the match page says so, and a later version may read it again.
- When you come back to a window that was minimised or hidden during a replay, the replay goes on from where it was instead of jumping ahead.

## [0.1.4] - 2026-11-14

### Added

- The match replay shows the 12 players in a strip above the map, with their health or the seconds left before they respawn.
- A live feed of the last five events (deaths with their killer, objectives lost, the Mid Boss and who took the Rejuvenator), a fixed history of the objectives destroyed with the colour of their lane, and a reminder of the game's timings.
- A legend under the replay's tracks. Each kind of event has one icon (the objective's own, the Mid Boss, a skull for deaths) whose colour tells the team, and the map shows the objectives as icons in their team's colour and the official Mid Boss icon.

### Changed

- The replay uses the game's teams, Hidden King and Archmother, with their colours and logos, on the map and everywhere around it.
- The time bar and its tracks sit right under the two teams, so the replay can be driven without scrolling; the teams are centred.
- The events under the time bar are split into three titled tracks (objectives, Mid Boss, deaths), separated by a thin line and no longer overlapping their titles.

### Removed

- The replay's "At mm:ss" panel, replaced by the live feed and the players strip.
- The "Game schedule" row under the time bar; its timings are now in the rules reminder.

## [0.1.3] - 2026-11-13

### Added

- A replay of the match on the map, in the Timeline tab: the 12 heroes move second by second with the objectives, under a playback bar, next to an "At mm:ss" panel that lists the objectives destroyed and the dead players, and the events of the match.

### Changed

- The review summary sets your weak and strong points side by side when the window is wide.
- The match list alternates the background of its rows, so each match reads as one line.
- Opening a match or the review shows a short "Analysing…" step before the page, even when the data is already there; going back to a page skips it, so the page returns where you left it.
- While a sync runs, a match still waiting for its detail cannot be opened: its row says "In progress…" until the sync has archived it.

### Removed

- Street Brawl matches: the app no longer downloads them, and removes the ones it had stored.

## [0.1.2] - 2026-11-02

### Added

- A Paige page: her artwork, her keywords, all her stats with what each level adds, her weapon, and her four abilities. Click an ability to see its details and switch its upgrade tiers (1, 2 and 5 points) on and off to see what they change, including the timings the game does not show.

### Changed

- The interface uses the Alegreya fonts, closer to the game's look.

## [0.1.1] - 2026-10-28

### Changed

- Settings → Storage: while the app checks what a lower limit would remove, a "Checking…" line shows next to the limit.

## [0.1.0] - 2026-10-28

First public beta.

### Added

- Link your Steam account in your browser; TheLibrary never sees your password.
- Your Deadlock match history, synchronised from deadlock-api.com at startup, every 13 minutes and on demand.
- The detail of your Paige matches of the last 90 days, kept on your PC.
- A match page with your strengths and weaknesses compared with Paige players of your rank and with your own habits, your damage by source, your final build, the 12 players and the timeline of the match.
- A review of your last 20 matches: the weak and strong points that recur, your deaths by phase and when you buy your resistance items.
- A dashboard on your latest matches and a match history with filters.
- Settings: account, synchronisation, storage limit, language, diagnostics.
- French and English interface.
- Updates inside the app: TheLibrary tells you at startup when a new version is out, and installs it when you choose to.
