# 分支管理规则

> 本文件来源于 AGENTS.md 的「分支管理规则」章节。

## 一、Git 分支策略

采用 **迭代分支** 策略：

```
main                    ← 稳定发布分支
├── iteration/{迭代名}   ← 迭代主分支
│   ├── feat/{子任务名}   ← 功能开发分支
│   ├── feat/{子任务名}
│   └── fix/{问题描述}    ← 迭代内修复分支
└── hotfix/{描述}        ← 紧急修复分支
```

**分支命名规范：**

| 分支类型 | 命名格式                             | 示例                                     |
| -------- | ------------------------------------ | ---------------------------------------- |
| 迭代分支 | `iteration/{迭代名}`                 | `iteration/edge`                         |
| 功能分支 | `iteration/{迭代名}/feat/{子任务名}` | `iteration/edge/feat/bookmark-search`    |
| 修复分支 | `iteration/{迭代名}/fix/{简短描述}`  | `iteration/edge/fix/bookmark-null-check` |
| 紧急修复 | `hotfix/{简短描述}`                  | `hotfix/login-crash`                     |

## 二、分支生命周期

```
创建迭代分支 → 创建功能分支 → 代码评审 → 合并至迭代分支 → 迭代验收 → 合并至main
```

**合并规则：**

- 功能分支 → 迭代分支：PR+代码评审通过后合并
- 迭代分支 → main：迭代验收通过后合并
- hotfix → main：紧急评审后直接合并
- hotfix → 迭代分支：同步cherry-pick

## 三、文档分支管理

当已验收的变更需要维护和更新时，旧版本文档以快照形式保留：

**文档分支规则：**

1. **功能开发期**：文档在变更目录下持续迭代，不产生版本快照
2. **变更验收后**：该版本的文档即为主版本
3. **维护更新启动时**：在 `openspec/archive/{变更名}/` 下创建版本快照目录

**文档版本目录结构：**

```
openspec/
├── changes/{变更名}/                    ← 当前活动版本
│   ├── proposal.md
│   ├── design.md
│   └── specs/
│       └── ...
└── archive/{变更名}/                    ← 归档快照
    └── v1.0/                            ← 旧版本文档快照
        ├── proposal.md
        ├── design.md
        └── specs/
            └── ...
```

**文档分支操作流程：**

1. 维护更新启动 → 将当前设计文档复制到 `openspec/archive/{变更名}/v{版本号}/` 快照
2. 在 `tasks.md` 中记录本次更新的变更摘要（含 Spec Delta）
3. 基于快照修改当前活动文档
4. 快照目录仅保留最近 3 个版本，更旧的归档为压缩包

> 归档自动化命令见 [doc-governance.md](./doc-governance.md) 的「归档自动化」章节。

## 四、分支清理

| 时机                 | 操作                  |
| -------------------- | --------------------- |
| 功能分支合并后       | 立即删除功能分支      |
| 迭代分支合并至main后 | 保留1周后删除迭代分支 |
| hotfix合并后         | 立即删除hotfix分支    |

## 五、冲突处理

- 合并前确保本地分支已 rebase 目标分支的最新代码
- 文档冲突优先使用活动版本内容，旧版本快照的内容仅做参考
- 大型冲突需相关开发者一起解决，不得单方面覆盖

## 六、Git Commit 约束

Commit 信息按 AGENTS.md 的「Commit 规范」执行，强制使用中文。

## 七、推送约束（严禁 force-push）

**禁令**：任何分支（含 `main` / `vite` / 迭代与功能分支）一律禁止 `--force` / `-f` / `--force-with-lease` 推送——**远端历史只进不改**。本仓对 force 家族**零例外**。

**为什么 `--force-with-lease` 也禁用**：它仅校验「远端 = 本机 remote-tracking 缓存」，缓存一致时照样覆盖远端历史——只要推送方 fetch 过最新远端，lease 校验必然通过。2026-10-28 的两次事故中，推送方均持有最新缓存，lease 无法阻止任何覆盖。「lease 可保护远程」是误解，不作为豁免理由。

**理由**：双平台（gitee + github）+ 多会话并行开发下，force-push 会用本机历史**覆盖他人已推送的提交**。2026-10-28 曾连续两次发生：并行会话 force-push 覆盖远端 `vite`，导致另一会话刚推送的提交从远端消失，需人工 `fetch + merge` 抢救重推。

**正确做法（本地落后或分叉时）**：

1. `git fetch all`（或 `git fetch <remote>`）
2. `git merge all/<分支>`，解冲突并过门禁
3. 重新 `git push`——此时为快进推送，正常放行

**机械门禁**：`.husky/pre-push` 内置非快进检测——远端 ref 已存在且本地 sha 不包含远端 sha 时直接拒绝（新建/删除远端分支除外），任何人、任何会话一视同仁；绕过仅剩 `--no-verify`，按仓规同样禁用。

**平台侧建议（人工可选）**：gitee / github 仓库设置中为 `main`、`vite` 开启分支保护（禁止 force-push 与直接推送），作为服务器端第二道闸。

## 八、大文件入库禁令（机械校验强制拦截）

**禁令**：任何 ≥50MB 的文件禁止进入提交；构建产物型二进制（`.node` / `.exe` / `.dll` / `.so` / `.dylib` / `.wasm` 等）一律不入库，由 `.gitignore` 拦截 + 打包期按目标平台现场生成。

**历史事故（2026-12-19）**：Rust 构建产物 `yuna_natives.win32-x64.node`（142MB）经 stash 工作区快照往返混入 `af6013296` 正式提交。`.gitignore` 规则虽已于前一日加入，但 stash pop 后文件重回工作区，又被一次大范围 add 带入——单靠 `.gitignore` 无法拦截此类路径。Gitee 无文件大小限制，静默收下；GitHub 因 100MB 上限拒收后续整段推送（`! [remote rejected] pre-receive hook declined`），且 blob 已进入共享历史，无法在不改历史（违反禁 force-push）的前提下移除，导致 github/vite 长期停摆。

**机械门禁**：

1. `scripts/check-large-files.mjs`：扫描 git 暂存区全部待提交条目，单文件 ≥50MB 即输出明细并退出码 1；已挂进 `pnpm run rules:check` 与 `.husky/pre-commit`，任何人、任何会话一视同仁
2. 阈值取 50MB：低于 GitHub 100MB 硬限制的一半，留出余量；`.git`/`node_modules`/`build`/`dist` 等不入库路径天然不在暂存区，无需豁免名单

**误提交后的处置（历史已含大文件时）**：禁止本机 filter-repo 后强推（违反第七章）。可行路径：① 该文件后续提交已删除且 Gitee 为权威远端时，GitHub 分支暂缓推送并登记待办；② 确需彻底清除时，由用户显式授权后对**未推送区段**重写，并评估双远端哈希分叉的同步成本。
