# dsh-tool-budget（工具预算）

**小模型先推理，再把每条消息真正需要的东西配好：会话模式、推理等级、工具组。**

一个 DSH 插件（v0.8.0）。你在输入框打字停顿约 350ms，插件就让一个小模型（默认 `deepseek-flash`，`reasoningEffort: low`，先思考再决定）读这条消息，输出一行 JSON，一次决定三件事：

- **会话模式**（agent preset）—— 标准 / PTC / 创造 / 极简 / OPS (PTC)；**聊天模式默认屏蔽**（独立开关可开）。新会话在 `turn/start` 之前 `select()`；已开始的会话在发送前用 `recompose()` 重新装配并补写 `agent-preset/selected`，真的换掉整套工具与提示词，不只是改标签。
- **推理等级** —— `off / low / medium / high / max`，按模型实际声明的档位映射（本机 `deepseek-flash` 声明 `off/low/high/max`）；`model.select` 写入，**第一条请求**就是对的档。
- **工具组** —— `search / office / motion / desktop / team / routine` 只保留用得上的；其余组的 schema 从该会话的模型可见工具表里摘掉，不再随每次请求计入 prompt。

模型没赶上（粘贴后立刻回车）或输出不合法时，退回原来的本地关键词/结构规则，**失败开放**：会话仍保留完整工具集，不会把会话弄坏。

## 输入框界面

输入框卡片固定 **140px** 高，左右两栏，中间线是左栏自己的 `border-right`（永远对齐）：

```
┌─────────────────────┬──────────────────────────────────────────┐
│ [  +  ] [ 完全权限 ⌄ ] │  发消息或创建任务…（输入区固定 84px，超出可上下滚）│
│ [ ● AI 控制电脑 ] [ 自动推理 ● ] │                                          │
│ [ 聊天模式 ○ ] [ 判定 标准 · medium ▸ ] │  ──────────────────────────────  │
│  2×3 等宽按钮格；多了自动换行并滚动 │  上下文 35%  📄  🎤  ●发送          │
└─────────────────────┴──────────────────────────────────────────┘
```

- **左半边**是 2×3 的等宽按钮格（每颗约 105×28、圆角 8、12px 字、统一 hover）；现有 6 个控件正好排满，以后新增控件自动换行、超出时滚动（6px 圆角半透明滚动条）。
- 三个属于本插件的控件：
  - **自动推理**（总开关，默认开）：开 = 小模型判定三项并生效；关 = 全部交回手动。
  - **聊天模式**（默认关）：关 = 给模型的模式表里没有 `chat`，模型硬选也无效；开才允许。聊天模式只有 `web_search` / `web_fetch` 两个工具，一次误判会把会话锁死，所以默认屏蔽。
  - **判定 …** 标签（摘要如 `判定 标准 · medium ▸`）：点开浮在按钮上方（portal 到 body、不裁切），显示最近一次判定：模式 / 推理等级 / 工具组、**模型思考原文**（`reasoning-delta`，多少字）、**判定优先级**（prompt 里的指引顺序）、失败原因；点外面 / Esc / resize 自动关。
- 原生「完全权限」菜单、AI 控制电脑开关照常可用（它们浮在自己按钮上方）。

## 工作原理（一条消息的时序）

1. **打字提示**：`client.js` 监听草稿，停顿 350ms 且文本变化就 `POST /tool-budget/auto {sessionId, text}`。
2. **hint judge**：宿主把实时模式表（`agentPresets.list()`，`chat` 按开关过滤）、6 个工具组的名字与标题、当前模式、上一条消息、这条新消息塞进 prompt；调 `ctx.get('llm').stream({ provider, model: smallJudgeModel(...), reasoningEffort: 'low', maxTokens: 1024, temperature: 0, timeout 20s, purpose: 'tool-budget-mode' })`；收 `text-delta`（JSON）和 `reasoning-delta`（思考）；`parseHintAnswer` 按白名单校验 → `{mode, effort, groups}`。
3. **发送前落地**：
   - 推理等级：`warmEfforts` 读声明档位 → `pickEffort` → `agent.model.select({reasoningEffort})`；记 `lastEffortText`。
   - 会话模式：`presetForSession` 读当前；不同 → `agentPresets.select`（首轮前）；被 `agent-preset/locked` 拒 → `recompose(agent.ctx, id)` + `session.append('agent-preset/selected', {agentPreset: id})`；只在不处于开着的回合（`turnBoundaryOf().openTurnStartSeq === null`）时做。
   - 工具组：`verdictFromGroups` → `setPlan` → `reindex` → `denyFor`（catalog − keep − neverHide − `tool_budget`）→ `agent.ctx.tools.restrict({ deny })`。**必须在发送前做**：实测在 `observe()` 里才设对当轮请求太晚（header 仍是全量）。
4. **收到消息时 `observe()`**（`agent/inbox/inserted` 与 `agent/pre-step`）：同一文本的 `hintDecision` 直接复用；`lastEffortText === text` 就不再写规则等级；工具计划按 `topicGroups` 做「同话题合并、换话题替换」的防抖动。
5. **运行时兜底**：模型凭记忆调用被隐藏工具 → `tools/pre-execute` 返回带自救指引的拒绝（去调 `tool_budget`）；strict 模式还可拦同参数重复调用（`repeatLimit=2`）。
6. **逃生口 `tool_budget`**：参数 `tier` / `groups` / `effort`，只增不减、下一步生效；无参数查看当前预算（可见/隐藏组、估算节省、原因、等级来源、模式来源）。`/toolbudget stats|minimal|standard|full|auto|off` 命令同理。

