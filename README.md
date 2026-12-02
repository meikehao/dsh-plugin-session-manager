# dsh-plugin-session-manager

DeepSeek Harness 会话管理插件：在侧边栏提供图形界面，显示会话标题，支持单个/批量归档、恢复和永久删除。

## 安装

```bash
dsh plugin --profile desktop install_bundle dsh-plugin-session-manager
```

或从本地目录 / tgz 安装：

```bash
dsh plugin --profile desktop install_bundle file:<插件目录或 tgz 的绝对路径>
```

安装后刷新页面，侧边栏出现「会话」标签。

## 界面

安装并启用后**刷新页面**，左侧边栏底部会多出一个「会话」标签：

- 每行显示：**会话标题**、会话 id、创建时间、状态（运行中/历史、已归档）
- 单个操作：「归档」「恢复」「删除」
- 批量操作：
  - 每行左侧勾选框，顶部「全选」
  - 「批量归档」「批量恢复」「批量删除」
- 「显示已归档」开关、「刷新」
- 删除会二次确认；删除结果逐条显示成功/失败

### 归档 vs 删除

| 操作 | 效果 | 可恢复 |
|------|------|--------|
| 归档 | 从所有会话列表隐藏，保留 JSONL 日志 | ✅ 「恢复」 |
| 删除 | 移除存储目录（`<root>/<project>/<session>/`），永久消失 | ❌ |

删除后，DSH 的会话搜索索引会在下次查询时自动清理对应行。**运行中的会话不能删除**，需先停止。

## Agent 工具

```js
session_manager({ action: 'list' })
session_manager({ action: 'list', includeArchived: false })
session_manager({ action: 'archive', sessionId: '<id>' })
session_manager({ action: 'archive', sessionIds: ['<id1>', '<id2>'] })
session_manager({ action: 'unarchive', sessionIds: ['<id1>'] })
session_manager({ action: 'delete', sessionId: '<id>' })        // 永久删除
session_manager({ action: 'delete', sessionIds: ['<id1>', '<id2>'] })
```

## Host Web 路由

| 请求 | 说明 |
|------|------|
| `GET /session-manager?action=list` | 会话表（含 `title`） |
| `POST /session-manager?action=archive` | body `{ sessionId? , sessionIds?, stopActivity? }` |
| `POST /session-manager?action=unarchive` | body `{ sessionId / sessionIds }` |
| `POST /session-manager?action=delete` | body `{ sessionId / sessionIds }` |

## 实现

- `lib/host.js`：Host 插件，注册 `session_manager` 工具与 `/session-manager` 路由
  - 标题：live 用 `ctx.sessionTitle.get()`；历史会话读持久化日志中的 `session/title` 事件
  - 删除：按 JSONL 后端路径规则定位 `<root>/<projectKey>/<sessionId>/`，校验在 root 内后 `rm -r`
  - 删除 live 会话会被拒绝
- `lib/panel.js`：Client 模块，注册 `sidebar.panellist`（「会话」标签）与 `main` 面板

## 开发

以 `file:` 安装时，修改源文件后需重新安装以刷新 profile 副本：

```
plugin_manager { action: 'remove_bundle', target: '@dsh-eac/session-manager' }
plugin_manager { action: 'install_bundle', target: 'file:<插件目录绝对路径>' }
```

注意：DSH 对**已安装包的入口模块**有 import 缓存，替换实现时应改动入口文件名（本插件用 `host.js` / `panel.js` 正是为此），否则运行中的 Host 仍执行旧代码。Client 改动需刷新页面。

## License

MIT
