# Start list rules (lineups)

Last reviewed: 2026-12-09

A start list rule describes how the heats of a **target event** are filled, for formats such as a points battle:
the best 8 by World Aquatics points from a list of earlier events qualify, each in the style of their best event,
and after each heat the 2 with the fewest points are out. A rule only **proposes** a line-up. The operator checks
it, decides ties, and applies it; the server then holds ordinary starts, so the display and all apps work unchanged.
Design history: `docs/plans/start-lineups.md` in the SwimResults workspace repo.

## Building blocks

| Part | Where |
| --- | --- |
| Own style per start (`Start.style`, empty = the event's) | start-service; shown in the display (`style` column) and start lists |
| Set a heat's complete line-up: `PUT /start/meet/:meet_id/event/:event_id/heat/:heat_id/lineup` | start-service, `StartService.setHeatLineup` |
| Manual style per start | start lists page, "Lagen je Start" (`content/event/heat-style-editor/`) |
| Rules, proposal, preview | `src/app/lineup/` (this doc) |

The lineup route matches existing starts of the heat by athlete id, then by name + year; matched starts get the new
lane and style, missing ones are created, and the rest are deleted. It refuses (409) to delete a start that already
has results, and creates the heat if it doesn't exist.

## Rule format

```jsonc
{
  "id": "r-…", "meeting": "XYZ26", "name": "Punkte-Battle weiblich",
  "target": {"event": 40},
  "rounds": [
    {"heat": 1, "from": {"events": [3, 7, 12]}, "score": "bestPoints", "take": 8, "lanes": "seeded", "style": "fromBestEvent"},
    {"heat": 2, "from": {"heat": 1}, "score": "points", "drop": 2, "lanes": "keep", "style": "keep"},
    {"heat": 3, "from": {"heat": 2}, "score": "points", "drop": 2, "lanes": "keep", "style": "keep"}
  ]
}
```

A heat of **another event** is a source too: `"from": {"event": 20, "heat": 3}` (e.g. the final, event 41, from the
semi-final heat 3 of event 20). Without `event` the heat is one of the target event.

| Key | Values | Meaning |
| --- | --- | --- |
| `from` | `{events: [..]}` or `{heat: n, event?: m}` | athletes with a start in these events of the meeting, or in heat `n` of event `m` (any heat; without `event`: of the target event, and then it must be an earlier heat) |
| `score` | `bestPoints`, `sumPoints` (from events) · `points`, `time` (from a heat) | best / sum of points over the events · points / final time in the heat |
| `take` / `drop` | number (one of them, or none = all) | keep the best `take` · remove the worst `drop` |
| `lanes` | `seeded` · `keep` (from a heat) · `fixed` + `laneOrder` | seeding order of the pool (8 lanes: 4 5 3 6 2 7 1 8) · same lane as in the source heat · lanes by rank |
| `style` | `event` · `fromBestEvent` (from events) · `keep` (from a heat) | no own style · style of the best-scoring event (start's own style, else the event's) · as in the source heat (start's own style; from another event, else that event's style if it differs from the target event's) |

`ruleProblems()` lists what makes a rule unusable (codes = i18n keys below `LINEUP.PROBLEM`).

## Proposal (`proposeLineup(rule, heat, data, tieChoice)`)

1. **Candidates:** athletes are identified by athlete id, else by name + year. Empty lanes are skipped.
2. **Score:** points come from the API (`start.points`) if set, else from the final time (latest `result_list`, else
   `livetiming_result`) with the start's own style or the event's style, the event's gender, the meeting's course and
   start date (same tables as the display, `core/points/`). Disqualified starts and starts without a time have no score.
3. **Rank:** best first (points descending, time ascending), no score last, then by name; equal scores share a rank.
4. **Cut:** `take` / `drop`. If the last athlete who advances and the first who doesn't have the same score (also both
   without a score), the proposal has a **tie**: the operator picks `places` of the tied athletes (`tieChoice` =
   their keys). Until then there are no entries.
5. **Lanes and style** as configured; entries are sorted by lane.

Problems (codes below `LINEUP.PROPOSAL`): `NO_ROUND`, `NO_CANDIDATES`, `UNSCORED_ADVANCE` (an athlete without a score
advances), `FEWER_THAN_TAKE`, `TOO_MANY_FOR_LANES`, `LANES_MISSING`.

`toLineupEntries()` turns the proposal into the request for `setHeatLineup`; `diffLineup(current, entries)` shows the
change against the heat's current starts (new / kept, moved, restyled / removed, and removed starts with results,
which the server refuses).

Heat rounds read the source heat's times from the API, so the finished heat's results must have been pushed first.
Scores of a heat from another event use that event's style and gender.

