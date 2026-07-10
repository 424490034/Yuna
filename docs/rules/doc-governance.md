# 规范治理与文档治理规则

> 本文件来源于 AGENTS.md 的「规范治理与文档治理规则」章节。本章为规范源统一、防复发、文档分级与文档生命周期管理的统一规则，所有变更均须遵守。

## 一、规范源唯一性（P0）

1. **唯一规范源**：项目所有规则以根目录 `AGENTS.md`（核心编码规范）+ `docs/rules/`（流程规范）为唯一来源
2. **禁止重复规则**：
   - 禁止在 `.trae/rules/`、`.claude/rules/`、`.cursor/rules/`、`.opencode/rules/` 等 IDE 私有目录新增与 `docs/rules/` 重复的流程规则
   - 仅允许在上述目录放置 IDE 命令行为定义（如 `trae-plan.md`、`trae-spec.md`），且必须引用回 `docs/rules/` 对应文件
   - `.opencode/AGENTS.md` 是 OpenCode 平台原生约定，属于平台适配而非重复规则
3. **防复发校验**：
   - 本地校验：`pnpm run rules:check`
   - CI 校验：`.github/workflows/docs-lint.yml` 的 `rules-check` job
   - 校验失败禁止合并

## 二、PR 文档同步门控（P0）

每个 PR 必须在描述中声明文档同步状态，未勾选禁止合并：

- [ ] 本次变更对应的设计文档已同步（或注明：本次为非功能变更，无文档影响）
- [ ] 涉及接口/类型变更的，已更新 `specs/interface.md` / 类型定义
- [ ] 验收标准（AC）如受影响，已更新 `specs/testing.md`
- [ ] 若引入技术债，已在变更目录登记 `tech-debt.md`

模板文件：`.github/PULL_REQUEST_TEMPLATE.md`

## 三、文档分级管理（P1）

为避免「规范爆炸」，变更文档按价值分级维护：

| 级别           | 文档                                                           | 维护要求                                                      |
| -------------- | -------------------------------------------------------------- | ------------------------------------------------------------- |
| **基线文档**   | `proposal.md`、`design.md`、`tasks.md`                         | 长期维护，随需求演进必更                                      |
| **任务级文档** | `specs/interface.md`、`specs/ui-design.md`、`specs/testing.md` | 按变更复杂度决定：简单变更可不建 specs/；复杂变更保留独立文档 |
| **快照文档**   | `openspec/archive/{变更名}/v{版本号}/` 目录下归档文档          | 只读，不维护，仅作回溯                                        |

**约束**：

- `openspec/changes/` 下每个变更目录至少包含 `proposal.md`、`design.md`、`tasks.md`
- 任务级文档缺失不阻断开发，但基线文档缺失视为该变更未完成
- 变更数超过 20 个时，强制启用任务级文档合并策略

## 四、文档完整性自动校验（P1）

- 本地校验：`pnpm run docs:lint`
- CI 校验：`.github/workflows/docs-lint.yml` 的 `docs-lint` job
- 校验内容：
  - 每个 `openspec/changes/{变更名}/` 至少存在 3 份基线文档（proposal/design/tasks）
  - 技术债登记文件命名规范（`tech-debt.md`）
- 校验报告输出到终端，CI 阶段阻断不通过 PR

## 五、文档生命周期与清理（P2）

1. **过期判定标准**：
   - 变更已合并至 main 超过 3 个版本周期，且无后续维护计划 → 标记为「归档」
   - 变更 `tasks.md` 超过 6 个月未更新且已验收 → 标记为「冻结」
2. **清理流程**：
   - 每季度末执行 `pnpm run docs:lint -- --report`，导出文档健康度报告
   - 归档文档移动至 `openspec/archive/{变更名}/`，并在原位置留 `README.md` 指向归档路径
   - 冻结文档不删除，仅在索引中标注「冻结」状态
3. **孤儿文档处理**：
   - 无引用、无 `tasks.md` 的变更目录视为孤儿文档
   - 孤儿文档季度清理时归档，需在 `tasks.md` 中登记

## 六、Idea 互补工具集（docs:* 系列）

> 以下 `docs:*` 系列脚本是项目专属的上层工具，底层读取 `.pulse.yaml` 状态文件，与 Idea CLI 互补：
> **Idea CLI**（`idea status/review/knowledge`）管理通用工作流底层状态，而 **`docs:*`** 提供项目专属的报告、校验与归档能力。
> 两者共用同一 `.pulse.yaml` 数据源，职责分工清晰。

### 六·1、变更完成度可视化（P2）

