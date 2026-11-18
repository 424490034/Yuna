# 六期 WS-E 第二批（E11~E12）证据

- 分支：`port/omp-w15-a`
- 基线：`93b86183f`
- 日期：2026-11-18
- 范围：E11 MCP OAuth 刷新取消 + RFC 9728 资源元数据；E12 扩展包四链路验收

## 1. E11 OAuth 刷新取消与 RFC 9728

| 验收点 | 落点 | 结论 |
| --- | --- | --- |
| 取消不接管共享刷新 | `mcpOAuthRefreshCoordinatorCore.ts` | 单观察者取消只解除自身等待；仅当观察者归零才中止底层刷新；已取消调用不加入也不接管在途刷新 |
| 迟到 rejection 被观察 | `mcpOAuthRefreshCoordinatorCore.ts` | 底层任务 rejection 始终挂观察器；取消/超时竞速结束后不再产生未处理拒绝 |
| challenge 解析 | `mcpOAuthResourceMetadataCore.ts` | 从 `WWW-Authenticate` 提取 `resource_metadata` / `scope` / `error`，支持多值合并 |
| resource metadata 生效 | `mcpOAuthResourceMetadataCore.ts`、`McpClientRuntime.ts` | challenge 声明地址同源优先，否则按 RFC 9728 路径插入推导；刷新时把元数据地址与 scope 传入 SDK `auth()`，token 请求携带正确 audience |
| 线索持久化 | `oauth/storage.ts`、`oauth/provider.ts` | 只持久化元数据地址与 scope，不含凭据原文；跨连接刷新可复现 |

## 2. E12 扩展包四链路验收

| 链路 | 验收方式 | 结论 |
| --- | --- | --- |
| MCP 真实 stdio server | 夹具 `e12StdioServer.mjs` 经 `buildStdioTransport` 真实拉起，`listTools` 命中 `echo`，`callTool` 返回 `echo:ok` | 连接/发现/调用全通 |
| 无孤儿进程 | 连接后读取子进程 pid，`client.close()` 后轮询 `process.kill(pid, 0)` 直至 `ESRCH` | 5s 内退出，无残留 |
| 技能安装/升级 | `installSkillPackage` 真实落盘到 `<workspace>/.yuna/skills`，覆盖安装后内容由「版本一」升级为「版本二」 | 通过 |
| 插件安装/升级 | `materializeLocalPluginInstall` 原子替换；新版本移除的遗留文件不残留 | 通过 |
| 钩子阻断 | `createToolHookRuntime` + 真实钩子内核，pre-tool 返回 `block` | 工具未执行，错误带原因「禁止写入」 |

## 3. 验证命令

```text
pnpm exec jest src/main/utils/aiRuntime/mcp/__tests__/mcpOAuthResourceMetadataCore.test.ts \
  src/main/utils/aiRuntime/mcp/__tests__/mcpOAuthRefreshCoordinatorCore.test.ts \
  src/main/utils/aiRuntime/mcp/__tests__/e12ExtensionAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/e12ExtensionAcceptance.test.ts --runInBand
```

结果：4 个测试套件全部通过（E11 19 项、E12 4 项）。

> 说明：E12 的 MCP 链路使用本机 Node 真实子进程；未覆盖外部网络 MCP 服务、真实第三方插件市场下载与图形界面交互，均需人工环境，不在本证据内声明通过。
