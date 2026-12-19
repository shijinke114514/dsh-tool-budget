/**
 * dsh-tool-budget — keep only the tool groups the current task actually needs.
 *
 * Why this exists: every tool a session can see is re-sent as a schema on every
 * model request. A profile with search, office, a motion-graphics MCP, desktop,
 * team and scheduling tools carries tens of thousands of tokens of schemas on
 * each request, whether or not the user said "hi".
 *
 * How it works: the plugin reads the user's own words with a local
 * keyword/structure pass (no extra model call), decides which *groups* of tools
 * that request could plausibly need, and hides every other group from this
 * session's model-facing tool list with a scoped `tools.restrict({ deny })`.
 * A hidden tool's schema costs nothing.
 *
 * The model is difficulty + topic, not difficulty alone. A hard debugging task
 * still does not need video-production tools, so a "full" tier keyed on
 * difficulty would give back every token the plugin just saved. Instead:
 *
 *   visible groups = tier baseline  ∪  groups the message talks about
 *
 * Two deliberate constraints:
 *   1. The visible set only grows after the first classification. Changing it
 *      invalidates the provider's prompt-prefix cache from the first changed
 *      schema, so a per-request shuffle can cost more than it saves.
 *   2. Everything fails open. Any error leaves the session with its full tool
 *      set rather than a broken one.
 *
 * Escape hatch: `tool_budget` is always visible and always callable. The model
 * can raise its own budget; the user can pin one with `/toolbudget`.
 */

import { homedir } from 'node:os'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** The one tool this plugin registers. It is never hidden, so it is always a way back. */
const GATE_TOOL = 'tool_budget'

/**
 * Where the sidebar switch keeps its position. A plugin-owned file, not the
 * user's cordis.patch.yml: this is a runtime preference, not composition.
 * `DSH_TOOL_BUDGET_SETTINGS_FILE` exists so tests never touch the real file.
 */
function autoSettingsFile() {
  const override = typeof process.env.DSH_TOOL_BUDGET_SETTINGS_FILE === 'string'
    ? process.env.DSH_TOOL_BUDGET_SETTINGS_FILE
    : ''
  return override !== '' ? override : join(homedir(), '.dsh', 'storages', 'tool-budget', 'settings.json')
}

/** `undefined` means "never switched": the config default applies. */
function readAutoPreference() {
  try {
    const parsed = JSON.parse(readFileSync(autoSettingsFile(), 'utf8'))
    if (typeof parsed?.autoReasoning === 'boolean') return parsed.autoReasoning
  } catch { /* first run: no file yet */ }
  return undefined
}

function writeAutoPreference(value) {
  try {
    mkdirSync(dirname(autoSettingsFile()), { recursive: true })
    writeFileSync(autoSettingsFile(), `${JSON.stringify({ autoReasoning: value }, null, 2)}\n`, 'utf8')
    return true
  } catch {
    return false
  }
}

/** Sources that carry a human's own words; injected context never reaches the classifier. */
const HUMAN_SOURCES = new Set(['user', 'im', 'schedule', 'retry'])

/**
 * How a delegated prompt reaches a subagent. Read only for the session's FIRST
 * classification: a delegation usually embeds instructions that mention tools,
 * and classifying later context text would let a stray word ("office",
 * "desktop") permanently widen the plan through the monotone union.
 */
const DELEGATION_SOURCES = new Set(['agent-message', 'team-message'])

/** Ordered from cheapest to most capable. */
const TIER_ORDER = ['minimal', 'standard', 'full']

/**
 * Default groups. `match` entries are tool-name globs (`*` only); `keywords`
 * are matched case-insensitively against the user's message text.
 */
const DEFAULT_GROUPS = {
  search: {
    title: 'Web search, fetching and research',
    match: [
      'web_search*', 'advanced_search', 'multi_search', 'platform_search', 'domain_search',
      'video_search', 'weather', 'free_search_test', 'cache_search', 'research', 'web_fetch*',
    ],
    keywords: [
      '搜索', '检索', '查一下', '查查', '搜一下', '调研', '资料', '最新', '新闻', '引用', '来源',
      '文献', '论文', '价格', '汇率', '天气', '官网', '网址', '链接', '出处',
      'search', 'look up', 'lookup', 'research', 'latest', 'news', 'paper', 'price',
      'weather', 'citation', 'source', 'http', 'www.', '.com', '.org', '.cn',
    ],
  },
  office: {
    title: 'Word, PowerPoint and Excel documents',
    match: ['office*', 'document_render', 'document_convert', 'document_recalculate'],
    keywords: [
      'ppt', 'pptx', 'word', 'docx', 'excel', 'xlsx', '表格', '文档', '幻灯片', '演示文稿',
      '报告', 'office', 'spreadsheet', 'deck', 'slide',
    ],
  },
  motion: {
    title: 'Motion graphics and video production',
    match: ['mcp__openmotion__*'],
    keywords: [
      '视频', '剪辑', '动画', '转场', '字幕', '短片', '影片', '成片', '视频模板',
      '宣传片', '素材', '混剪', '片头', '片尾', '录屏', '剪成', '配乐',
      'video', 'motion', 'timeline', 'film', 'trailer', 'subtitle', 'footage',
    ],
  },
  desktop: {
    title: 'Desktop control and screen capture',
    match: ['windows_desktop', 'windows_mcp_doctor', 'mcp__windows__*'],
    keywords: [
      '截图', '桌面', '窗口', '剪贴板', '点击', '鼠标', '键盘',
      '截个图', '点一下', '界面', '按钮',
      'screenshot', 'clipboard', 'desktop', 'click', 'window',
    ],
  },
  team: {
    title: 'Subagents, workflows and the shared task board',
    match: [
      'subagent*', 'workflow', 'send_message', 'list_agents', 'wait_agent',
      'team_task_*', 'list_subagent_models',
    ],
    keywords: [
      '并行', '子任务', '子agent', '子 agent', '代理', '团队', '批量处理', '同时处理',
      'workflow', 'subagent', 'parallel', 'delegate', 'fork',
    ],
  },
  routine: {
    title: 'Scheduling, goals, plugins and skills',
    match: [
      'schedule_*', 'create_goal', 'update_goal', 'get_goal',
      'plugin_manager', 'skill', 'cordis_inspect', 'ops_discover_tools', 'ops_status',
    ],
    keywords: [
      '定时', '每天', '每周', '提醒', '日程', '插件', '技能', '目标', '计划任务',
      'schedule', 'reminder', 'cron', 'plugin', 'skill', 'goal',
    ],
  },
}

/**
 * Each tier is the *baseline* set of groups it keeps visible. Topic groups the
 * message actually mentions are added on top, so a `standard` tier never blocks
 * the one group the request is about.
 */
const DEFAULT_TIERS = {
  minimal: [],
  standard: ['search'],
  full: ['search', 'office', 'motion', 'desktop', 'team', 'routine'],
}

/** Groups a substantial task is likely to need on top of its topic groups. */
const HEAVY_GROUPS = ['team', 'routine']

/** Words that usually mean a request needs the wider kit rather than a chat reply. */
const HEAVY_HINTS = [
  '实现', '重构', '架构', '调试', '部署', '迁移', '排查', '优化', '修复', '设计', '接入',
  '写一个', '跑测试', '单元测试', '数据库', '接口', '前后端',
  'implement', 'refactor', 'architect', 'debug', 'deploy', 'migrate', 'optimi', 'fix',
  'design', 'integrate', 'build a', 'unit test', 'database', 'pipeline',
]

/** Above this length a message is treated as a substantial task, not chatter. */
const HEAVY_LENGTH = 600

/**
 * Requests that cannot plausibly need an external capability: a greeting, a
 * bare arithmetic question, a one-line definition, a unit conversion, or a
 * short translation. Precision matters far more than coverage — a missed
 * hiding opportunity only costs tokens, while a wrong one costs the task.
 * Anything that also asks for an outward action cancels the shortcut.
 */
const TOOL_FREE_PATTERNS = [
  /^(你好|您好|hi|hello|hey|嗨|在吗|在么|早上好|上午好|中午好|下午好|晚上好|晚安|早|谢谢|多谢|感谢|辛苦了|好的|好吧|好|ok|okay|收到|明白|了解了|知道了|再见|拜拜|嗯+|哦+|哈+)([\s!！。.~～,，、?？]+)?$/i,
  /^(请)?(帮我)?(计算|算一下|算算|算出|求值|解一下).{0,80}$/i,
  /^[^a-z]{0,20}[0-9][0-9\s.+\-*/^×÷()（）]*[=＝]?\s*(是多少|等于多少|得多少|结果)?[?？]?$/i,
  /\d+\s*的\s*\d+\s*次方/,
  /^(什么是|何为|解释一下|解释|定义|what is|what's|define)\s*\S{1,24}$/i,
  /\d+(\.\d+)?\s*(公里|千米|米|分米|厘米|毫米|英里|英尺|英寸|公斤|千克|克|斤|磅|吨|升|毫升|加仑|摄氏度|华氏度|km|cm|mm|mi|ft|in|kg|g|lb|t|l|ml|℃|℉|°c|°f)\s*(等于|=|换算成?|转换?成?|是多少|to|in)\s*/i,
  /^(请)?(帮我)?(翻译|translate)\b.{1,120}$/i,
]

/** Evidence that the message asks for an outward action, which cancels the tool-free shortcut. */
const ACTION_VERBS = [
  '搜索', '检索', '查一下', '查查', '搜一下', '调研', '读取', '读一下', '打开', '写入', '创建', '新建',
  '保存', '运行', '执行', '安装', '部署', '发送', '下载', '上传', '抓取', '爬取', '截图', '点击',
  '导出', '生成', '制作', '渲染', '提交', '推送', '连接', '调用', '做一份',
  'search', 'fetch', 'read ', 'open ', 'write', 'create', 'save', 'run ', 'exec', 'install',
  'deploy', 'send ', 'download', 'upload', 'crawl', 'screenshot', 'click', 'export',
  'render', 'commit', 'push ', 'call ',
]

/** Tools that are expected to be called again with the same arguments. */
const DEFAULT_REPEAT_EXEMPT = [
  'job_output', 'job_list', 'wait_agent', 'team_task_list', 'list_agents',
  'cache_search', 'get_goal', 'list_subagent_models',
]

/**
 * The full reasoning ladder, cheapest first. Any level a model declares is
 * reachable — the plugin never invents one, it maps its decision onto what the
 * model actually offers.
 */
const EFFORT_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'max']

