/**
 * Client half of @dsh-eac/session-manager.
 *
 * Registers a "会话" tab in the sidebar panel list and its main panel:
 * titles, per-row archive/delete, and batch selection.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-session-manager',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useMemo, useState } = React;

    const PANEL_ID = 'session-manager-panel';
    const ROUTE = '/session-manager';

    const styles = {
      root: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, gap: 8, padding: '8px 10px', fontSize: 12 },
      bar: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
      button: {
        cursor: 'pointer', border: '1px solid var(--dsw-alias-border, rgba(127,127,127,.35))',
        background: 'transparent', color: 'inherit', borderRadius: 6, padding: '3px 10px', fontSize: 12,
      },
      danger: { color: '#c94f4f', borderColor: 'rgba(201,79,79,.5)' },
      muted: { opacity: 0.65 },
      list: { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 },
      row: {
        display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 8, alignItems: 'center',
        border: '1px solid var(--dsw-alias-border, rgba(127,127,127,.25))', borderRadius: 8, padding: '6px 8px',
      },
      title: { fontWeight: 600, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      id: { fontFamily: 'ui-monospace, monospace', fontSize: 11, opacity: 0.75, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      meta: { fontSize: 11, opacity: 0.7, display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
      badge: {
        display: 'inline-block', fontSize: 10, lineHeight: '16px', padding: '0 6px', borderRadius: 9,
        border: '1px solid rgba(127,127,127,.4)',
      },
      error: { color: '#c94f4f', whiteSpace: 'pre-wrap' },
      notice: { color: '#3f8f4f', whiteSpace: 'pre-wrap' },
      batch: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
    };

    async function api(action, payload) {
      const init = payload === undefined
        ? { method: 'GET' }
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) };
      const response = await fetch(`${ROUTE}?action=${encodeURIComponent(action)}`, init);
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.error) throw new Error(data.error || `HTTP ${response.status}`);
      return data;
    }

    function formatTime(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
      try {
        return new Date(value).toLocaleString();
      } catch {
        return String(value);
      }
    }

    function shortId(id) {
      if (typeof id !== 'string') return String(id);
      return id.length > 30 ? `${id.slice(0, 14)}…${id.slice(-10)}` : id;
    }

    function SessionManagerPanel() {
      const [state, setState] = useState({ loading: true, error: null, data: null });
      const [showArchived, setShowArchived] = useState(true);
      const [busy, setBusy] = useState(null);
      const [selected, setSelected] = useState(() => new Set());
      const [notice, setNotice] = useState(null);

      const refresh = useCallback(() => {
        setState(previous => ({ ...previous, loading: true, error: null }));
        api('list')
          .then(data => {
            setState({ loading: false, error: null, data });
            setSelected(previous => {
              const alive = new Set((data.sessions ?? []).map(row => row.id));
              const next = new Set([...previous].filter(id => alive.has(id)));
              return next;
            });
          })
          .catch(error => setState({ loading: false, error: String(error.message || error), data: null }));
      }, []);

      useEffect(() => { refresh(); }, [refresh]);

      const rows = useMemo(
        () => (state.data?.sessions ?? []).filter(row => showArchived || !row.archived),
        [state.data, showArchived],
      );

      const toggle = useCallback((id) => {
        setSelected(previous => {
          const next = new Set(previous);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      }, []);

      const run = useCallback((action, ids, label) => {
        if (ids.length === 0) return;
        if (action === 'delete' && !window.confirm(`确定永久删除 ${ids.length} 个会话？\n删除后无法恢复（日志文件会被移除）。`)) return;
        setBusy(label);
        setNotice(null);
        api(action, { sessionIds: ids })
          .then(result => {
            setNotice(
              `${action === 'delete' ? '删除' : action === 'archive' ? '归档' : '恢复'}：成功 ${result.succeeded}，失败 ${result.failed}`
              + (result.failed > 0 ? `\n${result.results.filter(r => !r.ok).map(r => `${r.id}: ${r.error}`).join('\n')}` : ''),
            );
            refresh();
          })
          .catch(error => setState(previous => ({ ...previous, error: String(error.message || error) })))
          .finally(() => setBusy(null));
      }, [refresh]);

      const selectedRows = rows.filter(row => selected.has(row.id));
      const allSelected = rows.length > 0 && selectedRows.length === rows.length;

      return h('div', { style: styles.root },
        h('div', { style: styles.bar },
          h('button', { type: 'button', style: styles.button, onClick: refresh, disabled: state.loading },
            state.loading ? '刷新中…' : '刷新'),
          h('label', { style: { ...styles.muted, display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' } },
            h('input', {
              type: 'checkbox', checked: allSelected,
              onChange: () => {
                if (allSelected) setSelected(new Set());
                else setSelected(new Set(rows.map(row => row.id)));
              },
            }),
            '全选'),
          h('label', { style: { ...styles.muted, display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' } },
            h('input', {
              type: 'checkbox', checked: showArchived,
              onChange: event => setShowArchived(event.target.checked),
            }),
            '显示已归档'),
        ),
        h('div', { style: styles.batch },
          h('span', { style: styles.muted }, `已选 ${selectedRows.length}`),
          h('button', {
            type: 'button', style: styles.button, disabled: busy !== null || selectedRows.length === 0,
            onClick: () => run('archive', selectedRows.map(row => row.id), 'batch-archive'),
          }, busy === 'batch-archive' ? '归档中…' : '批量归档'),
          h('button', {
            type: 'button', style: styles.button, disabled: busy !== null || selectedRows.length === 0,
            onClick: () => run('unarchive', selectedRows.map(row => row.id), 'batch-unarchive'),
          }, busy === 'batch-unarchive' ? '恢复中…' : '批量恢复'),
          h('button', {
            type: 'button', style: { ...styles.button, ...styles.danger }, disabled: busy !== null || selectedRows.length === 0,
            onClick: () => run('delete', selectedRows.map(row => row.id), 'batch-delete'),
          }, busy === 'batch-delete' ? '删除中…' : '批量删除'),
        ),
        state.data !== null
          ? h('div', { style: styles.muted },
            `共 ${state.data.total} · 已归档 ${state.data.archivedCount} · 运行中 ${state.data.liveCount}`)
          : null,
        state.error !== null ? h('div', { style: styles.error }, state.error) : null,
        notice !== null ? h('div', { style: styles.notice }, notice) : null,
        h('div', { style: styles.list },
          rows.length === 0 && !state.loading
            ? h('div', { style: styles.muted }, '没有会话')
            : rows.map(row => h('div', { key: row.id ?? Math.random(), style: styles.row },
              h('input', {
                type: 'checkbox', checked: selected.has(row.id), onChange: () => toggle(row.id),
                'aria-label': `select ${row.id}`,
              }),
              h('div', { style: { minWidth: 0 } },
                h('div', { style: styles.title, title: row.title ?? undefined },
                  row.title || '(未命名会话)'),
                h('div', { style: styles.id, title: row.id }, shortId(row.id)),
                h('div', { style: styles.meta },
                  formatTime(row.createdAt),
                  h('span', { style: styles.badge }, row.live ? '运行中' : '历史'),
                  row.archived ? h('span', { style: styles.badge }, '已归档') : null,
                ),
              ),
              h('div', { style: { display: 'flex', gap: 4 } },
                row.archived
                  ? h('button', {
                    type: 'button', style: styles.button, disabled: busy !== null,
                    onClick: () => run('unarchive', [row.id], `unarchive:${row.id}`),
                  }, '恢复')
                  : h('button', {
                    type: 'button', style: styles.button, disabled: busy !== null,
                    onClick: () => run('archive', [row.id], `archive:${row.id}`),
                  }, '归档'),
                h('button', {
                  type: 'button', style: { ...styles.button, ...styles.danger }, disabled: busy !== null,
                  onClick: () => run('delete', [row.id], `delete:${row.id}`),
                }, '删除'),
              ),
            )),
        ),
      );
    }

    return {
      name: 'dsh-plugin-session-manager',
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
          { name: 'sidebar.panellist', id: PANEL_ID, order: 60, label: () => '会话' },
          () => h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true },
            h('path', { d: 'M2 3h12v2H2V3zm0 4h12v2H2V7zm0 4h8v2H2v-2z' })),
        ));
        ctx.slots.inject('main', () => ctx.slots.register(
          { name: 'main', key: PANEL_ID },
          () => h(SessionManagerPanel),
        ));
      },
    };
  },
});
