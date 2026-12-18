# 流程规范索引

> 本目录存放项目「流程类」规范文档。根目录 [`AGENTS.md`](../../AGENTS.md) 仅保留核心编码规范（项目概览、Coding Style、Never、Commit），流程类规则全部拆分到本目录，按需引用。

## 文件清单

| 文件 | 内容 | 何时引用 |
| ---- | ---- | -------- |
| [requirements.md](./requirements.md) | 需求管理规则 + 需求评审规则（用户故事、AC、需求追问 5 维度、变更管理、评审检查清单） | 撰写 proposal.md、需求评审、`/spec` Phase 0~1 |
| [governance.md](./governance.md) | 角色与门控、用户评审门控、技术选型约束、治理模式（auto/hybrid/manual 单一定义源） | 变更启动选模式、设计评审门控、`/spec` Phase 4 |
| [iteration.md](./iteration.md) | 迭代管理规则（迭代/子任务定义、目录结构、生命周期、进度跟踪、回顾） | 新建变更目录、tasks.md 维护、变更回顾 |
| [development.md](./development.md) | 开发流程规则（开发前检查、测试策略（核心文件必须有测试）、ide yuna 调试与上下文缓存验证、轻量变更路径 hotfix/tweak/solution、阻塞升级） | 子任务启动开发、测试编写、ide yuna 改动调试与验证、判定轻量变更 |
| [branch.md](./branch.md) | 分支管理规则（迭代分支策略、命名规范、生命周期、文档分支、冲突处理、推送约束） | 创建分支、PR 合并、文档快照、force-push 禁令 |
| [review-acceptance.md](./review-acceptance.md) | 代码评审规则 + 验收规则（PR 规范、审查清单、功能验收、技术债生命周期、DoD） | 提交 PR、代码审查、功能验收、登记技术债 |
| [idea-preflight.md](./idea-preflight.md) | Idea 工作流前置门禁（对照基线表、搬运方式判定、不可公开资产的对等开发替代、对照检查 C1~C7 与复查回路、CDP 验证项追加） | 任何 Idea 变更进入 build 前、任务勾选前、verify 追加实机验证项时 |
| [omp-rust-sync.md](./omp-rust-sync.md) | Rust 内置同步规则（版本固定、复制范围、命名映射、脱敏与许可证、Windows/Linux 构建链路、验收命令、禁止事项） | 同步 `rust/ide` 上游原生源码、执行 `rust:sanitize` 门禁 |
| [doc-governance.md](./doc-governance.md) | 规范治理与文档治理（规范源唯一性、PR 文档同步门控、文档分级、docs:status/archive/knowledge 命令、.pulse.yaml） | CI 校验、文档完整性检查、归档操作、状态查询 |
| [team-onboarding.md](./team-onboarding.md) | 团队协作操作手册（双平台托管 GitHub+Gitee、setup 脚本、代理配置、智能推送） | 新人 onboarding、推送配置、Husky 门控 |
| [templates/](./templates/) | 独立模板目录（proposal、tasks、tech-debt、acceptance-sign、change-record） | 新建变更文档时复制使用 |

> **Idea 集成**：Idea 阶段防漂移规则位于 [`.trae/rules/idea-phase-guard.md`](../../.trae/rules/idea-phase-guard.md)，所有阶段开发需遵守其阶段操作限制。Idea 脚本工具位于 `.trae/skills/idea/scripts/`。

## 与 AGENTS.md 的关系

```
AGENTS.md（核心，始终加载）
  ├─ 项目概览 / Project Structure / Build Commands
  ├─ Coding Style（全部子章节）
  ├─ Never 规则
  ├─ 用户规则
  ├─ Commit 规范
  └─ 流程规范索引 ← 指向本目录各文件
                    │
                    ├─ docs/rules/*.md（流程规范，按需引用）
                    └─ docs/rules/templates/（独立模板）
```

## 引用约定

- IDE 命令行为定义（`.trae/rules/`、`.claude/rules/`、`.cursor/rules/` 下的 `trae-plan.md`、`trae-spec.md`）引用本目录文件时，使用相对路径 `../../docs/rules/xxx.md`。
- 本目录文件之间的相互引用，使用相对路径 `./xxx.md`。
- 引用根目录 AGENTS.md 时，使用 `../../AGENTS.md`。

## 维护原则

- 流程规则变更只改本目录文件，禁止回写到 AGENTS.md
- AGENTS.md 仅在「核心编码规范」变更时修改
- 校验脚本 `scripts/check-rules.mjs` 负责防止 IDE 私有目录重新新增重复规则