/**
 * Structure-based effort scoring.
 *
 * Evidence, not intuition: [The Reasoning Tax, arXiv 2608.26235] finds that
 * task STRUCTURE predicts the value of extra thinking far better than nominal
 * difficulty — sequential inference chains (proofs, algorithm derivation,
 * competitive-programming-style code) gain; knowledge recall loses even when
 * the question is hard. [When More Thinking Hurts, Findings of ACL 2026] adds
 * that the marginal return turns negative at high budgets: overthinking can
 * talk a model out of an answer it already had right.
 *
 * So this scores the SHAPE of the request instead of its vocabulary:
 *   inference chain > code generation > causal debugging > design > plain edit
 * and explicitly demotes knowledge recall, which must not escalate just
 * because the topic sounds deep.
 */
const STRUCTURE_SIGNALS = [
  {
    // Sequential inference chain: the highest measured marginal value.
    weight: 3,
    test: /证明|推导|推演|归纳|反证|形式化|正确性|复杂度分析|算法复杂度|多跳|逐步推理|凭什么|prove|derive|induction|proof|multi.?step|step by step|walk me through/i,
  },
  {
    // Code generation / algorithm work (LiveCodeBench-like).
    weight: 2,
    test: /实现|写(个|一个)?\s*(代码|函数|脚本|程序|插件)|算法|数据结构|重构|单元测试|集成测试|接口设计|数据库设计|SQL\s*(查询|优化|语句|索引)|性能调优|优化到|并发控制/,
  },
  {
    // Causal debugging chain: hypothesis, evidence, elimination.
    weight: 2,
    test: /根因|定位|排查|竞态|死锁|内存泄漏|复现|崩溃|报错|异常|超时|失败|跑不通|跑不起来|为什么.*(崩|挂|慢)|cannot find|not found|error:|exception|root cause|diagnos|deadlock|race condition|memory leak/i,
  },
  {
    // Planning and trade-offs: real, but cheaper than a chain of inference.
    weight: 1,
    test: /架构|设计|取舍|权衡|方案|对比|选型|迁移|分布式|微服务|限流|熔断|一致性|architect|trade.?off|design of|migrat/i,
  },
  {
    // Ordinary but real work: editing, tooling, fetching, writing documents.
    // Not hard, but not chatter either — it keeps the session off the floor.
    weight: 1,
    test: /修|改成|改动|改一下|添加|删除|删掉|构建|搭建|安装|配置|升级|依赖|部署|提交|合并|审查|review|diff|文档|报告|表格|幻灯片|整理|生成|搜索|查找|调研|分析|函数|抽成|提取|抽象|合并成/i,
  },
  {
    // Knowledge recall: LOW marginal value even when the topic is hard.
    weight: -2,
    test: /是什么|什么是|的定义|定义是|解释一下|区别(是|在哪)?|原理是什么|怎么用|如何理解|是谁|历史上|what is |define |difference between/i,
  },
]

/** Connecting words that reveal several sub-tasks in one request (GAIA L2/L3). */
const MULTI_PART = /并且|然后|同时|另外|以及|接着|还要|再帮我|顺便|\n\s*\d[.、)]/g

const DEFAULTS = {
  mode: 'auto',
  initialTier: 'standard',
  groups: DEFAULT_GROUPS,
  tiers: DEFAULT_TIERS,
  neverHide: [],
  strictness: 'standard',
  // Off by default. It was meant to avoid churn in tiny profiles, but a
  // session created before the registry finishes registering tools reads as
  // "saves almost nothing", flips the plan to full, and the monotone union
  // then pins it there for the rest of the session. Opt in only if you know
  // your tool catalog is always warm.
  minSavingsTokens: 0,
  repeatLimit: 2,
  repeatExempt: DEFAULT_REPEAT_EXEMPT,
  // Let the plugin pick the conversation mode (agent preset) for a session's
  // first message. Gated by the same auto-reasoning switch at runtime.
  autoPreset: true,
  reasoning: {
    mode: 'auto',
    // Whether the plugin may choose the reasoning level at all. The sidebar
    // switch writes its position to a plugin-owned file; this is the default
    // until someone flips it. On = the plugin decides every message and
    // overwrites whatever the composer had; off = it never writes an effort.
    autoSelect: true,
    defaultEffort: 'low',
    minEffort: 'low',
    // Off by default (`low` = no extra floor). deepseek-flash declares
    // ["off","low","high","max"] — no `medium` — so a `medium` floor would map
    // to `high` and make every tool-ish message expensive. Use `minEffort`
    // instead when you want a hard floor.
    toolFloor: 'low',
    judge: 'auto',
    judgeModel: '',
    maxJudgeTokens: 8,
    maxJudgePerSession: 40,
  },
  log: false,
}

export const inject = ['tools']

/* ------------------------------------------------------------------ *
 * config normalization
 * ------------------------------------------------------------------ */

function mergeGroups(base, override) {
  const out = {}
  for (const [key, value] of Object.entries(base)) out[key] = { ...value }
  for (const [key, value] of Object.entries(override ?? {})) {
    if (value === null || value === false) { delete out[key]; continue }
    if (typeof value !== 'object') continue
    out[key] = { ...(out[key] ?? {}), ...value }
  }
  return out
}

function mergeTiers(base, override, groupKeys) {
  const out = {}
  for (const [key, value] of Object.entries(base)) out[key] = [...value]
  for (const [key, value] of Object.entries(override ?? {})) {
    if (Array.isArray(value)) out[key] = [...value]
  }
  // Never let a tier name a group that does not exist.
  for (const key of Object.keys(out)) out[key] = out[key].filter((group) => groupKeys.includes(group))
  return out
}

function normalizeConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const groups = mergeGroups(DEFAULTS.groups, input.groups)
  const groupKeys = Object.keys(groups)
  const tiers = mergeTiers(DEFAULTS.tiers, input.tiers, groupKeys)
  const mode = typeof input.mode === 'string' ? input.mode : DEFAULTS.mode
  const initialTier = TIER_ORDER.includes(input.initialTier) ? input.initialTier : DEFAULTS.initialTier
  const strictness = ['loose', 'standard', 'strict'].includes(input.strictness)
    ? input.strictness
    : DEFAULTS.strictness
  const minSavingsTokens = Number.isFinite(input.minSavingsTokens) && input.minSavingsTokens >= 0
    ? input.minSavingsTokens
    : DEFAULTS.minSavingsTokens
  const repeatLimit = Number.isFinite(input.repeatLimit) && input.repeatLimit >= 1
    ? Math.floor(input.repeatLimit)
    : DEFAULTS.repeatLimit
  const reasoningInput = input.reasoning && typeof input.reasoning === 'object' ? input.reasoning : {}
  const reasoning = {
    mode: ['auto', 'off'].includes(reasoningInput.mode) ? reasoningInput.mode : DEFAULTS.reasoning.mode,
    autoSelect: reasoningInput.autoSelect !== false,
    defaultEffort: EFFORT_ORDER.includes(reasoningInput.defaultEffort)
      ? reasoningInput.defaultEffort
      : DEFAULTS.reasoning.defaultEffort,
    minEffort: EFFORT_ORDER.includes(reasoningInput.minEffort)
      ? reasoningInput.minEffort
      : DEFAULTS.reasoning.minEffort,
    toolFloor: reasoningInput.toolFloor === null
      ? null
      : (EFFORT_ORDER.includes(reasoningInput.toolFloor) ? reasoningInput.toolFloor : DEFAULTS.reasoning.toolFloor),
    judge: ['auto', 'rules', 'off'].includes(reasoningInput.judge) ? reasoningInput.judge : DEFAULTS.reasoning.judge,
    judgeModel: typeof reasoningInput.judgeModel === 'string' ? reasoningInput.judgeModel : '',
    maxJudgeTokens: Number.isFinite(reasoningInput.maxJudgeTokens) && reasoningInput.maxJudgeTokens >= 1
      ? Math.floor(reasoningInput.maxJudgeTokens)
      : DEFAULTS.reasoning.maxJudgeTokens,
    maxJudgePerSession: Number.isFinite(reasoningInput.maxJudgePerSession) && reasoningInput.maxJudgePerSession >= 0
      ? Math.floor(reasoningInput.maxJudgePerSession)
      : DEFAULTS.reasoning.maxJudgePerSession,
  }
  return {
    mode,
    initialTier,
    groups,
    tiers,
    groupKeys,
    neverHide: Array.isArray(input.neverHide) ? input.neverHide.filter((name) => typeof name === 'string') : [],
    strictness,
    minSavingsTokens,
    repeatLimit,
    repeatExempt: Array.isArray(input.repeatExempt)
      ? input.repeatExempt.filter((name) => typeof name === 'string')
      : [...DEFAULT_REPEAT_EXEMPT],
    reasoning,
    autoPreset: input.autoPreset !== false,
    log: input.log === true,
  }
}

/* ------------------------------------------------------------------ *
 * name and text matching
 * ------------------------------------------------------------------ */

/** Translate a tool-name glob (`*` wildcard only) into a RegExp. */
function globToRegExp(glob) {
  const escaped = glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(`^${escaped}$`)
}

function buildMatchers(config) {
  const matchers = {}
  for (const [key, group] of Object.entries(config.groups)) {
    const patterns = Array.isArray(group.match) ? group.match.filter((p) => typeof p === 'string') : []
    matchers[key] = patterns.map(globToRegExp)
  }
  return matchers
}

function buildKeywords(config) {
  const keywords = {}
  for (const [key, group] of Object.entries(config.groups)) {
    const list = Array.isArray(group.keywords) ? group.keywords.filter((k) => typeof k === 'string' && k !== '') : []
    keywords[key] = list.map((k) => k.toLowerCase())
  }
  return keywords
}

