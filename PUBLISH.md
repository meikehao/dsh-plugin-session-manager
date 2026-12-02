# 发布指南

本目录是一个可公开发布的 DSH（DeepSeek Harness）插件包。

| 项目 | 值 |
|------|-----|
| npm 包名 | `dsh-plugin-session-manager` |
| 版本 | `1.0.0` |
| 分发包 | `dist/dsh-plugin-session-manager-1.0.0.tgz`（约 11 KB） |
| 许可证 | MIT |
| DSH 版本要求 | `>=0.2.0` |

包名可用性已确认：`dsh-plugin-session-manager` 在 npm 上不存在（404），可以直接发布。
索引文件 `docs/plugin-index.json` 已通过 DSH 官方 `parseMarketIndex` 校验。

---

## 方式一：发布到 npm（推荐）

```bash
cd dsh-skins/dsh-session-manager
npm login                # 登录你的 npm 账号
npm publish --access public
```

发布后，任何人可以这样安装：

```bash
dsh plugin --profile desktop install_bundle dsh-plugin-session-manager
```

或在 DSH 的插件管理页面里按包名安装。

---

## 方式二：GitHub 仓库 + Release

```bash
cd dsh-skins/dsh-session-manager
git init
git add .
git commit -m "feat: DSH session manager plugin"
git branch -M main
git remote add origin https://github.com/<你的账号>/dsh-plugin-session-manager.git
git push -u origin main
```

然后在 GitHub 上创建 Release，上传 `dist/dsh-plugin-session-manager-1.0.0.tgz`。
用户可以直接从 Release 安装：

```bash
dsh plugin --profile desktop install_bundle https://github.com/<账号>/dsh-plugin-session-manager/releases/download/v1.0.0/dsh-plugin-session-manager-1.0.0.tgz
```

> 发布后请把 `package.json`、`docs/plugin-index.json`、README 中的
> `github.com/mike/...` 替换成你的真实账号地址。

---

## 方式三：加入 DSH 插件市场（Discover）

DSH 的实验性插件市场支持自定义索引：

1. 把 `docs/plugin-index.json` 部署到公网可访问的地址，例如：
   - GitHub Pages：`https://<账号>.github.io/dsh-plugin-session-manager/plugin-index.json`
   - 或仓库 raw 文件地址
2. 用户需要启用市场 bundle：
   ```bash
   dsh plugin --profile desktop install_bundle @deepseek-ai/dsh-experimental-plugin-market-bundle
   ```
3. 在 DSH 设置 → 插件市场索引里添加上面的 URL
4. 在「发现」页搜索 `Session Manager` 即可安装

如果希望进入 DSH 官方市场，需要向 DeepSeek Harness 官方仓库提 PR，把包提交到官方索引。

---

## 方式四：直接分享 tgz 文件

把 `dist/dsh-plugin-session-manager-1.0.0.tgz` 发给别人，对方执行：

```bash
dsh plugin --profile desktop install_bundle file:<下载路径>/dsh-plugin-session-manager-1.0.0.tgz
```

---

## 发布前检查清单

- [ ] `package.json` 的 `author`、`repository`、`homepage`、`bugs` 换成真实信息
- [ ] README 里的仓库地址换成真实地址
- [ ] 版本号递增（已发布过的版本不能重复发布）
- [ ] 重新打包：`npm pack --pack-destination ./dist`
- [ ] 索引里的 `publishTimestamp` 更新为发布时间（Unix 秒）
- [ ] 索引里的 `versions[].version` 与包版本一致
