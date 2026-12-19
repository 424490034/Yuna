# 团队协作指南与双平台托管

> 本文件来源于 AGENTS.md 的「规范治理与文档治理规则 → 七、双平台托管策略」与「八、团队协作指南」章节。本章属于**操作手册**，非编码规范，新人 onboarding 与推送配置时参考。

## 一、双平台托管策略（GitHub + Gitee）

本项目同时托管于 GitHub 与 Gitee，采用镜像推送策略，但 CI 门控严格程度不同。

### 1.1 远程仓库配置

- `gitee` → `https://gitee.com/xl424490034/yuan-platform.git`（国内访问）
- `github` → `https://github.com/424490034/yuan-platform.git`（CI 主平台）
- `all` → 上述两者的聚合 push url（一次 push 两边都推）

### 1.2 推送规范（双向同步）

> 项目要求 **GitHub 与 Gitee 的代码始终一致**。`git push all` / `pnpm push` 会在推送前自动拉取两侧、检测分叉并统一，推送后校验双端一致。

- 日常推送：`git push all` / `pnpm push`（双向同步后同时推 GitHub 与 Gitee）
- 单平台推送：`pnpm push github` / `pnpm push gitee`（同步后仍推两侧，保证双端一致）
- Tag 推送：`git push all --tags` / `pnpm push --tags`
- 紧急绕过：`pnpm push --no-sync`（跳过同步/校验，仅推指定目标，**会破坏双端一致**，仅限应急）

### 1.3 CI 门控差异（Gitee 放宽、GitHub 严格）

| 门控机制                           | GitHub（严格）             | Gitee（放宽）     |
| ---------------------------------- | -------------------------- | ----------------- |
| `.github/workflows/docs-lint.yml`  | ✅ 自动执行，阻断不通过 PR | ❌ 不读取，不执行 |
| `.github/workflows/test.yml`       | ✅ 自动执行                | ❌ 不执行         |
| `.github/PULL_REQUEST_TEMPLATE.md` | ✅ 自动填充 PR 描述        | ❌ 不读取         |
| `.github/ISSUE_TEMPLATE/*.md`      | ✅ Issue 模板可用          | ❌ 不读取         |
| 分支保护 + 状态检查                | ✅ 必须通过 docs-lint/test | ❌ 无强制         |

**约束**：

- **GitHub 为 CI 强制平台**：所有 PR 必须通过 `docs-lint` 与 `test` 状态检查方可合并
- **Gitee 由 Husky 本地强制**：通过 `.husky/pre-commit` 在提交前自动执行 `check:gate`（指纹一致跳过，否则 `check:fast` 增量校验），未通过则阻止提交
- `.github/` 目录配置在 Gitee 虽不生效，但保留不删除（便于平台切换与未来 GitHub 优先策略）

### 1.4 服务端镜像（GitHub → Gitee，保险层）

`pnpm push` 的本地同步只覆盖本机推送。为避免**其他机器 / 网页端直接推送到 GitHub 而 Gitee 未同步**，配置了 GitHub Actions 镜像 workflow（`.github/workflows/sync-gitee.yml`）：

- 触发条件：GitHub 收到任意分支 push 后，自动将全部分支与标签镜像到 Gitee
- 前置条件：在 GitHub 仓库 **Settings → Secrets and variables → Actions** 中添加 `GITEE_TOKEN`（Gitee 私人令牌，需 `projects` 写入权限）
- 未配置 `GITEE_TOKEN` 时该 job 会跳过并给出 warning，不影响其他 CI

## 二、团队协作指南

团队成员 clone 仓库后，执行一条命令完成全部初始化：

```bash
# 一键初始化（环境检查 + 依赖安装 + 远程配置 + Husky 启用）
pnpm run setup
```

`setup` 脚本会自动完成：

1. 检查 Node.js（>= v24.13.0）与 pnpm（>= 10.28.2）版本
2. 执行 `pnpm run install:all` 安装依赖（含 native 模块编译）
3. 执行 `pnpm run download:binaries` 下载运行时二进制（uv / node / ncmdump-go；ffmpeg/ffprobe 不再随包分发，由 Filee 转换内核按需安装）
4. 交互式配置 `gitee` / `github` / `all` 三个远程（提供默认值，回车即可）
5. 启用 Husky git hooks（提交前自动校验）
6. 安装 git push 智能拦截（可选）

### 2.1 环境要求

| 工具    | 版本要求    | 说明                                       |
| ------- | ----------- | ------------------------------------------ |
| Node.js | `>=24.13.0` | 见 `.nvmrc`，使用 `nvm use` 自动切换       |
| pnpm    | `>=10.28.2` | 见 `package.json` 的 `packageManager` 字段 |