function groupOf(name, matchers) {
  for (const [key, regexps] of Object.entries(matchers)) {
    if (regexps.some((re) => re.test(name))) return key
  }
  return undefined
}

/** Concatenate the text blocks of the messages a human actually wrote. */
/** Concatenate text blocks from messages whose source is in `sources`. */
function textFrom(messages, sources) {
  const parts = []
  for (const message of Array.isArray(messages) ? messages : []) {
    const kind = message?.source?.kind
    if (!sources.has(kind)) continue
    const content = Array.isArray(message?.content) ? message.content : []
    for (const block of content) {
      if (block?.type !== 'text' || typeof block.text !== 'string' || block.text === '') continue
      // DSH injects runtime context and the skill catalog as `user`-role
      // messages. They are not the user's words, and they list tool names
      // ("office", "desktop", "search"), which would otherwise make every
      // message look like a high-effort task that needs every tool group.
      if (block.text.trimStart().startsWith('<system-reminder')) continue
      parts.push(block.text)
    }
  }
  return parts.join('\n')
}

/** A human's own words only. */
function humanText(messages) {
  return textFrom(messages, HUMAN_SOURCES)
}

/**
 * The task part of a delegated prompt.
 *
 * A delegation usually carries the task in its first paragraph and then a pile
 * of instructions — which routinely name tools ("use web_search", "no desktop
 * capture"). Feeding all of that to a keyword classifier lets those words widen
 * the plan, so only the opening paragraph is trusted.
 */
function delegationText(messages) {
  const raw = textFrom(messages, DELEGATION_SOURCES)
  if (raw === '') return ''
  const firstParagraph = raw.split(/\n\s*\n/)[0] ?? raw
  return firstParagraph.slice(0, 400).trim()
}

/* ------------------------------------------------------------------ *
 * classification
 * ------------------------------------------------------------------ */

function groupsFor(text, keywords) {
  const lower = text.toLowerCase()
  const matched = new Set()
  for (const [key, list] of Object.entries(keywords)) {
    if (list.some((word) => lower.includes(word))) matched.add(key)
  }
  return matched
}

function looksHeavy(text) {
  if (text.length >= HEAVY_LENGTH) return true
  if (text.includes('```')) return true
  const lower = text.toLowerCase()
  return HEAVY_HINTS.some((word) => lower.includes(word))
}

/**
 * True only for the narrow, high-confidence shapes that cannot need an outward
 * action. Everything else falls through to the normal topic classification, so
 * an unrecognised request keeps its tools.
 */
function looksToolFree(text) {
  if (text.length > 220) return false
  const lower = text.toLowerCase()
  if (ACTION_VERBS.some((verb) => lower.includes(verb))) return false
  return TOOL_FREE_PATTERNS.some((pattern) => pattern.test(text))
}

/**
 * Decide which groups to keep visible for one batch of user text.
 *
 * The baseline tier reflects how much work the message implies; the matched
 * topic groups are added on top so the request never loses the one group it is
 * about. Plain chatter keeps nothing.
 */
function classify(text, config, keywords) {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (trimmed === '') {
    const keep = new Set(config.tiers[config.initialTier] ?? [])
    return { tier: config.initialTier, matched: [], keep, reason: 'no human text' }
  }
  // A high-confidence "no outward action" shape wins over any keyword it
  // happens to contain — "1公里等于多少米" mentions no tool, and the word that
  // matched a keyword must not smuggle a tool group back in.
  if (looksToolFree(trimmed)) {
    return { tier: 'minimal', matched: [], keep: new Set(config.tiers.minimal ?? []), reason: 'tool-free request' }
  }
  const matched = groupsFor(trimmed, keywords)
  const heavy = looksHeavy(trimmed)
  const tier = matched.size > 0 || heavy ? 'standard' : 'minimal'
  const keep = new Set(config.tiers[tier] ?? [])
  for (const group of matched) keep.add(group)
  if (heavy) for (const group of HEAVY_GROUPS) if (config.groupKeys.includes(group)) keep.add(group)
  const reason = heavy ? 'substantial task' : matched.size > 0 ? 'topic match' : 'plain message'
  return { tier, matched: [...matched], keep, reason }
}

/** The effort a local rule alone picks, and whether that rule is confident. */
function ruleEffort(text, defaultEffort) {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (trimmed === '' || looksToolFree(trimmed)) return { effort: defaultEffort, confident: true }

  let score = 0
  let inference = false
  for (const signal of STRUCTURE_SIGNALS) {
    if (!signal.test.test(trimmed)) continue
    // Knowledge-recall demotion only applies to a request that is ONLY recall.
    // "这个内存泄漏的根因是什么？帮我排查定位" contains 是什么 but is a real
    // debugging chain, and must not be pushed down by that phrase.
    if (signal.weight < 0 && score > 0) continue
    score += signal.weight
    if (signal.weight === 3) inference = true
  }
  // Several sub-tasks in one request: GAIA calls this Level 2+, and it needs
  // planning across parts rather than one answer.
  const parts = (trimmed.match(MULTI_PART) ?? []).length
  if (parts >= 2 || (trimmed.length >= 200 && score > 0)) score += 1
  // A very long single request is rarely a one-liner.
  if (trimmed.length >= 400) score += 1

  // A pure inference chain is the highest-value class there is, so it reaches
  // the top level once it is really about proving/deriving something. "证明一下
  // 这个配置对不对" stays one rung lower.
  // The qualifier must be something BESIDES the proof verb itself: "证明" is the
  // trigger, so listing it here would make every proof request qualify.
  const qualifiedProof = inference && /定理|算法|最优|正确性|复杂度|不等式|归纳|反证|形式化|数学|洛伦兹|推导|theorem|correctness/i.test(trimmed)
  const effort = score >= 5 || (score >= 3 && qualifiedProof)
    ? 'max'
    : score >= 2 ? 'high' : score >= 1 ? 'medium' : defaultEffort
  // Confident when the structure is clearly lopsided in either direction; an
  // ambiguous mid-length text still goes to the small judge.
  const confident = score >= 2 || score <= -1 || trimmed.length <= 20
  return { effort, confident }
}

/**
 * Pick the conversation MODE (a DSH agent preset) from the message.
 *
 * A preset is the agent's whole composition — its tools, prompt sections and
 * plugins. DSH lets a session change preset only before its first turn (the
 * registry locks it afterwards), so the plugin decides once, on the first
 * message: after the reasoning level, before the tool plan.
 *
 * Returns one of the preset ids that ship with DSH, or `undefined` to leave
 * the current one alone.
 */
function choosePreset(text, verdict, rule) {
  const trimmed = typeof text === 'string' ? text.trim() : ''
  if (trimmed === '') return undefined

  // 创造模式 (cordis): customising DSH itself — plugins, presets, themes, skills.
  if (/创造模式|creator mode|creation mode/i.test(trimmed)
    || /(?:写|做|开发|创建|新建|加|添加|改|修改|优化|扩展).{0,12}(?:dsh|deepseek harness)?.{0,6}(?:插件|预设|preset|主题|皮肤|技能|skill|命令|指令|command)/i.test(trimmed)
    || /(?:dsh|deepseek harness).{0,10}(?:插件|plugin|preset|预设|主题|theme|技能|skill|命令|command)/i.test(trimmed)
    || /(?:写|做|开发|编写).{0,4}(?:一个|个)?插件/i.test(trimmed)) {
    return { id: 'cordis', why: 'DSH 定制 / 插件开发' }
  }

  // OPS (PTC): the ops_* tool face registered by dsh-ops.
  if (/\bdsh[- ]?ops\b|\bops[- ]?ptc\b|\bops_\w+|OPS\s*\(PTC\)|OPS\s*模式/i.test(trimmed)) {
    return { id: 'ops-ptc', why: 'OPS 工具面' }
  }

  // Explicit request for the baseline mode.
  if (/极简模式|minimal\s*(?:模式|mode)/i.test(trimmed)) return { id: 'minimal', why: '点名极简模式' }

  // PTC: bulk tool calls whose results are then filtered / counted / merged.
  if (/批量|批处理|遍历|逐[个条行]|每一[个条]|全部文件|所有文件|整个目录|一大堆|大量|汇总|去重|统计|筛选|聚合|归类|逐一/.test(trimmed)
    || /(?:抓取|爬取|读取|扫描|处理|检查).{0,8}(?:所有|全部|多个|几十|上百|上千)/.test(trimmed)
    || /\b(?:batch|bulk|scrape all|crawl|aggregate|dedup)\b/i.test(trimmed)) {
    return { id: 'ptc', why: '批量工具调用 / 数据汇总' }
  }

  // 聊天模式: a knowledge question or small talk — low effort and nothing
  // beyond the search group (chat keeps web search). "把这段话翻译成英文：
  // 今天天气很好" matches 'search' only because of the word 天气; it is still
  // a chat request, while "看看那个窗口" (desktop group) is not.
  if ((rule === undefined || rule.effort === 'low')
    && (verdict === undefined || verdict === null
      || (verdict.matched ?? []).every((group) => group === 'search'))) {
    return { id: 'chat', why: '聊天 / 知识问答，无需文件与终端' }
  }

  return { id: 'standard', why: '默认工作模式' }
}

/**
 * Raise the chosen level to the tool floor when the message needs a tool group.
 *
 * A request that touches a tool group is real work even when no effort keyword
 * matched, so it must not run on the lowest level. Pure chatter keeps the low
 * default and stays cheap.
 */
function effortWithToolFloor(tier, verdict, config) {
  const floor = config.reasoning.toolFloor
  if (floor === null || floor === undefined) return tier
  const needsTools = verdict.matched.length > 0 || verdict.tier !== 'minimal'
  if (!needsTools) return tier
  return EFFORT_ORDER.indexOf(tier) >= EFFORT_ORDER.indexOf(floor) ? tier : floor
}

