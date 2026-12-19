# 变更记录

## v0.8.0 — 2026-12-19

- **左栏恢复 2×3 等宽按钮格**：`grid-template-columns:repeat(2,minmax(0,1fr)); grid-auto-rows:28px; gap:6px`；6 个控件正好 2 列 × 3 行，不出现滚动条；以后新增控件自动换行，超出才滚动。恢复统一按钮外观（等宽 ~105×28、圆角 8、1px 边框、12px 字）。
- **滚动条美化**：6px 宽、圆角 999px、带 1px 透明边（`background-clip:padding-box` 让滑块更细更靠中）、轨道透明且上下留 2px；默认 `--dsw-alias-scrollbar-bg-l2` 半透明、hover 用 `--dsw-alias-scrollbar-hover-l2` 变深；同时设 `scrollbar-width:thin` / `scrollbar-color` 兜底。
- 中线保留 `_tools` 的 `border-right`（真实列边界）；卡片仍 140px 固定高、右侧 84px 滚动文本区；权限菜单/判定面板定位不受影响。
- **简介重写 + 首个公开发布 v0.8.0**：README / package description / locale 中英文 / 市场条目与文案全部改成「小模型先推理再决定（模式 / 等级 / 工具组）+ 判定可视化 + 聊天模式默认屏蔽 + 新输入框两栏 UI」；附同任务 A/B 实测：prompt token −58%、费用约 −90%。发布到 GitHub（v0.8.0 tag + Release + tarball）并更新插件市场 PR #22925。

## v0.7.9 — 2026-12-19

- **左栏改回单列竖排，控件恢复原生大小/样式**：移除统一 button 外观规则和 `.tb-row2` 的紧凑胶囊（回到原生 `+` 32 圆钮、`完全权限`/`AI 控制电脑` 原生样式、`自动推理/聊天模式/判定` 原来的 28 高 `.tb-auto` 样式）；`_tools` 改成 `display:flex; flex-direction:column; align-items:flex-start; gap:6px; overflow-y:auto`——6 个控件约 202px 高 > 左栏 122px，出现 5px 滚动条可上下滚（正好能看滚动）。列宽 `auto`，右栏 `minmax(0,1fr)` 拿剩余宽度。
- **中线歪了修好**：原来 `_card::after{left:50%}` 在两列宽度不等（224px vs 剩余）时不是真边界。现在删掉 `::after`，改成 `_tools` 自己的 `border-right:1px`（+gap 20px），永远画在左边框实边界。

## v0.7.8 — 2026-12-19

- **左栏改成两列按钮，右栏吃掉剩余宽度**：卡片 `grid-template-columns:[224px] minmax(0,1fr)`；`_tools` 内部 `grid-template-columns:repeat(2, minmax(0,1fr))`（每颗按钮约 104px 宽、28px 高、等大），多余按钮自动换行、左栏上下滚动；输入区从原来的半宽变成剩余全部宽度（约 500px），固定 84px 高、文字多时上下滚动，卡片总高仍 140px。

## v0.7.7 — 2026-12-19

- **修复权限菜单（完全权限 / 工作区内修改 / 仅可查看）被挤到窗口右上角**：根因是左栏展平 CSS 里 `span[class$="_root"]{display:contents}` 误伤了 `Menu` 原语自己的锚点 span（它就是 `..._root`），没有盒子后 CSS anchor positioning 失效。现在 `_root` span 不再被展平（只展平 `[data-plugin]` / `[data-slot-item]` / `[data-slot="conversation.input.left"]` / `_modes` / `.dwmc-host` 这些 div），它作为 grid 项保留盒子并撑满格子；实测「访问模式」菜单重新浮在「完全权限」按钮正上方。
- 顺带记录：`_tools` 里不要对 `span[_root]` 做 `display:contents`（Menu 锚点）。

## v0.7.6 — 2026-12-19

