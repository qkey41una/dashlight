---
name: dashboard-guide
description: Explains and troubleshoots the live agent dashboard pane. Use when the user asks what the dashboard shows, why a number differs from claude-hud, why the background is not transparent, how to switch a part or a colour, or how to open it.
---

# dashlight

A Claude Code mod that draws a live dashboard in a pane. It only watches: it never changes what a tool, turn or agent does.

## Commands

- A new session opens the dashboard by itself (only in a terminal at least 144 columns wide, 110 after it has been opened by hand once). `/deck` opens it beside or above the prompt.
- `/deck-full` uses the whole window.
- `/deck-demo` plays a 34 second scripted run, marked demo, to check the look and the animation.
- `/deck-info` reports the pane's width and height, where it is seated, and what the dashboard was drawn with. Use it when the dashboard looks too wide, too narrow or cut off.

## What it shows

- The session name above the picture, then model and version, effort, project, git branch (`*` when the tree has changes), how long the session has run, and cost. A model switch is shown for 40 seconds.
- Context, and every plan limit the session reports (5 hour, 7 day) with the time until it resets. With no limits reported it says so.
- A forecast for the 5 hour limit (`out 38m` in amber, only when it would run out before it resets), the prompt cache (hit rate and time until it goes cold), and, when `show_trends` is on (off by default), trend lines for context and the 5 hour limit over the last hour.
- The turn (live, then a receipt: time, tools, edits, errors, denials, cost), lines added and removed (counted from Edit and Write patches, so it can differ from Claude Code's own figure), and a strip of permission checks (green allowed, blue approved, amber waiting, red denied).
- A one-line band above the prompt, and a message when context or a limit passes a threshold.
- Counts of CLAUDE.md files, rules, MCP servers and hooks, counted from the same files and by the same rules as claude-hud.
- Tool tallies for the main loop (`Bash ×17`, failures apart), the tool running now, and todo progress.
- The files read or saved, newest first, any kind: a dot for what each is (rule, skill, CLAUDE.md, memory, other). They sit beside the commands run (the scripts card). The log under the picture links each file read to its folder.
- The advisor, the main session and each subagent. While main uses something, a beam of light runs from its card to the files, the scripts, the advisor or the agent; idle, nothing joins the cards.

The session name is read from the transcript (a `/rename` or `--name` name, else the generated title); it can take a prompt or two to appear. The advisor's replies are encrypted, so only the count and timing show; the three consult moments are inferred and say so.

## Settings

Options are under the plugin's name in `/config`:

- `theme` (auto, dark, light), `background` (transparent, solid), `renderer` (auto, image, text), `fps`, `pane_columns` (how wide the side pane asks to be, default 64; drag the pane edge to change it for one session), `cell_ratio` (a terminal cell's height over its width, default 2.55).
- One switch per part: session name, band, banner, limits, forecast, config counts, cache, tools, todos, git, advisor, agents, docs, trends, receipt, gate, changes, log.
- `alert_context` and `alert_limit`: percent at which a message shows once (0 = off).
- Six colour overrides, each a six digit hex such as `#d97757`. A value that is not six hex digits is ignored.

Change a setting only when the user asks. A change applies in a new session, or after `/reload-plugins`.

## When something looks wrong

1. A picture needs a terminal that draws images: Ghostty, kitty or WezTerm. Elsewhere, and under tmux or ssh, `renderer: auto` uses the text version. Set `renderer` to `text` to force it.
2. If the background shows a dark box instead of the terminal, set `background` to `solid` and report it: the terminal may not honour a picture's transparency.
3. Numbers for CLAUDE.md, rules, MCP and hooks count the session's own folder, not the git root, exactly as claude-hud does.
4. Only the main loop's tool calls are counted. A subagent's calls show on its own card.
5. The picture is fitted to the terminal's cell shape by `cell_ratio` (height over width, default 2.55; `/deck-info` shows it). A blank band above and below the picture: raise it. Blank at the sides: lower it.
