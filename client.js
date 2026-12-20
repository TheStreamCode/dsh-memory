window.__ModuleLoader__.load({
  id: '@thestreamcode/dsh-memory',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const h = React.createElement

    const API_BASE = 'api/dsh-memory'
    const KINDS = ['preference', 'fact', 'decision', 'lesson']
    const DEFAULT_LIMITS = { maxEntriesPerScope: 30, maxTextChars: 400 }

    function apiUrl(endpoint) {
      try {
        return new URL(`${API_BASE}/${endpoint}`, document.baseURI).toString()
      } catch {
        return `/${API_BASE}/${endpoint}`
      }
    }

    async function apiRequest(endpoint, options = {}) {
      const headers = { Accept: 'application/json', ...(options.headers ?? {}) }
      if (options.body !== undefined) headers['Content-Type'] = 'application/json'
      let response
      try {
        response = await fetch(apiUrl(endpoint), { ...options, headers })
      } catch {
        throw new Error('Could not reach the Memory service. Check that the plugin is enabled and try again.')
      }
      let payload = null
      try {
        payload = await response.json()
      } catch {
        // Keep the status-based message below when the body is not JSON.
      }
      if (!response.ok || !payload || payload.ok !== true) {
        throw new Error(payload?.message || `The request failed (HTTP ${response.status}).`)
      }
      return payload
    }

    function cleanText(value) {
      return String(value ?? '').replace(/\s+/g, ' ').trim()
    }

    function truncate(value, max = 56) {
      const text = cleanText(value)
      return text.length > max ? `${text.slice(0, max - 1)}\u2026` : text
    }

    function kindLabel(kind) {
      return typeof kind === 'string' && kind.length > 0 ? kind.charAt(0).toUpperCase() + kind.slice(1) : 'Fact'
    }

    function workspaceName(path) {
      if (typeof path !== 'string' || !path) return 'Workspace'
      const parts = path.split(/[\\/]+/).filter(Boolean)
      return parts.length > 0 ? parts[parts.length - 1] : path
    }

    function groupEntries(entries) {
      const groups = new Map()
      for (const entry of entries) {
        const key = entry.scope === 'global' ? 'global' : `ws:${entry.workspace ?? ''}`
        let group = groups.get(key)
        if (group === undefined) {
          group = {
            key,
            scope: entry.scope,
            workspace: entry.scope === 'global' ? null : entry.workspace ?? '',
            items: [],
          }
          groups.set(key, group)
        }
        group.items.push(entry)
      }
      const out = [...groups.values()]
      for (const group of out) group.items.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
      out.sort((a, b) => {
        if (a.scope !== b.scope) return a.scope === 'global' ? -1 : 1
        return workspaceName(a.workspace).localeCompare(workspaceName(b.workspace))
      })
      return out
    }

    function matchesFilter(entry, words) {
      if (words.length === 0) return true
      const haystack = `${entry.text} ${entry.kind} ${entry.scope === 'global' ? 'global' : workspaceName(entry.workspace)}`
        .toLowerCase()
      return words.every((word) => haystack.includes(word))
    }

    function formatDate(milliseconds) {
      const date = new Date(milliseconds)
      if (Number.isNaN(date.getTime())) return 'Unknown date'
      try {
        return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
      } catch {
        return date.toISOString().slice(0, 10)
      }
    }

    function formatDateTime(milliseconds) {
      const date = new Date(milliseconds)
      if (Number.isNaN(date.getTime())) return 'Unknown date'
      try {
        return new Intl.DateTimeFormat(undefined, {
          day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
        }).format(date)
      } catch {
        return date.toISOString()
      }
    }

    function provenance(entry) {
      const source = entry.source ?? {}
      if (typeof source.sessionId === 'string' && source.sessionId.length > 0) {
        return `Session ${source.sessionId.slice(0, 8)}`
      }
      if (source.origin === 'ui') return 'Added on this page'
      return 'Saved earlier'
    }

    const CSS = `
.dm-page {
  --dm-serif: Georgia, 'Iowan Old Style', 'Palatino Linotype', 'Book Antiqua', serif;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.dm-page * { box-sizing: border-box; }
.dm-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; }
.dm-column { width: 100%; max-width: 840px; margin: 0 auto; padding: 44px 32px 88px; }
.dm-header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 24px;
  padding-bottom: 22px;
  margin-bottom: 26px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dm-title {
  margin: 0 0 7px;
  font-family: var(--dm-serif);
  font-size: 32px;
  font-weight: 500;
  line-height: 1.08;
  letter-spacing: -0.015em;
}
.dm-lede { margin: 0; max-width: 530px; color: var(--dsw-alias-label-secondary); font-size: 13.5px; line-height: 1.55; }
.dm-side { display: flex; flex-direction: column; align-items: flex-end; gap: 10px; flex: none; }
.dm-count { color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.dm-page button { font-family: inherit; }
.dm-primary, .dm-secondary, .dm-action, .dm-filter, .dm-select, .dm-textarea, .dm-edit-text {
  font-family: inherit;
  color: var(--dsw-alias-label-primary);
}
.dm-primary {
  border: none;
  border-radius: 999px;
  padding: 8px 16px;
  background: var(--dsw-alias-button-info-fill);
  color: var(--dsw-alias-label-on-color);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
  transition: background-color .15s ease;
}
.dm-primary:hover:not(:disabled) { background: var(--dsw-alias-button-info-hover); }
.dm-primary:disabled { opacity: .45; cursor: default; }
.dm-primary.dm-small { padding: 6px 13px; font-size: 12.5px; }
.dm-secondary {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 999px;
  padding: 6px 12px;
  background: transparent;
  font-size: 12.5px;
  line-height: 1.3;
  cursor: pointer;
}
.dm-secondary:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dm-secondary:disabled { opacity: .45; cursor: default; }
.dm-action {
  border: none;
  border-radius: 7px;
  padding: 4px 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px;
  line-height: 1.3;
  cursor: pointer;
  transition: color .15s ease, background-color .15s ease;
}
.dm-action:hover:not(:disabled) { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dm-action:disabled { opacity: .45; cursor: default; }
.dm-danger-text { color: var(--dsw-alias-state-error-primary); }
.dm-danger-text:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dm-page button:focus-visible, .dm-page select:focus-visible, .dm-page input:focus-visible, .dm-page textarea:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}
.dm-toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 24px; }
.dm-filter {
  width: 100%;
  max-width: 310px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  padding: 7px 11px;
  background: var(--dsw-alias-bg-layer-1);
  font-size: 13px;
  line-height: 1.4;
}
.dm-filter::placeholder { color: var(--dsw-alias-label-secondary); }
.dm-composer {
  display: flex;
  flex-direction: column;
  gap: 11px;
  margin-bottom: 26px;
  padding: 15px 18px 13px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 14px;
  background: var(--dsw-alias-bg-layer-1);
}
.dm-textarea, .dm-edit-text {
  width: 100%;
  border: none;
  padding: 0;
  background: transparent;
  font-family: var(--dm-serif);
  font-size: 17px;
  line-height: 1.55;
  resize: vertical;
}
.dm-textarea { min-height: 54px; max-height: 220px; }
.dm-textarea::placeholder { color: var(--dsw-alias-label-secondary); }
.dm-edit-text {
  min-height: 82px;
  max-height: 320px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--dsw-alias-bg-base);
}
.dm-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 9px 14px; }
.dm-field { display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dm-select {
  max-width: 220px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 8px;
  padding: 4px 6px;
  background: transparent;
  font-size: 12.5px;
  line-height: 1.3;
}
.dm-counter { margin-left: auto; color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.dm-form-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.dm-form-error { margin: 0; color: var(--dsw-alias-state-error-primary); font-size: 12.5px; line-height: 1.5; }
.dm-notice {
  margin: -8px 0 20px;
  padding: 8px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  line-height: 1.5;
}
.dm-notice:empty { display: none; }
.dm-groups { display: flex; flex-direction: column; gap: 36px; }
.dm-group-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding-bottom: 9px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dm-group-heading { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; min-width: 0; }
.dm-group-title { margin: 0; font-family: var(--dm-serif); font-size: 20px; font-weight: 500; line-height: 1.25; letter-spacing: -0.005em; }
.dm-group-path { margin: 0; max-width: 430px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
.dm-group-count { margin-left: auto; flex: none; color: var(--dsw-alias-label-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.dm-note { display: flex; align-items: flex-start; gap: 16px; padding: 16px 0 18px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dm-group .dm-note:last-child { border-bottom: none; }
.dm-note-main { flex: 1; min-width: 0; }
.dm-note-text { margin: 0; font-family: var(--dm-serif); font-size: 17px; font-weight: 400; line-height: 1.58; letter-spacing: -0.003em; overflow-wrap: anywhere; }
.dm-note-meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 8px; margin-top: 7px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.45; }
.dm-kind { font-weight: 600; }
.dm-meta-sep { color: var(--dsw-alias-label-secondary); opacity: .65; }
.dm-note-actions { display: flex; align-items: center; gap: 1px; flex: none; }
.dm-confirm-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; flex: none; max-width: 190px; }
.dm-confirm-text { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.4; text-align: right; }
.dm-confirm-buttons { display: flex; align-items: center; gap: 4px; }
.dm-confirm-buttons .dm-secondary { padding: 4px 10px; font-size: 12px; }
.dm-confirm-error { margin: 4px 0 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; text-align: right; }
.dm-edit-row { padding: 16px 0 18px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dm-group .dm-edit-row:last-child { border-bottom: none; }
.dm-edit-row .dm-controls { margin-top: 10px; }
.dm-empty { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 68px 24px 52px; }
.dm-empty-glyph { width: 50px; height: 50px; margin-bottom: 20px; color: var(--dsw-alias-label-secondary); }
.dm-empty-title { margin: 0 0 8px; font-family: var(--dm-serif); font-size: 24px; font-weight: 500; letter-spacing: -0.01em; }
.dm-empty-text { margin: 0 0 20px; max-width: 430px; color: var(--dsw-alias-label-secondary); font-size: 14px; line-height: 1.6; }
.dm-loading { padding: 72px 24px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 14px; }
.dm-filter-empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 44px 16px 30px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 14px; }
.dm-filter-empty p { margin: 0; }
.dm-load-error { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; padding: 12px 16px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
.dm-load-error p { margin: 0; color: var(--dsw-alias-label-primary); font-size: 13.5px; }
.dm-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
@media (max-width: 640px) {
  .dm-column { padding: 28px 20px 64px; }
  .dm-header { flex-direction: column; align-items: flex-start; gap: 16px; }
  .dm-title { font-size: 28px; }
  .dm-side { flex-direction: row; align-items: center; justify-content: space-between; width: 100%; }
  .dm-note { flex-wrap: wrap; }
  .dm-note-actions { margin-left: auto; }
  .dm-confirm-actions { max-width: none; align-items: flex-start; width: 100%; }
  .dm-confirm-text { text-align: left; }
  .dm-group-path { max-width: 100%; }
  .dm-counter { margin-left: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .dm-page * { transition: none !important; animation: none !important; }
}
@media (pointer: coarse) {
  .dm-action { min-height: 40px; padding: 8px 10px; }
  .dm-primary, .dm-secondary { min-height: 40px; }
  .dm-select { min-height: 36px; }
  .dm-filter { min-height: 40px; }
  .dm-confirm-buttons .dm-secondary { min-height: 36px; }
}
`

    function MemoryIcon({ size = 18, strokeWidth = 1.8, className }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        ...(className ? { className } : {}),
      },
        h('path', { d: 'M6.5 3.6h11a1.9 1.9 0 0 1 1.9 1.9v15.4L12 16.55 4.6 20.9V5.5a1.9 1.9 0 0 1 1.9-1.9Z' }),
        h('path', { d: 'M12 7.1c.3 1.75 1.25 2.7 3 3-1.75.3-2.7 1.25-3 3-.3-1.75-1.25-2.7-3-3 1.75-.3 2.7-1.25 3-3Z' }),
      )
    }

    function LoadError({ message, onRetry }) {
      return h('div', { className: 'dm-load-error', role: 'alert' },
        h('p', null, message || 'The Memory page could not load its notes.'),
        h('button', { type: 'button', className: 'dm-secondary', onClick: onRetry }, 'Retry'),
      )
    }

    function AddNote({ limits, workspaces, onSaved, onCancel }) {
      const maxChars = limits?.maxTextChars ?? DEFAULT_LIMITS.maxTextChars
      const [text, setText] = useState('')
      const [kind, setKind] = useState('fact')
      const [scope, setScope] = useState('global')
      const [workspace, setWorkspace] = useState(workspaces[0] ?? '')
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState('')
      const areaRef = useRef(null)

      useEffect(() => {
        if (areaRef.current !== null) areaRef.current.focus()
      }, [])

      useEffect(() => {
        if (scope === 'workspace' && !workspace && workspaces.length > 0) setWorkspace(workspaces[0])
      }, [scope, workspace, workspaces])

      const submit = useCallback(async (event) => {
        if (event) event.preventDefault()
        if (saving) return
        const cleaned = cleanText(text)
        if (!cleaned) {
          setError('Write a note first.')
          return
        }
        setSaving(true)
        setError('')
        try {
          const payload = await apiRequest('entries', {
            method: 'POST',
            body: JSON.stringify({
              text,
              kind,
              scope,
              ...(scope === 'workspace' ? { workspace } : {}),
            }),
          })
          onSaved(payload)
        } catch (requestError) {
          setError(requestError?.message || 'The note could not be saved. Try again.')
          setSaving(false)
        }
      }, [kind, onSaved, saving, scope, text, workspace])

      const onKeyDown = useCallback((event) => {
        if (event.key === 'Escape' && !saving) {
          event.preventDefault()
          onCancel()
        }
      }, [onCancel, saving])

      return h('form', { className: 'dm-composer', onSubmit: submit, onKeyDown, 'aria-label': 'New note' },
        h('textarea', {
          ref: areaRef,
          className: 'dm-textarea',
          value: text,
          onChange: (event) => setText(event.target.value),
          placeholder: 'A preference, decision or fact worth keeping\u2026',
          'aria-label': 'New note text',
          'aria-describedby': 'dm-add-count',
          autoComplete: 'off',
          name: 'text',
          rows: 2,
          maxLength: maxChars,
          disabled: saving,
          spellCheck: true,
        }),
        h('div', { className: 'dm-controls' },
          h('label', { className: 'dm-field' },
            h('span', null, 'Kind'),
            h('select', {
              className: 'dm-select', value: kind, disabled: saving,
              onChange: (event) => setKind(event.target.value), 'aria-label': 'Kind',
            }, KINDS.map((value) => h('option', { key: value, value }, kindLabel(value)))),
          ),
          workspaces.length > 0 ? h('label', { className: 'dm-field' },
            h('span', null, 'Scope'),
            h('select', {
              className: 'dm-select', value: scope, disabled: saving,
              onChange: (event) => setScope(event.target.value), 'aria-label': 'Scope',
            },
              h('option', { value: 'global' }, 'Global'),
              h('option', { value: 'workspace' }, 'Workspace'),
            ),
          ) : null,
          scope === 'workspace' && workspaces.length > 0 ? h('label', { className: 'dm-field' },
            h('span', null, 'Workspace'),
            h('select', {
              className: 'dm-select', value: workspace, disabled: saving,
              onChange: (event) => setWorkspace(event.target.value), 'aria-label': 'Workspace',
            }, workspaces.map((path) => h('option', { key: path, value: path, title: path }, workspaceName(path)))),
          ) : null,
          h('span', { id: 'dm-add-count', className: 'dm-counter' }, `${text.length} / ${maxChars}`),
          h('div', { className: 'dm-form-actions' },
            h('button', { type: 'button', className: 'dm-secondary', onClick: onCancel, disabled: saving }, 'Cancel'),
            h('button', {
              type: 'submit', className: 'dm-primary dm-small',
              disabled: saving || cleanText(text).length === 0,
            }, saving ? 'Saving\u2026' : 'Add note'),
          ),
        ),
        error ? h('p', { className: 'dm-form-error', role: 'alert' }, error) : null,
      )
    }

    function EditNote({ entry, limits, onSaved, onCancel }) {
      const maxChars = limits?.maxTextChars ?? DEFAULT_LIMITS.maxTextChars
      const [text, setText] = useState(entry.text)
      const [kind, setKind] = useState(entry.kind)
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState('')
      const areaRef = useRef(null)

      useEffect(() => {
        if (areaRef.current !== null) areaRef.current.focus()
      }, [])

      const unchanged = cleanText(text) === entry.text && kind === entry.kind

      const submit = useCallback(async (event) => {
        if (event) event.preventDefault()
        if (saving || unchanged) return
        if (!cleanText(text)) {
          setError('A note cannot be empty.')
          return
        }
        setSaving(true)
        setError('')
        try {
          const payload = await apiRequest(`entries/${encodeURIComponent(entry.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ text, kind }),
          })
          onSaved(payload)
        } catch (requestError) {
          setError(requestError?.message || 'The note could not be saved. Try again.')
          setSaving(false)
        }
      }, [entry.id, kind, onSaved, saving, text, unchanged])

      const onKeyDown = useCallback((event) => {
        if (event.key === 'Escape' && !saving) {
          event.preventDefault()
          onCancel()
        }
      }, [onCancel, saving])

      return h('form', { className: 'dm-edit-row', onSubmit: submit, onKeyDown, 'aria-label': `Edit note ${entry.id}` },
        h('textarea', {
          ref: areaRef,
          className: 'dm-edit-text',
          value: text,
          onChange: (event) => setText(event.target.value),
          'aria-label': 'Note text',
          'aria-describedby': `dm-edit-count-${entry.id}`,
          autoComplete: 'off',
          name: 'text',
          rows: 3,
          maxLength: maxChars,
          disabled: saving,
        }),
        h('div', { className: 'dm-controls' },
          h('label', { className: 'dm-field' },
            h('span', null, 'Kind'),
            h('select', {
              className: 'dm-select', value: kind, disabled: saving,
              onChange: (event) => setKind(event.target.value), 'aria-label': 'Kind',
            }, KINDS.map((value) => h('option', { key: value, value }, kindLabel(value)))),
          ),
          h('span', { id: `dm-edit-count-${entry.id}`, className: 'dm-counter' }, `${text.length} / ${maxChars}`),
          h('div', { className: 'dm-form-actions' },
            h('button', { type: 'button', className: 'dm-secondary', onClick: onCancel, disabled: saving }, 'Cancel'),
            h('button', {
              type: 'submit', className: 'dm-primary dm-small',
              disabled: saving || unchanged || cleanText(text).length === 0,
            }, saving ? 'Saving\u2026' : 'Save changes'),
          ),
        ),
        error ? h('p', { className: 'dm-form-error', role: 'alert' }, error) : null,
      )
    }

    function NoteRow({ entry, editing, confirming, busy, error, limits, onEdit, onSaved, onCancelEdit, onAskDelete, onCancelDelete, onConfirmDelete, onRegisterEditButton }) {
      const cancelDeleteRef = useRef(null)
      useEffect(() => {
        if (confirming && cancelDeleteRef.current !== null) cancelDeleteRef.current.focus()
      }, [confirming])
      if (editing) {
        return h(EditNote, { entry, limits, onSaved, onCancel: () => onCancelEdit(entry.id) })
      }
      const text = entry.text
      return h('article', { className: 'dm-note', 'aria-label': `${kindLabel(entry.kind)} note: ${truncate(text, 80)}` },
        h('div', { className: 'dm-note-main' },
          h('p', { className: 'dm-note-text' }, text),
          h('div', { className: 'dm-note-meta' },
            h('span', { className: 'dm-kind' }, kindLabel(entry.kind)),
            h('span', { className: 'dm-meta-sep', 'aria-hidden': true }, '\u00B7'),
            h('span', null, provenance(entry)),
            h('span', { className: 'dm-meta-sep', 'aria-hidden': true }, '\u00B7'),
            h('span', { title: `Last updated ${formatDateTime(entry.updatedAt)}` }, `Updated ${formatDate(entry.updatedAt)}`),
          ),
        ),
        confirming
          ? h('div', {
              className: 'dm-confirm-actions',
              onKeyDown: (event) => {
                if (event.key === 'Escape' && !busy) {
                  event.preventDefault()
                  onCancelDelete(entry.id)
                }
              },
            },
              h('span', { className: 'dm-confirm-text' }, 'Delete this note?'),
              h('div', { className: 'dm-confirm-buttons' },
                h('button', {
                  type: 'button', className: 'dm-secondary dm-danger-text',
                  disabled: busy, onClick: () => onConfirmDelete(entry),
                  'aria-label': `Delete note: ${truncate(text, 56)}`,
                }, busy ? 'Deleting\u2026' : 'Delete'),
                h('button', {
                  ref: cancelDeleteRef, type: 'button', className: 'dm-action',
                  onClick: () => onCancelDelete(entry.id), disabled: busy,
                }, 'Cancel'),
              ),
              error ? h('p', { className: 'dm-confirm-error', role: 'alert' }, error) : null,
            )
          : h('div', { className: 'dm-note-actions' },
              h('button', {
                ref: (node) => onRegisterEditButton(entry.id, node),
                type: 'button', className: 'dm-action', onClick: () => onEdit(entry.id),
                'aria-label': `Edit note: ${truncate(text, 56)}`,
              }, 'Edit'),
              h('button', {
                type: 'button', className: 'dm-action', onClick: () => onAskDelete(entry.id),
                'aria-label': `Delete note: ${truncate(text, 56)}`,
              }, 'Delete'),
            ),
      )
    }

    function MemoryPage() {
      const [entries, setEntries] = useState([])
      const [limits, setLimits] = useState(DEFAULT_LIMITS)
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState('')
      const [adding, setAdding] = useState(false)
      const [editingId, setEditingId] = useState(null)
      const [confirmId, setConfirmId] = useState(null)
      const [deleting, setDeleting] = useState(false)
      const [deleteError, setDeleteError] = useState('')
      const [filter, setFilter] = useState('')
      const [announcement, setAnnouncement] = useState('')
      const filterRef = useRef(null)
      const aliveRef = useRef(true)
      const addButtonRef = useRef(null)
      const editButtonRefs = useRef(new Map())

      const focusSoon = (getNode) => {
        if (typeof window === 'undefined') return
        const run = () => {
          const node = getNode()
          if (node && typeof node.focus === 'function') node.focus()
        }
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(run)
        else setTimeout(run, 0)
      }

      const registerEditButton = useCallback((id, node) => {
        if (node) editButtonRefs.current.set(id, node)
        else editButtonRefs.current.delete(id)
      }, [])

      useEffect(() => {
        aliveRef.current = true
        return () => { aliveRef.current = false }
      }, [])

      const load = useCallback(async () => {
        setLoading(true)
        setLoadError('')
        try {
          const payload = await apiRequest('entries')
          if (!aliveRef.current) return
          setEntries(Array.isArray(payload.entries) ? payload.entries : [])
          if (payload.limits && Number.isInteger(payload.limits.maxTextChars)) setLimits(payload.limits)
        } catch (error) {
          if (aliveRef.current) setLoadError(error?.message || 'The Memory page could not load its notes.')
        } finally {
          if (aliveRef.current) setLoading(false)
        }
      }, [])

      useEffect(() => { void load() }, [load])

      const workspaces = useMemo(() => {
        const seen = new Set()
        for (const entry of entries) {
          if (entry.scope === 'workspace' && typeof entry.workspace === 'string' && entry.workspace.length > 0) {
            seen.add(entry.workspace)
          }
        }
        return [...seen].sort((a, b) => workspaceName(a).localeCompare(workspaceName(b)))
      }, [entries])

      const activeWords = useMemo(() => filter.toLowerCase().split(/\s+/).filter(Boolean), [filter])

      const visibleEntries = useMemo(() => entries.filter((entry) => matchesFilter(entry, activeWords)), [entries, activeWords])
      const groups = useMemo(() => groupEntries(visibleEntries), [visibleEntries])

      const announce = useCallback((message) => {
        setAnnouncement('')
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => setAnnouncement(message))
        } else {
          setAnnouncement(message)
        }
      }, [])

      useEffect(() => {
        if (!announcement) return undefined
        const timer = setTimeout(() => setAnnouncement(''), 6000)
        return () => clearTimeout(timer)
      }, [announcement])

      const handleSaved = useCallback((payload, mode) => {
        const entry = payload?.entry
        if (!entry) return
        setEntries((current) => current.some((item) => item.id === entry.id)
          ? current.map((item) => item.id === entry.id ? entry : item)
          : [entry, ...current])
        setAdding(false)
        setEditingId(null)
        setConfirmId(null)
        setDeleteError('')
        setFilter('')
        announce(payload.duplicate
          ? 'That note already exists. Nothing was added.'
          : `${mode === 'edit' ? 'Note saved' : 'Note added'}: ${truncate(entry.text)}`)
        if (mode === 'edit') focusSoon(() => editButtonRefs.current.get(entry.id))
        else focusSoon(() => addButtonRef.current)
      }, [announce])

      const onAddSaved = useCallback((payload) => handleSaved(payload, 'add'), [handleSaved])
      const onEditSaved = useCallback((payload) => handleSaved(payload, 'edit'), [handleSaved])

      const startAdd = useCallback(() => {
        setAdding(true)
        setConfirmId(null)
        setDeleteError('')
      }, [])

      const cancelAdd = useCallback(() => {
        setAdding(false)
        focusSoon(() => addButtonRef.current)
      }, [])

      const startEdit = useCallback((id) => {
        setEditingId(id)
        setConfirmId(null)
        setDeleteError('')
      }, [])

      const cancelEdit = useCallback((id) => {
        setEditingId(null)
        focusSoon(() => editButtonRefs.current.get(id))
      }, [])

      const askDelete = useCallback((id) => {
        setConfirmId(id)
        setEditingId(null)
        setDeleteError('')
      }, [])

      const cancelDelete = useCallback((id) => {
        setConfirmId(null)
        setDeleteError('')
        focusSoon(() => editButtonRefs.current.get(id))
      }, [])

      const confirmDelete = useCallback(async (entry) => {
        if (deleting) return
        setDeleting(true)
        setDeleteError('')
        try {
          await apiRequest(`entries/${encodeURIComponent(entry.id)}`, { method: 'DELETE' })
          setEntries((current) => current.filter((item) => item.id !== entry.id))
          setConfirmId(null)
          announce(`Note deleted: ${truncate(entry.text)}`)
          focusSoon(() => editButtonRefs.current.values().next().value ?? addButtonRef.current)
        } catch (error) {
          setDeleteError(error?.message || 'The note could not be deleted. Try again.')
        } finally {
          setDeleting(false)
        }
      }, [announce, deleting])

      const clearFilter = useCallback(() => {
        setFilter('')
        if (filterRef.current !== null) filterRef.current.focus()
      }, [])

      const count = entries.length
      const showSide = !loading && !loadError
      const filterActive = activeWords.length > 0
      const countLabel = filterActive
        ? `${visibleEntries.length} of ${count} ${count === 1 ? 'note' : 'notes'}`
        : `${count} ${count === 1 ? 'note' : 'notes'}`

      let content
      if (loading && entries.length === 0) {
        content = h('div', { className: 'dm-loading', role: 'status' }, 'Loading memory\u2026')
      } else if (loadError && entries.length === 0) {
        content = h(LoadError, { message: loadError, onRetry: () => { void load() } })
      } else if (entries.length === 0) {
        content = h('div', { className: 'dm-empty' },
          h(MemoryIcon, { size: 50, strokeWidth: 1.3, className: 'dm-empty-glyph' }),
          h('h2', { className: 'dm-empty-title' }, 'Nothing remembered yet.'),
          h('p', { className: 'dm-empty-text' }, 'Ask me to remember a preference or a decision, and it will be kept here for later sessions. You can also add a note yourself.'),
          adding ? null : h('button', { type: 'button', className: 'dm-primary dm-small', onClick: startAdd }, 'Add a note'),
        )
      } else if (groups.length === 0) {
        content = h('div', { className: 'dm-filter-empty', role: 'status' },
          h('p', null, `No notes match "${filter.trim()}".`),
          h('button', { type: 'button', className: 'dm-secondary', onClick: clearFilter }, 'Clear filter'),
        )
      } else {
        content = h('div', { className: 'dm-groups' },
          groups.map((group) => h('section', { key: group.key, className: 'dm-group', 'aria-label': group.scope === 'global' ? 'Global notes' : `Workspace ${workspaceName(group.workspace)} notes` },
            h('div', { className: 'dm-group-head' },
              h('div', { className: 'dm-group-heading' },
                h('h2', { className: 'dm-group-title' }, group.scope === 'global' ? 'Global' : workspaceName(group.workspace)),
                group.scope === 'workspace' ? h('p', { className: 'dm-group-path', title: group.workspace }, group.workspace) : null,
              ),
              h('span', { className: 'dm-group-count' }, `${group.items.length} ${group.items.length === 1 ? 'note' : 'notes'}`),
            ),
            group.items.map((entry) => h(NoteRow, {
              key: entry.id,
              entry,
              limits,
              editing: editingId === entry.id,
              confirming: confirmId === entry.id,
              busy: deleting,
              error: confirmId === entry.id ? deleteError : '',
              onEdit: startEdit,
              onSaved: onEditSaved,
              onCancelEdit: cancelEdit,
              onAskDelete: askDelete,
              onCancelDelete: cancelDelete,
              onConfirmDelete: confirmDelete,
              onRegisterEditButton: registerEditButton,
            })),
          )),
        )
      }

      return h('section', { className: 'dm-page', 'aria-label': 'Memory' },
        h('style', null, CSS),
        h('div', { className: 'dm-scroll' },
          h('div', { className: 'dm-column' },
            h('header', { className: 'dm-header' },
              h('div', null,
                h('h1', { className: 'dm-title' }, 'Memory'),
                h('p', { className: 'dm-lede' }, 'What matters to you and how we work, kept between sessions. Only important notes stay; newer ones replace older ones. Correct anything that is wrong.'),
              ),
              showSide
                ? h('div', { className: 'dm-side' },
                    h('span', { className: 'dm-count' }, countLabel),
                    h('button', {
                      ref: addButtonRef,
                      type: 'button', className: 'dm-primary',
                      onClick: adding ? cancelAdd : startAdd,
                      'aria-expanded': adding,
                    }, adding ? 'Close editor' : 'Add note'),
                  )
                : null,
            ),
            h('p', { className: 'dm-notice', role: 'status', 'aria-live': 'polite' }, announcement),
            !loading && !loadError && adding ? h(AddNote, { limits, workspaces, onSaved: onAddSaved, onCancel: cancelAdd }) : null,
            !loading && !loadError && entries.length > 0 ? h('div', { className: 'dm-toolbar' },
              h('input', {
                ref: filterRef,
                className: 'dm-filter',
                type: 'search',
                value: filter,
                onChange: (event) => setFilter(event.target.value),
                placeholder: 'Filter notes',
                'aria-label': 'Filter notes',
                spellCheck: false,
              }),
            ) : null,
            content,
          ),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'memory',
          order: 26,
          label: () => 'Memory',
        }, MemoryIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'memory',
        }, MemoryPage))
      },
    }
  },
})
