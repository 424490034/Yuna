# Wave 0 · T0.1 证据 — 原生压缩能力判定三元组

> 任务：`openspec/changes/2026-10-21-ide-kernel-runtime-phase1/tasks.md` → T0.1
> 落点：`src/main/utils/aiRuntime/ide/chat/nativeCompaction/nativeCompactionCapability.ts`
> 配套：`src/main/utils/aiRuntime/ide/chat/nativeCompaction/nativeCompactionModelRules.ts`

## 1. 交付内容

| 文件 | 行数 | 职责 |
|---|---|---|
| `nativeCompactionCapability.ts` | 331 | 判定入口、端点形态归类、线路仲裁、原因码 |
| `nativeCompactionModelRules.ts` | 214 | 模型族与修订版本解析、两条线路的模型名录 |
| `__tests__/nativeCompactionCapability.test.ts` | 236 | 四类端点判定 + 禁止按厂商粗判的锁定用例 |
| `__tests__/anthropicCompactionProbe.test.ts` | 219 | 探针请求构造与响应解析（T0.2 复用） |

## 2. 判定口径

判定输入为三元组 `(vendorId, apiProtocol, modelId)` 与端点上下文，端点上下文用于区分「同协议不同部署」，这是禁止按厂商粗判的前提。

判定顺序（任一步命中即返回）：

| 序 | 闸门 | 判定内容 | 不可用原因码 |
|---|---|---|---|
| 1 | 全局开关 | `nativeCompactionEnabled === false` | `native-compaction-disabled` |
| 2 | 端点显式关闭 | `remoteCompactionEnabled === false` | `remote-compaction-disabled` |
| 3 | 协议闸门 | 协议不属于 `anthropic-messages` / `bedrock-converse` | `protocol-not-supported` |
| 4 | 聚合端点闸门 | 厂商为聚合型（`openrouter` / `siliconflow`） | `aggregated-endpoint` |
| 5 | 模型名录闸门 | 模型族 + 修订版本落在该线路名录内 | `model-not-in-allowlist` |
| 6 | 端点闸门 | 端点形态受支持（或显式声明支持） | `endpoint-not-supported` |

输出结构与 `docs/omp1期/02-原生压缩-Anthropic.md` §3.1 规定的 `NativeCompactionSupport` 一致：`supported` / `line` / `reason`。

### 线路判定

- `apiProtocol === 'anthropic-messages'` → 线路 `anthropic-messages`
- `apiProtocol === 'bedrock-converse'` → 线路 `bedrock-converse`
- 其余 → 线路 `none`

Bedrock 承载 Anthropic Messages 协议时走 `anthropic-messages` 线路（端点形态 `bedrock-anthropic`）；只有 Bedrock Converse 协议才走 `bedrock-converse` 线路。

### 端点形态

| 形态 | 判定依据 | `anthropic-messages` 线路 | `bedrock-converse` 线路 |
|---|---|---|---|
| `official-anthropic` | 精确匹配官方站点或以站点加斜杠开头 | 支持 | 不适用 |
| `bedrock-anthropic` | Bedrock 运行时主机 + `/anthropic` 路径 | 支持 | 不适用 |
| `bedrock-runtime` | Bedrock 运行时主机 + 根路径 | Bedrock 厂商时支持 | 支持 |
| `vertex` | `aiplatform.googleapis.com` | 需显式声明 | 不适用 |
| `azure-anthropic` | `*.services.ai.azure.com` | 需显式声明 | 不适用 |
| `aws-external-anthropic` | `aws-external-anthropic.<region>.api.aws` | 需显式声明 | 不适用 |
| `unknown` | 其余（含自建代理、裸域名、网关） | 需显式声明 | 需显式声明 |

### 模型名录

