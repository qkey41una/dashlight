# dashlight

[English](README.md) · **简体中文**

Claude Code 的实时仪表盘，放在侧边面板里。它显示 claude-hud 有的那些数字，再加上数字背后的 agent、工具和文件，画成一张真正的图片：柔和的卡片、跑向正在调用对象的流光、透明背景，终端本身的背景会透出来。

<p align="center">
  <img src="docs/hero.png" alt="Ghostty 窗口里，dashlight 停靠在一段对话旁边：用量仪表、权限检查、顾问、子 agent 和读取的文件" width="900">
</p>

<sub>示意图：dashlight 停靠在 Ghostty 窗口里一段对话的旁边，由内置演示的渲染合成（保留了 demo 标记）。对话内容是编造的，这不是真实会话的截图。</sub>

<p align="center">
  <img src="docs/demo.gif" alt="面板运行内置演示 34 秒" width="460">
</p>

<sub>内置 `/deck-demo` 的 34 秒演示，循环播放（没有声音）。框的位置不动，只有正在发生的事在动：两个框之间的连线、工作中框的边缘、框里的内容（见"需要知道的"）。</sub>

<p align="center">
  <img src="docs/preview-dark.png" alt="深色终端里的 dashlight" width="330">
  &nbsp;&nbsp;
  <img src="docs/preview-light.png" alt="浅色终端里的 dashlight" width="330">
</p>

<sub>同一个忙碌时刻，在深色和浅色终端里的样子。这些图都是用演示渲染出来的，不是真实会话。</sub>

它只观察。每个 hook 都先放行事件、事后再记录，显示部分出错会被吞掉，所以 dashlight 不会改变任何工具、回合或 agent 的行为。

## 安装

在 Claude Code 里：

```
/plugin marketplace add qkey41una/dashlight
/plugin install dashlight@dashlight
```

在弹出的面板里选择安装范围，如果没有立即生效再运行 `/reload-plugins`。

想从本地克隆试用，把文件夹加进去即可（`/plugin marketplace add ./dashlight`），或者不安装、只在一次会话里加载：

```
claude --plugin-dir /path/to/dashlight
```

## 使用

| 命令 | 作用 |
|---|---|
| `/deck` | 在输入框旁边或上方打开仪表盘 |
| `/deck-full` | 占满整个窗口 |
| `/deck-demo` | 播放 34 秒的脚本演示（标着 demo），不用真实会话就能看它动起来 |
| `/deck-info` | 显示面板的宽度和绘制方式，用于判断它是太宽还是太窄 |

新会话会自动打开仪表盘，不抢键盘焦点。mod 自己打开的面板，Claude Code 只在终端至少 144 列时显示（你手动打开过一次后是 110 列）；更窄时用 `/deck`。面板在输入框上方而不是旁边时，是一个纯文字小框：状态行、配置数量、权限模式、main 和各 agent 在做什么，以及可以点开的 scripts、files、agents 三个列表。

面板每次打开时都会请求宽度（`pane_columns`，默认 64）。你手动拖过宽度的话，以你的为准；改了设置后，关掉 `/deck` 再重新打开才会生效。

## 显示什么

仪表盘由四张卡片组成，下面是顾问、主会话、子 agent，再下面是并排的 files 和 scripts，最后是几行日志。

**用量**
- 上下文画成一条按占用类别分色的条，下面是图例；然后是会话报告的每个套餐额度（5 小时、7 天），各一条仪表并标出距离重置的时间。没有额度数据时会直接说明，不会显示 0%。
- 5 小时额度的预测：按最近半小时的速度，多久会用完。显示为琥珀色的 `out 38m`，替换原来的重置时间，且只在比重置更早时才出现。
- 上下文和 5 小时额度最近一小时的趋势线，画在各自仪表旁边。压缩会显示为一次下降。需要观察约两分钟后才会出现。默认关闭，打开 `show_trends` 后显示。

**活动**
- 工具：正在运行的，以及已完成的计数（`✓ Bash ×17`）。
- 本轮：进行中显示耗时、工具数、编辑、错误、拒绝次数和花费；结束后变成回执，保留到下一轮开始。花费是会话费用在本轮内的增量，没有费用数据时不显示。
- 会话内编辑累计的增减行数（在本轮行的右端，横条里也有）。
- 正在进行的待办，以及清单完成了多少。
- 权限检查，一格一个：绿色是规则放行，蓝色是询问后通过，琥珀色是等你回答，红色是拒绝。只统计模型自己发起的工具调用。

**改动**
- 在 git 仓库里：工作区的改动，不管是谁改的（增减行数和其中三个文件）。不在仓库里：本次会话 Claude 用 Edit、Write 改过的文件。
- git 状态：分支、改动了多少个文件、领先或落后上游多少。没有上游时不说领先落后。
- 面板矮的时候这张卡整张一起丢掉，让 docs 卡保住空间。

**配置**
- CLAUDE.md、rules、MCP 服务器和 hooks 的数量，计数方式与 claude-hud 一致。
- 提示缓存：主对话各次响应的命中率，以及还能保温多久、何时变冷。

