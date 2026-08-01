## Why

yuan-platform（MIT 协议）的 AI 运行时系统（aiRuntime/）在代码结构、模块划分、算法实现上与 cherry-studio（AGPL-3.0 协议）存在高度相似性。此前 `complete-copyright-sanitization` 变更仅完成了表面命名重命名（cherry→builtin/autonomy），未深入解决代码层面的衍生问题。AGPL-3.0 是强 copyleft 协议，其衍生作品必须同样以 AGPL 发布，与 MIT 协议不兼容。必须通过深度对比分析，识别并重写所有疑似衍生代码，确保 yuan-platform 的代码完全独立、无版权风险。

## What Changes

- **深度对比分析**：逐文件对比 `aiRuntime/` 与 cherry-studio `src/main/ai/` 的代码结构、算法实现、接口设计
- **代码重写**：对疑似衍生的模块进行独立重写，保留功能但改变实现方式
- **版权声明清理**：移除所有残留的 cherry-studio 版权声明、作者归属、许可证引用
- **算法差异化**：对核心算法（runtime driver、tool registry、agent provisioner、MCP server 创建等）进行重新设计，确保不是简单重命名
- **接口规范化**：将内部接口与 cherry-studio 的设计模式解耦，采用独立设计
- **全面验证**：对比验证确保功能完整性不变，同时无版权风险残留

## Capabilities

### New Capabilities

<!-- 本次变更为纯合规重构，不涉及新能力引入 -->

### Modified Capabilities

<!-- 本次变更为纯合规重构，不涉及规格变更 -->

## Impact

- **aiRuntime/runtimes/**: ClaudeCode runtime driver、tool registry、注册机制
- **aiRuntime/mcp/builtins/**: 全部内置 MCP 工具（builtinTools、autonomyTools、filesystem、browser、memory、fetch、braveSearch、sequentialthinking、skills、python、assistant、agentTools、difyKnowledge、workspaceMemory 等）
- **aiRuntime/agents/**: Agent 创建、BuiltinAgentProvisioner
- **aiRuntime/core/**: Provider 扩展注册、模型工厂、核心运行时
- **aiHelper/**: AI 辅助功能、Provider 初始化
- **nodeServer/server/ai/**: AI 相关 API 路由
- 影响范围约 80+ 文件，涉及 AI 运行时系统核心