# 六期 WS-DG Doctor / 运行时诊断验收证据

> 分支：`port/omp-w15-dg`
> 基线：`93b86183f`
> 日期：2026-11-18

## 1. 审计结论

- 仓库已有完整诊断引擎（检查目录 / 注册表 / 执行器 / 服务层 / nodeServer RPC / 设置页对话框），本批不重复实现引擎。
- 真实缺口：运行时 Node 版本、关键依赖解析、LSP 状态三类自检；修复动作缺少显式安全白名单与复验失败回滚；已完成报告缺少复制/落盘交付入口。
- 修复与导出均复用既有链路：修复走诊断服务三重防护，诊断包复用 R5 调试包归档。

## 2. 提交

| 任务 | 提交 | 说明 |
|---|---|---|
| DG1 | `30f1ecdbb` | 补充运行时 Node/依赖/LSP 自检项 |
| DG1 | `dacb031bc` | 修正 LSP 自检上下文签名 |
| DG2 | `c89d219a6` | 修复动作白名单与失败回滚 |
| DG3 | `7553f2ee4` | 诊断报告复制与诊断包导出 |
| DG4 | `0b53cee3b` | 故障场景验收测试与本证据 |

## 3. DG1 运行时自检

新增检查项均进入共享检查目录，设置页诊断对话框按目录渲染状态 / 原因 / 建议：

| 检查项 | 通过 | 告警/失败原因 | 建议 |
|---|---|---|---|
| `runtime-node-version` | Node 主版本 ≥ 20 | `outdated` / `unknown-version` | 升级应用或使用受支持运行时 |
| `runtime-dependencies` | 关键依赖可解析 | `missing-modules`（列出缺失模块） | 重新安装应用 |
| `lsp-servers-health` | 已启用服务器可用 | `servers_failed`（列出服务器标识） | 在语言支持设置中重装或关闭 |
| 既有 `runtime-managed-tools` / `runtime-claude-login` / `opencode-boot-health` / `mcp-servers-connected` / `network-online` / `install-update-available` / `storage-disk-space` / `logs-recent-findings` | 保留 | — | — |

约束：所有检查并行执行且单项超时隔离，失败不阻断启动与主链路。

## 4. DG2 修复动作

- 白名单：`fixWhitelist.ts` 仅允许
  - `opencode-boot-health:cleanup-legacy-plugins`（配置事务写入）
  - `mcp-servers-connected:restart`（连接重连）
  未登记组合在服务层返回 `stale/fix_not_allowed`，不触达处理器。
- 失败回滚：`cleanup-legacy-plugins` 写入前生成备份；写入失败或写后复验不通过时恢复备份，并区分“已回滚 / 回滚失败”文案。
- 幂等：同一 run 内修复成功后复探回写报告，重复修复按 `finding_changed` 拒绝；服务层互斥避免并发修复。
- loading：设置页修复按钮沿用 `fixingId` 控制 loading 并禁用其他修复按钮。

## 5. DG3 诊断报告 / 诊断包

- 复制：`DoctorReport` RPC 返回已脱敏 JSON，设置页“复制报告”写入剪贴板。
- 落盘：`DoctorExport` RPC 复用调试包归档，输出 `tar.gz` 到 `userData/runtime-debug`，包含 `env.json`、`system.json`、`debug-bundle.json`、`doctor-report.json`、`doctor-report.md`。
- 脱敏：导出前过滤 `local_only` 证据，字符串经凭据形态引擎替换；归档层再次统一脱敏。测试覆盖本地路径与 `sk-` 凭据不进入报告。

## 6. DG4 故障场景验收

| 场景 | 覆盖 | 测试 |
|---|---|---|
| 缺失依赖 | 依赖解析抛错 → `fail/missing-modules` 且列出模块 | `runtimeSelfCheck.test.ts` |
| 网络失败 | 全部探测失败 → `warn/offline` | `faultScenarios.test.ts` |
| MCP 断开 | `crashed/error` → `warn/server_errors` + 定向 `restart` | `faultScenarios.test.ts` |
| MCP 重连失败 | 重连后仍异常 → `failed` 并回传原因 | `faultScenarios.test.ts` |
| 修复回滚 | 写入失败 / 复验失败 / 回滚失败三条路径 | `opencodeBootHealth.test.ts` |
| 白名单 | 目录修复项全部登记；未登记组合拒绝执行 | `fixWhitelist.test.ts`、`service.test.ts` |
| 报告脱敏 | `local_only` 过滤、凭据替换、Markdown 可交付 | `reportCore.test.ts`、`diagnosticBundle.test.ts` |

## 7. 验证命令与结果

```text
pnpm exec jest src/main/utils/diagnostics/doctor src/main/utils/aiRuntime/core/__tests__/debugBundleArchive.test.ts src/main/utils/aiRuntime/core/__tests__/debugBundleRedaction.test.ts --runInBand
Test Suites: 11 passed, 11 total
Tests:       60 passed, 60 total

pnpm run typecheck
（通过，无输出）

pnpm run rules:check
[check-comment-sanitize] PASS：已检查 11155 个文件，无注释溯源违规。
```

改动文件均执行 `pnpm exec eslint <files>`，无报错。

## 8. 说明

- 本次未启动完整 Electron 实机截图验收；设置页入口与按钮已在既有诊断对话框内接线，RPC 路由、类型检查与单元测试均通过。交互外观沿用既有 `ThemeModal` 与 antd 组件，无新增主题样式。

## 9. 缺口补齐（port/omp-fix-misc）

- DG1：新增 untime-models-available（配置 + 凭据解析，不做网络探测）。
- DG2：白名单新增 inary-install（untime-managed-tools:reinstall）与 skill-install（untime-skills-health:import-system-skill），带修复后复探；二进制安装失败保留旧版本。
- DG4：新增判定单测与白名单单测；真实联网修复演练尚未执行（详见 omp-fix-misc-closeout.md §4/§5/§10）。
