# dashlight

**English** · [简体中文](README.zh-CN.md)

A live dashboard for Claude Code, in a side pane. It shows what claude-hud shows, plus the agents, tools and files behind the numbers, drawn as a real picture: soft cards, a beam of light running to whatever is being called, and a transparent background so your terminal shows through.

<p align="center">
  <img src="docs/hero.png" alt="dashlight docked beside a conversation in a Ghostty window: usage gauges, the turn, permission checks, the advisor, subagents and the files read" width="900">
</p>

<sub>An illustration: dashlight docked beside a conversation in a Ghostty window, composed from the built-in demo render (the demo tag is left on). The conversation is made up. It is not a screenshot of a real session.</sub>

<p align="center">
  <img src="docs/demo.gif" alt="the pane running the built-in demo for 34 seconds" width="460">
</p>

<sub>The built-in `/deck-demo` run, 34 seconds, as it loops (no sound). The boxes stay where they are; only what is under way moves: the line between two boxes, the edge of a working box, what is inside a box (see "Good to know").</sub>

<p align="center">
  <img src="docs/preview-dark.png" alt="dashlight on a dark terminal" width="330">
  &nbsp;&nbsp;
  <img src="docs/preview-light.png" alt="dashlight on a light terminal" width="330">
</p>

<sub>The same busy moment on a dark and on a light terminal. All of these are rendered from the demo, not from a real session.</sub>

It only watches. Every hook lets the event through first and records it afterwards, and a failure in the display is swallowed, so dashlight cannot change what a tool, a turn or an agent does.

## Install

In Claude Code:

```
/plugin marketplace add qkey41una/dashlight
/plugin install dashlight@dashlight
```

Choose a scope in the panel that opens, then run `/reload-plugins` if it is not applied yet.

To try it from a local clone, add the folder instead (`/plugin marketplace add ./dashlight`), or load it for one session without installing:

```
claude --plugin-dir /path/to/dashlight
```

## Use

| Command | What it does |
|---|---|
| `/deck` | Opens the dashboard beside or above the prompt |
| `/deck-full` | Uses the whole window |
| `/deck-demo` | Plays a 34 second scripted run (marked demo), so you can see it move without a real session |
| `/deck-info` | Says how wide the pane is and what it was drawn with, for when it looks too wide or too narrow |

A new session opens the dashboard by itself, without taking the keyboard. Claude Code shows a pane a mod opens unasked only in a terminal at least 144 columns wide (110 once you have opened it yourself); in a narrower one, use `/deck`. When the pane sits above the prompt instead of beside it, it is a small box of text: the status line, the configured counts, the permission mode, what main and each agent are doing, and the scripts, files and agents lists, which open on a press.

The pane asks for its width each time it opens (`pane_columns`, default 64). If you drag it to another width, yours wins; close and reopen `/deck` to apply a new setting.

## What it shows

The dashboard is four cards, then the cast (advisor, main session, agents), then the files and the scripts side by side, then a short log.

**Usage**
- Context, as one bar coloured by what fills it, with its legend under it; then every plan limit the session reports (5 hour, 7 day), each as a gauge with the time until it resets. With no limits reported it says so instead of showing 0%.
- A forecast for the 5 hour limit: when it will run out at the pace of the last half hour. It shows in amber (`out 38m`) in place of the reset time, and only when that is sooner than the reset.
- Trend lines for context and the 5 hour limit over the last hour, beside their gauges: off by default, `show_trends` turns them on. A compaction shows as a drop. They appear after about two minutes of observation.

**Activity**
- Tools: what is running now, then the finished tallies (`✓ Bash ×17`).
- The turn: while it runs, how long, how many tools, edits, errors and denials, and what it has cost. Once it ends, the same as a receipt that stays until the next turn. The cost is how far the session's figure rose during the turn, and is left out when no cost is reported.
- Lines added and removed by edits in the session (total at the right of the turn row, and in the band).
- The todo in progress, and how far through the list.
- Permission checks, one cell each: green allowed by a rule, blue asked and approved, amber waiting for an answer, red denied. Only the model's own tool calls count.

**Changes**
- In a git repository: what the working tree has changed, by anyone (lines added and removed, and three of the files). Outside one: the files Claude changed with Edit and Write this session.
- The git state: the branch, how many files are changed, and how far it is ahead of or behind its upstream. Nothing is said about ahead and behind when there is no upstream.
- In a short pane this whole card goes at once, so the docs card keeps its room.

