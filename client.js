/* global window, fetch */
/**
 * Client half of dsh-tool-budget.
 *
 * Composer toolbar layout:
 *   row 1:  [自动推理 switch]                      (order 25, beside AI 控制电脑)
 *   row 2:  [聊天模式 switch] [判定 … chip ▸]      (order 26, wrapped below)
 *
 * The host owns both switch values (persisted in a user-level file) and the
 * last judge decision, served on `/tool-budget/auto`: GET reads, POST
 * { auto: boolean } / { allowChat: boolean } writes, POST { sessionId, text }
 * is the typing hint for the judge. Plain lazy factory, no build step.
 */
window.__ModuleLoader__.load({
  id: 'dsh-tool-budget',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const ENDPOINT = '/tool-budget/auto'

    const CSS = [
      // Same metrics as the "AI 控制电脑" pill beside it (13px/500 on a 20px line box, 28px tall, 8px radius).
      '.tb-auto{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;height:28px;padding:0 8px;margin:0;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;font-weight:500;line-height:20px;cursor:pointer;white-space:nowrap;flex:none}',
      '.tb-auto:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.tb-auto:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}',
      '.tb-auto[disabled]{opacity:.55;cursor:default}',
      '.tb-auto-label{font-weight:500}',
      '.tb-auto-pill{position:relative;flex:none;width:22px;height:12px;border-radius:999px;background:var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));transition:background .15s ease}',
      '.tb-auto[aria-checked="true"] .tb-auto-pill{background:var(--dsw-alias-state-success-primary,#16a34a)}',
      '.tb-auto-knob{position:absolute;left:2px;top:2px;width:8px;height:8px;border-radius:50%;background:#fff;transition:transform .12s ease}',
      '.tb-auto[aria-checked="true"] .tb-auto-knob{transform:translateX(10px)}',
      // Composer: FIXED height 140px. Left = a 2-column × 3-row grid shelf of
      // equal tile buttons (~105px × 28px). Six controls fit without scrolling;
      // extra controls wrap into new rows and the shelf scrolls vertically with
      // a slim rounded scrollbar. Right = remaining width: 84px text scrollport
      // on top + trailing row below. The divider is _tools' own border-right,
      // so it always sits on the real column boundary.
      '.tb-row2{display:contents}',
      '.tb-row2 .tb-auto-pill{width:18px;height:10px}',
      '.tb-row2 .tb-auto-knob{width:6px;height:6px}',
      '.tb-row2 .tb-auto[aria-checked="true"] .tb-auto-knob{transform:translateX(8px)}',
      'div[class$="_card"]:has(.tb-row2){display:grid;grid-template-columns:224px minmax(0,1fr);grid-template-rows:84px 32px;column-gap:20px;row-gap:6px;height:140px;box-sizing:border-box;padding:8px 12px 10px;align-items:stretch}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_row"]{display:contents}',
      // Flatten only plain div wrappers so every control becomes a direct grid item
      // of _tools. NEVER flatten `span[..._root]`: that is the Menu primitive's own
      // anchor span carrying the CSS `anchor-name`; flattening it breaks anchor
      // positioning and the permission menu jumps to the window's top-right corner.
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"] [data-plugin],div[class$="_card"]:has(.tb-row2) div[class$="_tools"] [data-slot-item],div[class$="_card"]:has(.tb-row2) div[class$="_tools"] [data-slot="conversation.input.left"],div[class$="_card"]:has(.tb-row2) div[class$="_tools"] > div[class$="_modes"],div[class$="_card"]:has(.tb-row2) div[class$="_tools"] .dwmc-host{display:contents}',
      // Left shelf: 2 columns, auto rows, scroll only when it overflows.
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"]{grid-column:1;grid-row:1 / span 2;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:28px;gap:6px;align-content:start;justify-items:stretch;min-width:0;min-height:0;align-self:stretch;overflow-y:auto;overflow-x:hidden;padding-right:8px;border-right:1px solid var(--dsw-alias-border-l1,var(--dsw-alias-border-l2,#ddd));scrollbar-width:thin;scrollbar-color:var(--dsw-alias-scrollbar-bg-l2,rgba(128,128,128,.35)) transparent}',
      // Slim, rounded, translucent scrollbar (6px) with a little breathing room.
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"]::-webkit-scrollbar{width:6px;height:6px}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"]::-webkit-scrollbar-track{background:transparent;margin:2px 0}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"]::-webkit-scrollbar-thumb{background:var(--dsw-alias-scrollbar-bg-l2,rgba(128,128,128,.35));border-radius:999px;border:1px solid transparent;background-clip:padding-box}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"]::-webkit-scrollbar-thumb:hover{background:var(--dsw-alias-scrollbar-hover-l2,rgba(128,128,128,.55));background-clip:padding-box}',
      // One look for every button: same box, radius, border, font, hover.
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"] button{box-sizing:border-box;width:100%;min-width:0;height:28px;min-height:28px;margin:0;padding:0 6px;display:inline-flex;align-items:center;justify-content:center;gap:5px;border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1,rgba(128,128,128,.3)));border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;font-weight:500;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;flex:none;box-shadow:none}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"] button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16))}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"] button:disabled{opacity:.5;cursor:default}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"] .tb-dec{display:flex;min-width:0}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_tools"] .tb-dec .tb-auto-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      // Right column: fixed 84px text scrollport on top, trailing row below.
      'div[class$="_card"]:has(.tb-row2) > div[class$="_scroll"]{grid-column:2;grid-row:1;align-self:stretch;min-height:0;max-height:none;overflow-y:auto;margin-right:0;padding-right:2px}',
      'div[class$="_card"]:has(.tb-row2) div[class$="_trailing"]{grid-column:2;grid-row:2;margin-left:0;justify-content:flex-end;align-self:center;min-width:0}',
      '.tb-dec{position:relative;display:inline-flex;align-items:center;flex:none}',
      '.tb-dec-panel{position:fixed;z-index:2147483000;max-height:62vh;overflow:auto;box-sizing:border-box;padding:10px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-1,#1e1e1e);border:1px solid var(--dsw-alias-border-l1,#444);box-shadow:0 8px 24px rgba(0,0,0,.35);color:var(--dsw-alias-label-primary,#eee);font-size:12px;line-height:1.55;text-align:left;white-space:normal;cursor:default}',
      '.tb-dec-row{display:flex;gap:8px;margin:2px 0}',
      '.tb-dec-k{flex:none;width:58px;color:var(--dsw-alias-label-secondary,#999)}',
      '.tb-dec-v{flex:1 1 auto;word-break:break-word}',
      '.tb-dec-think{margin:6px 0;padding:6px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.06));white-space:pre-wrap;word-break:break-word;max-height:180px;overflow:auto;font-size:11.5px}',
      '.tb-dec-hd{font-weight:600;margin-bottom:2px}',
      '.tb-dec-hint{color:var(--dsw-alias-label-secondary,#999);font-size:11px;margin-bottom:4px}',
      '.tb-dec-ol{margin:4px 0 0 16px;padding:0}',
      '.tb-dec-err{color:#f87171}',
    ].join('\n')

    function fetchJson(query) {
      return fetch(ENDPOINT + (query || ''), { credentials: 'same-origin', headers: { accept: 'application/json' } })
        .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)) })
    }

    function writePref(patch) {
      return fetch(ENDPOINT, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      }).then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)) })
    }

    /** Row 1: the 自动推理 switch. */
    function AutoReasoningSwitch(props) {
      const [state, setState] = React.useState({ phase: 'loading', auto: false, persisted: true, error: '' })
      const alive = React.useRef(true)
      const hintRef = React.useRef('')
      props = props || {}
      const draft = typeof props.useInput === 'function'
        ? props.useInput(function (s) { return (s && s.draft) || '' })
        : ''
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''

      // Typing hint: the small-model judge decides mode / effort / tool groups.
      React.useEffect(function () {
        const text = typeof draft === 'string' ? draft.trim() : ''
        if (text === '' || sessionId === '') return undefined
        const key = sessionId + '\u0000' + text
        if (hintRef.current === key) return undefined
        const timer = setTimeout(function () {
          hintRef.current = key
          fetch(ENDPOINT, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { accept: 'application/json', 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: sessionId, text: text }),
          }).catch(function () {})
        }, 350)
        return function () { clearTimeout(timer) }
      }, [draft, sessionId])

      React.useEffect(function () {
        alive.current = true
        let timer
        function attempt() {
          fetchJson('').then(function (json) {
            if (!alive.current) return
            setState({ phase: 'ready', auto: json.auto === true, persisted: json.persisted !== false, error: '' })
          }).catch(function (error) {
            if (!alive.current) return
            setState({ phase: 'error', auto: false, persisted: true, error: String((error && error.message) || error) })
            timer = setTimeout(attempt, 3000)
          })
        }
        attempt()
        return function () { alive.current = false; clearTimeout(timer) }
      }, [])

      function toggleAuto() {
        if (state.phase !== 'ready') return
        const next = !state.auto
        setState(function (s) { return Object.assign({}, s, { phase: 'saving' }) })
        writePref({ auto: next }).then(function (json) {
          if (!alive.current) return
          setState(function (s) {
            return Object.assign({}, s, { phase: 'ready', auto: json.auto === true, persisted: json.persisted !== false, error: json.persisted === false ? 'saved in memory only' : '' })
          })
        }).catch(function (error) {
          if (!alive.current) return
          setState(function (s) { return Object.assign({}, s, { phase: 'ready', error: String((error && error.message) || error) }) })
        })
      }

      const ready = state.phase === 'ready'
      const autoOn = ready && state.auto
      const busy = state.phase === 'loading' || state.phase === 'saving'
      const autoStatus = state.phase === 'loading'
        ? '读取中…'
        : state.phase === 'error'
          ? '无法读取（' + state.error + '）'
          : state.phase === 'saving'
            ? '保存中…'
            : autoOn ? '开：小模型判定推理等级、工具组、会话模式' : '关：手动控制，插件不自动决定'
      const autoTitle = '自动推理等级 / Auto — ' + autoStatus + (state.error && ready ? '（' + state.error + '）' : '') + ' — 点击切换'
      const autoAria = '自动选择推理等级（当前' + (state.phase === 'ready' ? (autoOn ? '开启' : '关闭') : state.phase === 'loading' ? '读取中' : '未知') + '）'

      return h(
        React.Fragment,
        null,
        h('style', { key: 'tb-auto-css' }, CSS),
        h('button', {
          key: 'tb-auto-button',
          type: 'button',
          className: 'tb-auto',
          role: 'switch',
          'aria-checked': autoOn,
          'aria-label': autoAria,
          'aria-busy': busy ? 'true' : undefined,
          'data-tool-budget-auto': state.phase,
          title: autoTitle,
          disabled: !ready,
          onClick: toggleAuto,
        },
          h('span', { className: 'tb-auto-label' }, '自动推理'),
          h('span', { className: 'tb-auto-pill', 'aria-hidden': true }, h('span', { className: 'tb-auto-knob' })),
        ),
      )
    }

    /**
     * Row 2: 聊天模式 switch + the judge-decision chip (with its panel).
     * flex-basis 100% makes the pair wrap under the first row of controls.
     */
    function ChatAndDecision(props) {
      props = props || {}
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      const [state, setState] = React.useState({ phase: 'loading', allowChat: false, decision: null, priority: [], open: false, panelPos: null, persisted: true, error: '' })
      const alive = React.useRef(true)
      const chipRef = React.useRef(null)
      const panelRef = React.useRef(null)

      React.useEffect(function () {
        alive.current = true
        let timer
        function load() {
          fetchJson(sessionId === '' ? '' : ('?sessionId=' + encodeURIComponent(sessionId))).then(function (json) {
            if (!alive.current) return
            setState(function (s) {
              return Object.assign({}, s, {
                phase: s.phase === 'saving' ? s.phase : 'ready',
                allowChat: json.allowChat === true,
                decision: json.decision || null,
                priority: Array.isArray(json.priority) ? json.priority : [],
                error: '',
              })
            })
          }).catch(function (error) {
            if (!alive.current) return
            setState(function (s) { return Object.assign({}, s, { phase: 'error', error: String((error && error.message) || error) }) })
          })
        }
        load()
        timer = setInterval(load, 2000)
        return function () { alive.current = false; clearInterval(timer) }
      }, [sessionId])

      function toggleChat() {
        if (state.phase !== 'ready') return
        const next = !state.allowChat
        setState(function (s) { return Object.assign({}, s, { phase: 'saving' }) })
        writePref({ allowChat: next }).then(function (json) {
          if (!alive.current) return
          setState(function (s) { return Object.assign({}, s, { phase: 'ready', allowChat: json.allowChat === true, persisted: json.persisted !== false }) })
        }).catch(function (error) {
          if (!alive.current) return
          setState(function (s) { return Object.assign({}, s, { phase: 'ready', error: String((error && error.message) || error) }) })
        })
      }

      function toggleOpen() {
        setState(function (s) {
          if (s.open) return Object.assign({}, s, { open: false })
          const el = chipRef.current
          let panelPos = null
          if (el && typeof window !== 'undefined') {
            const r = el.getBoundingClientRect()
            const width = Math.min(380, window.innerWidth - 16)
            const left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - width - 8))
            // Float ABOVE the chip, clamped to the viewport.
            const bottom = Math.max(8, window.innerHeight - r.top + 8)
            panelPos = { position: 'fixed', left: left + 'px', bottom: bottom + 'px', width: width + 'px', zIndex: 2147483000 }
          }
          return Object.assign({}, s, { open: true, panelPos: panelPos })
        })
      }

      // The panel is portaled to <body>, so it is not clipped by the left shelf's
      // overflow:auto. Close it on outside click / Esc / resize.
      React.useEffect(function () {
        if (!state.open) return undefined
        function close() { setState(function (s) { return s.open ? Object.assign({}, s, { open: false }) : s }) }
        function onDown(ev) {
          const t = ev.target
          if (panelRef.current && panelRef.current.contains(t)) return
          if (chipRef.current && chipRef.current.contains(t)) return
          close()
        }
        function onKey(ev) { if (ev.key === 'Escape') close() }
        document.addEventListener('mousedown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        window.addEventListener('resize', close)
        return function () {
          document.removeEventListener('mousedown', onDown, true)
          document.removeEventListener('keydown', onKey, true)
          window.removeEventListener('resize', close)
        }
      }, [state.open])

      const ready = state.phase === 'ready'
      const chatOn = ready && state.allowChat
      const busy = state.phase === 'loading' || state.phase === 'saving'
      const chatTitle = '允许聊天模式 / Allow chat mode — ' + (ready
        ? (chatOn ? '开：模式判定可以选聊天模式' : '关：屏蔽聊天模式，最轻是标准模式')
        : state.phase === 'loading' ? '读取中…' : state.phase === 'saving' ? '保存中…' : '无法读取') + ' — 点击切换'
      const chatAria = '允许聊天模式（当前' + (state.phase === 'ready' ? (chatOn ? '开启' : '关闭') : state.phase === 'loading' ? '读取中' : '未知') + '）'

      const d = state.decision
      let chipSummary = '判定 —'
      let chipTitle = '小模型判定：还没有记录（输入内容后会显示）'
      let panel = null
      if (d) {
        const MODE_NAMES = { standard: '标准', ptc: 'PTC', cordis: '创造', minimal: '极简', 'ops-ptc': 'OPS(PTC)', chat: '聊天' }
        const modeText = d.mode ? (MODE_NAMES[d.mode] || d.mode) : '—'
        const effText = d.effort || '—'
        const grpText = Array.isArray(d.groups) ? (d.groups.length > 0 ? d.groups.join(' + ') : '无') : '—'
        const time = new Date(d.at).toLocaleTimeString('zh-CN', { hour12: false })
        const thinkChars = typeof d.reasoningChars === 'number' ? d.reasoningChars : (d.reasoning ? d.reasoning.length : 0)
        chipSummary = '判定 ' + modeText + ' · ' + effText + (d.error ? ' · 失败' : '')
        chipTitle = '小模型判定详情（模式 / 推理等级 / 工具组 / 思考 / 优先级）'
        panel = state.open
          ? h('div', { className: 'tb-dec-panel', role: 'dialog', 'aria-label': '小模型判定详情', ref: panelRef, style: state.panelPos || undefined },
            h('div', { className: 'tb-dec-hd' }, '小模型判定（最近一条草稿）'),
            h('div', { className: 'tb-dec-hint' }, time + ' · 「' + String(d.text || '').slice(0, 40) + '」'),
            h('div', { className: 'tb-dec-row' }, h('span', { className: 'tb-dec-k' }, '模式'), h('span', { className: 'tb-dec-v' }, d.mode || '—（没判出 / 保持当前）')),
            h('div', { className: 'tb-dec-row' }, h('span', { className: 'tb-dec-k' }, '推理等级'), h('span', { className: 'tb-dec-v' }, effText)),
            h('div', { className: 'tb-dec-row' }, h('span', { className: 'tb-dec-k' }, '工具组'), h('span', { className: 'tb-dec-v' }, grpText)),
            d.error ? h('div', { className: 'tb-dec-row tb-dec-err' }, h('span', { className: 'tb-dec-k' }, '错误'), h('span', { className: 'tb-dec-v' }, d.error)) : null,
            h('div', { className: 'tb-dec-row' }, h('span', { className: 'tb-dec-k' }, '思考'), h('span', { className: 'tb-dec-v' }, thinkChars > 0 ? ('模型输出了 ' + thinkChars + ' 字的推理内容 ↓') : '这次没有 reasoning-delta 输出')),
            d.reasoning && d.reasoning.length > 0 ? h('div', { className: 'tb-dec-think' }, d.reasoning) : null,
            h('div', { className: 'tb-dec-hd', style: { marginTop: '8px' } }, '判定优先级（prompt 里的指引顺序）'),
            h('ol', { className: 'tb-dec-ol' }, state.priority.map(function (p, i) { return h('li', { key: 'p' + i }, p) })),
          )
          : null
        if (panel && ReactDOM && typeof ReactDOM.createPortal === 'function' && typeof document !== 'undefined') {
          panel = ReactDOM.createPortal(panel, document.body)
        }
      }

      return h(
        React.Fragment,
        null,
        h('span', { key: 'tb-row2', className: 'tb-row2' },
          h('button', {
            key: 'tb-chat-button',
            type: 'button',
            className: 'tb-auto',
            role: 'switch',
            'aria-checked': chatOn,
            'aria-label': chatAria,
            'aria-busy': busy ? 'true' : undefined,
            'data-tool-budget-chat': state.phase,
            title: chatTitle,
            disabled: !ready,
            onClick: toggleChat,
          },
            h('span', { className: 'tb-auto-label' }, '聊天模式'),
            h('span', { className: 'tb-auto-pill', 'aria-hidden': true }, h('span', { className: 'tb-auto-knob' })),
          ),
          h('span', { key: 'tb-dec', className: 'tb-dec' },
            h('button', {
              type: 'button',
              className: 'tb-auto',
              ref: chipRef,
              'aria-expanded': state.open ? 'true' : 'false',
              'aria-label': '查看小模型判定详情',
              title: chipTitle,
              onClick: toggleOpen,
            },
              h('span', { className: 'tb-auto-label' }, chipSummary),
              h('span', { style: { opacity: .7 } }, state.open ? '▾' : '▸'),
            ),
            panel,
          ),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.input.left', function () {
          return ctx.slots.register({
            name: 'conversation.input.left',
            id: 'tool-budget-auto',
            // Right after the "AI 控制电脑" control (windows-mcp-computer-use, order 24).
            order: 25,
            label: '自动推理 / Auto reasoning',
          }, AutoReasoningSwitch)
        })
        ctx.slots.inject('conversation.input.left', function () {
          return ctx.slots.register({
            name: 'conversation.input.left',
            id: 'tool-budget-decision',
            order: 26,
            label: '聊天模式与判定 / Chat & judge decision',
          }, ChatAndDecision)
        })
      },
    }
  },
})