- **判定面板被裁切修好**：左栏改成 `overflow-y:auto` 后，之前 `position:absolute` 的判定面板会被滚动容器切掉。现在判定面板用 `ReactDOM.createPortal(panel, document.body)` 渲染，`position:fixed`，位置按判定按钮的 `getBoundingClientRect()` 计算：`bottom = innerHeight - rect.top + 8`（浮在按钮上方）、`left` 夹在视口内、宽 `min(380, vw-16)`、z-index 2147483000；不再受左栏滚动裁切。点外面 / Esc / 窗口 resize 自动关闭。
- 实测：新会话草稿「帮我查一下今天北京的天气。」→ 面板完整显示（模式 standard / 等级 low / 工具组 search / 98 字思考原文 / 优先级 6 条）。

## v0.7.5 — 2026-12-19

- **左栏改成可上下滚动的按钮架**：`_tools` 变成 `display:grid; grid-template-columns:repeat(auto-fill,minmax(104px,1fr)); grid-auto-rows:28px; gap:6px; align-content:start; overflow-y:auto`；把槽位包装（`[data-plugin]` / `[data-slot-item]` / `[data-slot=…left]` / `_modes` / `.dwmc-host` / `span._root` / `.tb-row2`）全部 `display:contents`，每颗按钮成为格项，自动换行排布，新增按钮也自动进格，多了就垂直滚动（5px 细滚动条）。
- **所有按钮统一造型**：等宽 1fr 格、高 28、圆角 8、1px 边框、背景层 2、12px 字、居中、hover；判定标签省略号截断。
- **整张卡片固定高度 140px**（`grid-template-rows:84px 32px` + padding 8/10 + row-gap 6）：右栏输入区 84px 固定高、`overflow-y:auto` 垂直滚动，文字再多卡片也不变高；trailing 固定 32px 行。实测粘贴 14 行草稿后卡片高度不变、右侧出现滚动条。

## v0.7.4 — 2026-12-19

