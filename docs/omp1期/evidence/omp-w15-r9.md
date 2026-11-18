# 六期 WS-R 扩展包验收（R9）证据

- 日期：2026-11-18
- 分支：`port/omp-w15-acc`
- 基线提交：`93b86183f`
- 范围：设置热重载、入站凭据还原与半截前缀脱敏、SARIF 导入比较与私有存储、调试包、service tier

## 1. 验收方式

本批只做验收与证据，不重复实现既有能力。新增集成验收测试：

`src/main/utils/aiRuntime/ide/__tests__/settingsHotReloadAcceptance.test.ts`、`inboundSecretsAcceptance.test.ts`、`securityObservabilityAcceptance.test.ts`

测试使用真实临时文件系统写入设置、SARIF、会话与日志文件。

## 2. 场景与结果

| 链路 | 验收内容 | 结果 |
|---|---|---|
| 热重载合并 | 连续两次变更通知合并为一次加载，revision 从 0 增至 1 | 通过 |
| 热重载更新 | 修改设置文件后再次加载，revision 增至 2，快照为最新值 | 通过 |
| 热重载失败 | 非法 JSON 加载失败，revision 保持 0、当前快照为空并上报 1 次错误 | 通过 |
| 入站还原 | assistant 正文与摘要 `displaySummary` 可还原；user/tool 消息保持原引用 | 通过 |
| 流式半截脱敏 | `sk-abc` 与 `def` 跨帧输入时前缀整体遮蔽，普通 `token` 文本不误伤 | 通过 |
| SARIF 导入 | 真实文件导入 2.1.0 文档，解析生产者 `acceptance-scan/2.0.0` 与定位/严重级别 | 通过 |
| SARIF 存储 | 两次扫描写入项目私有目录，按 scanId 回读成功 | 通过 |
| SARIF 比较 | 指纹比较得到已修复 `rule/sql`、新增 `rule/secret`、持续 `rule/xss` | 通过 |
| 调试环境 | `API_KEY` 掩码为 `[REDACTED]`，`ComSpec` 保留，未列入白名单的 `HOME` 被丢弃 | 通过 |
| 日志尾部 | 6000 行日志截取为 5000 行，保留末行并丢弃首段 | 通过 |
| 调试包脱敏 | 序列化调试包不包含密钥原文与 Bearer 令牌 | 通过 |
| 调试包归档 | 生成 tar.gz，包含 `debug-bundle.json`、`env.json`、`system.json`、`session.jsonl`、`logs.txt` 与 `artifacts/` | 通过 |
| 请求等级 | `flex` 映射成本 0.5；`anthropic + ultrafast` 族不支持降级；`openai` 未声明 `ultrafast` 时省略；`auto` 省略 | 通过 |
| 继承与拒绝 | 子代理 `inherit` 复用父映射；`claude-only` 迁移为 anthropic priority；未知族与不支持等级抛错 | 通过 |

## 3. 验证命令与结果

```bash
pnpm exec jest \
  src/main/utils/aiRuntime/ide/__tests__/settingsHotReloadAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/inboundSecretsAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/securityObservabilityAcceptance.test.ts \
  --runInBand --silent
```

结果：3 套 / 6 条测试通过。

```bash
pnpm exec eslint \
  src/main/utils/aiRuntime/ide/__tests__/settingsHotReloadAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/inboundSecretsAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/securityObservabilityAcceptance.test.ts
pnpm run typecheck
pnpm run rules:check
pnpm run docs:lint
```

结果：ESLint 无告警；类型检查通过；规则校验通过；文档校验通过。

## 4. 边界

- 热重载使用注入的调度器驱动合并窗口，真实文件负责读写；未启动 Electron 窗口核对设置页联动刷新。
- SARIF 私有目录在 Windows 上不校验 POSIX 权限位；目录/文件 mode 逻辑由既有存储单元测试覆盖。
- 调试包归档只校验成员与脱敏结果，未核对 tar.gz 体积上限在超大产物下的裁剪行为。
- service tier 覆盖请求决策与继承映射，未发起真实供应商请求核对计费。
