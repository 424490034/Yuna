# 40 · 七期 Wave 0 基线设计

> 前置：[38-七期计划](./38-七期计划.md)、[39-七期对照矩阵](./39-七期对照矩阵.md)。
> 目标：在七期功能实现前，建立可重复、可审计、无模型依赖的基线：61 项清单、能力探针、加权计分、证据索引、残余登记。
> 边界：本批次只做基线工具与文档，不改生产代码、不启动 IDE、不调用模型、不访问网络。

---

## 1. 目标与边界

### 1.1 目标

1. 把 `38/39` 的 61 项基线清单固化为类型化 manifest。
2. 用静态探针核对上游单元、本仓候选落点、证据文件和残余登记。
3. 输出统一的 JSON + Markdown 报告，作为后续每个工作流的验收基线。
4. 用 Jest 覆盖探针、计分和报告生成，保证结果可重复。
5. 明确六期残余项（browser/LSP/模型选择器等）的关闭条件，避免“口头收口”。

### 1.2 非目标

- 不实现 WS-71~WS-78 的任何功能。
- 不重跑真实模型性能；S1~S6 只引用六期归档，并标记待复跑。
- 不定义 S7~S14；只登记为待定义缺口。
- 不修改现有六期脚本、测试或生产代码。
- 不引入新依赖，不访问网络。

### 1.3 输入与输出

| 类型 | 内容 |
|---|---|
| 输入 | `38-七期计划.md`、`39-七期对照矩阵.md`、六期 evidence、OMP 源码 `887509b77e` |
| 输出 | `docs/omp1期/evidence/omp-phase7-wave0-baseline.json`、`.md` |
| 输出 | `docs/omp1期/42-七期残余登记.md`（人读登记） |
| 输出 | `docs/omp1期/evidence/omp-phase7-residuals.md`（机器校验报告） |
| 输出 | `scripts/omp-phase7/*`、Jest 用例、package scripts |

---

## 2. 基线口径

### 2.1 61 项清单

| 类别 | 数量 | ID 前缀 | 示例 |
|---|---|---|---|
| 六期剩余单元 | 25 | `remaining:` | `remaining:auto-graph`、`remaining:cli.ts` |
| 六期工作流 | 27 | `phase6:` | `phase6:WS-S`、`phase6:WS-BR` |
| 七期工作流 | 9 | `phase7:` | `phase7:WS-71`、`phase7:WS-79` |

25 项继续作为硬门禁：18 个目录 + 7 个根文件必须全部有处置。61 项用于完整基线和计分审计。

> WS-71 / WS-76 本轮暂缓：仍保留在 61 项中，状态为 `planned`，引用 `R-WS71-01`、`R-WS76-01`；本轮不计交付，96% 目标保持为后续路线图目标。

### 2.2 域权重

| 域 | 权重 | 六期基线 | 七期目标 |
|---|---|---|---|
| 核心运行时 | 40% | 100% | 100% |
| IDE 扩展 | 25% | 96% | 99% |
| 浏览器引擎 | 15% | 92% | 98% |
| CLI/TUI/Headless | 10% | 10% | 90% |
| 专业工具/本地模型 | 10% | 5% | 92% |

权重合计必须为 100；探针发现不一致直接失败。

### 2.3 单元状态

| 状态 | 判定 | 交付计数 |
|---|---|---|
| `implemented` | 本仓候选落点存在，且至少一份证据文件非空 | 是 |
| `adapted` | 等价落点存在，且残余登记 ID 有效、证据非空 | 是，标记差异 |
| `partial` | 落点或证据缺一项 | 否 |
| `planned` | 尚无落点，但已登记七期去向 | 否 |
| `excluded` | 明确不适用，且残余登记 ID 有效 | 否 |

`upstreamVerified` 是独立字段，不参与状态判定。外部源码缺失时标记 `false`，不得因此宣称 `implemented` 的上游一致性。

### 2.4 证据规则

- 每个 `implemented/adapted` 单元至少有一份非空证据文件。
- 证据路径必须位于仓库内；报告只写仓库相对路径。
- 不接受空文件、仅标题文件、仅 TODO 文件作为证据。
- 六期工作流使用 `README §8` 或对应 evidence 文件；七期工作流在实现前只能标 `planned/partial`。

### 2.5 残余规则

- `adapted`、`excluded` 必须引用 manifest 残余表中存在的 ID；`planned` 只登记七期去向，不强制残余 ID。
- manifest 残余表是机器源；`42-七期残余登记.md` 是人读登记，两者 ID 必须一致；机器校验报告单独输出到 evidence。
- 每个残余项必须有：类型、差异、风险控制、负责工作流、关闭条件。
- 六期残余（browser/LSP/模型选择器/S5/平台项）在 42 中单独分组，不因“外部环境”自动豁免。

---

## 3. 架构与数据流

### 3.1 目录结构

```text
scripts/omp-phase7/
├── types.ts          # 类型、状态、报告结构
├── manifest.ts       # 61 项清单、域权重、残余引用
├── scan.ts           # 上游/本仓/证据存在性检查
├── score.ts          # 处置率、交付率、加权分
├── report.ts         # JSON/Markdown 序列化
├── probe.ts          # CLI 入口
├── tsconfig.json     # 仅覆盖 scripts/omp-phase7
└── __tests__/        # Jest 用例与 fixtures
```

### 3.2 数据流

```text
manifest.ts
  → scan.ts（上游单元、本仓候选、证据文件）
  → score.ts（状态、缺口、域加权）
  → report.ts（JSON + Markdown）
  → probe.ts（写文件、退出码）
```

### 3.3 CLI

