# backstep

a backlog finder for rhythm games. a backlog here is the charts a player hasn't played yet. it can also be those not cleared, without a full combo or a perfect, or below a grade or score. each chart difficulty gets its own tab, and the list can be sorted, searched and filtered by level. one static page: it reads each game's scores straight from your browser.

use it at <https://backstep.lucid.gay/>. pick a game, then a source, which is where that game's scores are kept. then type the player's name on that service, or pick a file. the address holds the game, source, player and tab, so a list can be bookmarked or shared.

## games

a service is searched by the player's name there: the StepManiaX username or id, the Kamaitachi username, the AquaNet username, the V-ARCHIVE nickname. official game accounts, such as Konami's e-amusement, aren't read.

- StepManiaX: DesktopMan's StepManiaX API (api.smx.573.no)
- SOUND VOLTEX: Tachi's Kamaitachi (kamai.tachi.ac), or the save file of your own Asphyxia CORE or MonkeyBusiness server
- maimai DX, CHUNITHM and O.N.G.E.K.I.: AquaDX (aquadx.net), or the export file of your own AquaDX server
- DJMAX RESPECT V: V-ARCHIVE (v-archive.net)
- DanceDanceRevolution, beatmania IIDX and GITADORA: the save file of your own Asphyxia CORE or MonkeyBusiness server
- jubeat, pop'n music and MÚSECA: the save file of your own Asphyxia CORE server

Asphyxia CORE and MonkeyBusiness are private servers for Konami's arcade games, and AquaDX is one for SEGA's. the page reads the save or export file of one you run, and names the file to pick. the song and chart lists of every game but StepManiaX and DJMAX RESPECT V come from Tachi's seed files on GitHub.

## privacy

the page talks to the services above, raw.githubusercontent.com and lucid.gay, and each of them sees your ip address. v-archive.net's privacy page says it logs the address, time and browser of each request for a month. the footer's badge loads from lucid.gay, my own site. whoever hosts the page sees it as well: on GitHub Pages, GitHub.

what it saves (lists, scores, the notification switch, hidden songs) stays in your browser, and "forget saved data" in the filters panel clears it. a save or export file is read in the browser, held in memory while the page is open, and never uploaded or stored. a chart's YouTube link sends YouTube its title and artist, and only when clicked.

## credits

- DesktopMan's StepManiaX API: free for non-commercial use. <https://github.com/DesktopMan/smx-api-docs>
- Tachi, for Kamaitachi's open api and its seed files (Unlicense). <https://github.com/zkldi/Tachi>
- AquaDX, licensed CC BY-NC-SA 4.0, credited with its licence on the page. <https://aquadx.net>
- V-ARCHIVE, a personal fan site, for its open api, with no guarantee. <https://v-archive.net>
- feature ideas from noahm's smx-unplayed (unplayed.smx.tools) and brownie-in-motion's smx (smx.flag.sh)

backstep is free, with no ads. it isn't affiliated with any of them, nor with Step Revolution, SEGA, Konami, NEOWIZ (DJMAX is © NEOWIZ), Asphyxia CORE or MonkeyBusiness.

## about

a personal hobby project, shared as-is, with no warranty and no support. `tests/live-check.js` runs here weekly and checks each service still answers the way the page reads it. issues and pull requests aren't wanted. a security problem goes by SECURITY.md. MIT licence, see LICENSE.