/** The nearest declared effort, preferring to escalate over to de-escalate. */
function pickEffort(wanted, declared, floor) {
  const ids = declared.map((id) => String(id).toLowerCase())
  // A configured floor wins: never let a session sit below the level the user
  // asked for as a minimum.
  const floorIndex = floor === undefined ? -1 : EFFORT_ORDER.indexOf(floor)
  const wantedIndex = Math.max(EFFORT_ORDER.indexOf(wanted), floorIndex)
  if (wantedIndex < 0) return undefined
  // Exact, then nearest at-or-above, then strictly above the floor. Searching
  // downward would otherwise pick a level below the configured minimum.
  for (let step = wantedIndex; step < EFFORT_ORDER.length; step += 1) {
    const id = EFFORT_ORDER[step]
    if (ids.includes(id)) return declared[ids.indexOf(id)]
  }
  for (let step = wantedIndex - 1; step > floorIndex; step -= 1) {
    const id = EFFORT_ORDER[step]
    if (ids.includes(id)) return declared[ids.indexOf(id)]
  }
  return undefined
}

/** A label for a visible group set, used only for display. */
function labelFor(keep, config) {
  const exact = (list) => list.length === keep.size && list.every((group) => keep.has(group))
  for (const tier of TIER_ORDER) {
    if (exact(config.tiers[tier] ?? [])) return tier
  }
  // A topic group on top of a baseline tier is a real, expected shape: report
  // it as a custom budget rather than mislabelling it as the baseline.
  return keep.size === 0 ? 'minimal' : 'custom'
}

function sameSet(a, b) {
  if (a.size !== b.size) return false
  for (const value of a) if (!b.has(value)) return false
  return true
}

/* ------------------------------------------------------------------ *
 * token estimate
 * ------------------------------------------------------------------ */

/** Rough schema cost. Deliberately conservative; this only sizes the report. */
function estimateTokens(definition) {
  try {
    const name = typeof definition?.name === 'string' ? definition.name : ''
    const description = typeof definition?.description === 'string' ? definition.description : ''
    const parameters = definition?.parameters === undefined ? '' : JSON.stringify(definition.parameters)
    return Math.max(0, Math.round((name.length + description.length + parameters.length) / 3.5))
  } catch {
    return 0
  }
}

/* ------------------------------------------------------------------ *
 * the plugin
 * ------------------------------------------------------------------ */