```bash
pnpm run omp:phase7:probe -- \
  --reference D:\code\oh-my-pi \
  --out docs/omp1期/evidence/omp-phase7-wave0-baseline.json \
  --report docs/omp1期/evidence/omp-phase7-wave0-baseline.md
```

| 参数 | 作用 | 默认 |
|---|---|---|
| `--root` | 本仓根目录 | 当前目录 |
| `--reference` | 外部源码根目录 | `OMP_REFERENCE_ROOT`；缺失则不校验上游 |
| `--out` | JSON 输出 | `docs/omp1期/evidence/omp-phase7-wave0-baseline.json` |
| `--report` | Markdown 输出 | 与 JSON 同名 `.md` |
| `--residual-report` | 残余校验报告（由 manifest 生成） | `docs/omp1期/evidence/omp-phase7-residuals.md` |
| `--strict` | 任一上游缺失或未交付即失败 | 关闭 |
| `--help` | 帮助 | — |

### 3.4 输出安全

- 不写绝对路径；外部源码只记录 `referenceCommit` 和 `referenceVerified`。
- 不写环境变量、凭据、用户名、内部域名。
- JSON 字段固定排序，Markdown 按域和 ID 排序，保证可对比。
- 报告允许记录生成时间，但不得影响单元排序和计分。

---

## 4. 判定与计分

### 4.1 探针检查

1. manifest 单元数为 61，ID 唯一。
2. 剩余单元数为 25；六期工作流 27；七期工作流 9。
3. 域权重合计 100。
4. 本仓候选路径存在性。
5. 证据文件存在且非空。
6. 残余引用在 manifest 残余表中存在，并与 42 的 ID 集合一致。
7. 上游路径存在性与文件数/字节数（仅在 `--reference` 可用时）。
8. 不出现绝对路径、敏感键名或空证据。

### 4.2 计分

- `dispositionRate`：61 项中有状态的比例。
- `remainingDispositionRate`：25 项剩余单元有去向的比例。
- `deliveryRate`：`implemented + adapted` 占 61 项的比例。
- `weightedScore`：按域权重计算，优先 `measuredPercent`，否则使用 `baselinePercent`。
- `scoreBasis`：基线阶段固定为 `estimated-baseline`；有实测证据后改为 `measured`。
- `targetGap`：目标加权分与当前分的差值。
- 基线阶段只报告当前分，不宣称达到 90%/96%。

### 4.3 性能口径

- 现有六期场景只有 S1~S6；S7~S14 未定义。
- 本批次引用 `docs/omp1期/evidence/omp-baseline-full.json` 和 X4 对比文件，标记 `perfStatus: referenced-archive`。
- `rerunRequired: true`；79.4 负责后续同环境复跑。
- 报告不得把归档数据当成七期实测。

---

## 5. 测试与门禁

### 5.1 Jest 用例

| 用例 | 断言 |
|---|---|
| manifest 完整性 | 61 项、ID 唯一、25/27/9 分组正确 |
| 域权重 | 合计 100，未知域失败 |
| 上游缺失 | 默认警告不崩溃；`--strict` 退出 1 |
| 本仓候选 | 存在/缺失分别得到 `implemented/planned` |
| 空证据 | 不得判为 `implemented/adapted` |
| 残余引用 | 缺失 ID 直接失败 |
| 计分 | 加权分与手算一致 |
| 报告 | JSON 字段稳定；Markdown 无绝对路径 |

### 5.2 门禁命令

```bash
npx jest scripts/omp-phase7 --runInBand
pnpm run lint:changed
pnpm run rules:changed
node node_modules/@typescript/native-preview/bin/tsgo --noEmit -p scripts/omp-phase7/tsconfig.json
```

### 5.3 完成标准

1. 探针可重复运行，输出稳定。
2. 61/61 有状态，25/25 有去向。
3. 所有残余引用有效。
4. 报告明确标注 `estimated-baseline` 和 `rerunRequired`。
5. 不修改生产代码，不影响六期门禁。

---

## 6. 风险与决策

| ID | 风险 | 控制 |
|---|---|---|
| W0-R1 | 外部源码路径不可用 | 默认不校验上游；报告标记 `upstreamVerified=false`；`--strict` 才失败 |
| W0-R2 | manifest 与 39 号漂移 | 单元 ID 固定；Jest 校验 61/25/27/9；文档变更同步 manifest |
| W0-R3 | 证据只有文件名没有内容 | 非空校验；后续补内容验收 |
| W0-R4 | 计分被误解为实测 | `scoreBasis` 强制标记；基线阶段不宣称达标 |
| W0-R5 | 残余登记重复/遗漏 | manifest 残余表为机器源；42 由同一数据生成；探针校验引用和负责工作流 |
| W0-R6 | 路径泄露内部环境 | 只写仓库相对路径；外部源码只写 commit |

---

## 7. 交付物

| 交付物 | 位置 |
|---|---|
| 本设计 | `docs/omp1期/40-七期Wave0基线设计.md` |
| 任务拆解 | `docs/omp1期/41-七期Wave0任务.md` |
| 残余登记 | `docs/omp1期/42-七期残余登记.md` |
| 残余校验报告 | `docs/omp1期/evidence/omp-phase7-residuals.md` |
| 探针脚本 | `scripts/omp-phase7/` |
| 基线证据 | `docs/omp1期/evidence/omp-phase7-wave0-baseline.json` / `.md` |
| 测试 | `scripts/omp-phase7/__tests__/` |
| package scripts | `omp:phase7:probe`、`omp:phase7:typecheck` |

---

## 8. 变更记录

| 日期 | 变更 |
|---|---|
| 2026-11-19 | 初版：61 项清单、静态探针、估算计分、残余登记、无模型基线 |