**Setup**
- Counts of CLAUDE.md files, rules, MCP servers and hooks, counted the way claude-hud counts them.
- The prompt cache: hit rate over the main conversation's responses, and how long it stays warm before it goes cold.

**Header**
- Session name (what you set with `/rename` or `--name`, otherwise the title Claude Code generated), model and version, effort, project, git branch (with `*` when there are changes), how long the session has run, cost. A model switch is shown for 40 seconds and logged.

**Background shells and the permission mode**
- Background commands (`run_in_background`, or sent there with ctrl+b): one line each under the picture, with its command and whether it runs, is done, failed (with the exit code), stopped, or is quiet. Press a line to open the last lines of its output, press again to fold it.
- While one runs, the band above the prompt has a `shell ×N` button that opens the dashboard.
- The permission mode (`auto`, `accept edits`, `plan`, `bypass`, `don't ask`) in the header and the band; nothing for the ordinary mode.
- Claude Code gives a mod neither a list of background tasks nor the permission mode, so dashlight reads them from the session's transcript, the way claude-hud does, and from the `permissions.defaultMode` in your settings. That is a file format, not an official API: if it changes, these parts go quiet and nothing else is affected. A shell counts as running until its end notice shows in the transcript; one whose output file has not changed for 15 minutes is shown as `quiet` (it may have ended) and is not counted. After `/reload-plugins`, only shells that are still writing are picked up again. The output is masked for credentials and stripped of colour codes before it is shown. The count can differ from Claude Code's own footer, and pressing the line does not open Claude Code's own shell panel; that has no interface for a mod.

**Agents and files**
- The advisor, the main session and each subagent as cards. A card has a bright edge only while it is working; idle ones are faint. Each subagent card shows its cost estimate and how much of its context window it has used, from the engine's own list of agents.
- When Claude stops to wait for you (a permission, your answer, a dialog), the main card turns amber and says `waiting for you` and what for, the band begins with it, and one message shows when the wait starts. It does not rest on the colour: the words are there too.
- The files read or saved, newest first, any kind (a dot for what each is: rule, skill, CLAUDE.md, memory, other), beside the commands run (a dot for how each ended). The log under the picture links each file read to its folder.
- A call is drawn while it happens: a beam of light runs from the main card to the files (a read or an edit), the scripts (a command), the advisor or an agent, and that card lights up. Idle, nothing joins the cards.
- An agent Claude starts through a skill (such as a code review) has a card too. Every card is headed by what the agent is (`code-review`, `web-fetch`, `Explore`), then its model.

**One line above the prompt**
- A band with model, context, limits, tools, cache, lines changed and session time, visible even when the pane is closed. It repeats what a status line such as claude-hud shows; turn off `show_band` (or the other status line) if you do not want both.

**Messages**
- A message when context (85% by default) or a plan limit (90%) is passed. It shows once, and again only after the figure has dropped five points below.

The advisor's replies are encrypted, so only the count and timing show.

## Settings

In `/config`, under the plugin's name. A change applies in a new session, or after `/reload-plugins`.

| Setting | Default | Meaning |
|---|---|---|
| `theme` | `auto` | `auto` follows Claude Code's own light theme. Or pick one: `dark`, `light`, or a whole palette from an editor theme: `tokyo-night`, `catppuccin-mocha`, `gruvbox-dark`, `nord`, `dracula`, `catppuccin-latte`, `solarized-light` |
| `background` | `transparent` | `transparent` lets the terminal show through; `solid` fills it (use this if your terminal draws the transparent parts wrongly) |
| `renderer` | `auto` | `image`, `text`, or `auto`. A picture needs a terminal that draws images (Ghostty, kitty, WezTerm); anywhere else, and under tmux or ssh, `auto` uses a text version |
| `fps` | `30` | How often per second the moving light of a call is repainted; the rest of the picture is redrawn when it changes, and at least every 30 seconds |
| `pane_columns` | `64` | Width the side pane asks for (40 to 120) |
| `cell_ratio` | `2.55` | A terminal cell's height over its width (1.8 to 3). Raise it if there is a blank band above and below the picture, lower it if the blank is at the sides |
| `show_session_name` `show_band` `show_banner` `show_limits` `show_forecast` `show_config_counts` `show_cache` `show_tools` `show_receipt` `show_changes` `show_todos` `show_gate` `show_git` `show_shells` `show_mode` `show_attention` `show_agent_usage` `show_files` `show_advisor` `show_agents` `show_docs` `show_trends` `show_log` | all on | One switch for each part |
| `alert_context` | `85` | Percent of context at which a message shows once; `0` turns it off |
| `alert_limit` | `90` | The same for plan limits |
| `color_main` `color_advisor` `color_checker` `color_swarm` `color_error` `color_warn` | empty | Colour overrides, each a six digit hex such as `#d97757` |

