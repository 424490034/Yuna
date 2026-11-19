# 41 · 七期 Wave 0 任务拆解

> 设计：[40-七期Wave0基线设计](./40-七期Wave0基线设计.md)。
> 原则：TDD；先写失败测试，再写实现；不改生产代码；不调用模型；不访问网络。
> 交付目标：61 项基线清单、能力探针、加权计分、证据索引、残余登记。

---

## 1. 任务总表

| ID | 任务 | 依赖 | 预估 | 主要文件 |
|---|---|---|---|---|
| W0-1 | 残余登记骨架与文档链接 | 无 | 0.5h | `42-七期残余登记.md`、`39` |
| W0-2 | manifest 类型与 61 项清单 | W0-1 | 2.0h | `types.ts`、`manifest.ts` |
| W0-3 | 上游/本仓/证据扫描器 | W0-2 | 2.0h | `scan.ts` |
| W0-4 | 状态、处置率与加权计分 | W0-3 | 1.5h | `score.ts` |
| W0-5 | 残余引用校验 | W0-1/W0-2 | 1.0h | `manifest.ts`、`score.ts` |
| W0-6 | JSON/Markdown 报告 | W0-4 | 2.0h | `report.ts` |
| W0-7 | CLI、package scripts、独立 tsconfig | W0-6 | 1.5h | `probe.ts`、`package.json` |
| W0-8 | 基线证据与残余校验报告生成 | W0-7 | 1.0h | `evidence/*.json`、`evidence/omp-phase7-residuals.md` |
| W0-9 | 门禁、验收与文档收口 | 全部 | 1.0h | 测试、文档 |

合计约 12.5h。

---

## 2. W0-1 残余登记骨架与文档链接

**先写测试**

- 暂无代码测试；用文档校验脚本检查 ID 唯一、字段完整。

**实现**

1. 完善 `docs/omp1期/42-七期残余登记.md`（初版已建）。
2. 表头固定：`ID | 类型 | 范围 | 差异 | 风险控制 | 负责工作流 | 关闭条件 | 状态`。
3. 录入 39 号 §4 的 8 项形态适配/产品限制。
4. 录入 39 号 §4.2 的 11 项六期残余。
5. 录入 monorepo 基础库/研发工具、crates 形态适配两项汇总。
6. 在 39 号 §4 增加 42 号链接。

**验收**

- 所有残余 ID 唯一。
- 每个 ID 有负责工作流和关闭条件。
- 42 号与 manifest 残余 ID 集合一致。

---

## 3. W0-2 manifest 类型与 61 项清单

**先写测试**

```ts
// scripts/omp-phase7/__tests__/manifest.test.ts
- 单元总数为 61
- remaining 为 25
- phase6 为 27
- phase7 为 9
- ID 唯一
- 域权重合计 100
- 每个单元有 domain、status、localCandidates、evidencePaths
```

**实现**

1. `types.ts` 定义 `Phase7Unit`、`Phase7Domain`、`UnitStatus`、`ProbeOptions`、`ProbeReport`，禁止 `any`。
2. `manifest.ts` 录入 61 项：
   - 25 项剩余单元：18 目录 + 7 根文件。
   - 27 项六期工作流：`WS-S`、`WS-W`、`WS-C`、`WS-D`、`WS-T`、`WS-U`、`WS-V`、`WS-BR`、`WS-X`、`WS-E`、`WS-L`、`WS-M`、`WS-P`、`WS-G`、`WS-H`、`WS-Q`、`WS-R`、`WS-AG`、`WS-CM`、`WS-AP`、`WS-CL`、`WS-MD`、`WS-ST`、`WS-GL`、`WS-DG`、`WS-CU`、`WS-PL`。
   - 9 项七期工作流：`WS-71`~`WS-79`。
3. 每个单元包含：
   - `id`、`domain`、`kind`、`title`
   - `upstreamPath`（可空）
   - `localCandidates`（精确文件或目录）
   - `evidencePaths`（仓库相对路径）
   - `residualId`（可空）
   - `status`、`note`
4. 域定义包含 `weight`、`baselinePercent`、`targetPercent`。

**验收**

- `npx jest scripts/omp-phase7/__tests__/manifest.test.ts` 通过。
- 清单中没有模糊通配，候选落点可逐项解释。

---

## 4. W0-3 上游/本仓/证据扫描器

**先写测试**

```ts
// scripts/omp-phase7/__tests__/scan.test.ts
- 临时目录中存在候选文件 → localExists=true
- 候选缺失 → localExists=false
- 证据文件空内容 → evidenceOk=false
- 参考根缺失 → upstreamVerified=false，不抛异常
- 参考根存在 → upstreamFileCount/bytes 正确
```

**实现**

1. `scan.ts` 提供：
   - `scanUnit(root, unit, referenceRoot?)`
   - `scanDomains` 不扫描文件。
2. 使用 `node:fs` 递归计数；不引入 glob 依赖。
3. 只读；不写临时文件。
4. 错误分类：`missing`、`empty`、`unreadable`、`upstream-missing`。
5. 路径统一转为 `/`，报告只保留仓库相对路径。

**验收**

- 临时目录测试通过。
- 缺失参考根不会导致 CLI 崩溃。
- 报告不出现绝对路径。

---

## 5. W0-4 状态、处置率与加权计分

**先写测试**

