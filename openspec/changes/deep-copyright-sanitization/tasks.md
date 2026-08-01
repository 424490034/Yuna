## Batch 1: Foundation（底层基础）

- [ ] 1.1 提取 Foundation 层接口契约（types、constants、MCP base classes、utils）
- [ ] 1.2 架构重写 `aiRuntime/mcp/types.ts` — 独立设计 MCP 类型系统
- [ ] 1.3 架构重写 `aiRuntime/mcp/constants.ts` — 独立设计常量定义
- [ ] 1.4 架构重写 `aiRuntime/mcp/base/` — 独立设计 MCP 基类（Handler、Server 基类）
- [ ] 1.5 架构重写 `aiRuntime/utils/` 底层工具函数
- [ ] 1.6 更新 Foundation 层测试，确保全部通过

## Batch 2: Core（核心运行时）

- [ ] 2.1 提取 Core 层接口契约（Provider、ModelFactory、AiRuntimeCore）
- [ ] 2.2 架构重写 `aiRuntime/core/Provider.ts` — 独立设计 Provider 接口
- [ ] 2.3 架构重写 `aiRuntime/core/ModelFactory.ts` — 独立设计模型工厂
- [ ] 2.4 架构重写 `aiRuntime/core/AiRuntimeCore.ts` — 独立设计核心运行时
- [ ] 2.5 更新 Core 层测试，确保全部通过

## Batch 3: MCP Builtin Tools（内置工具）

- [ ] 3.1 提取 MCP Tools 层接口契约（14+ 工具）
- [ ] 3.2 架构重写 `aiRuntime/mcp/builtins/builtinTools/` — 独立设计内置工具集
- [ ] 3.3 架构重写 `aiRuntime/mcp/builtins/autonomyTools/` — 独立设计自主工具集
- [ ] 3.4 架构重写 `aiRuntime/mcp/builtins/filesystem/` — 独立设计文件系统工具
- [ ] 3.5 架构重写 `aiRuntime/mcp/builtins/browser/` — 独立设计浏览器工具
- [ ] 3.6 架构重写 `aiRuntime/mcp/builtins/memory/` 和 `workspaceMemory/` — 独立设计内存工具
- [ ] 3.7 架构重写 `aiRuntime/mcp/builtins/fetch/` — 独立设计网络请求工具
- [ ] 3.8 架构重写 `aiRuntime/mcp/builtins/braveSearch/` — 独立设计搜索工具
- [ ] 3.9 架构重写 `aiRuntime/mcp/builtins/sequentialthinking/` — 独立设计思考工具
- [ ] 3.10 架构重写 `aiRuntime/mcp/builtins/skills/` — 独立设计技能管理工具
- [ ] 3.11 架构重写 `aiRuntime/mcp/builtins/python/` — 独立设计 Python 执行工具
- [ ] 3.12 架构重写 `aiRuntime/mcp/builtins/assistant/` — 独立设计助手工具
- [ ] 3.13 架构重写 `aiRuntime/mcp/builtins/agentTools/` — 独立设计代理工具
- [ ] 3.14 架构重写 `aiRuntime/mcp/builtins/difyKnowledge/` — 独立设计知识库工具
- [ ] 3.15 更新所有 MCP tool 测试，确保全部通过

## Batch 4: Agent System（代理系统）

- [ ] 4.1 提取 Agent System 层接口契约（生命周期、provisioner、factory）
- [ ] 4.2 架构重写 Agent 生命周期接口，采用独立设计
- [ ] 4.3 架构重写 `aiRuntime/agents/BuiltinAgentProvisioner.ts` — 独立实现 agent 供应
- [ ] 4.4 架构重写 `aiRuntime/agents/createFeatureAgent.ts` — 独立实现 agent 创建
- [ ] 4.5 更新所有 agent 相关测试，确保全部通过

## Batch 5: Runtime Drivers（运行时驱动）

- [ ] 5.1 提取 Runtime Drivers 层接口契约（driver 接口、tool registry、注册机制）
- [ ] 5.2 架构重写 `aiRuntime/runtimes/ClaudeCodeRuntimeDriver.ts` — 独立实现驱动
- [ ] 5.3 架构重写 `aiRuntime/runtimes/toolRegistry.ts` — 独立实现工具注册
- [ ] 5.4 架构重写 `aiRuntime/runtimes/registerDrivers.ts` — 独立实现驱动注册
- [ ] 5.5 更新所有 runtime 相关测试，确保全部通过

## Batch 6: 边缘层（API / Gateway / CLI）

- [ ] 6.1 提取边缘层接口契约
- [ ] 6.2 架构重写 `nodeServer/server/ai/` 中相似的 API 路由实现
- [ ] 6.3 架构重写 `gateway/` 中残留的相似接口引用
- [ ] 6.4 架构重写 `codeCli.ts` 中相似的 CLI 配置逻辑
- [ ] 6.5 更新边缘层测试，确保全部通过

## Batch 7: 版权声明专项清理

- [ ] 7.1 全局搜索并移除所有 cherry-studio 版权声明、作者归属
- [ ] 7.2 全局搜索并移除所有 AGPL 许可证引用（非 yuan-platform 自身的）
- [ ] 7.3 检查所有文件头部注释，确保无 cherry-studio 相关归属

## Batch 8: 全面验证

- [ ] 8.1 运行 `pnpm run typecheck` 确认无编译错误
- [ ] 8.2 运行 `pnpm run lint` 确认无 lint 错误
- [ ] 8.3 运行 `pnpm test` 确认全部测试通过
- [ ] 8.4 与 cherry-studio 源码进行最终结构对比，确认无实质性相似
- [ ] 8.5 全局搜索 `cherry`（排除 `git cherry-pick`）确认无残留
- [ ] 8.6 全局搜索 cherry-studio 文件路径、项目名引用确认无残留