## Good to know

- **Small cells.** The picture is drawn at 10 pixels a column. Where the terminal's cells are narrower (a screen that is not high-density), dashlight shrinks it to the cell size itself, so thin strokes are not lost. It asks the terminal for the size with `python3`; without it, or under tmux, the terminal does the scaling and letters may look clipped.
- **The layout does not follow the data.** Where each box is and how big it is depends on the pane's size and your switches, not on what the session is doing. A box with nothing in it says so in dim text (`no subagents running`, `no checks yet`, `waiting for a task`), and an agent appearing, a tool starting or the advisor consulting only fills the box, so nothing moves. The cost is some empty space.
- **Nothing you typed is shown.** The pane never echoes your prompts (they say nothing you do not know). In a short pane, where the picture has room only for the header, the gauges and the cast, four rows of text go under it instead: the todo in progress (or the tool running), the tool tallies, the edits and git, and the documents read. Each is one row (four at most, fewer if you switched some off), dim when empty, so the height does not move. The log under them tells what the main loop read and ran, edits, agents starting, errors and denials; the latest error stays in view when reads and commands come in after it.
- **A session already under way starts with its figures.** Opening, resuming, clearing or reloading starts the dashboard empty, because it is built from events and hears one only while it is loaded. So at the start it asks the engine for the context, plan limits, cost, prompt cache and model, and reads the session's transcript back for the tools that ran, the last todo list, the markdown files touched, the edits and the compactions. The transcript is a file format, not an official API, and only its last 16 MiB are read: a longer session is counted from there. If it cannot be read the dashboard starts empty, as it did before.
- **Contrast and shape.** Following the contrast table in Apple's Human Interface Guidelines (accessibility: text up to 17 pt needs 4.5:1), every text colour in every palette reaches 4.5:1 against the card, measured on the palette's own background (or with `background` set to `solid`, in any terminal). With the transparent background your terminal's colour is behind the card, and Claude Code does not tell a mod what that is, so the figure holds when the terminal matches the palette. Colours of the editor-theme presets that fell short are lightened or darkened just enough, so a preset is close to its theme but not identical. A colour you set yourself (`color_*`) is yours and is not adjusted. Permission checks differ by shape as well as colour (solid, solid with a hole, half-filled, outlined with a slash), as the guidelines ask for more than colour alone.
- **Figures dashlight computes itself.** Lines changed come from the patches Edit and Write report, subagents included; MultiEdit and notebook edits report no patch and are not counted, so the figure can differ from Claude Code's own. Cache hit rate, the 5 hour forecast and the trend lines are also derived by dashlight from what the session reports.
- **`auto` theme** follows Claude Code's light theme only. Claude Code does not tell a mod the terminal's real background, so if the colours look wrong, set `theme` yourself.
- **Transparency** is the picture's own alpha. If your terminal shows a solid box instead, set `background` to `solid`.
- **Text fallback.** Without image support the same view is drawn with plain text, the same colours and the same switches.
- **The band** is drawn by Claude Code in a slot above the prompt; it always shows real data, never the demo.

## Files

- `hooks/` the mod: settings, drawing, PNG encoder, live state, the text version.
- `skills/dashboard-guide/` a skill that explains the dashboard to Claude.
- `tools/gen-font.py` regenerates the bitmap font data from Maple Mono (SIL OFL).
- `tools/make-media.sh` rebuilds the hero picture and the two stills from the built-in demo (needs node and ffmpeg); `tools/make-video.sh` builds a 42 second film with music and a poster into `docs/` (also needs python3 with Pillow and Maple Mono); the film is not kept in the repository, since GitHub cannot play it in a page. Run them after a design change.
- `tests/` run with `claude plugin test`; `tools/smoke.sh` loads the plugin in a real Claude Code. The tests include a pixel fingerprint of six fixed scenes, so a change to the picture fails them: look at the result in `/deck-demo`, then run `tools/golden.sh` to take the new fingerprints.

## License

The code is MIT (see `LICENSE`). The bitmap font data in `hooks/font-lg.js` and `hooks/font-lg-bold.js` is derived from [Maple Mono](https://github.com/subframe7536/maple-font) and stays under the SIL Open Font License 1.1 (see `OFL.txt`).