- **输入框卡片改成左右两栏，中间竖线分隔**：左半边是各种按钮（`+ / 完全权限 / AI 控制电脑` 一行，`自动推理 / 聊天模式 / 判定` 一行），右半边上方是输入框、下方是 trailing 控件（模型 / 上下文 / 麦克风 / 发送）。
- 纯 CSS 实现（`:has(.tb-row2)` 限定只在我们的布局在场时生效）：`_card` → `display:grid; grid-template-columns:1fr 1fr`；`_row` → `display:contents`（让 `_tools` / `_trailing` 变成网格项）；`_tools` 左列跨两行 `flex-wrap:wrap`；`_scroll`（编辑区）右列第一行；`_trailing` 右列第二行 `margin-left:0; justify-content:flex-end`；`_card::after` 画中线。`.
- 探测过真实 DOM（`_card > _overlayAnchor(absolute) + _scroll(输入) + _row > _tools + _trailing`）后写的选择器。

## v0.7.3 — 2026-12-19

- **第二行压扁**：`.tb-row2` 高度 18px（原按钮 28px），字号 12px、内边距 4px、开关胶囊 18×10、圆点 6px，`margin-top:-4px`；工具栏 `row-gap:0`；该卡片有我们的行时 `.row` 的上下 padding 收到 2/4，`.card` 的 gap 从 12 收到 4。整体输入框更矮。

## v0.7.2 — 2026-12-19

- **输入框工具栏两行布局**：第一行 `+ / 完全权限 / AI 控制电脑 / 自动推理`；第二行左对齐放 `聊天模式` 开关和 `判定 …` 标签。实现：`ChatAndDecision` 一个 occupant 渲染两者，外层 `.tb-row2{flex:0 0 100%}`；注入 `div[class$="_tools"]:has(.tb-row2){flex-wrap:wrap;row-gap:2px}` 让工具栏换行（先探测了真实 DOM：`.tools` 默认 `flex-wrap:nowrap`，插槽 occupant 外面是 `display:contents` 包装）。
- 拆开组件：`AutoReasoningSwitch` 只渲染「自动推理」；`ChatAndDecision` 负责「聊天模式」开关 + 判定标签/面板（每 2 秒轮询 GET `?sessionId=`）。

## v0.7.1 — 2026-12-19

- **判定可视化**：输入框工具栏「聊天模式」右边新增「判定 …」标签（`判定 标准 · medium ▸`），点开显示最近一次小模型判定：模式 / 推理等级 / 工具组、模型思考（`reasoning-delta` 的累计字数与原文）、判定优先级（prompt 指引顺序）、失败原因。宿主 `hintDecisions` 按 session 记录最近一次结果，`GET /tool-budget/auto?sessionId=…` 返回 `{decision, priority}`；客户端每 2 秒刷新。
- hint judge 现在同时捕获 `reasoning-delta`（`reasoning` 截断 1800 字 + `reasoningChars`）。实测「帮我把桌面上那个报表整理成一个 Excel。」→ `standard / medium / desktop + office`，思考 161 字。

## v0.7.0 — 2026-12-19

- **三项判定全部交给小模型，且先推理再决定**：会话模式、推理等级、工具组现在共用**一次** hint judge 调用——客户端打字停顿 350ms 后发 `{sessionId, text}`，宿主让 `deepseek-flash` 先思考（`reasoningEffort: low`、`maxTokens: 1024`、超时 20s），再输出一行 JSON：`{"mode":"standard","effort":"medium","groups":["search","desktop"]}`。prompt 里有实时的模式表、各组标题、当前模式与上一条消息。
- 推理等级与工具组从「规则为主」改为「模型结果优先」：hint 的结果在发送前就写入（`agent.model.select` / `observe()` 按同 text 套 `setPlan`）；本地规则只在 hint 没赶上（粘贴立刻回车）或模型输出不合法时兜底。修复了旧 `askJudge` 没传 `reasoningEffort` 导致空回复的问题。
- **聊天模式默认屏蔽**：给模型的模式表里不含 `chat`（chat 只有 web 搜索两个工具）。输入框工具栏在「自动推理」旁边新增**独立开关「聊天模式」**（`allowChat`，默认关）：开=模型可以选 chat，关=屏蔽；`/tool-budget/auto` 的 GET/POST 同步支持 `allowChat`。`chat` 不再是一个关键词判定，而是受限选项。
- **工具组计划必须在发送前设好**：实测在 `observe()`（收件箱插入）里才 `setPlan` 对当轮请求太晚（request header 仍是全量 63 个工具）；hint judge 返回后立刻 `setPlan`，首条请求的 `request/header tools` 才变成模型选的组（例：60→50，仅保留 `search`）。
- `autoReasoning` 关掉时仍不自动决定任何东西；`config.autoPreset: false` 只关闭模式自动选择（等级/工具组照常由模型决定）。
- 测试重写（`test/preset.test.mjs`：prompt/JSON 解析、一次调用三项落地、聊天开关、聊天被屏蔽时选 chat 无效、recompose 中途切换、迟到答案丢弃、乱答不切换）；四个测试套件全过。
- README 的会话模式一节重写为「小模型先推理再决定」。

## v0.6.2 — 2026-12-19

- **会话模式改由小模型判定**（与推理等级的小模型判定同一路子）：prompt 包含 `agentPresets.list()` 给出的当前模式表（id / 名字 / 描述）、当前会话模式、上一条用户消息和新消息；让模型按「这个任务实际需要做什么」输出一个 preset id（只输出 id）。**删除了全部关键词正则表**——以前的「low effort + 没命中工具组 → chat」把「现在帮我把B站整好」「把他的驱动回退到上一个正常的版本」「你帮我操作一下吧」判成聊天模式（只有 web 搜索工具，什么都干不了）。
- 小模型调用显式传 `reasoningEffort` = 该模型声明的最低档（deepseek-flash 为 `off`）+ `maxTokens: 16`。否则推理模型会把小预算花在思考上、返回空（实测 0.38 s 空回复）。
- 模型不可用 / 超时 8 s / 答案不是已知 id → 这次不切换、保持当前模式（不回退到关键词猜测）。迟到的模型答案（用户已改草稿）按每会话序号丢弃。
- 实测：同一会话「你知道什么是 MVCC 吗？」→ 模型答 `chat`，该轮 `request/header.tools` 2 个；同会话「现在帮我把B站整好。」→ 模型答 `standard`，`recompose` 切到标准模式，下一轮 `request/header.tools` 41 个。
- README 的「会话模式」一节重写。

## v0.6.1 — 2026-12-19

- **已开始的会话也能在发送前按新消息切换模式。** `agentPresets.select()` 在第一轮之后返回 `agent-preset/locked`；打字提示时如果当前 preset 与这条消息选的不同，改用注册表的 `recompose(agent.ctx, id)` 重新装配 Agent，并往会话日志追加 `agent-preset/selected`（header 标签与以后恢复都读它）。只在没有打开回合时做，且只在打字提示里尝试（inbox 钩子离 turn/start 太近，不尝试）。
- 读取当前 preset 走 `agentPresets.presetForSession(agent.session)`（header + 最新 `agent-preset/selected`）。
- 代价写在 README：切换会换系统提示词与工具表 → 此前请求的前缀缓存失效。粘贴后立刻回车可能赶不上提示 → 这一条不切换。
- 验证：同一会话第 1 条聊天问题 → 聊天模式（该轮 tools 2 个）；第 2 条「给 DSH 写插件」→ 打字提示后日志 `seq22 agent-preset/selected cordis` 在 `turn2 seq25` 之前，该轮 `request/header tools` 41 个。

## v0.6.0 — 2026-12-19

按第一条消息自动选择会话模式（agent preset）：标准模式 / 聊天模式 / PTC 模式 / 极简模式 / 创造模式 / OPS (PTC)。执行的顺序是 **推理等级 → 会话模式 → 工具可见性**。

### 新增

- `choosePreset(text, verdict, rule)`：按文本挑 preset id。创造模式（DSH 插件/预设/主题/技能）、OPS (PTC)（`ops_*` / dsh-ops）、极简模式（点名）、PTC（批量 / 遍历 / 汇总 / 统计 / 抓取全部）、聊天模式（工具分类 minimal 且推理等级 low）、其余标准模式。
- `config.autoPreset`（默认 `true`）：自动选模式总开关；与侧边栏「自动推理」开关共用运行时开关（关掉时既不改推理等级也不切模式）。
- 客户端在**打字时**（停顿 350ms）把 `{sessionId, text}` 通过 `POST /tool-budget/auto` 报给宿主；宿主用 `agentPresets.select(agent, id)` 在会话仍为空档时选好模式。
- `/toolbudget stats` 新增「会话模式」行；`tool_budget` 备注里会报告 `mode: <id> — switched / not switched (<error>)`。

### 为什么不是收到消息后再切

DSH 的 agent preset 在会话第一轮 `turn/start` 之后锁定。实测 `agent/inbox/inserted`（我们的观察点）到 `turn/start` 只隔 93ms，在那里调用 `select()` 一定得到 `agent-preset/locked`（已实测失败）。所以客户端草稿提示是唯一能赶在回合开始前切换的时机。

### 验证（真实窗口 + 会话日志）

- 「你知道什么是 MVCC 吗？」→ 界面显示 **聊天模式**；日志 `agent-preset/selected {"agentPreset":"chat"}` 在 `turn/start` 之前；该轮 `request/header.tools` 只有 `web_fetch, web_search`（2 个，而标准模式是 50 个）→ 是真实 preset 的工具表，不是改个名字。
- 「帮我给 DSH 写一个插件，在侧边栏显示当前时间。」→ 界面 **创造模式**；日志 `agent-preset/selected {"agentPreset":"cordis"}` 在 `turn/start` 之前，该轮 tools 为 50 个。
- `test/preset.test.mjs`：分类表 + hint 路径（`select` 调用一次、后续 inbox 不再重复决定、locked 记录为 `applied:false` 不影响消息、未知 session、坏 body 400）。

## v0.5.0 — 2026-12-19

推理等级改为「插件每条消息自己选」，把要不要自动的控制权交给输入框工具行里的一个开关（排在「AI 控制电脑」后面）。工具可见性层（隐藏哪些工具组）完全不变。

### 行为变更

- 移除 `user-pinned` 锁定：以前只要输入框里的档位和插件上次写的不一样，插件就认定是用户手选并停止自动写入。现在默认**每条消息都由插件决定**并覆盖输入框之前的档位；想要手动就到开关关掉。
- 新增 `reasoning.autoSelect`（默认 `true`）：自动推理开关的默认位置。
- **关**时插件完全不写推理等级（包括新会话创建时的默认写入和小模型判定），手动在模型菜单里的选择原样保留。

### 新增

- `client.js` + `dsh.client`：浏览器端插件，在 `conversation.input.left` 槽（order 25，排在「AI 控制电脑」的 `windows-mcp-computer-use` order 24 之后）注册「自动推理」开关。`role="switch"`、`aria-checked`，主题 token 跟随明暗。
- 开关样式：与「AI 控制电脑」同规格（13px / 500 / 20px 行高 / 28px 高 / 8px 圆角），去掉装饰图标，以便和工具行其他控件放在**同一行**不换行；**开启时轨道为绿色**（`--dsw-alias-state-success-primary`，回退 `#16a34a`）。
- Host 端 `webServer` 路由 `/tool-budget/auto`：GET 读当前状态，POST `{auto: boolean}` 切换。带存储（`~/.dsh/storages/tool-budget/settings.json` 的 `autoReasoning`），插件重载/应用重启后保持；读不到时按 3 秒间隔重试，不会卡在「未知」。
- `/toolbudget stats` 新增 auto-select 行；`tool_budget` 的备注在开关关闭时显示 `manual — the auto-reasoning switch is off.`