### 兜底规则（仅当 hint 没赶上 / 模型失败时使用）

- `classify(text, config, keywords)`：本地关键词 + 消息长度 + 「无需工具」形态启发式给 `{tier, matched, keep}`；默认档位 `minimal=[]`、`standard=['search']`、`full=全部`。
- `ruleEffort`：按任务结构打分（推理链/代码生成/调试/设计…）；`effortWithToolFloor` 给工具任务托底。`refineWithJudge`/`askJudge`（同一个小模型，8 token / 8s）只在规则不确定且消息 ≥30 字时调用（现在正常路径已由 hint judge 决定，它只服务兜底）。
- 兜底规则无额外模型调用；`config.minSavingsTokens` 默认 0（关，避免冷启动误判锁成全量）。

## 实测：真的省钱了吗

同一句话、同一模型（deepseek-flash）、同一预设（标准模式），两条新会话，一条开插件、一条禁用插件：

> 帮我读一下工作区里 README.md 的前 30 行，然后用一句话说说这个插件是干嘛的。

| 指标 | 插件开 | 插件关 | 变化 |
|---|---:|---:|---:|
| request/header 工具数 | 41 | 105 | −64 |
| 请求次数 | 2 | 2 | — |
| Prompt tokens 合计 | 42,273 | 101,141 | −58,868（−58%） |
| 新增输入（未命中缓存） | 2,593 | 38,805 | −93% |
| 缓存命中率 | 93.5% | 62% | +31.5 点 |
| 输出 tokens | 129 | 516 | — |
| 界面显示费用 | ¥0.0039 本轮 / ¥0.0041 本会话 | ¥0.0424 | 省 ¥0.0383（约 −90%） |

不开插件时 105 个工具的完整 schema 一次进请求、还打穿缓存；开插件后 41 个工具、剩下的大头是缓存读取。这是单次简单任务（2 请求、1 次读文件）的对照——方向明确，不是统计平均；另外 hint judge 每次小模型调用的那几厘钱不在会话日志的费用口径里。更早的 50 轮工具表基准（v0.4）平均省 69.7% 工具 schema token 可作参考。

## 会话模式

- **可用模式**：`standard` 标准、`ptc` PTC（只给 `run_code` + SDK，批量调用工具）、`minimal` 极简（终端+看图）、`cordis` 创造（写 DSH 插件/预设）、`ops-ptc` OPS (PTC)（dsh-ops 的增强 PTC）、`chat` 聊天（仅 web，默认屏蔽）。
- 判定指引（面板里也能看到）：明确要求切模式 → 照做；要碰电脑/文件/应用/设置/硬件/网络做实事 → 标准，哪怕口气随意；写 DSH 扩展 → 创造；对一批项大量重复调用再筛选/统计/去重 → PTC；当前已是工作模式且只是寒暄/确认 → 保持当前；拿不准 → 标准。
- **每次草稿都重新判**，所以同一个会话聊着聊着模式可能被模型改掉（比如从创造切到标准）。想稳住：关掉「自动推理」，或等后续加模式锁。

## 配置（DEFAULTS）

`mode:'auto'`, `initialTier:'standard'`, `groups`, `tiers`, `neverHide:[]`, `strictness:'standard'`, `minSavingsTokens:0`, `repeatLimit:2`, `repeatExempt`, `autoPreset:true`, `reasoning:{mode:'auto', autoSelect:true, defaultEffort:'low', minEffort:'low', toolFloor:'low', judge:'auto', judgeModel:'', maxJudgeTokens:8, maxJudgePerSession:40}`, `log:false`。

开关持久化在 `~/.dsh/storages/tool-budget/settings.json`：`autoReasoning`、`allowChat`（默认 false）。

## 限制

- 模型判定不一定 100% 准（`deepseek-flash` low 推理档）；面板显示思考原文与优先级供你核对。判定优先级是 prompt 指引，不是硬编码决策树。
- 打字停顿才触发判定；粘贴立刻回车或模型没答完 → 该条走本地规则兜底（模式不变）。
- 每位用户的模型路由 / 可用模式以 `agentPresets.list()` 与 `llm.listModels()` 为准；未装 dsh-ops 就没有 `ops-ptc`。
- 判定记录存在插件进程内存里，插件重载/应用重启后「判定 —」清空。
- 只降低 prompt 开销，不是权限或安全边界；在只暴露 `run_code` 的 PTC 会话里按工具名隐藏不适用。
- 状态与显示只在带 `:has(.tb-row2)`（即插件界面在场）的卡片上生效；插件被禁用/卸载时界面立即还原为原生样式。

## 文件

- `index.js`（宿主，~2300 行）：hint judge、模式/等级/工具组落地、`observe`、`tool_budget` 工具、`/toolbudget` 命令、`/tool-budget/auto` 路由。
- `client.js`（浏览器端，无构建）：`自动推理` 开关组件 + `聊天模式/判定` 组件 + 注入 CSS（两栏布局、等宽按钮格、滚动条、悬浮面板）。
- `locale/zh.json`、`locale/en.json`：插件管理器的标题与简介。
- `test/`：`budget` / `auto-switch` / `preset` / `package` 四套离线测试。
- `CHANGELOG.md`（v0.8.0 起含全部过程）、`PUBLISHING.md`、`market/`（市场条目与文案）、`icon.svg`。

兼容 DSH 0.3.0-rc.1 及以上（0.3.0-rc.4 实测）。MIT。
