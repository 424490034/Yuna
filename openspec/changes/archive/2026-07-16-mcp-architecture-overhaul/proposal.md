# Proposal: MCP Architecture Overhaul

## Why

yuan-platform 的 MCP 管理系统在功能、UI 设计、后端架构三个维度上与 Cherry Studio 存在显著差距。当前缺失工具级管理、Server 信任机制、搜索过滤、实时日志等关键功能，且内置/用户 Server 混排导致用户认知混乱。这些问题直接影响 AI Agent 对工具的可控性和用户的安全体验。

## What

### 核心改动

1. **工具级管理（P0）**
   - 新增 `disabledTools` 和 `disabledAutoApproveTools` 字段
   - UI DataTable 支持逐工具启用/禁用、自动批准切换
   - 工具 inputSchema 展开查看

2. **Server 信任机制（P0）**
   - 新增 `isTrusted` 字段
   - 首次启动 stdio Server 弹出安全确认弹窗
   - 信任状态持久化

3. **页面架构重构（P1）**
   - 内置 Server 和用户 Server 分离为独立 Tab/页面
   - Server 详情从抽屉升级为独立路由页面
   - 搜索栏 + 过滤维度（启用状态/传输类型/来源）

4. **后端架构改进（P1）**
   - 连接并发控制（pendingClients Map）
   - 连接前 ping 活性检查
   - 实时日志 IPC 推送（替代轮询拉取）
   - 敏感信息脱敏（日志中隐藏 apiKey/token）

5. **扩展功能（P2）**
   - 拖拽排序 + 持久化
   - Server 版本信息获取
   - NPM/PIP 镜像源配置（stdio Server）
   - 工具调用链路追踪

### Non-Goals

- 不引入 DXT/MCPB 包导入（复杂度高，后续独立 change）
- 不引入 OAuth 认证（需完整 OAuth 基础设施，后续独立 change）
- 不引入 Provider 服务商集成（需服务商 API 合同）
- 不引入 browser 内置 Server（Edge Agent 已覆盖浏览器场景）
- 不替换组件库（保持 antd + styled-components）