### 验证

- `test/auto-switch.test.mjs`：默认开 / 持久化往返 / 开关打开时每条消息覆盖手选 / 关时完全不写（含新会话）/ 再打开恢复 / 路由 400 与 405 / 保存的 off 在重载后仍生效。
- 真实桌面窗口：新会话发「用反证法证明这个贪心算法…」——开关**关**时 `request/header effort=low`（插件没动）；开关**开**时 `model/selection max` → `request/header effort=max`。
- 开关点击后 `settings.json` 写入 `autoReasoning: false/true`。

## v0.4.0 — 2026-12-14

推理等级判定从「按话题词汇」改成「按任务结构」，依据三篇实证结果而不是直觉。

### 依据

- [The Reasoning Tax (arXiv 2608.26235)](https://arxiv.org/abs/2608.26235)：**任务结构比难度标签更能预测推理收益**。顺序推理链（数学证明、LiveCodeBench 类代码生成）收益高；知识回忆类（MMLU-Pro）**即使难，收益也低**。高 effort 存在系统性边际递减，**有时多想反而降低准确率**。
- [When More Thinking Hurts (Findings of ACL 2026)](https://aclanthology.org/2026.findings-acl.1199/)：高预算下会出现「放弃原本正确的答案」；最优思考长度随难度变化，统一分配计算是次优的。
- [Between Underthinking and Overthinking (arXiv 2505.00127)](https://arxiv.org/abs/2505.00127)：模型对简单题想太多、对难题想太少——该纠正的是错配。
- [GAIA 等级定义](https://www.honeyhive.ai/learn/gaia-benchmark)：L1 ≤5 步、≤1 工具；L2 5–10 步多工具；L3 任意长序列 → 用「子任务数量」作为一档权重。

### 改动

- 新增结构打分：推理链 +3、代码生成 +2、因果调试 +2、架构设计 +1、普通工作 +1、**知识回忆 −2**、多子任务 +1。
- 阈值：0→low，1→medium，2–4→high，≥5 或「推理链 + 定理/算法类限定词」→max。
- 知识回忆的负权重只在**没有其他结构信号**时生效：「这个内存泄漏的根因是什么？帮我排查定位」不会被「是什么」压下去。
- 删除原来按词汇堆叠的三组正则，判定逻辑收敛成一张权重表。

### 效果（10 条硬活样本）

| | 旧版 | 新版 |
|---|---|---|
| max | 1 | 3 |
| high | 5 | 5 |
| medium | 3 | 1 |
| low | 1 | 1 |

重构架构、SQL 慢查询优化、死锁分析升到 high；纯证明与算法推导到 max；「什么是 MVCC」保持 low。

## v0.3.0 — 2026-12-14

这一版几乎全部来自真实会话测试：跨会话矩阵、GUI 里 50 轮实测、以及从会话日志里逐条核对每次请求实际使用的推理档位。

### 修复

- **单调并集让插件在真实多话题会话里失效**。以前工具计划只增不减：一次视频请求把动效组并进来就再也不走，整理一次文档又把 Office 组并进来。实测同一会话 6 轮内节省从 22,663 token 掉到 308 token。现在**话题真正切换**（新消息的话题组与上一轮完全不重叠）时允许收窄，同一话题的追问仍然只增不减，避免抖动打断前缀缓存。
- **显式档位改不动**。`tool_budget {"tier":"minimal"}` 以前会走单调并集，已经是 `full` 的会话永远收不回来，逃生口形同虚设。现在显式请求是权威的，可以收窄。
- **运行时注入的上下文被当成用户消息**。DSH 把运行上下文与技能目录也作为 `user` 角色消息注入，里面列着 office / desktop / search 这些词，导致每条消息都被判成高推理并撑宽工具计划。现在按 `<system-reminder` 前缀过滤。
- **子会话的委托提示词不可信**。委托消息被包成 `Agent lead sent a message: …` 且拼接注入上下文，关键词误判后会被单调并集放大成「全量可见」。现在子会话统一停在保守的 `standard` 档，需要更细由模型调 `tool_budget` 展开。
- **最小收益门槛把冷启动会话锁死**。会话创建时注册表可能还没注册完，被误判成「省不下什么」而翻成 `full`，再被固化。现在默认关闭（`minSavingsTokens: 0`），需要时显式开启。
- **推理等级在子会话里永远写不进去**。写入依赖 `session.requestHeader()`，而它在首次模型请求之前不存在。改用 `agent.model.current()`，并在会话创建与每个 pre-step 兜底补写默认档。
- **推理等级判定过于保守**。以前「修报错」「代码审查」「剪成短片」「截个图」都落在 `low`，只能手动在界面改。现在扩充了动作词表与高推理信号，并新增 `minEffort` / `toolFloor` 两个下限开关。
- **短消息不再送小模型判定**。实测问一次「你好呀」会被回 `high`，比没有第二意见更糟；判定现在只在消息不少于 30 字时启用。
- **不再覆盖用户在界面手动选的档位**。检测到当前档位不是插件上次写的值即认定为用户手选，锁定并停止改动。

### 新增

- `reasoning.minEffort`：硬下限。
- `reasoning.toolFloor`：命中工具组时的下限（默认关闭；本机模型无 `medium`，设 `medium` 等于 `high`）。
- `tool_budget {"effort": "max"}` 之外，`/toolbudget stats` 现在会显示推理档位、写入次数、小模型判定次数与判定自身开销。

### 性能

- 工具目录按注册表版本缓存，单工具 token 估算做记忆化。一条消息的热路径从「重建 3–4 次目录」降到 0 次重复重建；实测 0.022 ms/条消息。

### 测试

- 离线行为测试覆盖：分级、首次下调、单调不回退、注入上下文不误判、话题切换收窄、显式档位可收窄、委派文本不放大计划、最小收益门槛、推理档位映射与小模型判定门控。
- 50 轮基准（真实 103 工具目录）：平均节省 **69.7%**，中位 77.3%，最低 16.5%（视频类任务）。
- 真实 GUI 会话复验：闲聊 → `low`，修报错 → `high`，反证法证明 → `max`。

## v0.2.0 — 2026-12-14

- 首次公开发布：工具组可见性门控、调用兜底、推理等级选择、`/toolbudget` 命令与审计统计。
