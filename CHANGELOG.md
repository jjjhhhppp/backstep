# changelog

## 0.1.0 (not released yet)

first version.

- the backlog, by default: the charts a player hasn't played yet, a tab per difficulty, sortable and searchable
- the backlog can also be not cleared yet, no full combo yet, no perfect yet, below a grade or below a score. each game offers only what its scores hold. a level filter works with any of them
- each backlog but not played yet can count all charts, played charts only or cleared charts only (not cleared yet: all or played only)
- the backlog or all charts, with lamp, best score and grade, and the completion count (only the counts the game has)
- filters: level, score, other difficulties shown together. a random pick from the list
- csv and json export of the list shown
- "hide" on a row takes a whole song out of the backlog, in every difficulty and mode. "hidden songs" lists them to show again
- the view is kept in the address, the backlog choice too, so a link opens the same list. the backlog choice is never stored in the browser
- three steps, the same in every game: the game, its source, then the player. a game with one source shows it already picked, with its name and credit. a game with several waits for a pick. the list shows once a player is found
- the game and the source are not remembered. a link with game= and source= opens them, and a link without a source opens the game's first. a bare visit shows the chooser. picking another source starts afresh, without the player and the list
- lists and scores are cached in the browser. offline, the last list stays, with the time it was loaded
- a full browser store drops the least used saved lists first. the notification switch stays
- "forget saved data" clears the saved lists, the hidden songs and the notification switch of every source, not only the one on screen
- new scores show up while the page is open. StepManiaX's come at once over its live connection. each online source is also checked again every 5, 15 or 30 minutes
- desktop notifications when a chart is cleared, whatever backlog is on screen, off until switched on. where a game's source has no clears, they tell of a new chart played, and the switch says which
- the notification switch is on only while notifications work. beside it a status says on and working (with the time), or off. off by choice, it says what turning it on does
- when notifications can't work, the switch turns off and says why: permission refused, blocked or withdrawn, a browser without them, or a notification that failed. turning it on again tries again
- the status is checked on every visit and when the page is back in view. a screen reader hears changes of state only
- a notification counts once the browser shows it. clicking it focuses the page's tab, on that game
- where the browser shows notifications only through a service worker, `sw.js` does that. it is registered only while a switch is on, and goes when the last one is turned off or the saved data is forgotten
- a YouTube search link on each chart
- light and dark from the system, a phone layout with a sort list
- a footsteps emoji as the page's icon
- each source's credit is one line, "data from X.", with the data's licence linked where known: CC BY-NC-SA 4.0 for AquaDX. thanks and disclaimers are in the README, with where each game's scores come from
- the footer's lucid.gay badge loads live first, and the copy in `img/` shows when lucid.gay can't be reached
- the page says only what the service reports, and shows no list without scores. it says "<service> has no public player named <name>", or "<name> is on <service>, but has no <game> scores there yet". AquaDX answers both the same for O.N.G.E.K.I., so there the page says it can be either
- a player renamed or deleted since the last visit reads as not found on Kamaitachi and AquaDX, and a renamed one on V-ARCHIVE
- on Kamaitachi, AquaDX and V-ARCHIVE, a player whose scores fit none of the game's charts gets an error and no list, not every chart unplayed
- a song or chart that doesn't load is left out of its list, with a line under the list, instead of losing the whole list. more left out than its source expects is an error
- while another player is looked up, no list shows until all their scores are in. a lookup that fails brings back the list before
- SOUND VOLTEX from Tachi's Kamaitachi: the song and chart lists from Tachi's seed files, the player's clears from its api
- maimai DX, CHUNITHM and O.N.G.E.K.I. from AquaDX, loaded live by the AquaNet username. the chart lists are Tachi's seed files, matched to AquaDX's records by the game's music id and difficulty, never by title. CHUNITHM's World's End charts are left out
- AquaDX gives no clear for a chart, so a played chart shows "played" rather than "failed", and the summary counts charts played. notifications tell of a new chart played
- maimai DX and CHUNITHM backlogs: not played yet, no full combo yet, no perfect yet, below a score, and below a grade for maimai DX. O.N.G.E.K.I. has full combo, all break, grade and score, no clears
- DJMAX RESPECT V from V-ARCHIVE, loaded live by the player's nickname: unplayed, played and full combo. the backlogs are not played yet, no full combo yet and below a score
- a mode strip for DJMAX RESPECT V (4B, 5B, 6B, 8B). only the mode picked is loaded. it is in the address and never stored, and back and forward in the browser step through mode picks
- picking another mode takes the list away until that mode is loaded, so no chart or score shows under another mode's name
- V-ARCHIVE's records have no clear and no perfect, so the page offers neither. notifications tell of a new chart played in the mode on screen
- the save file of your own local server, picked on the page. it is read in the browser, never uploaded and never stored. after a reload the page asks for it again
- SOUND VOLTEX from Asphyxia CORE's `sdvx@asphyxia.db`: lamps, grades and the best score of each chart. from MonkeyBusiness's `db.json`: the best score and the played charts. its save doesn't say which game version a score is from, so there are no clears or grades
- DanceDanceRevolution from Asphyxia CORE's `ddr@asphyxia.db` or MonkeyBusiness's `db.json`, singles and doubles (doubles under the tabs DP BASIC to DP CHALLENGE). an Asphyxia save keeps the last play of each chart, so its one backlog is not played yet. a MonkeyBusiness save keeps the best, so it also offers no full combo yet and below a score
- jubeat from Asphyxia CORE's `jubeat@asphyxia.db`: normal and hard mode, with the lamp and the best score of each chart
- pop'n music from Asphyxia CORE's `popn@asphyxia.db`: the best score of each chart across versions, no medals
- MÚSECA from Asphyxia CORE's `museca@asphyxia.db`: the best score of each chart, no lamps
- beatmania IIDX from Asphyxia CORE's `iidx@asphyxia.db` or MonkeyBusiness's `db.json`, SP and DP: the lamp and the best EX score of each chart
- GITADORA from Asphyxia CORE's `gitadora@asphyxia.db` or MonkeyBusiness's `db.json`, guitar, bass and drums: the best achievement rate of each chart, no clears
- maimai DX, CHUNITHM and O.N.G.E.K.I. from the export file of your own AquaDX server (`AquaDX_<game>_export_NAME.json`): the best record of each chart, as from aquadx.net. the card's access code and other players in the file are dropped as it is read, never shown
- players in a file show as player 1, player 2, or by the name in the file. a file with several waits for a pick unless the address names one of them
- under the list the page counts what it skipped in the file. a file that isn't this game's save gets a message and no list
