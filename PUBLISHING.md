# 发布说明（dsh-tool-budget）

这份说明回答一个问题：**怎么把这个插件放上 GitHub 并进入 DSH 插件市场**。

当前状态：代码、清单、目录条目、tarball 都已就绪，缺的只有「你本人的 GitHub 凭据」这一步。

---

## 0. 现在有什么

| 产物 | 位置 |
| --- | --- |
| 插件源码与清单 | `index.js`、`package.json`、`cordis.patch.yml`、`locale/`、`icon.svg` |
| 可发布 tarball | `market/dsh-tool-budget-0.2.0.tgz` |
| 市场目录条目模板 | `market/entry.yml` |
| 市场文案（卡片 / PR 正文） | `market/promo.md` |
| 一键填充仓库信息 | `market/prepare.mjs <你的用户名>` |

`package.json` 已具备市场硬性门槛：`dsh.bundle.patch`、`engines.dsh`、`keywords: dsh-plugin`、`license`、中英文 `meta.title` / `meta.description`。

---

## 1. 建仓库（网页，约 30 秒）

已打开的 GitHub 首页 → 右上角 **+** → **New repository**，按下表填：

| 字段 | 值 |
| --- | --- |
| Repository name | `dsh-tool-budget` |
| Description | 见下方「仓库描述」 |
| Visibility | Public（市场只收录公开仓库） |
| Initialize | **全部不勾**（不要 README / .gitignore / license，否则后面上传会冲突） |

建完在仓库页点 **⚙ Settings → Topics**，加：

```
dsh-plugin   deepseek-harness   dsh   token   context   tools   reasoning-effort
```

**仓库描述（直接复制）**

```
Hides the tool groups a task does not need and picks a reasoning effort per request, so unused tool schemas stop costing prompt tokens. 69% average reduction measured over 20 representative tasks.
```

---

## 2. 上传代码（两条路，选一条）

### 路线 A：网页拖拽（不需要 token）

在仓库页点 **Add file → Upload files**，把 `plugins/dsh-tool-budget/` 目录**里面的**这些东西拖进去：

```
package.json  cordis.patch.yml  index.js  icon.svg  README.md  LICENSE  locale/  test/  market/
```

> `test/catalog.fixture.json` 有 222 KB，是基准测试用的真实工具目录快照。不想传就跳过 `test/`，插件本身不依赖它。

Commit message 填 `feat: initial release v0.2.0`，点 **Commit changes**。

### 路线 B：给我一个 token（我全自动）

1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
2. Repository access：**Only select repositories** → 选 `dsh-tool-budget`
3. Permissions：**Contents = Read and write**、**Pull requests = Read and write**
4. Expiration：**7 days**
5. 把 token 发我

我拿到后会用 GitHub REST API（`api.github.com` 在当前网络可达）完成：建仓库 → 提交全部文件 → 建 v0.2.0 Release 并挂 tarball → fork `awesome-dsh-plugin` → 提交目录条目 → 开 PR。用完你可以立刻把这枚 token 删掉。

---

## 3. 打 Release（可选但推荐）

仓库页右侧 **Releases → Create a new release**：

| 字段 | 值 |
| --- | --- |
| Tag | `v0.2.0` |
| Title | `v0.2.0 — first release` |
| Attach | `market/dsh-tool-budget-0.2.0.tgz` |

**Release notes**

```markdown
Hidden tool groups per task, 69.2% average reduction across 20 representative tasks.
Reasoning effort selected per request (default low), written through the session's own
model selection. Dispatch guard returns a self-rescue denial for genuinely hidden tools.
Fails open; ships tool_budget and /toolbudget.
```

---

## 4. 进市场目录

DSH 没有官方审核制市场。唯一入口是给 [`awesome-dsh-plugin`](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 提 PR：

1. fork 那个仓库
2. 新建 `data/plugins/<你的用户名>__dsh-tool-budget.yml`，内容用 `market/entry.yml`，把 `<owner>` 换成你的用户名、填好图标（GitHub 上的位图 URL，SVG 不被接受）
3. 提交 PR，正文用 `market/promo.md` 里的段落

收录条件：仓库创建满 24 小时、有可运行代码、打了 `dsh-plugin` topic、`dsh.bundle.patch` 存在。

> 收录 ≠ 审核 ≠ 安全背书。市场代码不读 `dsh.compatibility`，兼容性看 `engines.dsh`。

---

## 5. 想先在自己机器上装

```sh
cd 仓库目录
pnpm pack --pack-destination market
```

然后 DSH → **插件 → 添加插件** → 选这个目录（或 tarball）。

---

## 6. 本机网络与工具的真实状态（2026-12-14 实测）

排查过程中确认的事实，供以后参考：

| 项 | 状态 |
| --- | --- |
| `git` | 可用，`2.56.0.windows.4.niugit`，来自 dsh-ops 自带工具链，**只在 DSH 的 bash PATH 里**，PowerShell 看不到 |
| `gh` | 未安装 |
| GitHub 凭据 | **无**（无 token / 无 `.git-credentials` / 无 SSH key / 凭据管理器里也没有） |
| 浏览器访问 github.com | 正常，账号已登录 |
| 命令行访问 github.com | 被阻断：直连真实 IP 返回 000；Watt Toolkit 的反代 `127.0.0.1:443` 能返回 200，但它没有把 `github.com` 写进 hosts |
| 改 hosts | 需要管理员权限，当前会话写不进去（审批提示已禁用，不能提权） |
| `api.github.com` | 时通时断，取决于 hosts 当时是否指向反代 |

结论：**命令行发布这条路要等两件事之一**——Watt Toolkit 里手动开一次 GitHub 加速（它会以管理员权限写 hosts），或给我一个 token 让我走 API。
