// 保留项条目定义
export interface KeepEntry {
  // 稳定短标识
  id: string;
  // 相对仓库根的文件或目录路径
  paths: string[];
  // 是否允许零引用（入口直连或纯类型引用）
  allowZeroRefs?: boolean;
}

// 保留根目录前缀，避免路径重复书写
const RUNTIME = 'src/main/utils/aiRuntime';
// 节点服务根目录前缀
const NODE_SERVER = 'src/main/utils/nodeServer/server';
// AI 工具实现根目录前缀
const AI_TOOLS = 'src/main/utils/ai/tools';
// 壁纸非聊天 AI 路由目录
const WALLPAPER_AI = `${NODE_SERVER}/wallpaper/ai`;
// 桌面非聊天 AI 路由目录
const DESKTOP_AI = `${NODE_SERVER}/desktop/ai`;
// 浏览器底座目录前缀
const EDGE_PLAYWRIGHT = `${RUNTIME}/agents/edge/edgePlaywright`;

// 浏览器底座文件清单（不含 AI 工具、提示模板、元素上下文与旧 prepare 层）
const EDGE_PLAYWRIGHT_BASE = [
  'cssCompressor.ts',
  'edgePlaywrightService.ts',
  'edgePlaywrightWire.ts',
  'edgePreload.ts',
  'edgeSession.ts',
  'edgeViewCDPTarget.ts',
  'edgeViewDebugger.ts',
  'edgeViewEmulator.ts',
  'edgeViewFrameInspector.ts',
  'edgeViewGroup.ts',
  'edgeViewGroupService.ts',
  'edgeViewInspector.ts',
  'edgeViewRegistry.ts',
  'electronDebuggerTransport.ts',
  'frameIdRewrite.ts',
  'networkFilter.ts',
  'playwrightTab.ts',
  'types.ts',
].map((file) => `${EDGE_PLAYWRIGHT}/${file}`);

