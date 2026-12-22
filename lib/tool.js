/** The `memory` tool: search, remember, update, and forget long-term notes. */

import { KINDS, MemoryError, workspaceName } from './store.js'

const DESCRIPTION = 'Maintain the curated long-term memory: a small set of important, relevant notes that persist across sessions and appear in the Memory page. Global notes and the current workspace notes are available as prompt context when recall is enabled; use action "search" to look beyond them or to find a note before changing it. Use "remember" sparingly, only for durable user preferences, confirmed project facts, decisions, and verified lessons that will matter later. Search for an existing note on the same topic first and update it instead of adding a second one. Never save secrets, credentials, temporary task state, or passing details. Each scope keeps a bounded number of notes: when it is full, the least recently updated note is overwritten by the new one, so prefer updating over accumulating stale notes.'

function wellFormed(input) {
  const text = String(input ?? '')
  return typeof text.toWellFormed === 'function' ? text.toWellFormed() : text
}

function scopeLabel(entry) {
  if (entry.scope === 'global') return 'global'
  const workspaces = Array.isArray(entry.workspaces) && entry.workspaces.length > 0
    ? entry.workspaces
    : [entry.workspace]
  if (workspaces.length > 1) return `workspaces ${workspaces.map(workspaceName).join(', ')}`
  return `workspace ${workspaceName(workspaces[0])}`
}

function entryLine(entry) {
  const date = new Date(entry.updatedAt).toISOString().slice(0, 10)
  return `- [${entry.id}] ${entry.kind}, ${scopeLabel(entry)}: ${entry.text} (updated ${date})`
}

function sessionInfo(exec) {
  const session = exec?.agent?.session
  return session && typeof session === 'object' ? session : undefined
}

function sessionCwd(exec, resolveCwd) {
  const session = sessionInfo(exec)
  if (typeof resolveCwd === 'function') {
    try {
      const cwd = resolveCwd(session)
      if (typeof cwd === 'string' && cwd.trim().length > 0) return cwd.trim()
    } catch {
      // Fall back to the recorded original directory.
    }
  }
  const cwd = session?.header?.cwd
  return typeof cwd === 'string' && cwd.trim().length > 0 ? cwd.trim() : undefined
}

function sessionId(exec) {
  const id = exec?.agent?.id ?? sessionInfo(exec)?.id
  return typeof id === 'string' && id.length > 0 ? id : undefined
}

function requireAbort(exec) {
  if (exec?.signal?.aborted) throw exec.signal.reason ?? new Error('memory: aborted')
}

/**
 * Create the native DSH tool definition bound to one store.
 * @param {object} store - Store returned by createMemoryStore.
 * @returns {object} Raw ToolDefinition accepted by ctx.tools.register().
 */
