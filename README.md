# dashlight

A live dashboard for Claude Code, in a pane. It puts the numbers claude-hud shows, and the agents, tools and files behind them, in one panel drawn as a real picture: thin rounded cards with a soft glow, round dots that travel along dashed links, and a transparent background so your terminal shows through.

It only watches. Every hook lets the event through first and records it after; a failure in the display is swallowed, so it cannot change what a tool, turn or agent does.

## Install

In Claude Code:

```
/plugin marketplace add qkey41una/dashlight
/plugin install dashlight@dashlight
```

Choose a scope in the panel that opens, then `/reload-plugins` if it is not applied already. To try it from a local clone, add the folder instead: `/plugin marketplace add ./dashlight`.

## Use

For a one-off session without installing, load the folder directly:

```
claude --plugin-dir /path/to/this-folder
```

- `/deck` opens the dashboard beside or above the prompt.
- `/deck-full` uses the whole window.
- `/deck-demo` plays a 34 second scripted run (marked DEMO) so you can see it move.
- `/deck-info` says how wide the pane is and what the dashboard was drawn with, for when it looks too wide or too narrow.

## What it shows

- The session's name (what you set with `/rename` or `--name`, otherwise the title Claude Code generated), above the picture so any script shows.
- Model and version, effort, project, git branch (with `*` when there are changes), how long the session has run (a resumed session counts from its first launch), cost. A model switch is shown for 40 seconds and logged.
- Context, and every plan limit the session reports (5 hour, 7 day) with the time until it resets. With no limits reported it says so instead of showing 0%.
- A forecast for the 5 hour limit: when it will run out at the pace of the last half hour, shown in amber (`out 38m`) in place of the reset time, and only when that is sooner than the reset.
- The prompt cache: its hit rate over the main conversation's responses, and how long it stays warm before it goes cold.
- Small trend lines for context and the 5 hour limit over the last hour. A compaction shows as a drop.
- The turn: while it runs, how long, how many tools, edits, errors and denials, and what it has cost; once it ends, the same as a receipt that stays until the next turn. The cost is how far the session's figure rose during the turn, and is left out when no cost is reported.
- Lines added and removed by edits in the session (total at the right of the turn row, and in the band). Counted by dashlight from the patch that Edit and Write report, including edits by subagents; MultiEdit and notebook edits report no patch and are not counted, so the figure can differ from Claude Code's own.
- Permission checks: one cell for each of the last checks on the model's own tool calls: green allowed by a rule, blue asked and approved, amber waiting for an answer, red denied. Checks that plugins raise themselves are left out.
- A one-line band above the prompt (model, context, limits, tools, cache, time) that stays visible when the pane is closed.
- A message when context or a plan limit passes a threshold (85 and 90 percent by default).
- Counts of CLAUDE.md files, rules, MCP servers and hooks, counted from the same files and by the same rules as claude-hud.
- Tool tallies for the main loop (`Bash ×17`, failures apart), the tool running now, and todo progress.
- The markdown files read or saved, by kind: rule, skill, CLAUDE.md, memory, other.
- The advisor, the main session and each subagent as cards, with dots travelling along the links.

The advisor's replies are encrypted, so only the count and timing show.

## Settings

In `/config`, under the plugin's name:

- `theme`: auto (follows Claude Code), dark or light. `background`: transparent or solid.
- `renderer`: auto, image or text. A picture needs a terminal that draws images (Ghostty, kitty, WezTerm); anywhere else, and under tmux or ssh, `auto` uses a text version.
- `fps`: how often the picture redraws while something is working. `pane_columns`: how wide the side pane asks to be (default 64).
- One switch for each part: session name, band, banner, limits, forecast, config counts, cache, tools, todos, git, advisor, agents, docs, trends, receipt, gate, changes, log.
- `alert_context` and `alert_limit`: the percent at which a message shows once; 0 turns it off. It shows again only after the figure has dropped five points below.
- Six colour overrides, each a six digit hex such as `#d97757`.

The band repeats what a status line such as claude-hud's shows, one line above the prompt; turn off `show_band` (or the other status line) if you do not want both.

A change applies in a new session, or after `/reload-plugins`.

## Files

- `hooks/` the mod: settings, drawing, PNG encoder, live state, the text version.
- `skills/dashboard-guide/` a skill that explains the dashboard to Claude.
- `tools/gen-font.py` regenerates the bitmap font data from Maple Mono (SIL OFL).
- `tests/` run with `claude plugin test`; `tools/smoke.sh` loads the plugin in a real Claude Code.

## License

The code is MIT (see `LICENSE`). The bitmap font data in `hooks/font-lg.js` and `hooks/font-lg-bold.js` is derived from [Maple Mono](https://github.com/subframe7536/maple-font) and stays under the SIL Open Font License 1.1 (see `OFL.txt`).
