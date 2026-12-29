# changelog

## 0.1.0 (not released yet)

first version.

- the backlog first: the charts a player hasn't played yet, a tab per difficulty, sortable and searchable
- the backlog or all charts, with lamp, best score and grade, and the completion count (only the counts the game has)
- the backlog is a choice of what the game declares: not played yet (the default), not cleared yet, no full combo yet, no perfect yet, below a grade, below a score; a level filter works with any of them. each type but not played yet can count all charts, played charts only or cleared charts only (not cleared yet: all or played only). the choice is in the address, so a link opens the same list, and is never stored in the browser
- filters: level, score, other difficulties shown together; a random pick from the list
- csv and json export of the list shown
- hide a whole song from the backlog, every difficulty and mode, with the button on its row. "hidden songs" lists them to show again, and "forget saved data" clears them
- the view is kept in the address, so a link opens the same list
- lists and scores are cached in the browser; offline, the last list stays with its time
- new scores show up while the page is open: over StepManiaX's live connection, and by a read every 15 or 30 minutes for the other games
- desktop notifications when a chart is cleared, whatever backlog is on screen, off until switched on. for a game whose source has no clears they tell of a new chart played, and the switch says which
- the notification switch is on only while notes work, with a status beside it: on and working (with the time), or off
- when notes can't work (refused, blocked, withdrawn, unsupported, a note failed) the switch turns off and says why
- off by choice, the status says what turning it on does; turning it on again tries again
- the status is checked on every visit and when the page is back in view; a screen reader hears changes of state only
- a note counts once the browser shows it, and a tap on it brings up the page's tab on that game
- where the browser only shows notes through a service worker, `sw.js` does that. it is registered only while a switch is on, and goes when the last one is turned off or the saved data is forgotten
- "forget saved data" clears the notification switch of every source, not only the one on screen
- a YouTube search link on each chart
- light and dark from the system, a phone layout with a sort list
- three steps, the same in every game: the game, its source, then the player. a game with one source shows it already picked, with its name and credit. a game with several waits for a pick. the list shows once a player is found
- the game and the source are not remembered: a link with game= and source= opens them, a link without a source opens the game's first, a bare visit shows the chooser. picking another source starts afresh, without the player and the list
- SOUND VOLTEX from Tachi's Kamaitachi: its song and chart lists come from Tachi's seed files, the player's clears from the api
- maimai DX and CHUNITHM from AquaDX, read live in the browser by the AquaNet username and credited with its licence (CC BY-NC-SA 4.0). the chart lists are Tachi's seed files, joined to AquaDX's records on the game's music id and difficulty, never on titles. backlogs: not played yet, no full combo yet, no perfect yet and below a score, and below a grade for maimai DX. AquaDX gives no clear for a chart, so a played chart reads "played" rather than "failed", the summary counts charts played, and notifications tell of a new chart played. CHUNITHM's World's End charts are left out
- a source's api can be asked with a POST and a json body, a grade can be worked out from a score, and plays can be joined to the chart list on the game's own ids: all game-neutral
- a song or chart that doesn't read is left out of its list and said under the list, not the whole list lost. a source file states how many it expects: more is an error on the page
- the page says only what the service said, and shows no list without scores. it says "<service> has no public player named <name>", or "<name> is on <service>, but has no <game> scores there yet". AquaDX answers both the same for O.N.G.E.K.I., so there the page says it can be either. a player renamed or deleted since the last visit reads as not found on AquaDX and Kamaitachi too
- the AquaDX credit links its licence, CC BY-NC-SA 4.0
- a full browser store drops the least used saved lists first; the notification switch stays
- DJMAX RESPECT V from V-ARCHIVE, read live in the browser by the player's nickname: unplayed, played and full combo, with the backlogs not played yet, no full combo yet and below a score
- a mode strip for DJMAX RESPECT V (4B, 5B, 6B, 8B): only the mode picked is read, the mode is in the address and never stored
- picking another mode takes the list away until that mode is read, so no chart or score shows under another mode's name
- V-ARCHIVE's records have no clear and no perfect, so the page offers neither; notifications tell of a new chart played in the mode on screen
- a nickname V-ARCHIVE doesn't have, or a player renamed since the last visit, reads "V-ARCHIVE has no public player named …", never a player with nothing played
- a source file can declare modes, keep its charts inside its song list, and read the player lookup from the records answer: all game-neutral
- picking a mode is a step in the browser's history: back returns to the mode before, forward goes on again
- a player whose records fit none of the game's charts gets an error and no list, not every chart unplayed: SOUND VOLTEX from Kamaitachi, maimai DX and CHUNITHM from AquaDX, DJMAX RESPECT V from V-ARCHIVE
- each source's credit is one line, "data from X.", with the data's licence linked where known. thanks and disclaimers are in the README
- the README says where each game's scores come from
- the footer's lucid.gay badge loads live first, and the copy in `img/` shows when lucid.gay can't be reached
- SOUND VOLTEX, from the save file of your own Asphyxia CORE server (`sdvx@asphyxia.db`), picked on the page: lamps, grades and the best score of each chart
- SOUND VOLTEX, from MonkeyBusiness's `db.json` too, picked on the page: the best score and the played charts, with no clears or grades, as its save doesn't say which game version a score is from
- DanceDanceRevolution, from the save file of your own local server: Asphyxia CORE's `ddr@asphyxia.db` or MonkeyBusiness's `db.json`, singles and doubles (doubles under the tabs DP BASIC to DP CHALLENGE). pick the file on the page
- jubeat, from the save file of your own Asphyxia CORE server (`jubeat@asphyxia.db`), picked on the page: normal and hard mode, with the lamp and the best score of each chart
- pop'n music, from the save file of your own Asphyxia CORE server (`popn@asphyxia.db`), picked on the page: the best score of each chart across versions, no medals yet
- MÚSECA, from the save file of your own Asphyxia CORE server (`museca@asphyxia.db`), picked on the page: the best score of each chart, no lamps yet
- beatmania IIDX, from the save file of your own local server: Asphyxia CORE's `iidx@asphyxia.db` or MonkeyBusiness's `db.json`, SP and DP, picked on the page: the lamp and the best EX score of each chart
- GITADORA, from the save file of your own local server: Asphyxia CORE's `gitadora@asphyxia.db` or MonkeyBusiness's `db.json`, guitar, bass and drums, picked on the page: the best achievement rate of each chart, no clears yet
- maimai DX, CHUNITHM and O.N.G.E.K.I., from the export file of your own AquaDX server (`AquaDX_<game>_export_NAME.json`), picked on the page: the best record of each chart, as the aquadx.net source reads it. the card's access code and other players in the file are dropped as it is read, never shown. O.N.G.E.K.I. is new, with full combo, all break, grade and score, no clears yet
- the file is read in the browser, never uploaded and never stored. after a reload the page asks for it again
- players of a file show as player 1, player 2, or by the name in the file. a file with several waits for a pick unless the address names one of them
- an Asphyxia DDR save keeps the last play of each chart, so its one backlog is not played yet. a MonkeyBusiness save keeps the best, so it also offers below a score, and for DDR no full combo yet
- under the list the page counts what it did not read from the file. a file that isn't this game's save gets a message and no list
- O.N.G.E.K.I. from AquaDX too, read live in the browser by the AquaNet username, as maimai DX and CHUNITHM: full combo, all break, grade and score, no clears yet. AquaDX answers an AquaNet user with no O.N.G.E.K.I. data as not found, so the page says the name isn't there or has no scores there
- while another player is looked up, no list shows until their scores are all read. a lookup that fails brings back the list before