### 2.2 Git 代理配置（按需，推送 GitHub 时自动处理）

国内访问 GitHub 需走代理，使用智能推送脚本（`pnpm push`）会自动处理代理设置与重置，无需手动操作。

如需手动管理代理：

```bash
pnpm run proxy:set              # 设置代理（默认端口 10808）
pnpm run proxy:set -- --port 7890  # 自定义端口
pnpm run proxy:reset            # 重置代理
pnpm run proxy:status           # 查看代理状态
```

### 2.3 本地提交门控（Husky）

项目通过 Husky 在 `.husky/pre-commit` 中强制执行本地校验（`pnpm run check:gate`）：

- **指纹跳过**：以“上次通过时 HEAD 为基线的变更文件内容哈希”为指纹，指纹一致直接放行
  （`git commit` 只移动 HEAD 不改工作区，并行任务分开 commit 时后续提交无需重复检查）
- **rules:changed**：仅检查本次变更文件的注释溯源
- **docs:lint**：检查文档完整性（阻断 error）
- **lint:changed**：改动文件 ESLint

任一校验未通过，git commit 会被阻止。这是**双平台通用的本地门控**，确保无论推送到 GitHub 还是 Gitee，代码质量都有保障。

> pre-commit 不做全量类型检查；pre-push 会执行 `typecheck:serial` 全量 + `rules:check` 全量兜底，CI 另有全量矩阵。
> 本地全量门禁为低内存模式：默认最多 2 路并发、可用内存不足自动降串行、全量 lint 分片执行（详见 `docs/rules/development.md` 第七章）。
> 如果需要紧急跳过（不建议），可使用 `git commit --no-verify`，但 PR 评审时会被拦截；强制重跑门禁可用 `pnpm run check:gate -- --force`。

### 2.4 智能推送（推荐）

```bash
pnpm push                 # 双向同步 + 推送两边（默认）
pnpm push github          # 双向同步 + 推送两边（GitHub 自动设置/重置代理）
pnpm push gitee           # 双向同步 + 推送两边（GitHub 腿走代理）
pnpm push github main     # 双向同步 main 分支 + 推送两边
pnpm push github --port 7890  # 自定义代理端口
pnpm push --tags          # 同步并推送标签到两边
pnpm push --no-sync       # 紧急：跳过同步/校验，仅推指定目标（会破坏双端一致）
```

> 💡 智能推送默认执行「双向同步」三阶段：**① 拉取 github/gitee 检测分叉并自动 merge 统一 → ② 推送到两个远程（无论指定 all/github/gitee 都推两边）→ ③ 重新拉取校验 `github/<分支> == gitee/<分支> == 本地`**。
>
> 分叉自动处理策略：某侧领先本地或分叉时自动 `git merge --no-edit` 合并（不重写历史、无需强推），合并冲突则回滚并提示。
>
> 💡 `pnpm push` 推 GitHub 时会自动：设置代理 → 推送 → 重置代理（无论成功失败都重置），无需手动操作。

### 2.5 git push 自动拦截（可选）

安装后 `git push` 会自动转为 `pnpm push`，无需改变使用习惯：

```bash
pnpm run setup:alias      # 安装（会询问确认）
pnpm run setup:unalias    # 卸载
```

安装后效果（需重启终端）：

- `git push` → 自动转为 `pnpm push`（**仅在本项目内生效**，其他项目不受影响）
- `git push github` / `git push gitee` → 同步后仍推送两边（保证双端一致）
- `git commit` / `git pull` 等其他命令不受影响
- 可通过 `git.exe push` 或 `command git push` 绕过（紧急情况）

> 🔒 **隔离保障**：拦截函数通过双重校验确保仅在本项目内生效：
>
> 1. 必须在 git 仓库内（`git rev-parse --show-toplevel`）
> 2. 仓库根目录必须存在 `scripts/smart-push.mjs`（本项目特征文件）
>
> 其他项目即使有 `package.json` 且含 `push` 字段也不会被拦截。

### 2.6 手动推送（兼容方式）

```bash
git push all              # 两边都推
git push github           # 仅推 GitHub
git push gitee            # 仅推 Gitee
git push all --tags       # 推送标签
```

> ⚠️ 原生 `git push`（未走 `pnpm push`）**不执行双向同步与一致性校验**，单侧推送可能导致双端分叉。日常请优先使用 `git push all` 或 `pnpm push`；若必须单侧推送，建议随后补一次 `pnpm push` 恢复双端一致（GitHub 侧也会由服务端镜像自动补齐）。
