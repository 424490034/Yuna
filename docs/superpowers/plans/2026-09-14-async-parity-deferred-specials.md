# Async 对比扫描 deferred 专项登记（4 项待启动 + 3 项已闭环）

> 来源：2026-09-14 对 `d:\code\Async` 源码的逐轮对比扫描。因余项均需渲染层 UI 或存储 schema 跨层配套，不适合在扫描轮内当场搬运，经用户确认终止逐轮扫描、拆分为专项迭代。本文档为唯一持久承接载体，后续启动评估以此为准。
>
> 专项 F（per-provider HTTP 代理）已实现并提交 `6cf76bd9`；专项 G（cloak）经确认维持有意取舍、不移植。二者记录在案供追溯。

## 一、待启动专项（4 项）

| 编号 | 专项 | 背景（Async 对应能力） | 跨层配套点 | 优先级 | 状态 |
| ---- | ---- | ---------------------- | ---------- | ------ | ---- |
| SP-2 | partial 消息失败标记 | Async 对流式消息部分失败有显式标记，终端态可区分"部分成功" | 消息存储 schema（失败标记字段）+ 消息气泡/流式渲染 UI | P2 | 📋 待启动 |
| SP-3 | 列表摘要增强 | Async 会话/线程列表携带更丰富的摘要信息（尾条消息、状态等） | 线程存储 schema（摘要字段）+ 会话列表渲染 | P3 | 📋 待启动 |
| SP-4 | electron-store 写放大治理 | Async 对设置存储有合并写入策略，规避高频 set 的写放大 | electron-store 写入路径（防抖/合并）+ 读取侧兼容 | P2 | 📋 待启动 |
| SP-5 | 规则三 scope 补全 | Async 规则系统具备三级作用域分层（对齐本方"设置域规则三 scope 注入"提交的剩余部分） | 规则解析/注入链路 + 设置域配置 UI | P2 | 📋 待启动 |

### 启动评估约定

- 每项启动前需按流程规范先出 proposal（背景、方案边界、验收标准），禁止直接动码。
- SP-2/SP-3 涉及存储 schema 变更，须同步评估旧数据兼容与迁移；SP-4 需评估写入合并对多窗口一致性的影响。
- 优先级为登记时快照，启动顺序由用户在每轮规划时确认。

## 二、已闭环专项（3 项）

| 编号 | 专项 | 处置 | 证据 |
| ---- | ---- | ---- | ---- |
| SP-F | per-provider HTTP 代理 | ✅ 已实现 | 提交 `6cf76bd9`：`ProviderAccount/ProviderConfig.proxyUrl` → `proxyFetch.ts`（per-proxy 专用 session，非 Electron 回退 undici ProxyAgent）→ 五条请求链路接入 → ProvidersSettings「HTTP 代理」输入；15 个单测通过 |
| SP-G | cloak 机制移植 | ✅ 有意取舍 | 经确认不移植，属有意的架构取舍，非遗留缺陷 |
| SP-1 | 交互门跨线程恢复 | ✅ 已实施 | 变更 `openspec/changes/sp1-interaction-gate-restore/`：门挂起快照 `pendingInteractions`（`PendingGateRecord` 自包含 partialTurn/turnMeta）→ 重启对账恢复态 → 两段式续跑（响应后重执行工具落库、不自动发起下一轮）→ 恢复态/降级灰态卡片；CDP 端到端实测通过（门挂起→重启→响应→工具真实执行→落库完整→无续轮 LLM 请求）；单测 gateResumeCore 47 例 + agentInteractionCore 15 例 + 组件 8 例 |

## 三、生命周期

```
登记 → 待启动 → 用户规划触发 → proposal 评估 → 实施 → 验收 → 关闭
```
