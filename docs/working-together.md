# Working together: the rules both Claude projects follow

Marshall uses two Claude projects and two computers. This page keeps them from getting in each other's way. Read it at the start of every job. It was last updated for site Version 127, on December 31, 2026.

## Who does what

| | Program chat (claude.ai project) | Claude Code (home PC) |
|---|---|---|
| Owns | This repo and the live site: handicapping, picks, cards, the recording view, export files, everything in `docs/` | The Google Sheets, OBS, folders and backups on the PC, video and Shorts editing, file names after download, the YouTube connection, the check that every number in a script or description has something behind it, and the post-time deadline clock |
| Never touches | The Google Sheets, OBS, files on the PC | The code or docs in this repo, picks, weights |

- **Only the program chat pushes to this repo.** Claude Code can read and clone it. If it sees something to fix, it goes on the site requests list below, and Marshall passes it on.
- Neither project changes something the other owns, even for a small fix.
- Neither project assumes the other knows about a change. It goes in the handoff.

## Two computers

Everything on the site is saved inside one browser on one computer. Nothing moves by itself.

- **The home PC is the main record.** The work PC is a helper.
- Use the same Chrome profile every time on each computer.
- Before moving a file, check that both computers show the same version at the bottom of the page. If one is behind, refresh it with Ctrl+F5. From Version 120 the page also tells you when a newer version is out.

| Moving | How |
|---|---|
| News and video notes (and marked bets, if that's all you need) | YT Picks > Save marked bets, then Load marked bets on the other computer. Bet IDs, locks and called times go with them |
| Everything: marked bets, results, scratches, payouts, saved picks and recent programs | Record > Full export, then import that file on the Record page of the other computer |
| Programs | From Version 125 the Full export carries the last 14 days of programs, and importing it opens the recent ones. Older days: load the PDF |

- Importing the same file twice is safe. What is already on the computer wins, the file fills in the rest, and scratches from both are kept. The site says how many races it added and lists any race where the two finishes differ.
- **Mark a card's bets on one computer.** If the first picks export was made there, save the marked bets after that export, so the IDs and times go along.
- Make the results export on the home PC, from the browser that has the bets and the payouts.
- The Windows app keeps its own separate copy. It isn't used for the record or for recording.

## Rules Marshall has set

- Data first, but nothing about picks, weights or betting rules changes until he says yes.
- Units appear only in the YouTube files, never in the full record.
- Test bets stay in the test record. Nothing is public until he gives a start date.
- No betting site names or logos. Never "lock" or "guaranteed".
- His email address, passwords, private notes and full record never go in this repo, the public sheet or a video. He types the OBS password himself.
- Claude Code may upload a video, but only as **private**: never public, unlisted or scheduled. Marshall watches it and makes it public himself.
- YouTube may lock a video as private for good when it comes from an app Google hasn't audited, and its own pages disagree on this. Upload one throwaway test first and check that Marshall can switch it to public or unlisted. If he can't, he uploads the file by hand in YouTube Studio.

## Handoffs

Each project ends a job with this, for Marshall to paste into the other:

```
HANDOFF, date and time, site version
DONE:
WAITING ON MARSHALL:
SITE REQUESTS: (what, why, and an example)
WATCH OUT: (anything the other side could trip over)
```

If a handoff and this page disagree, stop and ask Marshall.

## What changed on December 30, 2026

| Version | What changed |
|---|---|
| 101 | Morning line counts for 50%. Track size and code fixed for a whole card at a time |
| 102 | Best bets are 2 units. Across the board added. Top 3 chances |
| 103 to 106 | Saved races labeled with the size and gait they were scored with. Track history and trends added, unused reports removed |
| 107 to 113 | The recording view, video cards, news cards, notes window, chapters, OBS control, thumbnail and Shorts cards |
| 114 | Play or Pass calls, saved as `call` in the full record |
| 115 | `called_at` and `exported_at` in the YouTube files |
| 116 | A scratched bet says so. A horse missing from the results page is flagged |
| 117 | Faster track changes. Scratched picks leave the video. "Before you record" check. Video kit zip |
| 118 | Joining the records of two computers. A quick "Scratched" card. The video shows when picks were locked in |
| 119 | Full export says what it saved, and offers a place to save it if the download doesn't arrive. The file is about half the size |
| 120 | Full export and YouTube export are plain buttons on the Record page. Errors show on screen. The page says when a newer version is out. The video kit names the OBS recording |
| 121 | Times are read as fifths of a second, the way programs print them (they were added as tenths). Odd call symbols (im, ip, 10p9) are read. Dover's bet minimums. The full export has a new `raw` part on each graded card |
| 122 | Bets can be typed in words on the YT Picks tab ("Race 2: 5 over 4-6"). They are saved the same way as marked bets, so the files don't change. The Record page lists cards still missing payouts |
| 123 | New bet names: "Exacta by spot", "Trifecta by spot", "Superfecta by spot" and "Super High Five by spot", for tickets with different horses in each finishing spot. Their horses column uses slashes: `#1 Name, #2 Name / #1 Name, #2 Name / #6 Name, #7 Name` is 1st / 2nd / 3rd. Bet IDs end in `TRISPOT-1` and so on. No columns changed. Old cards can get their payouts on the Record page without the program, so a later full export may hold payouts and graded races an earlier one did not |
| 124 | Import now says when it adds marked bets, saved picks or payouts, not only results. The files don't change |
| 125 | YT Picks is laid out to be read from: one card per race. Video cards and notes list the horses underneath with a reason. Pros in the picks files now use the same numbers as the rank columns, so "fastest" always means ranked 1st. Post times can be typed, so post_time may be filled for tracks that don't print it. The Full export also carries the last 14 days of programs, packed, under `prog` for each card: leave those alone |
| 126 | A day can have more than one export. When some of the day's tracks with bets aren't in an export, the file names end with the tracks that are (`youtube-bets-2026-12-31-picks-monticello.csv`) and the `.md` names the ones left out. The Pick of the Day section is left out of the `.md` when there isn't one. Marshall drops the Pick of the Day on days he doesn't have one. The notes window times each card: he is aiming for 30 to 45 seconds a race |
| 127 | The notes window uses three columns on a full monitor and grows its text to fill the window. The files don't change |

More detail on the export files: [youtube-record.md](youtube-record.md). Practice files with answers: [practice](practice/README.md).