**标题行**
- 会话名（你用 `/rename` 或 `--name` 设的，否则是 Claude Code 生成的标题）、模型和版本、effort、项目、git 分支（有改动时带 `*`）、会话已运行多久、费用。模型切换会显示 40 秒并记入日志。

**后台 shell 与权限模式**
- 后台命令（`run_in_background`，或用 ctrl+b 送到后台的）：图片下面每个一行，显示命令，以及它是在运行、已完成、失败（带退出码）、已停止还是 quiet。按一下这一行，展开它输出的最后几行，再按一下收起。
- 有 shell 在运行时，输入框上方的横条里有一个 `shell ×N` 按钮，按下会打开仪表盘。
- 权限模式（`auto`、`accept edits`、`plan`、`bypass`、`don't ask`）显示在标题行和横条里；普通模式不显示。
- Claude Code 既不给 mod 后台任务的清单，也不给权限模式，所以 dashlight 像 claude-hud 一样从会话的 transcript 里读，并用你设置里的 `permissions.defaultMode` 作为回退。这是文件格式，不是官方接口：格式变了，这几部分会静默消失，其他部分不受影响。一个 shell 在 transcript 里出现结束通知之前都算运行中；输出文件 15 分钟没有变化的显示为 `quiet`（可能已经结束），不计入运行数。`/reload-plugins` 之后，只会重新认领仍在写输出的 shell。输出显示前会遮掉凭据、去掉颜色码。这里的数字可能和 Claude Code 自己的底栏不一致，按这一行也不会打开 Claude Code 自带的 shell 面板，那个没有给 mod 的接口。

**Agent 与文件**
- 顾问、主会话和每个子 agent 各一张卡。只有正在工作的卡片边框是亮的，空闲的很淡。每张子 agent 卡显示它的费用估算，以及上下文窗口用了多少，数据来自引擎自己的 agent 清单。
- Claude 停下来等你（要权限、要你回答、开了对话框）时，主会话卡变琥珀色，写明 `waiting for you` 和在等什么，横条以它开头，等待开始时弹一条消息。它不只靠颜色：文字也写着。
- 读写过的文件（任何类型，圆点区分 rule、skill、CLAUDE.md、memory、其他），旁边是运行过的命令（圆点表示成败）。图下面的日志里，读文件那一行是通向所在文件夹的链接。
- 调用发生时画出来：一束光从 main 卡扫向 files（读或改文件）、scripts（命令）、顾问或某个 agent，目标卡点亮。空闲时卡片之间什么都没有。
- Claude 通过 skill 起的 agent（比如代码审查）也有卡。每张卡的标题先写它是什么（`code-review`、`web-fetch`、`Explore`），再写模型。

**输入框上方的一行**
- 一条横条：模型、上下文、额度、工具、缓存、改动行数和会话时长，面板关着也能看到。它与 claude-hud 这类状态栏的内容有重复，不想要两份的话，关掉 `show_band`（或关掉另一个状态栏）。

**提醒**
- 上下文（默认 85%）或任一套餐额度（默认 90%）越线时弹一条消息。同一项只提醒一次，数字回落五个点以后才会再次提醒。

顾问的回复是加密的，所以只能显示次数和时间。

## 设置

在 `/config` 里，位于本插件名下。改动在新会话中生效，或运行 `/reload-plugins` 后生效。

| 设置 | 默认 | 含义 |
|---|---|---|
| `theme` | `auto` | `auto` 跟随 Claude Code 自己的浅色主题。也可以直接指定：`dark`、`light`，或取自编辑器主题的整套配色：`tokyo-night`、`catppuccin-mocha`、`gruvbox-dark`、`nord`、`dracula`、`catppuccin-latte`、`solarized-light` |
| `background` | `transparent` | `transparent` 让终端背景透出来；`solid` 填满底色（终端把透明部分画错时用这个） |
| `renderer` | `auto` | `image`、`text` 或 `auto`。图片需要能显示图片的终端（Ghostty、kitty、WezTerm）；其他终端、tmux 和 ssh 下 `auto` 会用文字版 |
| `fps` | `30` | 调用光束每秒重画次数；画面其余部分在内容变化时重画，最迟每 30 秒一次 |
| `pane_columns` | `64` | 侧边面板请求的宽度（40 到 120） |
| `cell_ratio` | `2.55` | 终端一个字符格的高宽比（1.8 到 3）。图上下有空白就调大，左右有空白就调小 |
| `show_session_name` `show_band` `show_banner` `show_limits` `show_forecast` `show_config_counts` `show_cache` `show_tools` `show_receipt` `show_changes` `show_todos` `show_gate` `show_git` `show_shells` `show_mode` `show_attention` `show_agent_usage` `show_files` `show_advisor` `show_agents` `show_docs` `show_trends` `show_log` | 全部开启 | 每个部分一个开关 |
| `alert_context` | `85` | 上下文达到多少百分比时提醒一次；`0` 为关闭 |
| `alert_limit` | `90` | 套餐额度同上 |
| `color_main` `color_advisor` `color_checker` `color_swarm` `color_error` `color_warn` | 空 | 覆盖颜色，每个填六位十六进制，如 `#d97757` |

