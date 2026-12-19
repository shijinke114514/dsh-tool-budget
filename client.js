/* global window, fetch */
/**
 * Client half of dsh-tool-budget: one switch in the composer toolbar row, after
 * the "AI 控制电脑" control, that decides whether the host plugin may pick the
 * reasoning level for each message.
 *
 * The host owns the value (persisted in a user-level file) and serves it on
 * `/tool-budget/auto`: GET reads, POST { auto: boolean } writes. This module is
 * a plain lazy factory, the same shape as the DSH decoration template, so the
 * plugin needs no build step.
 */
window.__ModuleLoader__.load({
  id: 'dsh-tool-budget',
  factory(require) {
    const React = require('react')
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
    ].join('\n')

    function readAuto() {
      return fetch(ENDPOINT, { credentials: 'same-origin', headers: { accept: 'application/json' } })
        .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)) })
    }

    function writeAuto(auto) {
      return fetch(ENDPOINT, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ auto: auto }),
      }).then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('HTTP ' + res.status)) })
    }

    function AutoReasoningSwitch(props) {
      const [state, setState] = React.useState({ phase: 'loading', auto: false, persisted: true, error: '' })
      const alive = React.useRef(true)
      const hintRef = React.useRef('')
      props = props || {}
      const draft = typeof props.useInput === 'function'
        ? props.useInput(function (s) { return (s && s.draft) || '' })
        : ''
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''

      // Tell the host what is being typed, before the first send. The host
      // picks the session's mode (agent preset) from it while the session is
      // still blank — the only moment DSH allows the preset to change.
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
        // The host may still be loading when this mounts (for example right
        // after the plugin reloads). A failed read is retried instead of
        // leaving the switch stuck on "unknown" until the page reloads.
        function attempt() {
          readAuto().then(function (json) {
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

      function toggle() {
        if (state.phase !== 'ready') return
        const next = !state.auto
        setState(function (s) { return Object.assign({}, s, { phase: 'saving' }) })
        writeAuto(next).then(function (json) {
          if (!alive.current) return
          setState({
            phase: 'ready',
            auto: json.auto === true,
            persisted: json.persisted !== false,
            error: json.persisted === false ? 'saved in memory only' : '',
          })
        }).catch(function (error) {
          if (!alive.current) return
          setState(function (s) {
            return Object.assign({}, s, { phase: 'ready', error: String((error && error.message) || error) })
          })
        })
      }

      const ready = state.phase === 'ready'
      const on = ready && state.auto
      const status = state.phase === 'loading'
        ? '读取中…'
        : state.phase === 'error'
          ? '无法读取（' + state.error + '）'
          : state.phase === 'saving'
            ? '保存中…'
            : on ? '开：每条消息由插件选推理等级；新会话按首条消息选模式' : '关：手动控制，插件不写推理等级、也不切模式'
      const title = '自动推理等级 / Auto reasoning — ' + status + (state.error && ready ? '（' + state.error + '）' : '') + ' — 点击切换'
      const ariaLabel = '自动选择推理等级（当前' + (state.phase === 'ready' ? (on ? '开启' : '关闭') : state.phase === 'loading' ? '读取中' : '未知') + '）'

      return h(
        React.Fragment,
        null,
        h('style', { key: 'tb-auto-css' }, CSS),
        h('button', {
          key: 'tb-auto-button',
          type: 'button',
          className: 'tb-auto',
          role: 'switch',
          'aria-checked': on,
          'aria-label': ariaLabel,
          'aria-busy': state.phase === 'loading' || state.phase === 'saving' ? 'true' : undefined,
          'data-tool-budget-auto': state.phase,
          title: title,
          disabled: !ready,
          onClick: toggle,
        },
          h('span', { className: 'tb-auto-label' }, '自动推理'),
          h('span', { className: 'tb-auto-pill', 'aria-hidden': true }, h('span', { className: 'tb-auto-knob' })),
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
      },
    }
  },
})