export function apply(ctx, rawConfig) {
  let config
  try {
    config = normalizeConfig(rawConfig)
  } catch {
    return
  }

  const matchers = buildMatchers(config)
  const keywords = buildKeywords(config)

  // Runtime position of the sidebar switch. A saved value wins over the config
  // default so the choice survives plugin reloads and app restarts.
  const savedAuto = readAutoPreference()
  let autoReasoning = savedAuto === undefined ? config.reasoning.autoSelect !== false : savedAuto

  /** Per-agent gate state. Weak so a disposed agent is never a leak. */
  const states = new WeakMap()
  /** Agents seen through lifecycle events, for tools/change recomputation. */
  const live = new Set()
  /** Coarse counters, surfaced through the gate tool while a profile is debugged. */
  const diag = { created: 0, inbox: 0, preStep: 0, preExecute: 0, lastHuman: '' }
  /**
   * True while this plugin is mutating a restriction. Registering or lifting a
   * scoped restriction emits `tools/change` synchronously, which re-enters the
   * recompute; without this flag the re-entry stacks orphaned deny masks.
   */
  let applying = false

  const warn = (message) => {
    try {
      if (config.log) ctx.logger?.warn?.(`dsh-tool-budget: ${message}`)
    } catch { /* logging must never break the gate */ }
  }

  const toolsService = () => {
    try {
      return ctx.get?.('tools') ?? ctx.tools ?? null
    } catch {
      return null
    }
  }

  /** The agent's own scoped tools service, which is where `restrict()` belongs. */
  const scopedTools = (agent) => {
    try {
      return agent?.ctx?.get?.('tools') ?? agent?.ctx?.tools ?? null
    } catch {
      return null
    }
  }

  /**
   * Every tool name the registry currently knows, with its estimated schema
   * cost. `schemas()` is preferred because it is one pass and needs no scope;
   * `getAll()` is the documented fallback.
   */
  // The catalog is rebuilt only when the registry actually changes. Without
  // this, one user message rebuilt it several times per agent (once for the
  // deny list, once per before/after snapshot, once per report), each rebuild
  // walking every schema and serialising its parameters.
  let catalogVersion = 0
  let catalogMemo = { version: -1, entries: [] }
  const tokenMemo = new Map()

  /** Schema cost of one definition, memoised per registry version. */
  function tokensFor(definition) {
    const name = typeof definition?.name === 'string' ? definition.name : ''
    if (name !== '') {
      const cached = tokenMemo.get(name)
      if (cached !== undefined && cached.version === catalogVersion) return cached.tokens
    }
    const tokens = estimateTokens(definition)
    if (name !== '') tokenMemo.set(name, { version: catalogVersion, tokens })
    return tokens
  }

  function catalog() {
    if (catalogMemo.version === catalogVersion) return catalogMemo.entries
    const built = buildCatalog()
    catalogMemo = { version: catalogVersion, entries: built }
    return built
  }

  function buildCatalog() {
    const service = toolsService()
    if (!service) return []
    try {
      if (typeof service.schemas === 'function') {
        const listed = service.schemas()
        if (Array.isArray(listed)) {
          return listed.map((entry) => {
            if (Array.isArray(entry)) return { name: entry[0], tokens: tokensFor(entry[1]) }
            return { name: entry?.name, tokens: tokensFor(entry) }
          }).filter((entry) => typeof entry.name === 'string')
        }
      }
    } catch { /* fall through */ }
    try {
      if (typeof service.getAll === 'function') {
        const listed = service.getAll()
        if (Array.isArray(listed)) {
          return listed.map((definition) => ({ name: definition?.name, tokens: tokensFor(definition) }))
            .filter((entry) => typeof entry.name === 'string')
        }
      }
    } catch { /* no usable view right now */ }
    return []
  }

  /**
   * A PTC root exposes `run_code` and binds the real tools inside programs, so
   * the per-name hiding this plugin relies on has nothing to act on.
   */
  function ptcOnly() {
    const names = catalog().map((entry) => entry.name)
    return names.length === 1 && names[0] === 'run_code'
  }

  /** Names this visible-group set hides, restricted to tools that exist. */
  function denyFor(keep) {
    const never = config.neverHide.map(globToRegExp)
    const deny = []
    for (const entry of catalog()) {
      const name = entry.name
      if (name === GATE_TOOL) continue
      const group = groupOf(name, matchers)
      if (group === undefined) continue
      if (keep.has(group)) continue
      if (never.some((re) => re.test(name))) continue
      deny.push(name)
    }
    return deny
  }

  /**
   * The tool set this specific agent can actually see. Unlike the global
   * catalog this already reflects every active restriction, which is what makes
   * a before/after diff an honest measure of what this plugin really hid.
   */
  function visibleSnapshot(agent) {
    try {
      const service = toolsService()
      const listed = typeof service?.getAll === 'function' ? service.getAll(agent) : undefined
      if (Array.isArray(listed)) {
        const map = new Map()
        for (const definition of listed) {
          const name = definition?.name
          if (typeof name === 'string') map.set(name, tokensFor(definition))
        }
        return map
      }
    } catch { /* no scoped view for this agent */ }
    return undefined
  }

  /** Group a name -> cost map, for the human-readable report. */
  function summaryOf(names) {
    const groups = {}
    let tokens = 0
    for (const [name, cost] of names) {
      if (name === GATE_TOOL) continue
      const group = groupOf(name, matchers)
      if (group === undefined) continue
      if (!groups[group]) groups[group] = { title: config.groups[group]?.title ?? group, tools: [], tokens: 0 }
      groups[group].tools.push(name)
      groups[group].tokens += cost
      tokens += cost
    }
    return { groups, tokens }
  }

  /** Estimate what a plan would hide, used when no scoped view is available. */
  function plannedNames(keep) {
    const map = new Map()
    const never = config.neverHide.map(globToRegExp)
    for (const entry of catalog()) {
      if (entry.name === GATE_TOOL) continue
      if (never.some((re) => re.test(entry.name))) continue
      const group = groupOf(entry.name, matchers)
      if (group === undefined || keep.has(group)) continue
      map.set(entry.name, entry.tokens)
    }
    return map
  }

  /**
   * The report for one agent. A tool registered in the agent's own scope cannot
   * be restricted from that scope, so the measured difference is the only
   * trustworthy account of what was actually removed.
   */
  function reportFor(agent, keep) {
    const state = agent === undefined ? undefined : states.get(agent)
    if (state?.report !== undefined) return summaryOf(state.report)
    return summaryOf(plannedNames(keep))
  }

  function release(agent) {
    const state = states.get(agent)
    if (state === undefined) return
    if (state.dispose !== undefined) {
      const dispose = state.dispose
      state.dispose = undefined
      try { dispose() } catch { /* the agent scope may already be gone */ }
    }
  }

  function reindex(agent) {
    if (applying) return
    if (agent === null || typeof agent !== 'object') return
    live.add(agent)
    const state = states.get(agent)
    if (state === undefined || state.mode === 'off') return
    if (state.visible === undefined) return
    applying = true
    try {
      const scoped = scopedTools(agent)
      if (typeof scoped?.restrict !== 'function') return
      const deny = denyFor(state.visible)
      // Only the deny list decides the projected schemas; the tier label must
      // not force a needless dispose/restrict cycle when it changes alone.
      const key = deny.slice().sort().join(',')
      if (state.key === key) return
      release(agent)
      // Measured while unrestricted, so the diff below is the real effect.
      const before = visibleSnapshot(agent)
      if (deny.length === 0) {
        state.key = key
        state.applied = false
        state.report = undefined
        state.denySet = undefined
        state.hiddenTokens = 0
        state.hiddenNames = undefined
        return
      }
      try {
        state.dispose = scoped.restrict({ deny })
        state.key = key
        state.applied = true
        state.denySet = new Set(deny)
        const after = visibleSnapshot(agent)
        if (before !== undefined && after !== undefined) {
          const hidden = new Map()
          for (const [name, cost] of before) if (!after.has(name)) hidden.set(name, cost)
          state.report = hidden
        } else {
          state.report = undefined
        }
        let total = 0
        const measured = state.report ?? plannedNames(state.visible)
        for (const cost of measured.values()) total += cost
        state.hiddenTokens = total
        // Only names that really left the agent's view get the self-rescue
        // deny. Without a scoped view the guard stays inert rather than risk
        // blocking a tool that is still visible, because a wrong deny costs
        // more than a missing hint.
        state.hiddenNames = state.report !== undefined ? new Set(state.report.keys()) : undefined
      } catch (error) {
        warn(`could not restrict tools for one session: ${String(error)}`)
        state.key = undefined
        state.applied = false
        state.report = undefined
        state.denySet = undefined
        state.hiddenTokens = 0
        state.hiddenNames = undefined
      }
    } finally {
      applying = false
    }
  }

  function stateOf(agent) {
    let state = states.get(agent)
    if (state === undefined) {
      // `config.mode` is either the literal 'auto', the literal 'off', or a
      // pinned tier name. Keeping the pinned tier out of `mode` means the
      // classifier never overrides a user's explicit choice.
      let mode = 'auto'
      let tier
      let visible
      if (config.mode === 'off') {
        mode = 'off'
        tier = 'full'
        visible = new Set(config.tiers.full ?? config.groupKeys)
      } else if (TIER_ORDER.includes(config.mode)) {
        mode = 'pinned'
        tier = config.mode
        visible = new Set(config.tiers[tier] ?? [])
      }
      state = {
        tier,
        visible,
        mode,
        dispose: undefined,
        key: undefined,
        applied: false,
        classified: false,
        /** Whether the one-time fallback to committed history has run. */
        historyTried: false,
        /** Names currently withheld from this agent, for the dispatch guard. */
        denySet: undefined,
        /** Estimated schema tokens removed by the active plan. */
        hiddenTokens: 0,
        /** Model steps seen, and the running total of tokens withheld. */
        steps: 0,
        savedTokens: 0,
        /** Identical-call counter for the current turn, reset on new input. */
        repeats: new Map(),
        stats: { hiddenDenied: 0, repeatDenied: 0 },
        /** Last reasoning effort this plugin wrote, and where it came from. */
        effort: undefined,
        effortSource: undefined,
        /** A level the user pinned through the gate tool; overrides the classifier. */
        forcedEffort: undefined,
        effortWrites: 0,
        /** Input text the effort decision was last made for. */
        lastEffortText: undefined,
        /** Small-judge accounting, so its own cost is visible. */
        judgeCalls: 0,
        judgeChars: 0,
        judgeLastError: undefined,
        /** Whether the auto mode (agent preset) decision was attempted. */
        presetTried: false,
        /** Last auto preset decision: { id, why, applied, error? }. */
        preset: undefined,
        presetWrites: 0,
      }
      states.set(agent, state)
    }
    return state
  }

  /**
   * Install a visible-group plan for one agent.
   *
   * `monotone` unions with the current set instead of replacing it, so a raise
   * can never be undone by a later, chattier message.
   */
  function setPlan(agent, tier, keep, options = {}) {
    const state = stateOf(agent)
    if (options.mode !== undefined) state.mode = options.mode
    const next = new Set(keep)
    if (options.monotone === true && state.visible !== undefined) {
      for (const group of state.visible) next.add(group)
    }
    // Hiding costs a prompt-prefix re-write. When a plan would withhold less
    // than the threshold it does not pay for itself, so show everything and
    // keep the tool table stable instead of churning it for a rounding error.
    //
    // Only meaningful once the registry actually holds tools: reading an empty
    // catalog would look like "saves nothing" and lock the session wide open
    // forever, because the plan is monotone from then on.
    if (config.minSavingsTokens > 0 && catalog().length >= 10) {
      let saved = 0
      for (const cost of plannedNames(next).values()) saved += cost
      if (saved > 0 && saved < config.minSavingsTokens) {
        next.clear()
        for (const group of config.tiers.full ?? config.groupKeys) next.add(group)
        tier = 'full'
      }
    }
    const same = state.visible !== undefined && sameSet(next, state.visible) && state.tier === tier
    state.tier = tier
    state.visible = next
    if (!same) reindex(agent)
    return !same
  }

  /** The last request a human actually made, from the committed session log. */
  function historicalText(agent) {
    try {
      const messages = agent?.session?.deriveMessages?.()
      if (!Array.isArray(messages)) return ''
      for (let index = messages.length - 1; index >= 0 && index >= messages.length - 8; index -= 1) {
        const text = humanText([messages[index]])
        if (text.trim() !== '') return text
      }
    } catch { /* history is optional */ }
    return ''
  }

  function attach(agent) {
    if (agent === null || typeof agent !== 'object') return
    live.add(agent)
    // Warm the effort ladder now, then write the default. A session with no
    // human text yet (every subagent session) would otherwise
    // never write an effort at all. Apply the configured default so "default
    // low" is true in every session, not just the ones a person typed into.
    void warmEfforts(agent).then(() => {
      try {
        const s = states.get(agent)
        if (s === undefined || s.mode === 'off') return
        writeEffort(agent, s.forcedEffort ?? config.reasoning.defaultEffort, s.forcedEffort === undefined ? 'default' : 'forced')
      } catch { /* fail open */ }
    }).catch(() => {})
    const state = stateOf(agent)
    if (state.visible !== undefined) {
      reindex(agent)
      return
    }
    const text = historicalText(agent)
    state.historyTried = true
    if (text !== '') {
      const verdict = classify(text, config, keywords)
      state.classified = true
      state.reason = `history: ${verdict.reason}`
      setPlan(agent, verdict.tier, verdict.keep)
      warn(`session classified ${verdict.tier} (${verdict.reason}) from committed history`)
      return
    }
    state.reason = 'no human text yet (provisional tier)'
    setPlan(agent, config.initialTier, new Set(config.tiers[config.initialTier] ?? []))
  }

  /* ---------------------------------------------------------------- *
   * reasoning effort
   * ---------------------------------------------------------------- */

  const llmService = () => {
    try {
      return ctx.get?.('llm') ?? ctx.llm ?? null
    } catch {
      return null
    }
  }

  async function smallJudgeModel(provider, state) {
    if (config.reasoning.judgeModel !== '') return config.reasoning.judgeModel
    try {
      const models = await llmService()?.listModels?.(provider)
      if (!Array.isArray(models)) {
        state.judgeLastError = 'no model catalog'
        return undefined
      }
      const small = models.find((model) => /(flash|lite|mini|small|nano|tiny|turbo)/i.test(String(model?.id)))
      if (small === undefined) state.judgeLastError = `no small model among ${models.length}`
      return small?.id
    } catch (error) {
      state.judgeLastError = `catalog failed: ${String(error?.message ?? error)}`.slice(0, 140)
      return undefined
    }
  }

  /** One tiny call on the cheapest sibling model. Returns a tier or undefined. */
  async function askJudge(text, selection, state) {
    const llm = llmService()
    if (typeof llm?.stream !== 'function') {
      state.judgeLastError = 'llm service unavailable'
      return undefined
    }
    if (state.judgeCalls >= config.reasoning.maxJudgePerSession) return undefined
    const model = await smallJudgeModel(selection.provider, state)
    if (model === undefined) return undefined
    const prompt = [
      'Decide how much reasoning effort the request below needs.',
      'Answer with exactly one lowercase word from: off, low, medium, high, max.',
      'Default to low. Use off only for a greeting or pure chit-chat.',
      'Use medium for a multi-step plan; high for root-cause analysis or a non-trivial algorithm;',
      'max only for a formal proof or a hard multi-hop derivation.',
      '',
      'Request:',
      String(text).slice(0, 500),
    ].join('\n')
    let answer = ''
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 8000)
      try {
        for await (const chunk of llm.stream({
          provider: selection.provider,
          model,
          messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
          maxTokens: config.reasoning.maxJudgeTokens,
          temperature: 0,
          signal: controller.signal,
          purpose: 'tool-budget-judge',
        })) {
          if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') answer += chunk.text
          if (chunk?.type === 'finish') break
        }
      } finally {
        clearTimeout(timer)
      }
    } catch (error) {
      warn(`reasoning judge failed: ${String(error)}`)
      state.judgeLastError = `judge failed: ${String(error?.message ?? error)}`.slice(0, 140)
      return undefined
    }
    state.judgeCalls += 1
    state.judgeLastError = undefined
    state.judgeChars += prompt.length + answer.length
    const word = answer.trim().toLowerCase().replace(/[^a-z]/g, '')
    if (word.startsWith('max')) return 'max'
    if (word.startsWith('high')) return 'high'
    if (word.startsWith('medium')) return 'medium'
    if (word.startsWith('minimal')) return 'minimal'
    if (word.startsWith('low')) return 'low'
    if (word === 'off' || word.startsWith('off')) return 'off'
    return undefined
  }

  /**
   * Declared effort ids per provider/model. Resolving them is async, so it is
   * warmed ahead of time: the per-message decision must be synchronous to land
   * before the step resolves its request header.
   */
  const effortCache = new Map()
  const effortKey = (selection) => `${selection.provider}\u0000${selection.model}`

  /**
   * This session's model route.
   *
   * `session.requestHeader()` only exists after the first model request, so a
   * brand-new session (every subagent) would never resolve a route from it.
   * `agent.model.current()` already answers before that, falling back to the
   * route the agent was created with.
   */
  function selectionOf(agent) {
    try {
      const handle = agent?.model
      const current = typeof handle?.current === 'function' ? handle.current() : undefined
      if (typeof current?.provider === 'string' && typeof current?.model === 'string') return current
    } catch { /* fall through */ }
    try {
      const header = agent?.session?.requestHeader?.()?.config
      if (typeof header?.provider === 'string' && typeof header?.model === 'string') return header
    } catch { /* no route */ }
    return undefined
  }

  async function warmEfforts(agent) {
    try {
      const selection = selectionOf(agent)
      if (selection === undefined) return
      const key = effortKey(selection)
      if (effortCache.has(key)) return
      const info = await llmService()?.resolveModelInfo?.(selection.provider, selection.model)
      effortCache.set(key, Array.isArray(info?.reasoning?.efforts) ? info.reasoning.efforts.map((effort) => effort.id) : [])
    } catch { /* fail open: no ladder means no write */ }
  }

  /**
   * Write one effort tier through the session's own model selection.
   *
   * Deliberately synchronous: it has to land before the step resolves its
   * request header, or the turn is billed at the previous tier. An
   * `agent/request` listener that proposed a different effort would be rejected
   * by the loop, so this is the only sanctioned path.
   */
  function writeEffort(agent, tier, source) {
    if (config.reasoning.mode === 'off') return false
    // The sidebar switch is the human's override. Off means hands off: no
    // default write at session creation, no rule write per message, no judge.
    if (!autoReasoning) return false
    const state = states.get(agent)
    if (state === undefined || state.mode === 'off') return false
    try {
      const selection = selectionOf(agent)
      if (selection === undefined) return false
      const declared = effortCache.get(effortKey(selection))
      if (declared === undefined || declared.length === 0) return false
      const handle = agent?.model
      if (typeof handle?.select !== 'function') return false
      const current = typeof handle.current === 'function' ? handle.current() : undefined

      // With the switch on the plugin is authoritative on every message: a
      // composer value that differs from ours is simply replaced. Manual
      // control is the switch itself (off), not a one-off pick that silently
      // disables auto-selection for the rest of the session.
      const floor = state.forcedEffort === undefined ? config.reasoning.minEffort : undefined
      const chosen = pickEffort(tier, declared, floor)
      if (chosen === undefined) return false
      state.effort = chosen
      if (current?.reasoningEffort === chosen) return true
      handle.select({ provider: selection.provider, model: selection.model, reasoningEffort: chosen })
      state.effortSource = source
      state.effortWrites += 1
      return true
    } catch (error) {
      warn(`reasoning selection failed: ${String(error)}`)
      return false
    }
  }

  /** Optional second opinion; because it awaits, it lands on the following step. */
  async function refineWithJudge(agent, text) {
    try {
      if (!autoReasoning) return
      const state = states.get(agent)
      if (state === undefined) return
      const selection = selectionOf(agent)
      if (selection === undefined) return
      const declared = effortCache.get(effortKey(selection))
      if (declared === undefined || declared.length === 0) return
      const judged = await askJudge(text, selection, state)
      if (judged === undefined) return
      writeEffort(agent, judged, 'judge')
    } catch (error) {
      warn(`reasoning refinement failed: ${String(error)}`)
    }
  }

  /* ---------------------------------------------------------------- *
   * conversation mode (agent preset)
   * ---------------------------------------------------------------- */

  const presetsService = () => {
    try {
      return ctx.get?.('agentPresets') ?? null
    } catch {
      return null
    }
  }

  /**
   * Switch this session's agent preset to the one chosen for its first message.
   *
   * DSH only lets a session switch before its first turn; the registry rejects
   * the request with `agent-preset/locked` afterwards. That rejection is
   * recorded in state.preset (and shown by the gate tool) rather than thrown:
   * the message still runs under the preset the session already has.
   */
  async function applyPreset(agent, state, choice, verdict) {
    const service = presetsService()
    if (service === null || service === undefined || typeof service.select !== 'function') {
      state.preset = { id: choice.id, why: choice.why, applied: false, error: 'no agentPresets service' }
      return
    }
    try {
      const agents = ctx.get?.('agents') ?? null
      const boundary = typeof agents?.turnBoundaryOf === 'function' ? agents.turnBoundaryOf(agent.session) : undefined
      if (boundary !== undefined && boundary !== null && boundary.openTurnStartSeq !== null) {
        state.preset = { id: choice.id, why: choice.why, applied: false, error: 'turn-running' }
        return
      }
      const landed = await service.select(agent, choice.id)
      state.preset = { id: String(landed ?? choice.id), why: choice.why, applied: true }
      state.presetWrites = (state.presetWrites ?? 0) + 1
      // recompose() rebuilt the agent's plugin tree: the restriction registered
      // on the old scope is gone and the tool catalog is a different one.
      state.key = undefined
      state.dispose = undefined
      state.applied = false
      state.report = undefined
      state.denySet = undefined
      state.hiddenNames = undefined
      state.hiddenTokens = 0
      state.visible = undefined
      // Re-apply this message's plan against the new preset's tool registry.
      state.classified = true
      try {
        setPlan(agent, verdict.tier, verdict.keep)
      } catch (error) {
        warn(`re-plan after preset change failed: ${String(error)}`)
      }
    } catch (error) {
      const code = String(error?.code ?? error?.message ?? error)
      state.preset = { id: choice.id, why: choice.why, applied: false, error: code }
    }
  }

  /**
   * Called from the client while the user is still typing, before the first
   * send. The agent loop appends turn/start immediately after the inbox
   * splice, so the inbox hook always loses the race — this earlier hint is
   * the only moment a preset can still be chosen for the message.
   */
  async function presetFromHint(sessionId, text) {
    if (!autoReasoning || config.autoPreset === false) return { skipped: 'auto-off' }
    const agents = ctx.get?.('agents') ?? null
    const agent = typeof agents?.get === 'function' ? agents.get(sessionId) : undefined
    if (agent === undefined || agent === null) return { skipped: 'no-agent' }
    const state = stateOf(agent)
    if (state.presetTried === true) return { preset: state.preset, skipped: 'already-decided' }
    const verdict = classify(text, config, keywords)
    const choice = choosePreset(text, verdict, ruleEffort(text, config.reasoning.defaultEffort))
    if (choice === undefined) return { skipped: 'no-choice' }
    state.presetTried = true
    await applyPreset(agent, state, choice, verdict)
    return { preset: state.preset }
  }

  /**
   * Classify one batch of incoming messages for an agent.
   *
   * The first real request settles the plan outright, so a provisional one
   * applied at `agent/created` can be corrected downward once. Every later
   * batch may only add groups.
   */
  function observe(agent, messages) {
    if (agent === null || typeof agent !== 'object') return
    const state = stateOf(agent)
    let text = humanText(messages)
    // A delegated prompt arrives wrapped ("Agent lead sent a message: …") with
    // injected context appended to the same paragraph, so it cannot be trusted
    // as task text: classifying it matched tool words from the context and the
    // monotone union then widened the plan to every group. Subagent sessions
    // stay on the conservative provisional tier and refine through the gate
    // tool instead — predictable beats clever here.
    // A resumed session can start its turn without an inbox event, and then the
    // only human text this hook ever sees is empty. Fall back to the committed
    // log once per agent so the session is not stuck on the provisional tier.
    if (text.trim() === '') {
      if (state.historyTried === true) return
      state.historyTried = true
      text = historicalText(agent)
      if (text.trim() === '') return
    }
    // A new human request starts a new turn: identical-call accounting restarts.
    state.repeats = new Map()
    // Order matters and is deliberate:
    //   1. reasoning effort — synchronous, must land before the step's header;
    //   2. tool visibility — after it, so the plan is decided against a settled
    //      effort rather than racing it.
    // Doing this the other way round lets a fully exposed tool table go out for
    // one turn, which is exactly the waste this plugin exists to remove.
    // Classify first: the tool decision also decides the effort floor.
    const verdict = classify(text, config, keywords)
    if (state.lastEffortText !== text) {
      state.lastEffortText = text
      const rule = ruleEffort(text, config.reasoning.defaultEffort)
      const tier = state.forcedEffort !== undefined
        ? state.forcedEffort
        : effortWithToolFloor(rule.effort, verdict, config)
      writeEffort(agent, tier, state.forcedEffort === undefined ? 'rule' : 'forced')
      if (state.forcedEffort === undefined
        && autoReasoning
        // Short messages are decided by the rules alone: asking a model about
        // "你好呀" once produced `high`, which is worse than no second opinion.
        && text.length >= 30
        && (config.reasoning.judge === 'model' || (config.reasoning.judge === 'auto' && !rule.confident))) {
        void refineWithJudge(agent, text)
      }
    }
    // Mode (agent preset): after the reasoning level, before the tool plan.
    // One attempt per agent — a session's preset is locked after its first turn.
    if (state.presetTried !== true && autoReasoning && config.autoPreset !== false) {
      state.presetTried = true
      const choice = choosePreset(text, verdict, ruleEffort(text, config.reasoning.defaultEffort))
      if (choice !== undefined) void applyPreset(agent, state, choice, verdict)
    }
    if (state.mode !== 'auto') return
    state.reason = verdict.reason
    // Track the topic groups of the previous message before overwriting them.
    const previousTopics = state.topicGroups ?? new Set()
    state.topicGroups = new Set(verdict.matched)
    if (!state.classified) {
      state.classified = true
      setPlan(agent, verdict.tier, verdict.keep)
    } else {
      // Monotone growth alone ratchets the plan wide open in a real
      // multi-topic conversation: one video request keeps the video group
      // visible forever, so savings collapsed from 22.6k to 0.3k tokens in
      // six turns during testing.
      //
      // A genuine topic switch — the new plan shares no group with the current
      // one — may therefore narrow it. Continuations keep the monotone union,
      // so a chatty follow-up never shrinks anything.
      //
      // The comparison uses TOPIC groups, never the baseline tier: every tier
      // keeps the search baseline, so comparing full plans would call almost
      // every new request an overlap and never switch.
      const switched = verdict.keep.size > 0
        && previousTopics.size > 0
        && [...verdict.matched].every((group) => !previousTopics.has(group))
      if (switched) {
        setPlan(agent, verdict.tier, verdict.keep)
      } else {
        setPlan(agent, verdict.tier, verdict.keep, { monotone: true })
      }
    }
  }

  /* ---------------------------------------------------------------- *
   * the always-visible escape hatch
   * ---------------------------------------------------------------- */

  const gateDescription = [
    'To save context tokens this session hides the tool groups its current task does not need.',
    'Call this tool when the task needs a capability that is not in the tool list.',
    'Pass a tier to reveal that tier\'s groups, or `groups` to reveal specific group names.',
    'It only ever adds groups, never removes them, and the change applies on the next step.',
    'Call with no arguments to read the current budget and what is hidden.',
  ].join(' ')

  let gateRegistered = false
  try {
    if (typeof ctx.tools?.register === 'function') {
      ctx.effect(() => ctx.tools.register({
        name: GATE_TOOL,
        description: gateDescription,
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            tier: {
              type: 'string',
              enum: TIER_ORDER,
              description: 'Reveal every group this tier keeps, without hiding anything already visible.',
            },
            groups: {
              type: 'array',
              items: { type: 'string' },
              description: 'Reveal these group names, e.g. ["search", "office"].',
            },
            effort: {
              type: 'string',
              enum: EFFORT_ORDER,
              description: 'Pin the reasoning effort for this session, e.g. "max". Omit to keep the automatic choice.',
            },
          },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              tier: { type: 'string' },
              visible: { type: 'array', items: { type: 'string' } },
              hidden: { type: 'array', items: { type: 'string' } },
              revealed: { type: 'array', items: { type: 'string' } },
              savedTokens: { type: 'number' },
              note: { type: 'string' },
            },
            required: ['tier', 'visible', 'hidden', 'revealed', 'savedTokens', 'note'],
          },
          render(_args, value) {
            const lines = [`Tool budget: ${value?.tier ?? 'unknown'}.`]
            const visible = Array.isArray(value?.visible) ? value.visible : []
            if (visible.length > 0) lines.push(`Visible groups: ${visible.join(', ')}.`)
            const hidden = Array.isArray(value?.hidden) ? value.hidden : []
            if (hidden.length > 0) lines.push(`Hidden groups: ${hidden.join(', ')} (~${value?.savedTokens ?? 0} tokens saved per request).`)
            else lines.push('No tool group is hidden in this session.')
            const revealed = Array.isArray(value?.revealed) ? value.revealed : []
            if (revealed.length > 0) lines.push(`Newly available: ${revealed.join(', ')}.`)
            if (typeof value?.note === 'string' && value.note !== '') lines.push('', value.note)
            return [{ type: 'text', text: lines.join('\n') }]
          },
        },
        execute(args, exec) {
          const agent = exec?.agent
          const state = agent === undefined ? undefined : stateOf(agent)
          const requested = typeof args?.tier === 'string' ? args.tier : undefined
          const rawGroups = Array.isArray(args?.groups) ? args.groups.map(String).filter((g) => g !== '') : []
          // `__reasoning__` re-runs the effort decision without spending schema
          // tokens on a second parameter. It is the only way to force a refresh.
          const refreshReasoning = rawGroups.includes('__reasoning__')
          const requestedGroups = rawGroups.filter((group) => group !== '__reasoning__')
          const forced = typeof args?.effort === 'string' && EFFORT_ORDER.includes(args.effort) ? args.effort : undefined
          let revealed = []
          if (state !== undefined && state.visible !== undefined) {
            let revealedNow = []
            // An explicit tier is authoritative and may SHRINK the plan, unlike
            // the classifier's monotone growth. Without this a session that had
            // already widened could never be narrowed again.
            if (requested !== undefined && TIER_ORDER.includes(requested)) {
              const target = new Set(config.tiers[requested] ?? [])
              revealedNow = [...target].filter((group) => !state.visible.has(group))
              setPlan(agent, requested, target)
            }
            const grown = new Set(state.visible)
            for (const group of requestedGroups) if (config.groupKeys.includes(group)) grown.add(group)
            const added = [...grown].filter((group) => !state.visible.has(group))
            if (added.length > 0) setPlan(agent, labelFor(grown, config), grown, { monotone: true })
            revealed = [...new Set([...revealedNow, ...added])]
          }
          const keep = state?.visible ?? new Set(config.tiers[config.initialTier] ?? [])
          const summary = reportFor(agent, keep)
          if (agent !== undefined && (refreshReasoning || forced !== undefined)) {
            let written = false
            if (forced !== undefined) {
              // A forced level pins this session: the classifier stops overriding it.
              state.forcedEffort = forced
              written = writeEffort(agent, forced, 'forced')
            } else {
              const rule = ruleEffort(state?.lastEffortText ?? 'probe', config.reasoning.defaultEffort)
              written = writeEffort(agent, state?.forcedEffort ?? rule.effort, state?.forcedEffort === undefined ? 'rule' : 'forced')
            }
            return {
              tier: labelFor(keep, config),
              visible: [...keep],
              hidden: Object.keys(summary.groups),
              revealed,
              savedTokens: summary.tokens,
              note: `reasoning -> ${state?.effort ?? 'unchanged'}${state?.effortSource === undefined ? '' : ` (${state.effortSource})`}`
                + ` · written: ${written === true ? 'yes' : 'no'}`
                + `${state?.forcedEffort === undefined ? '' : ` · forced: ${state.forcedEffort}`}`
                + ` · judge calls: ${state?.judgeCalls ?? 0}`
                + `${state?.judgeLastError === undefined ? '' : ` · judge note: ${state.judgeLastError}`}.`,
            }
          }
          return {
            tier: labelFor(keep, config),
            visible: [...keep],
            hidden: Object.keys(summary.groups),
            revealed,
            savedTokens: summary.tokens,
            note: [
              state?.applied === true
                ? 'Revealed groups take effect on the next step; mention that before calling one of them.'
                : 'Every tool group is currently visible.',
              state?.reason === undefined ? '' : `why: ${state.reason}.`,
              config.reasoning.mode === 'off'
                ? 'reasoning effort: off.'
                : !autoReasoning
                  ? 'reasoning effort: manual — the auto-reasoning switch is off.'
                  : state?.effort === undefined
                    ? 'reasoning effort: not written.'
                    : `reasoning effort: ${state.effort} (${state.effortSource ?? 'rule'}).`,
              state?.preset === undefined
                ? ''
                : `mode: ${state.preset.id} — ${state.preset.applied ? 'switched' : `not switched (${state.preset.error})`}`
                  + `${state.preset.why === undefined ? '' : ` · chosen: ${state.preset.why}`}.`,
              config.log
                ? `events c/i/p/x=${diag.created}/${diag.inbox}/${diag.preStep}/${diag.preExecute}${diag.lastHuman === '' ? '' : ` firstHuman=${JSON.stringify(diag.lastHuman)}`}`
                : '',
              ptcOnly() ? 'This session runs tools through run_code, where per-tool hiding does not apply.' : '',
            ].filter((line) => line !== '').join(' '),
          }
        },
      }), 'dsh-tool-budget: gate tool')
      gateRegistered = true
    }
  } catch (error) {
    warn(`gate tool registration failed: ${String(error)}`)
  }

  // Without the escape hatch a hidden group has no way back, so a failed
  // registration must leave every session with its full tool set.
  if (!gateRegistered) {
    warn('escape hatch unavailable; tool restrictions stay off')
    return
  }

  /* ---------------------------------------------------------------- *
   * lifecycle
   * ---------------------------------------------------------------- */

  try {
    ctx.on('agent/created', (payload) => {
      diag.created += 1
      try { attach(payload?.agent) } catch (error) { warn(`attach failed: ${String(error)}`) }
      return undefined
    })

    // The inbox event fires before the step resolves its tool set, so a first
    // request is gated with its own tier rather than the provisional one.
    ctx.on('agent/inbox/inserted', (payload) => {
      diag.inbox += 1
      if (diag.lastHuman === '') {
        const seen = humanText([payload?.message])
        if (seen !== '') diag.lastHuman = seen.slice(0, 60)
      }
      try { observe(payload?.agent, [payload?.message]) } catch (error) { warn(`inbox classification failed: ${String(error)}`) }
    })

    // The step captures its tool set before this waterfall runs, so a decision
    // made here applies to the FOLLOWING step. It exists as a safety net for
    // batches that never produce an inbox event, not as the primary path.
    // A waterfall must always hand the chain back: returning undefined vetoes
    // the built-in decision and kills the turn.
    ctx.on('agent/pre-step', async (payload, next) => {
      diag.preStep += 1
      try {
        const tracked = payload?.agent === undefined ? undefined : states.get(payload.agent)
        if (tracked !== undefined) {
          tracked.steps += 1
          tracked.savedTokens += tracked.hiddenTokens ?? 0
          // A session whose route was not resolvable at attach time gets another
          // chance here: the route is definitely known by the first step.
          if (tracked.effort === undefined && payload?.agent !== undefined) {
            void warmEfforts(payload.agent).then(() => {
              try {
                if (tracked.effort !== undefined) return
                writeEffort(payload.agent, tracked.forcedEffort ?? config.reasoning.defaultEffort,
                  tracked.forcedEffort === undefined ? 'default' : 'forced')
              } catch { /* fail open */ }
            }).catch(() => {})
          }
        }
        observe(payload?.agent, payload?.messages)
      } catch (error) {
        warn(`pre-step classification failed: ${String(error)}`)
      }
      return typeof next === 'function' ? next() : undefined
    })

    // Dispatch-side backstop. The visibility layer already keeps these names
    // out of the prompt, so this only fires when the model calls one from
    // memory — the case where a bare UNKNOWN_TOOL would be a dead end.
    ctx.on('tools/pre-execute', async (exec, next) => {
      diag.preExecute += 1
      try {
        const agent = exec?.agent
        const name = exec?.name
        const state = agent === undefined || agent === null ? undefined : states.get(agent)
        if (state !== undefined && typeof name === 'string') {
          if (state.hiddenNames?.has(name)) {
            state.stats.hiddenDenied += 1
            return {
              kind: 'deny',
              reason: `${name} is hidden in this session to save context tokens. Call ${GATE_TOOL} to reveal it — for example {"tier":"standard"} — then retry.`,
              info: { name: 'ToolHiddenToSaveContext', code: 'TOOL_HIDDEN' },
            }
          }
          // Only the strict setting suppresses identical repeats: polling tools
          // and their kin legitimately run the same call until something changes.
          if (config.strictness === 'strict' && !config.repeatExempt.includes(name)) {
            let signature
            try { signature = `${name}\u0000${JSON.stringify(exec?.arguments ?? null)}` } catch { signature = undefined }
            if (signature !== undefined) {
              const seen = state.repeats.get(signature) ?? 0
              state.repeats.set(signature, seen + 1)
              if (seen >= config.repeatLimit) {
                state.stats.repeatDenied += 1
                return {
                  kind: 'deny',
                  reason: `${name} already ran this turn with exactly these arguments. Change the arguments, or reuse the earlier result.`,
                  info: { name: 'RepeatedIdenticalCall', code: 'REPEATED_CALL' },
                }
              }
            }
          }
        }
      } catch (error) {
        warn(`dispatch guard failed: ${String(error)}`)
      }
      return typeof next === 'function' ? next() : undefined
    })

    ctx.on('agent/disposed', (payload) => {
      const agent = payload?.agent
      if (agent === undefined || agent === null) return
      release(agent)
      live.delete(agent)
    })

    // Tools can register after this plugin loads (MCP bridges, per-agent
    // providers). Recompute so a deny list built from an empty registry heals.
    // Registration bursts are coalesced into one recompute per microtask.
    let queued = false
    const recompute = () => {
      if (queued || applying) return
      queued = true
      queueMicrotask(() => {
        queued = false
        if (applying) return
        // The registry changed, so the memoised catalog is stale from here on.
        catalogVersion += 1
        for (const agent of live) {
          try { reindex(agent) } catch (error) { warn(`recompute failed: ${String(error)}`) }
        }
      })
    }
    ctx.on('tools/change', () => { recompute() })
  } catch (error) {
    warn(`event registration failed: ${String(error)}`)
  }

  ctx.effect(() => () => {
    for (const agent of live) {
      try { release(agent) } catch { /* best effort */ }
    }
    live.clear()
  }, 'dsh-tool-budget: restrictions')

  // Adopt agents that already exist when this plugin loads into a live profile.
  try {
    const agents = ctx.get?.('agents')
    const listed = typeof agents?.list === 'function' ? agents.list() : []
    if (Array.isArray(listed)) for (const agent of listed) attach(agent)
  } catch (error) {
    warn(`adopting live agents failed: ${String(error)}`)
  }

  /* ---------------------------------------------------------------- *
   * sidebar switch: automatic reasoning level
   * ---------------------------------------------------------------- */

  /** Flip the switch, remember it, and return what the client should display. */
  function setAutoReasoning(next) {
    autoReasoning = next === true
    const persisted = writeAutoPreference(autoReasoning)
    return { auto: autoReasoning, persisted }
  }

  try {
    ctx.inject(['webServer'], (scoped) => {
      scoped.effect(() => scoped.webServer.register({
        kind: 'exact',
        path: '/tool-budget/auto',
        async handler(req, res) {
          const send = (status, body) => {
            res.statusCode = status
            res.setHeader('content-type', 'application/json; charset=utf-8')
            res.setHeader('cache-control', 'no-store')
            res.end(JSON.stringify(body))
          }
          try {
            if (req.method === 'GET' || req.method === 'HEAD') {
              send(200, { auto: autoReasoning, mode: config.reasoning.mode })
              return
            }
            if (req.method !== 'POST') {
              res.setHeader('allow', 'GET, POST')
              send(405, { error: 'method not allowed' })
              return
            }
            let raw = ''
            for await (const chunk of req) {
              raw += chunk
              if (raw.length > 4096) { send(413, { error: 'body too large' }); return }
            }
            let body
            try {
              body = raw.trim() === '' ? {} : JSON.parse(raw)
            } catch {
              send(400, { error: 'invalid json' })
              return
            }
            if (typeof body?.auto === 'boolean') {
              const result = setAutoReasoning(body.auto)
              send(result.persisted ? 200 : 500, result)
              return
            }
            if (body !== null && typeof body === 'object'
              && typeof body.sessionId === 'string' && typeof body.text === 'string') {
              const result = await presetFromHint(body.sessionId, body.text)
              send(200, result)
              return
            }
            send(400, { error: 'expected {auto: boolean} or {sessionId, text}' })
          } catch (error) {
            try { send(500, { error: String(error) }) } catch { /* response already closed */ }
          }
        },
      }), 'dsh-tool-budget: auto-reasoning switch route')
    })
  } catch (error) {
    warn(`auto-reasoning route registration failed: ${String(error)}`)
  }

  /* ---------------------------------------------------------------- *
   * /toolbudget
   * ---------------------------------------------------------------- */

  try {
    ctx.inject(['commands'], (scoped) => {
      scoped.effect(() => scoped.commands.register({
        name: 'toolbudget',
        description: 'Show, pin, or audit this session\'s tool budget (stats, minimal, standard, full, auto, off).',
        input: { hint: 'stats | minimal | standard | full | auto | off' },
        handler(invocation) {
          const agent = invocation?.agent
          const raw = typeof invocation?.rawInput === 'string' ? invocation.rawInput.trim().toLowerCase() : ''
          const state = agent === undefined ? undefined : stateOf(agent)
          if (state === undefined) return { kind: 'error', text: 'No session to report on.' }
          if (raw === 'off') {
            state.mode = 'off'
            state.tier = 'full'
            state.visible = new Set(config.tiers.full ?? config.groupKeys)
            release(agent)
            state.key = undefined
            state.applied = false
            return { kind: 'success', text: 'Tool budget off: every tool group is visible in this session.' }
          }
          if (raw === 'auto') {
            state.mode = 'auto'
            // Discard the derived plan too: `off` and a pinned `full` both leave
            // an all-groups set behind, and the monotone union would never shrink
            // it again — the command would claim to resume while saving nothing.
            state.classified = false
            state.visible = undefined
            state.tier = undefined
            release(agent)
            state.key = undefined
            state.applied = false
            attach(agent)
            const now = state.visible ?? new Set()
            return { kind: 'success', text: `Automatic budget selection resumed (currently ${labelFor(now, config)}).` }
          }
          if (TIER_ORDER.includes(raw)) {
            state.mode = 'pinned'
            setPlan(agent, raw, new Set(config.tiers[raw] ?? []), { mode: 'pinned' })
            return { kind: 'success', text: `Tool budget pinned to ${raw}.` }
          }
          if (raw === 'stats') {
            const live = state.visible ?? new Set(config.tiers[config.initialTier] ?? [])
            const current = reportFor(agent, live)
            return {
              kind: 'success',
              text: [
                '工具预算统计 / Tool budget stats',
                `档位 budget: ${labelFor(live, config)} (${state.mode}) · 严格度 strictness: ${config.strictness}`,
                `已服务模型步 steps: ${state.steps}`,
                `当前每步隐藏 hidden per step: ~${current.tokens} tokens`,
                `估算累计节省 estimated total saved: ~${state.savedTokens} tokens`,
                `拦截被隐藏工具 hidden-tool denies: ${state.stats.hiddenDenied}`,
                `拦截重复调用 repeat denies: ${state.stats.repeatDenied}`,
                `推理等级 reasoning effort: ${state.effort ?? '(未写入 / not written)'}`
                  + `${state.effortSource === undefined ? '' : ` (${state.effortSource})`}`
                  + ` · 写入次数 writes: ${state.effortWrites}`
                  + ` · 小模型判定 judge calls: ${state.judgeCalls}`,
                `自动选档 auto-select: ${autoReasoning ? 'on（插件每条消息自动写推理等级）' : 'off（手动档位，插件不写入）'}`,
                `会话模式 mode (agent preset): ${state.preset === undefined
                  ? '未决定 / undecided'
                  : state.preset.applied
                    ? `${state.preset.id}（已切换 / switched）`
                    : `${state.preset.id}（未切换 / not switched: ${state.preset.error}）`}`
                  + `${state.preset?.why === undefined ? '' : ` · ${state.preset.why}`}`,
                `小模型判定开销 judge cost: ~${Math.round(state.judgeChars / 3.5)} tokens（累计，含输入与输出）`,
                '',
                '估算按 schema 字符数 / 3.5 折算，用于比较多少，不等于真实账单。',
                'Usage: /toolbudget [stats] | minimal | standard | full | auto | off',
              ].join('\n'),
            }
          }
          const keep = state.visible ?? new Set(config.tiers[config.initialTier] ?? [])
          const summary = reportFor(agent, keep)
          const hidden = Object.entries(summary.groups).map(([key, group]) => `${key} (${group.tools.length})`)
          const lines = [
            `Budget: ${labelFor(keep, config)} (${state.mode})`,
            `Visible groups: ${[...keep].join(', ') || 'none'}`,
            hidden.length === 0
              ? 'No tool group is hidden.'
              : `Hidden: ${hidden.join(', ')} — about ${summary.tokens} tokens saved per request.`,
          ]
          if (ptcOnly()) lines.push('This session runs tools through run_code, where per-tool hiding does not apply.')
          lines.push(
            '',
            'Usage: /toolbudget [stats] | minimal | standard | full | auto | off',
          )
          return { kind: 'success', text: lines.join('\n') }
        },
      }), 'dsh-tool-budget: /toolbudget')
    })
  } catch (error) {
    warn(`command registration failed: ${String(error)}`)
  }

  if (config.log) {
    warn(`loaded; mode=${config.mode} initialTier=${config.initialTier} gate=${gateRegistered}`)
  }
}

/**
 * Test surface. The host reads only `apply`, `inject` and `Config`; these are
 * exported so the offline benchmark drives the real classifier instead of a
 * reimplementation that could drift away from shipped behaviour.
 */
export const __testing = {
  classify,
  normalizeConfig,
  buildMatchers,
  buildKeywords,
  groupOf,
  estimateTokens,
  looksToolFree,
  ruleEffort,
  choosePreset,
  pickEffort,
  effortWithToolFloor,
  TIER_ORDER,
  EFFORT_ORDER,
  readAutoPreference,
  writeAutoPreference,
  autoSettingsFile,
}