## 需要知道的

- **字符格较小的屏幕。** 图按每列 10 像素画。终端的字符格更窄时（非高分屏），dashlight 自己先把图缩到字符格大小，细笔画不会丢。字符格尺寸是用 `python3` 向终端查的；没有 `python3` 或在 tmux 里时由终端缩放，字的下沿可能像被切掉。
- **布局不随数据变化。** 每个框在哪里、多大，只取决于面板大小和你的开关，不取决于会话在做什么。框里没有内容时用淡色字说明（`no subagents running`、`no checks yet`、`waiting for a task`）；子 agent 出现、工具开始运行、顾问开始咨询都只是往框里填内容，框不会动。代价是会有一些空白。
- **面板里不显示你发过的话。** 提示词不会回显（那些内容你本来就知道）。面板很矮时，图里只放得下标题、仪表和各个 agent，图下面改放四行文字：正在做的待办（或正在跑的工具）、工具统计、改动和 git、读过的文档。每项一行（最多四行，关掉的开关对应的行不显示），没内容时是暗色占位，所以高度不会变。下面的日志写主会话读了什么、跑了什么，以及编辑、agent 启动、报错和拒绝；后面接连有读取和命令时，最近一条报错仍然留着。
- **已经在进行的会话一打开就有数据。** 打开、恢复、`/clear` 或重载之后，仪表盘一开始是空的，因为它靠事件攒数据，而 mod 只在加载期间才听得到事件。所以一开始它会向引擎要上下文、套餐额度、费用、提示缓存和模型，再从会话的 transcript 里读回跑过的工具、最后一份待办、碰过的 markdown 文件、改动和压缩次数。transcript 是文件格式，不是官方接口，而且只读最后 16 MiB：更长的会话从那里开始计数。读不了就和以前一样从空开始。
- **对比度与形状。** 参照 Apple《人机界面指南》无障碍一节的对比度表（17pt 以内的文字要 4.5:1），每套调色板里的每个文字颜色，在卡片底色上都达到 4.5:1，按调色板自己的背景色计算（或者把 `background` 设为 `solid`，在任何终端里都成立）。背景透明时，卡片后面是你终端的颜色，而 Claude Code 不会告诉 mod 那是什么颜色，所以这个数字在终端配色与调色板相符时成立。编辑器主题预设里不够的颜色会被刚好调亮或调暗到够用，所以预设和原主题很接近但不完全一样。你自己设置的颜色（`color_*`）由你决定，不会被调整。权限检查除了颜色，还用形状区分（实心、带孔的实心、半填充、带斜线的空心），因为指南要求不要只靠颜色。
- **dashlight 自己算的数字。** 改动行数来自 Edit 和 Write 报告的补丁，包括子 agent 的编辑；MultiEdit 和笔记本编辑不报告补丁，没有计入，所以可能和 Claude Code 自己的数字不一致。缓存命中率、5 小时预测和趋势线也是 dashlight 根据会话上报的数据推算的。
- **`auto` 主题** 只跟随 Claude Code 的浅色主题。Claude Code 不会告诉 mod 终端真实的背景色，颜色看起来不对时，请自己设置 `theme`。
- **透明** 是图片自带的 alpha 通道。终端如果显示成一块实心的框，把 `background` 设为 `solid`。
- **文字版回退。** 不支持图片时，同一份视图用纯文字画出来，颜色和开关都一样。
- **横条** 由 Claude Code 画在输入框上方的位置，永远显示真实数据，不会显示演示数据。

## 文件

- `hooks/` mod 本体：设置、绘制、PNG 编码器、实时状态、文字版。
- `skills/dashboard-guide/` 向 Claude 解释这个仪表盘的 skill。
- `tools/gen-font.py` 从 Maple Mono（SIL OFL）重新生成点阵字体数据。
- `tools/make-media.sh` 用内置演示重新生成效果图和两张静态图（需要 node 和 ffmpeg）；`tools/make-video.sh` 在 `docs/` 里生成 42 秒带配乐的影片和封面（还需要带 Pillow 的 python3 和 Maple Mono）；影片不放进仓库，因为 GitHub 不能在页面里播放。改了设计之后运行一次。
- `tests/` 用 `claude plugin test` 运行；`tools/smoke.sh` 在真实的 Claude Code 里加载一次插件。测试里包含六个固定场景的像素指纹，画面一变测试就会失败：先在 `/deck-demo` 里看过效果，再运行 `tools/golden.sh` 采集新指纹。

## 许可

代码使用 MIT 协议（见 `LICENSE`）。`hooks/font-lg.js` 和 `hooks/font-lg-bold.js` 里的点阵字体数据派生自 [Maple Mono](https://github.com/subframe7536/maple-font)，仍遵循 SIL 开放字体许可 1.1（见 `OFL.txt`）。
