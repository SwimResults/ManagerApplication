# Start list rules (lineups)

Last reviewed: 2026-12-01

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
| Manual style per start | event page, "Lagen je Start" (`content/event/heat-style-editor/`) |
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

| Key | Values | Meaning |
| --- | --- | --- |
| `from` | `{events: [..]}` or `{heat: n}` | athletes with a start in these events of the meeting, or in heat `n` of the target event (must be an earlier heat) |
| `score` | `bestPoints`, `sumPoints` (from events) · `points`, `time` (from a heat) | best / sum of points over the events · points / final time in the heat |
| `take` / `drop` | number (one of them, or none = all) | keep the best `take` · remove the worst `drop` |
| `lanes` | `seeded` · `keep` (from a heat) · `fixed` + `laneOrder` | seeding order of the pool (8 lanes: 4 5 3 6 2 7 1 8) · same lane as in the source heat · lanes by rank |
| `style` | `event` · `fromBestEvent` (from events) · `keep` (from a heat) | no own style · style of the best-scoring event (start's own style, else the event's) · as in the source heat |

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

## Storage

`lineup-rules.json` in `app.getPath('userData')` via `lineup-rules:get` / `lineup-rules:set` (`main.js` checks the
envelope, writes atomically and sends `lineup-rules:changed` to the other windows); browser: `localStorage.lineupRules`.

```jsonc
{"format": "swimresults-lineup-rules", "version": 1, "rules": [ /* LineupRule[] */ ]}
```

`parseRulesFile()` checks format and version, keeps only known fields and drops rules without id, meeting, target or
rounds (warning). Rules are per meeting (`meeting` = meet_id).

## Code map

| File | Contents |
| --- | --- |
| `model/lineup-rule.ts` | `LineupRule`, `LineupRound`, allowed values, file format, `exampleRule()` |
| `functions/lineup-rule.functions.ts` | `ruleProblems`, `roundForHeat`, `roundsAfterHeat`, `parseRulesFile` |
| `functions/lineup-propose.functions.ts` | `proposeLineup`, `rankCandidates`, `seedingOrder`, `pointsOfStart`, `toLineupEntries`, `diffLineup` |
| `service/lineup-rules.service.ts` | load/save rules (IPC or localStorage), `rulesFor(meeting, event)` |
| `service/lineup-data.service.ts` | loads the rule's events and starts and the meeting's pool for a proposal |

## Known limitations

- A LENEX re-import of the target event after eliminations brings the deleted starts back; apply the rounds again.
- Pools with lane 0: the API sends `first_lane: 0` also when unset, so seeding starts at lane 1 (as in the display).
- Points need the meeting's `course`.
