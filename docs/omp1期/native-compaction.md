# 原生压缩接入说明

## 开关

- 环境变量：`YUAN_NATIVE_COMPACTION`（`1` / `true` / `on` 开启，缺省关闭）。
- 未配置凭据、协议不匹配、模型不在允许清单、端点不支持时**不发起**原生请求，保持本地摘要。
- Anthropic 线路要求 `apiProtocol=anthropic-messages` 且存在 `apiKey`；端点为官方 Anthropic、Bedrock 或显式开启远端压缩的兼容端点。

## 行为

1. 预算临界（≥80%）或需要摘要压缩时优先尝试原生压缩。
2. 请求前缀与 live 请求同源：`system` / `tools` / `history` / `thinking` 四段切分；Middleware 请求带 beta 头与幂等键。
3. 成功后：摘要、签名块、provider 用量随压缩结果返回并落库（`line=native`），跳过本地摘要。
4. 失败/超时/429/4xx：记录 `[ide-agent] 压缩线路` 事件后回退本地摘要，不阻断主链路。
5. 用户中止：直接抛出，不触发回退。
6. 同前缀重复压缩：命中进程内复用缓存（`preserveData` 语义），不重复计费。
7. Responses 线路：请求体在开关开启时追加 `compaction_trigger`；流中 `response.output_item.done.item.type=compaction` 被识别并记录。

## 观测

- `nativeCompactionArbitration` 产出 `compaction-line` 事件（`line` / `fallback` / `reason`），日志前缀 `[ide-agent] 压缩线路`。
- Responses 压缩项记录 `[responses] 原生压缩项`。

## 回退

显式关闭 `YUAN_NATIVE_COMPACTION`，或移除凭据即可回到本地摘要路径；已落库的原生压缩记录仍可读取。