```ts
// scripts/omp-phase7/__tests__/score.test.ts
- 61/61 有状态 → dispositionRate=1
- 25/25 有去向 → remainingDispositionRate=1
- implemented + adapted 计数正确
- 加权分等于手算值
- 缺证据的 implemented 降为 partial
- 权重不是 100 时抛错
```

**实现**

1. `score.ts` 计算：
   - `dispositionRate`
   - `remainingDispositionRate`
   - `deliveryRate`
   - `weightedScore`
   - `scoreBasis`
   - `targetGap`
2. 状态判定顺序：
   - 无候选 → `planned`
   - 候选不全 → `partial`
   - 候选全但证据空 → `partial`
   - 有残余 ID 且有效 → `adapted`
   - 否则 → `implemented`
   - `excluded` 只由 manifest 显式声明。
3. 加权分优先 `measuredPercent`，否则 `baselinePercent`。
4. 基线阶段固定 `scoreBasis=estimated-baseline`。

**验收**

- 单元测试通过。
- 报告中明确“未达标/估算”，不出现“已通过 96%”。

---

## 6. W0-5 残余引用校验

**先写测试**

- 单元引用不存在的残余 ID → 校验失败。
- 残余 ID 重复 → 校验失败。
- `adapted/excluded` 无残余 ID → 校验失败。
- `planned` 无残余 ID → 允许。
- 每个残余有负责工作流 → 通过。

**实现**

1. 在 `manifest.ts` 定义残余表（机器源）。
2. `score.ts` 增加 `validateResiduals`。
3. 报告输出 `residualErrors`，CLI 退出码 1。
4. 机器校验报告由 manifest 生成；42 号人工登记与 ID 集合一致。

**验收**

- 删除一个残余 ID 后测试失败。
- 42 号文档与 manifest 残余 ID 一致。

---

## 7. W0-6 JSON/Markdown 报告

**先写测试**

```ts
// scripts/omp-phase7/__tests__/report.test.ts
- JSON 包含 schemaVersion、generatedAt、git、reference、summary、domains、units、residuals、performance
- Markdown 含总览、61 项表、缺口、残余、性能待复跑
- 同一输入两次生成，除 generatedAt 外完全一致
- 不出现绝对路径
```

**实现**

1. `report.ts` 生成 JSON 和 Markdown。
2. Markdown 分节：
   - 基线结论
   - 硬门禁
   - 域计分
   - 61 项明细
   - 缺口与未验证
   - 残余登记
   - 性能状态
3. 输出路径由 CLI 参数决定。
4. 生成残余校验报告（由 `--residual-report` 输出），不覆盖人工维护的 42 号。

**验收**

- 报告可读，表格不缺列。
- 所有“待复跑/未定义”显式标注。

---

## 8. W0-7 CLI、package scripts、独立 tsconfig

**先写测试**

- `--help` 输出参数说明，退出 0。
- 未知参数退出 2。
- 默认路径正确。
- `--strict` 在上游缺失时退出 1。

**实现**

1. `probe.ts` 解析参数、调用 scan/score/report、写文件。
2. `scripts/omp-phase7/tsconfig.json` 继承根配置，`types: ["node", "jest"]`，仅包含本目录。
3. `package.json` 增加：
   - `omp:phase7:probe`: `tsx scripts/omp-phase7/probe.ts`
   - `omp:phase7:typecheck`: `node node_modules/@typescript/native-preview/bin/tsgo --noEmit -p scripts/omp-phase7/tsconfig.json`
4. 不修改现有脚本行为。

**验收**

- CLI 可重复运行。
- `--help` 不启动扫描。
- typecheck 通过。

---

## 9. W0-8 基线证据与残余登记生成

**执行**

```bash
pnpm run omp:phase7:probe -- \
  --reference D:\code\oh-my-pi \
  --out docs/omp1期/evidence/omp-phase7-wave0-baseline.json \
  --report docs/omp1期/evidence/omp-phase7-wave0-baseline.md \
  --residual-report docs/omp1期/evidence/omp-phase7-residuals.md
```

**当前结果**

- 61/61 有状态；25/25 剩余单元有去向。
- 已交付 27（六期工作流）；partial 8（含 WS-72/73/77 首切片）；planned 26（含 WS-71/WS-76 暂缓）。
- 加权分 79.30（`estimated-baseline`）；目标分 97.65。
- 外部源码已验证到 `887509b77e`；23 项残余全部有效。

**验收**

- 61/61 有状态。
- 25/25 剩余单元有去向。
- `scoreBasis=estimated-baseline`。
- `perfStatus=referenced-archive`、`rerunRequired=true`。
- 23 项残余全部有效，所有单元引用均可解析。
- 报告中无绝对路径、无凭据。

---

## 10. W0-9 门禁、验收与文档收口

**门禁**

```bash
npx jest scripts/omp-phase7 --runInBand
pnpm run omp:phase7:typecheck
pnpm run lint:changed
pnpm run rules:changed
git diff --check
```

**验收**

1. 全部 Jest 通过。
2. typecheck/lint/rules 通过。
3. 40/41/42 与 39 号交叉引用正确。
4. 交付说明包含：基线结论、缺口清单、残余数量、未验证项。
5. 不提交、不推送，等待用户确认。

---

## 11. 变更记录

| 日期 | 变更 |
|---|---|
| 2026-11-19 | 初版：9 个任务 / 约 12.5h；TDD 与无模型基线 |