| 线路 | 模型族与版本区间 |
|---|---|
| `anthropic-messages` | fable ≥ 5；mythos ≥ 5；opus ≥ 4.6；sonnet ≥ 4.6；haiku ≥ 5.5 且 < 6；另含显式登记项 `claude-mythos-preview` |
| `bedrock-converse` | haiku ≥ 4.5 < 4.6；haiku ≥ 5.5 < 5.6；sonnet ≥ 5 < 5.1；sonnet ≥ 5.5 < 5.6；opus ≥ 4.7 < 4.9；opus ≥ 5 < 5.1；opus ≥ 5.5 < 5.6 |

版本区间上界取 10：分隔符折叠的标识符（`claude-opus-45`）其版本被解析为整数 45，不加上界会被误判为新世代而放行。

## 3. 对照检查 C1~C7

对照基线表见 `openspec/changes/2026-10-21-ide-kernel-runtime-phase1/design.md` §1 Wave 0。

| 检查项 | 结论 | 依据 |
|---|---|---|
| C1 落点与基线表一致 | ✓ | 基线表 T0.1 行「本仓落点」为 `ide/chat/nativeCompaction/nativeCompactionCapability.ts`，实际落在 `src/main/utils/aiRuntime/ide/chat/nativeCompaction/nativeCompactionCapability.ts` |
| C2 行为要点覆盖 | ✓ | 「协议 + 端点 + 模型」三段判定齐备；聚合端点与重定向端点默认不具备 |
| C3 搬运方式口径 | ✓ | 对等开发：判定语义与外部成熟运行时的端点资格判定一致（官方站点 / Vertex / Azure / AWS 外部 Anthropic / Bedrock 路由五类受支持端点），模型名录按族 + 版本区间等价落地；未复制任何非公开资产 |
| C4 未按厂商粗判 | ✓ | 单测 `禁止按厂商粗判` 组锁定三组反例：同厂商不同端点、同端点不同厂商、同厂商同协议不同模型 |
| C5 复用本仓既有能力 | ✓ | 端点版本段规整口径取自 `src/main/utils/aiRuntime/core/modelFactory.ts` 的 `resolveAnthropicBaseUrl`（裸域名会打到网关首页返回 200 + HTML）；模型族判定复用既有命名约定 |
| C6 无新增依赖 | ✓ | 未新增任何 npm 依赖，`package.json` 未改动 |
| C7 验收判据达成 | ✓ | 单测覆盖官方 Anthropic / 自建代理 / Bedrock / 聚合端点四类判定 |

## 4. 门禁结果

| 门禁 | 命令 | 结果 |
|---|---|---|
| typecheck | `pnpm run typecheck` | exit 0 |
| lint | `node node_modules/eslint/bin/eslint.js src/main/utils/aiRuntime/ide/chat/nativeCompaction --ext .ts` | exit 0 |
| jest（改动目录） | `npx jest src/main/utils/aiRuntime/ide/chat/nativeCompaction` | 2 套件 / 34 用例全绿 |
| rules | `pnpm run rules:check` | 通过 |

## 5. 回归

`npx jest src/main/utils/aiRuntime/ide` → 353 套件中 350 通过、1 跳过、3 失败（`prefixDumpCore` / `daemonServer` / `extInstallService`，两次运行失败集合不同）。三者单独运行与三者同跑均全绿（98/98），属并行执行下的资源争用抖动，与本次改动无因果关系（本次改动全部为新增文件，未触碰上述链路）。

双同名 `chatContextCore.test.ts` 同跑：2 套件 / 153 用例全绿（基线一致）。

## 6. 口径差异登记

外部成熟运行时在 `anthropic-messages` 线路对未知主机即使显式声明支持也判为不可用（其声明来自目录级策展）；本仓按 `docs/omp1期/02-原生压缩-Anthropic.md` §3.1 规则 3 保留「端点显式声明 `remoteCompaction.enabled`」这一逃生口。两者在**默认行为上完全一致**（默认均判不可用），差异仅在显式声明后的放行范围，已列入执行报告「待人工决策」待口径确认。
