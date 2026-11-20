# 六期 WS-G 扩展包验收（G10）证据

- 日期：2026-11-18
- 分支：`port/omp-w15-acc`
- 基线提交：`93b86183f`
- 范围：真实网页抓取、失败搜索源归并、分享脱敏与加密、TTSR 流中阻断与续跑

## 1. 验收方式

本批只做验收与证据，不重复实现既有能力。新增集成验收测试：

`src/main/utils/aiRuntime/ide/chat/__tests__/webExportShareStreamAcceptance.test.ts`

真实网页用例默认跳过，设置 `YUNA_WEB_E2E=1` 后执行；本批在具备外网代理的环境中实际运行并记录数值。

## 2. 真实网页

| 项目 | 结果 |
|---|---|
| 目标 | `https://example.com` |
| HTTP 状态 | 200 |
| HTML 体积 | 577 字节 |
| reader 方法 | `readability` |
| 回退链 | `site → readability` |
| 正文长度 | 156 字符，含 `Example Domain` 语义 |
| 耗时 | 约 2.46 秒 |

## 3. 场景与结果

| 链路 | 验收内容 | 结果 |
|---|---|---|
| 失败源归并 | 三个搜索源中一个拒绝（`额度已用尽`），成功源结果保留并记录错误 | 通过 |
| 结果去重 | 大小写不同的同一 URL 只保留首个，产出 2 条唯一结果 | 通过 |
| 分享脱敏 | 路径、URL 用户信息/敏感参数、密钥、主机名、用户名逐字段处理，`opaque` 载荷丢弃 | 通过 |
| 分享加密 | 提供口令时输出 AES-GCM 加密包，回读字段已脱敏且普通参数保留 | 通过 |
| 错误处理 | 错误口令返回 `DECRYPT_FAILED`，篡改载荷返回 `CHECKSUM_MISMATCH` | 通过 |
| TTSR 阻断 | `interrupt` 规则命中时截断命中点后文本并生成纠正指令 | 通过 |
| TTSR 续跑 | 纠正后新流正常下发，同轮同规则不重复中断，命中统计为 1 | 通过 |
| TTSR 替换 | 跨增量块的密钥形态在真正下发前替换为 `[secret]` | 通过 |

## 4. 验证命令与结果

```bash
YUNA_WEB_E2E=1 pnpm exec jest \
  src/main/utils/aiRuntime/ide/chat/__tests__/webExportShareStreamAcceptance.test.ts \
  --runInBand --silent --forceExit
```

结果：1 套 / 7 条测试通过（含真实网页 1 条）。默认不设开关时该条明确跳过并显示 `skipped`。

```bash
pnpm exec eslint src/main/utils/aiRuntime/ide/chat/__tests__/webExportShareStreamAcceptance.test.ts
pnpm run typecheck
pnpm run rules:check
pnpm run docs:lint
```

结果：ESLint 无告警；类型检查通过；规则校验通过；文档校验通过。

## 5. 边界

- 真实网页只验证单页公开文档，未覆盖反爬墙、JS 门和付费墙页面。
- 失败源使用真实并发归并函数，失败与成功结果为进程内注入；未接入外部搜索厂商账号。
- 分享用例覆盖类型化脱敏与加密封装，未做分享链接上传与远端回读。
- TTSR 覆盖正文流的中断、续跑与替换；思考/工具来源与 ast-grep 结构命中由既有单元测试覆盖。
