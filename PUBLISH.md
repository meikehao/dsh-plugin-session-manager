# 发布指南

本目录是一个可公开发布的 DSH（DeepSeek Harness）插件包。

| 项目 | 值 |
|------|-----|
| npm 包名 | `dsh-plugin-session-manager` |
| 版本 | `1.0.0` |
| 仓库 | https://github.com/meikehao/dsh-plugin-session-manager |
| 分发包 | `dist/dsh-plugin-session-manager-1.0.0.tgz`（约 11 KB，不进 git） |
| 许可证 | MIT |
| DSH 版本要求 | `>=0.2.0` |

---

## 当前状态

- [x] 代码已推送到 GitHub（`main` 分支）
- [x] 插件市场索引 `docs/plugin-index.json` 已通过 DSH 官方 `parseMarketIndex` 校验
- [ ] GitHub Release `v1.0.0`（需在网页上传 tgz）
- [ ] npm 发布（可选）

---

## 方式一：GitHub 仓库安装（已可用）

仓库已经可以安装：

```bash
dsh plugin --profile desktop install_bundle https://github.com/meikehao/dsh-plugin-session-manager
```

> 安装 git 源需要本机有 git；pnpm 会从仓库拉取。

## 方式二：GitHub Release + tgz

1. 打开 https://github.com/meikehao/dsh-plugin-session-manager/releases/new
2. Tag 填 `v1.0.0`，标题填 `v1.0.0`
3. 上传 `dist/dsh-plugin-session-manager-1.0.0.tgz`
4. 发布

用户安装：

```bash
dsh plugin --profile desktop install_bundle https://github.com/meikehao/dsh-plugin-session-manager/releases/download/v1.0.0/dsh-plugin-session-manager-1.0.0.tgz
```

## 方式三：加入 DSH 插件市场（Discover）

1. 把 `docs/plugin-index.json` 部署到公网：
   - GitHub Pages：仓库 Settings → Pages → 选择 main 分支 `/docs` 目录，
     之后索引地址为 `https://meikehao.github.io/dsh-plugin-session-manager/plugin-index.json`
   - 或直接用 raw 地址
2. 用户启用市场 bundle：
   ```bash
   dsh plugin --profile desktop install_bundle @deepseek-ai/dsh-experimental-plugin-market-bundle
   ```
3. 在 DSH 设置 → 插件市场索引里加入上面的 URL
4. 在「发现」页搜索 `Session Manager` 安装

> 索引里的 `versions[].source` 目前是 `git` 源，`commit` 必须是真实提交 SHA。
> 若改用 npm 分发，把 source 改为 `{ "type": "npm" }`，并让 `version` 与 npm 上的版本一致。

## 方式四：发到 npm（可选）

```bash
cd dsh-skins/dsh-session-manager
npm login
npm publish --access public
```

发布后安装：`dsh plugin --profile desktop install_bundle dsh-plugin-session-manager`

---

## 发布前检查清单

- [x] `package.json` 的 `repository` / `homepage` / `bugs` 指向真实仓库
- [x] README 使用新包名
- [x] 索引通过官方校验
- [ ] 版本号递增（已发布版本不能重复发布）
- [ ] 重新打包：`npm pack --pack-destination ./dist`
- [ ] 索引里的 `publishTimestamp` 与 `versions[].version` 与发布内容一致
- [ ] 索引里的 git `commit` 改成真实 SHA
