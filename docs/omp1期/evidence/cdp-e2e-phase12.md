# 一期/二期 CDP E2E 执行报告

> 日期：2026-10-26
> 入口：`pnpm run test:cdp:e2e`（内部按 `start:debug:ide` 环境启动 IDE）

## 环境

- IDE 模式：`ready-ide.json`，CDP 端口 9224
- 模型：应用当前 `defaultModel`（`ocm-custom-custom54-deepseek-v4-flash`）
- 证据目录：`node_modules/.cache/yuna-debug/cdp-e2e/`
- 防卡死：全局 10 分钟、单 Wave 240 秒、CDP 调用 15 秒、10 秒心跳、仅回收自身进程树

## 结果

| Wave | 结论 | 证据 |
|---|---|---|
| A 运行时门 | PASS | 模型回复 `CDP-OK` |
| B 计量/上下文 | PASS | `/context` 返回上下文占用与分段 |
| C 工具循环 | PASS | `read` 工具读取测试文件并返回 `HELLO_CDP` |
| D 计划模式 | PASS | 计划文本生成并保存，`threads:getPlan` 返回结构化计划 |
| E 统计/导出/语音 | PASS | 统计启用后范围查询 `requests=4`；`/export md`、`/speak` 成功 |

## 发现并修复

- `ideChatService` 前缀诊断对 `cacheSystem` 数组直接 `createHash.update`，导致真实模型轮次报
  `The "data" argument must be of type string ... Received an instance of Array`。
  已改为字符串/数组统一序列化后再 hash（提交随本报告）。

## 实现说明

- 测试文件放入工作区 `.cache/cdp-e2e-<时间戳>/` 隔离目录，结束后整目录删除。
- 计划文本经 `plan:save` + `plan:saveStructured` 落盘并读回校验，结束后清理计划文件。
- 用量统计在 boot 阶段启用并指向隔离目录，A-E 轮次产生真实事件。