// G1 已退役：src/main/utils/aiRuntime/runtimes/claudeCode（不在保留清单内，禁止回流）
// 旧 AI 体系退役时必须保留的清单
export const KEEP_LIST: KeepEntry[] = [
  {
    // CodeCli 设置页共用的运行时与服务端路由
    id: 'codeCli',
    paths: [`${RUNTIME}/codeCli`, `${NODE_SERVER}/ai/codeCli`],
  },
  {
    // OpenClaw 对外网关
    id: 'gateway',
    paths: [`${RUNTIME}/gateway`],
  },
  {
    // Trace 管理页与回合追踪
    id: 'observability',
    paths: [`${RUNTIME}/observability`],
  },
  {
    // 多链路共用的 MCP 底座
    id: 'mcp',
    paths: [`${RUNTIME}/mcp`],
  },
  {
    // 多链路共用的核心公共模块
    id: 'core',
    paths: [
      `${RUNTIME}/core/session`,
      `${RUNTIME}/core/sessionManager.ts`,
      `${RUNTIME}/core/types`,
      `${RUNTIME}/core/toolAdapter.ts`,
      `${RUNTIME}/core/prepareRuntime.ts`,
      `${RUNTIME}/core/AiRuntimeCore.ts`,
      `${RUNTIME}/core/memory`,
      `${RUNTIME}/skills`,
    ],
  },
  {
    // yuna 与 Edge 共用的 SSE 流适配器
    id: 'core/chatStreamAdapter.ts',
    paths: [`${RUNTIME}/core/chatStreamAdapter.ts`],
  },
  {
    // core/tools 保留子集：工具注册、审批件与元工具，旧执行链路已退役
    id: 'core/tools 保留子集',
    paths: [
      `${RUNTIME}/core/tools/index.ts`,
      `${RUNTIME}/core/tools/types.ts`,
      `${RUNTIME}/core/tools/ToolRegistry.ts`,
      `${RUNTIME}/core/tools/ToolPolicySnapshot.ts`,
      `${RUNTIME}/core/tools/ToolApprovalRegistry.ts`,
      `${RUNTIME}/core/tools/approvalSessionMemory.ts`,
      `${RUNTIME}/core/tools/approvalWaiter.ts`,
      `${RUNTIME}/core/tools/approvalPolicyStore.ts`,
      `${RUNTIME}/core/tools/isApprovalGated.ts`,
      `${RUNTIME}/core/tools/registerLegacyTools.ts`,
      `${RUNTIME}/core/tools/repairToolCall.ts`,
      `${RUNTIME}/core/tools/generateImageTool.ts`,
      `${RUNTIME}/core/tools/painting.ts`,
      `${RUNTIME}/core/tools/builtins`,
      `${RUNTIME}/core/tools/mcp`,
      `${RUNTIME}/core/tools/meta`,
      `${RUNTIME}/core/tools/exposition`,
    ],
  },
  {
    // OpenClaw 渠道适配目录
    id: 'channels',
    paths: [`${NODE_SERVER}/channels`],
  },
  {
    // 被多处纯类型引用的流式类型定义
    id: 'core/stream/types.ts',
    paths: [`${RUNTIME}/core/stream/types.ts`],
  },
  {
    // 流式类型的传递依赖：终态累积、环形缓冲与生命周期纯类型
    id: 'core/stream 类型传递依赖',
    paths: [
      `${RUNTIME}/core/stream/finalMessageAccumulator.ts`,
      `${RUNTIME}/core/stream/StreamBuffer.ts`,
      `${RUNTIME}/core/stream/lifecycle/StreamLifecycle.ts`,
    ],
  },
  {
    // Edge 浏览器的 IPC 宿主底座
    id: 'edgeIpc',
    paths: [`${RUNTIME}/agents/edge/edgeIpc`],
  },
  {
    // Edge 浏览器本体能力，入口 import 可能位于主进程启动文件
    id: 'edgePlaywright',
    paths: EDGE_PLAYWRIGHT_BASE,
    allowZeroRefs: true,
  },
  {
    // 壁纸工具装配层、工具实现与非聊天 AI 路由
    id: 'wallpaper',
    paths: [
      `${RUNTIME}/agents/wallpaper/wallpaperTools.ts`,
      `${AI_TOOLS}/wallpaper`,
      `${WALLPAPER_AI}/keywords.ts`,
      `${WALLPAPER_AI}/recommend.ts`,
      `${WALLPAPER_AI}/styleMatch.ts`,
      `${WALLPAPER_AI}/skills.ts`,
    ],
  },
  {
    // 桌面工具装配层与非聊天 AI 路由（无 ai/tools/desktop 专属实现）
    id: 'desktop',
    paths: [
      `${RUNTIME}/agents/desktop/desktopTools.ts`,
      `${DESKTOP_AI}/classify.ts`,
      `${DESKTOP_AI}/organize.ts`,
      `${DESKTOP_AI}/wallpaperSuggest.ts`,
      `${DESKTOP_AI}/skills.ts`,
    ],
  },
  {
    // DeepSeek Harness runtime，可能仅由管理页按需加载
    id: 'runtimes/dsh',
    paths: [`${RUNTIME}/runtimes/dsh`],
    allowZeroRefs: true,
  },
  {
    // 子代理注册、持久化与单轮执行
    id: 'subagents',
    paths: [
      `${RUNTIME}/agents/subagents/SubagentRegistry.ts`,
      `${RUNTIME}/agents/subagents/subagentTurn.ts`,
      `${RUNTIME}/agents/subagents/subagentTurnSetup.ts`,
      `${RUNTIME}/agents/subagents/subagentPersistence.ts`,
      `${RUNTIME}/agents/subagents/subagentPrompt.ts`,
      `${RUNTIME}/agents/subagents/subagentToolInjector.ts`,
      `${RUNTIME}/agents/subagents/callerToolResolver.ts`,
      `${RUNTIME}/agents/subagents/builtinOverride.ts`,
      `${RUNTIME}/agents/subagents/builtinRegistry.ts`,
      `${RUNTIME}/agents/subagents/types.ts`,
    ],
  },
  {
    // 降级冻结：代理生命周期
    id: 'core/agentLifecycle.ts',
    paths: [`${RUNTIME}/core/agentLifecycle.ts`],
  },
  {
    // 降级冻结：提示词装配
    id: 'core/promptAssembler.ts',
    paths: [`${RUNTIME}/core/promptAssembler.ts`],
  },
  {
    // 运行时驱动抽象、注册表与共享事件工具
    id: 'runtimes/core',
    paths: [
      `${RUNTIME}/runtimes/types.ts`,
      `${RUNTIME}/runtimes/registry.ts`,
      `${RUNTIME}/runtimes/shared`,
    ],
  },
  {
    // 子代理与终端工具池共用基础
    id: 'agents/shared/baseTools.ts',
    paths: [`${RUNTIME}/agents/shared/baseTools.ts`],
  },
  {
    // callerToolResolver 依赖的终端工具池
    id: 'agents/terminal/terminalTools.ts',
    paths: [`${RUNTIME}/agents/terminal/terminalTools.ts`],
  },
  {
    // 定时任务历史数据保留（执行链路已退役，零引用属预期）
    id: 'scheduledTask store',
    paths: ['src/main/utils/nodeServer/store/ai/scheduledTask.ts'],
    allowZeroRefs: true,
  },
  {
    // G2 保留：Edge 非聊天共享类型与技能过滤
    id: 'agents/edge/types.ts',
    paths: [`${RUNTIME}/agents/edge/types.ts`],
  },
  {
    // G2 保留：提示词片段（promptAssembler 共用）
    id: 'agents/shared/promptFragments.ts',
    paths: [`${RUNTIME}/agents/shared/promptFragments.ts`],
  },
  {
    // G2 保留：Edge 非聊天 AI 路由（意图识别 / 书签元数据）
    id: 'edge/ai 非聊天路由',
    paths: [`${NODE_SERVER}/edge/ai/intent.ts`, `${NODE_SERVER}/edge/ai/bookmarkMeta.ts`],
  },
  {
    // 降级冻结：终端会话路由
    id: 'nodeServer/router/terminal/sessions.ts',
    paths: ['src/main/utils/nodeServer/router/terminal/sessions.ts'],
  },
  {
    // 降级冻结：AI 会话服务
    id: 'nodeServer/ai/sessions.ts',
    paths: [`${NODE_SERVER}/ai/sessions.ts`],
  },
];
