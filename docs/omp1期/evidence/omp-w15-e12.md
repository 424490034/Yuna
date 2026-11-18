# 六期 WS-E 第二批（E11~E12）证据

- 分支：`port/omp-fix-acc`
- 基线：`0feffc90e`（本轮补测起点）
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

## 2. E12 扩展包四链路验收（本轮补测）

| 链路 | 验收方式 | 结论 |
| --- | --- | --- |
| Hook 真实子进程 | `.yuna/hooks.json` 由生产 `readWorkspaceHooksConfig` 解析；`createToolHookRuntime` 不注入 executor，走 `createChildProcessHookExecutor` 拉起 `node` 脚本；脚本放在带空格目录，输出 `{block:true,reason:'禁止写入'}` | 前置钩子真实阻断，工具未执行，错误带原因 |
| MCP 生产运行时 | `McpClientRuntime.registerEphemeralServer` + `connect` 连接真实 stdio 夹具；`listToolsFromCache` 命中 `echo`，`callTool` 返回 `echo:ok`，`disconnect` 后状态为 `disconnected` | 生产建连/发现/调用/断开全通 |
| MCP 无孤儿 | 同一夹具经真实 stdio transport 连接后读取子进程 pid，`close()` 后轮询 `process.kill(pid,0)` 直至 `ESRCH` | 5s 内退出，无残留 |
| 技能安装/升级 | `installSkillPackage` 真实落盘到 `<workspace>/.yuna/skills`，覆盖安装后内容由「版本一」升级为「版本二」 | 通过 |
| 插件市场安装/升级/禁用 | 本地打包市场夹具经 `installMarketplacePlugin` 真实安装；升级走同一入口原子替换并移除旧版遗留文件；`setInstalledPluginEnabled(false)` 写入 `.yuna-plugin.json`，升级后停用状态保留，再启用恢复 | 安装、升级、禁用、再启用全通 |
| 市场来源注入方式 | `e12ExtensionAcceptance.test.ts` 使用 `jest.mock('../plugins/marketplaceStore')` 注入本地市场清单夹具；真实执行安装/替换/停用落盘路径 | 已说明，未连接远端 registry |
| Windows 引号命令 | `hooksRunner` 对 `cmd /d /s /c` 补最外层引号，带空格路径的引用命令可正确执行 | 修复后真实子进程可用 |

## 3. 验证命令

```text
pnpm exec jest src/main/utils/aiRuntime/mcp/__tests__/mcpOAuthResourceMetadataCore.test.ts \
  src/main/utils/aiRuntime/mcp/__tests__/mcpOAuthRefreshCoordinatorCore.test.ts \
  src/main/utils/aiRuntime/mcp/__tests__/e12ExtensionAcceptance.test.ts \
  src/main/utils/aiRuntime/ide/__tests__/e12ExtensionAcceptance.test.ts --runInBand
```

结果：4 个测试套件全部通过（E11 19 项、E12 5 项）。

```text
pnpm exec eslint src/main/utils/aiRuntime/ide/hooks/hooksRunner.ts \
  src/main/utils/aiRuntime/ide/__tests__/e12ExtensionAcceptance.test.ts \
  src/main/utils/aiRuntime/mcp/__tests__/e12ExtensionAcceptance.test.ts
pnpm run typecheck
```

结果：ESLint 无告警；类型检查通过。

## 4. 未实测边界

- 未连接外部网络 MCP 服务、第三方插件市场下载与图形界面交互；本地市场夹具覆盖真实安装/升级/禁用流程，不等同远端网络与签名信任环境。
- 插件市场链路的市场清单来源由 `marketplaceStore` 替身注入（本地 `marketplace.json` 夹具），安装、原子替换、停用状态持久化均为真实落盘；未连接远端 registry 或真实签名信任链。
- MCP 无孤儿断言取自真实 stdio transport；生产运行时复用同一传输实现。