- 命令：`pnpm run docs:dashboard`
- 产出：扫描全部 `openspec/changes/`，输出各变更的完成度统计表
- 统计维度：变更总数、已完成、开发中、待开始、阻塞、技术债数量
- 不修改任何文件，仅输出报告，供回顾与排期参考

## 六·2、活跃变更状态查询（与 Idea status 互补）

- 命令：`pnpm run docs:status`
- 产出：只看活跃变更（排除已完成），按阶段分组输出「下一步该做什么」
- 与 `docs:dashboard` 的区别：dashboard 是全局完成度宏观视图，status 是微观行动视图
- 分组维度：⛔ 阻塞 → 🔄 开发中 → 🔬 验证中 → 🕐 待评审门控 → 📝 设计待补全 → 📐 设计中 → ✅ 待归档 → ❓ 状态不明
- **数据源优先级**：`.pulse.yaml` > `tasks.md` 推断。有 yaml 的条目标注 `[.pulse.yaml]`，否则降级到 `[tasks.md]`

## 六·3、文档健康度报告（与 Idea doctor 互补）

- 命令：`pnpm run docs:lint -- --report`
- 产出：在文档完整性校验基础上追加健康度评分（0-100）+ 孤儿文档检测
- 健康度评分：完整率 - 新增错误扣分 - 警告扣分 - 孤儿扣分
- 孤儿文档：无 tasks.md、无设计文档的变更目录

## 六·4、变更工作流状态文件（.pulse.yaml）

Idea 原生状态文件位于每个变更目录下，统一管理阶段流转与项目自定义字段。

**文件位置**：`openspec/changes/{变更名}/.pulse.yaml`

**Idea 原生字段**（由 ci/ 引擎定义，参考 `.trae/skills/idea/reference/idea-yaml-fields.md`）：

| 字段          | 类型    | 说明                                                         |
| ------------- | ------- | ------------------------------------------------------------ |
| `workflow`    | enum    | 工作流类型：full / hotfix / tweak / solution                 |
| `phase`       | enum    | 生命周期阶段：open / design / review / build / verify / done |
| `created_at`  | date    | 创建日期（YYYY-MM-DD）                                       |
| `verified`    | boolean | 是否已通过功能验收                                           |
| `verified_at` | date    | 验收通过时间戳                                               |
| `archived`    | boolean | 是否已归档                                                   |

**项目扩展字段**（脚本 `docs:*` 系列独有，追加在 Idea 原生字段之上）：

| 字段             | 类型 | 说明                                                                                                                      |
| ---------------- | ---- | ------------------------------------------------------------------------------------------------------------------------- |
| `governance`     | enum | 治理模式：auto / hybrid / manual（定义见 [governance.md](./governance.md) 第四节）                                        |
| `complexity`     | enum | 复杂度：low / medium / high                                                                                               |
| `review_profile` | enum | 审查门禁 profile：standard / strict / security / architecture（见 [review-acceptance.md](./review-acceptance.md) 第五节） |
| `updated_at`     | date | 最后更新日期（YYYY-MM-DD，由脚本自动维护）                                                                                |

**阶段流转规则**：

```
open → design → review → build → verify → done → archived
```

- 阶段推进由用户确认后执行（auto 模式除外）
- `done` → 归档要求 `verified: true`
- 文件不存在时，`docs:status` 降级到 `tasks.md` 推断（向后兼容）

## 六·5、归档自动化（与 Idea archive 互补）

- 命令：`pnpm run docs:archive <变更名>` 或 `pnpm run docs:archive --all`
- 预览：`pnpm run docs:archive <变更名> --dry-run`
- 查看可归档：`pnpm run docs:archive --list`
- 归档条件：`phase=done` + `verified=true` + `archived=false`（三者必须同时满足）
- 归档动作：创建 `openspec/archive/{变更名}/v{N}/` 快照 → 复制基线文档 + specs/ → 更新 `archived: true`
- 快照版本自增：基于 `archive/{变更名}/` 下已有版本数 +1

## 六·6、知识沉淀导出（与 Idea knowledge 互补）

- 命令：`pnpm run docs:knowledge`
- 预览：`pnpm run docs:knowledge --dry-run`
- 产出：`openspec/_knowledge/` 知识库
  - `index.md`：全局索引（按变更倒序）
  - `{变更名}.md`：单条知识条目
- 提取来源：已归档变更快照中的 `design.md`（技术决策段）、`tasks.md`（回顾段）、`tech-debt.md`（已关闭技术债）
- 触发时机：归档后执行、季度回顾时执行、按需执行
