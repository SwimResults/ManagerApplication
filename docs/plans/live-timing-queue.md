# Live timing without lost times

Goal: without network no time is lost, and no time lands in the wrong heat. Done on 2026-12-25; how it works now is
described in [../architecture.md](../architecture.md#sending-to-swimresults).

| Situation | Before | Now |
|---|---|---|
| START gets lost | Times overwrite those of the previous heat | Every time carries event and heat |
| No network | START, times and STOP are lost | They wait on disk and are sent in order |
| Network comes back | START gets the time of arrival | The request says how long ago it happened |
| SRM is closed or crashes meanwhile | Lost | Sent when live timing is started again |
| Lane without a swimmer | Counts as failed | Put aside at once, the next times aren't held up |
| Auto import fails | Not tried again | Tried again; only a finished import counts |

Decisions:
- **Server first:** import-service accepts `event`, `heat` and `age` with every action. Older SRM versions keep working.
- **`age` in milliseconds** instead of a timestamp, so a wrong clock at the pool doesn't matter.
- **One after the other.** The order is always right, and the server never changes a start twice at the same time.
- **The heat of a time:** ALGE: the heat that was started. OMEGA: the heat in the frame of the time. Manual timing: the
  selected heat.
- Nothing is sent or collected while live timing is switched off.
- Not tested with real hardware, because no recorded timing data exists.
