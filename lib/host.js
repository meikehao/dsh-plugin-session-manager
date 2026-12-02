/**
 * @dsh-eac/session-manager
 *
 * Session management for DeepSeek Harness:
 * - list sessions with their titles
 * - archive / unarchive (hide / restore)
 * - permanently delete stored sessions (JSONL directory + index reconciliation)
 * - batch operations
 *
 * Archiving keeps the durable log; deletion removes the stored artifact and
 * lets the session-search index reconcile the removed rows on its next pass.
 */

import { rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

/** Services this plugin needs before it can register its tool. */
export const inject = ['tools', 'sessions', 'workspaceRegistry'];

const TOOL_NAME = 'session_manager';
const ROUTE_PREFIX = '/session-manager';

/** Text renderer shared by every action result. */
const textRender = (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }];

/** Replicate the JSONL backend's single path segment encoding. */
function encodeSegment(raw) {
  if (raw.length === 0) throw new Error('cannot encode an empty path segment');
  if (raw === '.') return '~002E';
  if (raw === '..') return '~002E~002E';
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    const ch = String.fromCharCode(code);
    if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) out += ch;
    else out += `~${code.toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return out;
}

/** Replicate the JSONL backend's project directory key. */
function projectKey(cwd) {
  if (cwd.length === 0) throw new Error('cannot encode an empty project path');
  let readable = '';
  let separatorRun = false;
  for (let i = 0; i < cwd.length; i++) {
    const code = cwd.charCodeAt(i);
    const ch = String.fromCharCode(code);
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-';
      separatorRun = true;
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch;
      separatorRun = false;
    } else {
      readable += `~${code.toString(16).toUpperCase().padStart(4, '0')}`;
      separatorRun = false;
    }
  }
  const slug = readable.replace(/^-+/, '') || 'root';
  return `--${slug.slice(0, 251)}--`;
}

/**
 * Read the displayed title of one session: live snapshots come from the title
 * service, stored sessions fold their `session/title` events.
 * @param ctx - plugin context.
 * @param id - session id.
 * @returns the title, or null when none exists yet.
 */
async function readTitle(ctx, id) {
  const live = ctx.sessions.get(id);
  if (live !== undefined) {
    try {
      const snapshot = ctx.get('sessionTitle')?.get?.(live);
      if (snapshot?.title) return snapshot.title;
    } catch {
      // fall through to stored read
    }
  }
  const persistence = ctx.get('sessionPersistence');
  if (persistence === undefined) return null;
  try {
    const handle = await persistence.open(id, 'read');
    try {
      const { events } = await handle.read(0);
      let title = null;
      for (const event of events) {
        if (event.type === 'session/title' && typeof event.data?.title === 'string') title = event.data.title;
      }
      return title;
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

/** One row describing a session, for list output. */
function describeSession(session, archivedIds, live) {
  const header = session.header ?? {};
  return {
    id: session.id,
    createdAt: header.createdAt ?? null,
    cwd: header.cwd ?? null,
    archived: archivedIds.includes(session.id),
    live,
  };
}

/**
 * Merge live and stored session rows by id, live data winning.
 * @param rows - collected rows in any order.
 * @returns deduplicated rows sorted by creation time.
 */
function mergeRows(rows) {
  const byId = new Map();
  for (const row of rows) {
    const previous = byId.get(row.id);
    byId.set(row.id, previous === undefined ? row : { ...previous, ...row });
  }
  return [...byId.values()].sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

/**
 * List sessions visible to this host: live sessions from the session store,
 * plus durably stored sessions when a persistence backend is composed.
 * @param ctx - plugin context carrying the session services.
 * @returns JSON string with the session table.
 */
export async function listSessions(ctx) {
  const registry = ctx.workspaceRegistry;
  const archivedIds = [...registry.archivedSessionIds];
  const rows = [];
  const liveIds = new Set();

  for (const session of ctx.sessions.list()) {
    liveIds.add(session.id);
    rows.push(describeSession(session, archivedIds, true));
  }

  const persistence = ctx.get('sessionPersistence');
  if (persistence !== undefined) {
    try {
      const snapshots = await persistence.list();
      for (const snapshot of snapshots) {
        const header = snapshot.header ?? {};
        rows.push({
          id: header.id,
          createdAt: header.createdAt ?? null,
          cwd: header.cwd ?? null,
          archived: archivedIds.includes(header.id),
          live: liveIds.has(header.id),
        });
      }
    } catch (error) {
      rows.push({ id: null, error: `session persistence listing failed: ${String(error)}` });
    }
  }

  const sessions = mergeRows(rows.filter(row => row.id !== null));

  // Titles are read with bounded concurrency so a large history stays usable.
  const queue = [...sessions];
  const concurrency = 6;
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const row = queue.shift();
      if (row === undefined) return;
      row.title = await readTitle(ctx, row.id);
    }
  });
  await Promise.all(workers);

  return JSON.stringify({
    total: sessions.length,
    archivedCount: archivedIds.length,
    liveCount: liveIds.size,
    persistenceAvailable: persistence !== undefined,
    sessions,
  }, null, 2);
}

/**
 * Archive one session durably so it leaves every session list.
 * @param ctx - plugin context carrying the workspace registry.
 * @param sessionId - the session to archive.
 * @param options - `stopActivity` archives running sessions instead of refusing.
 * @returns JSON string describing the outcome.
 */
export async function archiveSession(ctx, sessionId, options = {}) {
  if (typeof sessionId !== 'string' || sessionId === '') {
    throw new Error('archive requires a non-empty sessionId');
  }
  await ctx.workspaceRegistry.archiveSession(sessionId, {
    ...options.stopActivity === true ? { stopActivity: true } : {},
  });
  return JSON.stringify({ ok: true, action: 'archive', sessionId }, null, 2);
}

/**
 * Restore one archived session to the session lists.
 * @param ctx - plugin context carrying the workspace registry.
 * @param sessionId - the archived session to restore.
 * @returns JSON string describing the outcome.
 */
export async function unarchiveSession(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') {
    throw new Error('unarchive requires a non-empty sessionId');
  }
  await ctx.workspaceRegistry.unarchiveSession(sessionId);
  return JSON.stringify({ ok: true, action: 'unarchive', sessionId }, null, 2);
}

/**
 * Resolve the storage directory of one stored session.
 * @param ctx - plugin context carrying the persistence backend.
 * @param header - stored session header (id and cwd).
 * @returns absolute directory path, or undefined when it cannot be resolved.
 */
function sessionStorageDir(ctx, header) {
  const persistence = ctx.get('sessionPersistence');
  const root = persistence?.config?.root;
  if (typeof root !== 'string' || root === '') return undefined;
  if (typeof header?.id !== 'string' || header.id === '') return undefined;
  const project = typeof header.cwd === 'string' && header.cwd !== ''
    ? projectKey(header.cwd)
    : '_no-cwd';
  return { root: resolve(root), dir: join(resolve(root), project, encodeSegment(header.id)) };
}

/**
 * Permanently delete one stored session. Live sessions are refused: a running
 * session still owns its write handle.
 * @param ctx - plugin context carrying the persistence backend.
 * @param sessionId - stored session to delete.
 * @returns deleted/refused outcome for one id.
 */
async function deleteStoredSession(ctx, sessionId) {
  if (ctx.sessions.get(sessionId) !== undefined) {
    return { id: sessionId, ok: false, error: 'session is live; stop it before deleting' };
  }
  const persistence = ctx.get('sessionPersistence');
  if (persistence === undefined) {
    return { id: sessionId, ok: false, error: 'session persistence is unavailable' };
  }
  const snapshot = await persistence.stat(sessionId);
  if (snapshot === undefined) {
    return { id: sessionId, ok: false, error: 'session not found in storage' };
  }
  const location = sessionStorageDir(ctx, snapshot.header);
  if (location === undefined) {
    return { id: sessionId, ok: false, error: 'cannot resolve session storage path' };
  }
  // Never delete outside the configured root.
  const rootPrefix = location.root.endsWith(sep) ? location.root : location.root + sep;
  if (!location.dir.startsWith(rootPrefix)) {
    return { id: sessionId, ok: false, error: 'resolved path escapes the session root' };
  }
  await rm(location.dir, { recursive: true, force: true });
  // Drop any stale archive/pin record; the artifact no longer exists.
  try {
    await ctx.workspaceRegistry.unarchiveSession(sessionId);
  } catch {
    // registry write failure must not resurrect the deleted artifact
  }
  return { id: sessionId, ok: true, removed: location.dir };
}

/**
 * Delete one stored session permanently.
 * @param ctx - plugin context.
 * @param sessionId - session to delete.
 * @returns JSON string describing the outcome.
 */
export async function deleteSession(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') {
    throw new Error('delete requires a non-empty sessionId');
  }
  const result = await deleteStoredSession(ctx, sessionId);
  return JSON.stringify({ action: 'delete', ...result }, null, 2);
}

/**
 * Run one operation for many sessions, isolating each failure.
 * @param ctx - plugin context.
 * @param action - archive, unarchive, or delete.
 * @param sessionIds - target ids.
 * @param options - stopActivity for archive.
 * @returns per-id results.
 */
async function runBatch(ctx, action, sessionIds, options = {}) {
  const results = [];
  for (const sessionId of sessionIds) {
    try {
      if (action === 'archive') {
        await ctx.workspaceRegistry.archiveSession(sessionId, {
          ...options.stopActivity === true ? { stopActivity: true } : {},
        });
        results.push({ id: sessionId, ok: true });
      } else if (action === 'unarchive') {
        await ctx.workspaceRegistry.unarchiveSession(sessionId);
        results.push({ id: sessionId, ok: true });
      } else if (action === 'delete') {
        results.push(await deleteStoredSession(ctx, sessionId));
      } else {
        results.push({ id: sessionId, ok: false, error: `unknown action ${action}` });
      }
    } catch (error) {
      results.push({ id: sessionId, ok: false, error: String(error?.message ?? error) });
    }
  }
  const failed = results.filter(result => !result.ok);
  return {
    action,
    requested: sessionIds.length,
    succeeded: results.length - failed.length,
    failed: failed.length,
    results,
  };
}

/** Tool definition registered on the agent's tools service. */
const sessionManagerTool = {
  name: TOOL_NAME,
  description:
    'List, archive, unarchive, or permanently delete DeepSeek Harness sessions, individually or in batches. '
    + 'Archiving hides a session from every session list while keeping its durable log. '
    + 'Deleting removes the stored session artifact permanently and cannot be undone. '
    + 'Use action "list" to discover session ids and titles.',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['list', 'archive', 'unarchive', 'delete'],
        description: 'Operation to perform.',
      },
      sessionId: {
        type: 'string',
        description: 'One session id for archive, unarchive, or delete.',
      },
      sessionIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Several session ids for a batch operation.',
      },
      stopActivity: {
        type: 'boolean',
        description: 'For archive: stop running work instead of refusing to archive an active session.',
      },
      includeArchived: {
        type: 'boolean',
        description: 'For list: keep already archived sessions in the result (default true).',
      },
    },
    required: ['action'],
    additionalProperties: false,
  },
  output: {
    schema: { type: 'string' },
    render: textRender,
  },
  async execute(args = {}) {
    const action = args.action;
    if (action === 'list') {
      const listed = JSON.parse(await listSessions(this));
      if (args.includeArchived === false) {
        listed.sessions = listed.sessions.filter(row => !row.archived);
        listed.total = listed.sessions.length;
      }
      return JSON.stringify(listed, null, 2);
    }

    const ids = Array.isArray(args.sessionIds) && args.sessionIds.length > 0
      ? args.sessionIds
      : typeof args.sessionId === 'string' && args.sessionId !== '' ? [args.sessionId] : [];
    if (ids.length === 0) throw new Error(`${action} requires sessionId or sessionIds`);

    if (action === 'archive' || action === 'unarchive' || action === 'delete') {
      const batch = await runBatch(this, action, ids, { stopActivity: args.stopActivity === true });
      return JSON.stringify(batch, null, 2);
    }
    throw new Error(`unknown action ${JSON.stringify(action)}; expected list, archive, unarchive, or delete`);
  },
};

/**
 * Read one request body as UTF-8 text.
 * @param req - Node request stream.
 * @returns the body text.
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => { resolve(body); });
    req.on('error', reject);
  });
}

/**
 * Install the `/session-manager` Web route used by the sidebar panel.
 * @param ctx - host plugin context.
 * @returns the route disposer, or undefined when no web server is composed.
 */
function installRoute(ctx) {
  if (typeof ctx.inject !== 'function') return undefined;
  return ctx.inject(['webServer'], (subCtx) => {
    let ws;
    try {
      ws = subCtx.webServer ?? (typeof subCtx.get === 'function' ? subCtx.get('webServer') : undefined);
    } catch {
      ws = undefined;
    }
    if (ws === undefined || typeof ws.register !== 'function') return undefined;

    const send = (res, code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(obj));
    };

    const dispose = ws.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: (req, res) => {
        Promise.resolve().then(async () => {
          const url = new URL(String(req.url || ROUTE_PREFIX), 'http://local');
          const action = url.searchParams.get('action') || 'list';

          if (req.method === 'GET' && action === 'list') {
            return send(res, 200, JSON.parse(await listSessions(subCtx)));
          }

          if (req.method === 'POST') {
            let payload = {};
            try {
              const body = await readBody(req);
              payload = body === '' ? {} : JSON.parse(body);
            } catch {
              return send(res, 400, { error: 'request body must be JSON' });
            }
            const ids = Array.isArray(payload.sessionIds) && payload.sessionIds.length > 0
              ? payload.sessionIds.filter(id => typeof id === 'string' && id !== '')
              : typeof payload.sessionId === 'string' && payload.sessionId !== '' ? [payload.sessionId] : [];
            if (ids.length === 0) return send(res, 400, { error: 'sessionId or sessionIds is required' });
            if (!['archive', 'unarchive', 'delete'].includes(action)) {
              return send(res, 405, { error: 'supported POST actions: archive, unarchive, delete' });
            }
            return send(res, 200, await runBatch(subCtx, action, ids, {
              stopActivity: payload.stopActivity === true,
            }));
          }

          return send(res, 405, { error: 'supported: GET ?action=list, POST ?action=archive|unarchive|delete' });
        }).catch((error) => {
          try {
            send(res, 500, { error: String(error?.message ?? error) });
          } catch {
            // response already closed
          }
        });
      },
    });

    return () => {
      try {
        if (typeof dispose === 'function') dispose();
      } catch {
        // route already gone
      }
    };
  });
}

/**
 * Cordis host entry.
 * @param ctx - host plugin context.
 */
export function apply(ctx) {
  const definition = {
    ...sessionManagerTool,
    execute(args) {
      return sessionManagerTool.execute.call(ctx, args);
    },
  };
  ctx.tools.register(definition);
  ctx.effect(() => installRoute(ctx), 'session-manager: web route');
}