## UI

- **Start lists page** (`#/lineup/<n>`, sidebar "Startl.", managers and admins; `ui/lineup-view.component`): an event
  dropdown in the header; below it the rules of that event and "Lagen je Start" for each heat. The event page only
  links here ("Startlisten-Regeln und Lagen"), the schedule stays read-only.
- **Rules section** "Startlisten-Regel" (`ui/lineup-panel.component`): the rules whose target
  is this event. Without one: "Regel anlegen" (template: best 8 by best points → drop 2 → drop 2; the source events
  still have to be entered) or "Importieren". Per rule: one row per round with a summary and "Vorschlag";
  "Bearbeiten", "Exportieren" (`.srrules`, same format as the stored file), "Löschen".
- **Editor** (`ui/lineup-rule-editor.component`): name and one table row per round (heat, source, score, count,
  lanes, style). A heat source has an event field ("WK", empty = this event) and the heat number. Problems are listed below; saving needs a valid rule. Switching the source sets matching defaults.
- **Proposal** (`ui/lineup-proposal.component`): loads fresh data, shows the ranking (the athletes who advance, the
  tied ones and 3 below the cut; "Alle anzeigen" for the rest) with score, source event and style. A tie at the cut
  shows checkboxes; "Übernehmen" stays disabled until exactly the free places are chosen. Below: the changes to the
  heat. Removing starts that have results is blocked. "Übernehmen" sends the line-up (`setHeatLineup`) and reloads.
- **Prompt** (`service/lineup-prompt.service`, started in `AppComponent`, main window only): when the timing system
  finishes a heat (of any event) and a round is built from that heat, a snack bar offers "Vorbereiten" →
  `#/lineup/<target event>?prepare=<heat>` opens that proposal. Nothing is applied automatically.
- Imported rules are moved to the current meeting and event with new ids; check their source events.

## Storage

`lineup-rules.json` in `app.getPath('userData')` via `lineup-rules:get` / `lineup-rules:set` (`main.js` checks the
envelope, writes atomically and sends `lineup-rules:changed` to the other windows); browser: `localStorage.lineupRules`.

```jsonc
{"format": "swimresults-lineup-rules", "version": 1, "rules": [ /* LineupRule[] */ ]}
```

`parseRulesFile()` checks format and version, keeps only known fields and drops rules without id, meeting, target or
rounds (warning). Rules are per meeting (`meeting` = meet_id).

**On the server:** each meeting's rules are also stored on meeting-service as settings kind `lineup-rules`, with data
`{"format": "swimresults-lineup-rules", "version": 1, "rules": [ /* only this meeting's rules */ ]}`, and synced
automatically when logged in with access to the meeting (see
[architecture.md, Meeting settings sync](architecture.md#meeting-settings-sync)). The local file additionally keeps
`"sync": {"<meet_id>": {"serverVersion": 3, "dirty": false, "lastSyncedAt": "…"}}`; exports (`.srrules`) and the
server data don't contain it. A download replaces only that meeting's rules. The Startlisten page shows the sync
state next to the event dropdown and, on a conflict, lets the operator choose the server's or the local version.

## Code map

| File | Contents |
| --- | --- |
| `model/lineup-rule.ts` | `LineupRule`, `LineupRound`, allowed values, file format, `exampleRule()` |
| `functions/lineup-rule.functions.ts` | `ruleProblems`, `roundForHeat`, `roundsAfterHeat`, `sourceEventOf`, `parseRulesFile` |
| `functions/lineup-propose.functions.ts` | `proposeLineup`, `rankCandidates`, `seedingOrder`, `pointsOfStart`, `toLineupEntries`, `diffLineup` |
| `service/lineup-rules.service.ts` | load/save rules (IPC or localStorage), `rulesFor(meeting, event)`; sync kind `lineup-rules` |
| `service/lineup-data.service.ts` | loads the rule's events and starts and the meeting's pool for a proposal |
| `service/lineup-prompt.service.ts` | offers the next round after a finished heat (`promptsAfterFinish`) |
| `ui/lineup-view.component` | start lists page: event dropdown, rules section, style per start per heat |
| `ui/lineup-panel.component` | rules section: rules, rounds, create/import/export/delete |
| `ui/lineup-rule-editor.component` | rule form |
| `ui/lineup-proposal.component` | ranking, tie choice, changes, apply |

## Known limitations

- A LENEX re-import of the target event after eliminations brings the deleted starts back; apply the rounds again.
- Pools with lane 0: the API sends `first_lane: 0` also when unset, so seeding starts at lane 1 (as in the display).
- Points need the meeting's `course`.
