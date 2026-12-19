# 变更记录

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