export function createMemoryTool(store, options = {}) {
  const resolveCwd = typeof options?.resolveCwd === 'function' ? options.resolveCwd : undefined
  return {
    name: 'memory',
    description: DESCRIPTION,
    host: 'independent',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['search', 'remember', 'update', 'forget'],
          description: 'What to do: search (read notes), remember (add one), update or forget (change a note by id).',
        },
        query: {
          type: 'string',
          description: 'search: keywords to find in note text, kind, or workspace name. Omit to list the most recent notes.',
        },
        id: {
          type: 'string',
          description: 'update or forget: the note id, for example m-1a2b3c4d. A unique prefix of at least four characters is accepted.',
        },
        text: {
          type: 'string',
          description: 'remember: one concise, self-contained statement; update: the replacement text. Do not combine unrelated facts.',
        },
        kind: {
          type: 'string',
          enum: [...KINDS],
          description: 'preference (how the user wants things done), fact (stable project fact), decision (chosen approach), lesson (verified pitfall or fix). Defaults to fact when remembering. For search it filters by kind.',
        },
        scope: {
          type: 'string',
          enum: ['global', 'workspace'],
          description: 'remember: global for user-wide preferences, workspace for notes tied to this project. Omit to default to the session workspace, or global when there is none. search: optional filter; omit to search both global notes and the current workspace.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'search: maximum notes to return (default 8).',
        },
      },
      required: ['action'],
    },
    output: {
      schema: {},
      render(_args, value) {
        const text = value && typeof value.text === 'string' ? value.text : JSON.stringify(value)
        return [{ type: 'text', text: wellFormed(text) }]
      },
    },
    async execute(args, exec) {
      requireAbort(exec)
      const input = args && typeof args === 'object' ? args : {}
      const action = input.action
      const cwd = sessionCwd(exec, resolveCwd)
      let output

      if (action === 'search') {
        let limit
        if (input.limit !== undefined) {
          if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 20) {
            throw new MemoryError('limit must be an integer from 1 to 20.')
          }
          limit = input.limit
        }
        if (input.scope !== undefined && input.scope !== 'global' && input.scope !== 'workspace') {
          throw new MemoryError('scope for search must be "global" or "workspace"; omit it to search both.')
        }
        const query = typeof input.query === 'string' ? input.query.trim() : ''
        if (input.scope === 'workspace' && cwd === undefined) {
          output = 'This session has no workspace, so only global memories can be searched here.'
        } else {
          const result = store.search({ query, kind: input.kind, scope: input.scope, cwd, limit })
          if (result.items.length === 0) {
            output = query
              ? `No memories matched "${query}". Try fewer or different words; search checks keywords, not meaning.`
              : 'No memories saved yet.'
          } else {
            const count = result.total > result.items.length
              ? `Memories (showing ${result.items.length} of ${result.total})`
              : `Memories (${result.total})`
            const intro = query ? `Memory search for "${query}". ${count}:` : `${count}:`
            output = [intro, ...result.items.map(entryLine)].join('\n')
          }
        }
      } else if (action === 'remember') {
        if (typeof input.text !== 'string' || input.text.trim().length === 0) {
          throw new MemoryError('remember needs non-empty "text".')
        }
        let scope = input.scope
        if (scope === undefined) scope = cwd === undefined ? 'global' : 'workspace'
        if (scope !== 'global' && scope !== 'workspace') {
          throw new MemoryError('scope for remember must be "global" or "workspace".')
        }
        if (scope === 'workspace' && cwd === undefined) {
          throw new MemoryError('This session has no workspace; use scope "global" for notes that are not tied to a project.')
        }
        const result = await store.remember({
          text: input.text,
          kind: input.kind ?? 'fact',
          scope,
          workspace: scope === 'workspace' ? cwd : null,
          source: sessionId(exec) === undefined ? {} : { sessionId: sessionId(exec) },
        })
        output = result.duplicate
          ? `Already saved as [${result.entry.id}] (${result.entry.kind}, ${scopeLabel(result.entry)}): ${result.entry.text}`
          : [
              `Saved memory [${result.entry.id}] (${result.entry.kind}, ${scopeLabel(result.entry)}): ${result.entry.text}`,
              ...(result.evicted ?? []).map((old) =>
                `Replaced older memory [${old.id}] (${old.kind}, ${scopeLabel(old)}): ${old.text}`),
            ].join('\n')
      } else if (action === 'update') {
        if (typeof input.id !== 'string' || input.id.trim().length === 0) {
          throw new MemoryError('update needs the "id" of the note to change.')
        }
        const patch = {}
        if (input.text !== undefined) patch.text = input.text
        if (input.kind !== undefined) patch.kind = input.kind
        if (Object.keys(patch).length === 0) throw new MemoryError('update needs new "text" or "kind".')
        const updated = await store.update(input.id, patch, { cwd })
        output = `Updated [${updated.id}] (${updated.kind}, ${scopeLabel(updated)}): ${updated.text}`
      } else if (action === 'forget') {
        if (typeof input.id !== 'string' || input.id.trim().length === 0) {
          throw new MemoryError('forget needs the "id" of the note to remove.')
        }
        const removed = await store.forget(input.id, { cwd })
        output = `Forgot [${removed.id}] (${removed.kind}, ${scopeLabel(removed)}): ${removed.text}`
      } else {
        throw new MemoryError('action must be one of: search, remember, update, forget.')
      }
      return { text: wellFormed(output) }
    },
  }
}
