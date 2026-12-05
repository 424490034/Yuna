// info 内置 MCP Server 默认定义清单(含工厂)
// info BUILTIN_SEED 纯数据已分离到 seed.ts,持久层只 import seed.ts(零依赖,不引入 server 工厂)
// info 工厂一律通过动态 import 惰性加载 server 模块：
// info 1) registry 动态 chunk 不与主入口静态共享服务模块，规避 rolldown 跨 chunk 初始化 panic
// info 2) 未启用的内置 server 模块不加载，降低启动开销

import os from 'node:os';
import path from 'node:path';
import type { BuiltinServerDef } from './types';

import { getBuiltinMcpSettings } from './builtinSettings';

// info filesystem 默认允许目录(用户主目录下的 Documents,可由全局设置覆盖)
function defaultFilesystemRoots(): string[] {
  return [path.join(os.homedir(), 'Documents')];
}

// info memory 默认自动批准工具(本地知识图谱,全工具)
const MEMORY_AUTO_APPROVE_TOOLS = [
  'create_entities',
  'create_relations',
  'add_observations',
  'delete_entities',
  'delete_observations',
  'delete_relations',
  'read_graph',
  'search_nodes',
  'open_nodes',
];

// info 内置 server 定义(含工厂,供 registry createAll)
export const BUILTIN_SERVER_DEFS: BuiltinServerDef[] = [
  {
    builtinId: 'builtin.sequentialthinking',
    name: 'sequentialthinking',
    displayName: '思维链',
    description: '动态反思式思维链工具,将复杂问题拆解为多步思维',
    transport: 'inMemory',
    autoStart: true,
    // info 纯内存无副作用,全部自动批准
    defaultAutoApproveTools: ['sequentialthinking'],
    factory: async () =>
      (await import('./sequentialthinking')).createSequentialThinkingServer(),
  },
  {
    builtinId: 'builtin.fetch',
    name: 'fetch',
    displayName: '网页抓取',
    description: '抓取 URL 内容(html/markdown/txt/json),含 SSRF 防护',
    transport: 'inMemory',
    autoStart: true,
    // info fetch 默认不自动批准(SSRF 风险),每个 URL 需人工确认
    defaultAutoApproveTools: [],
    factory: async () => (await import('./fetch')).createFetchServer(),
  },
  {
    builtinId: 'builtin.memory',
    name: 'memory',
    displayName: '记忆',
    description: '本地知识图谱(实体/关系/观察),持久化到文件',
    transport: 'inMemory',
    autoStart: true,
    defaultAutoApproveTools: MEMORY_AUTO_APPROVE_TOOLS,
    factory: async () => (await import('./memory')).createMemoryServer(),
  },
  {
    builtinId: 'builtin.filesystem',
    name: 'filesystem',
    displayName: '文件系统',
    description: '文件读写/编辑/删除/列表/glob/grep,含路径安全校验',
    transport: 'inMemory',
    autoStart: true,
    // info 仅读操作(read/ls/glob/grep)自动批准,write/edit/delete 强制审批
    defaultAutoApproveTools: ['read', 'ls', 'glob', 'grep'],
    factory: async () => {
      const settings = getBuiltinMcpSettings();
      const roots =
        settings.filesystem.allowedRoots.length > 0
          ? settings.filesystem.allowedRoots
          : defaultFilesystemRoots();
      const { createFilesystemServer } = await import('./filesystem');
      return createFilesystemServer({ allowedRoots: roots });
    },
  },
  {
    builtinId: 'builtin.skills',
    name: 'skills',
    displayName: '技能管理',
    description: '搜索、安装、卸载、创建和管理 AI 技能(Skills)',
    transport: 'inMemory',
    autoStart: true,
    // info 技能管理工具安全,全部自动批准
    defaultAutoApproveTools: ['skills'],
    factory: async () => (await import('./skills')).createSkillsServer(),
  },
  {
    builtinId: 'builtin.python',
    name: 'python',
    displayName: 'Python 执行',
    description: '在系统 Python 3 环境中执行 Python 代码',
    transport: 'inMemory',
    autoStart: true,
    defaultAutoApproveTools: [],
    factory: async () => (await import('./python/index')).createPythonServer(),
  },
  {
    builtinId: 'builtin.browser',
    name: 'browser',
    displayName: '浏览器',
    description:
      '控制内置浏览器进行页面导航、内容抓取、截图、执行 JS 等操作，支持多标签与隐私模式',
    transport: 'inMemory',
    autoStart: true,
    // info open/list_tabs/switch_tab/close_tab/screenshot/snapshot 为读/低风险操作自动批准
    // info execute(任意 JS)/reset(破坏性)需审批
    defaultAutoApproveTools: [
      'open',
      'list_tabs',
      'switch_tab',
      'close_tab',
      'screenshot',
      'snapshot',
    ],
    factory: async () => {
      const [{ createBrowserServer }, { BrowserController }] = await Promise.all([
        import('./browser/index'),
        import('./browser/controller'),
      ]);
      return createBrowserServer({ controller: new BrowserController() });
    },
  },
  {
    builtinId: 'builtin.workspace-memory',
    name: 'workspace-memory',
    displayName: '工作区记忆',
    description: '管理 Agent 工作区持久化记忆（CLAUDE.md 等）',
    transport: 'inMemory',
    autoStart: true,
    defaultAutoApproveTools: [],
    factory: async () => (await import('./workspaceMemory/index')).createWorkspaceMemoryServer(os.homedir()),
  },
  {
    builtinId: 'builtin.builtin-tools',
    name: 'yuna-tools',
    displayName: '内置工具',
    description: '网页搜索/抓取、知识库检索/读取/列表/管理、图像生成等内置能力',
    transport: 'inMemory',
    autoStart: true,
    // info 读操作自动批准, kb_manage/generate_image 涉及副作用需审批
    defaultAutoApproveTools: [
      'web_search',
      'web_fetch',
      'kb_search',
      'kb_read',
      'kb_list',
      'report_artifacts',
    ],
    factory: async () => (await import('./builtinTools/index')).createYunaBuiltinToolsServer(),
  },
  {
    builtinId: 'builtin.autonomy-tools',
    name: 'autonomy-tools',
    displayName: '自主工具',
    description: '定时任务管理(cron)、通知推送(notify)、Agent 配置读写(config)',
    transport: 'inMemory',
    autoStart: true,
    // info 读操作自动批准, cron_create/delete/trigger 和 notify 需审批
    defaultAutoApproveTools: ['cron_list', 'config_get'],
    factory: async () => (await import('./autonomyTools/index')).createYunaAutonomyToolsServer({ agentId: 'default' }),
  },
  {
    builtinId: 'builtin.cli-tools',
    name: 'cli-tools',
    displayName: 'CLI 工具',
    description: 'CLI 工具清单查看、搜索和安装管理',
    transport: 'inMemory',
    autoStart: true,
    // info cli_list/cli_search 为读操作自动批准(与运行时 builtinApproval 白名单一致), cli_install 需审批
    defaultAutoApproveTools: ['cli_list', 'cli_search'],
    factory: async () => (await import('./cliTools/index')).createYunaCliToolsServer(),
  },
  {
    builtinId: 'builtin.github',
    name: 'github',
    displayName: 'GitHub CLI',
    description: '通过本机 gh CLI 查询 PR/diff/CI 检查、Actions 运行、仓库概览与全局搜索（只读）',
    transport: 'inMemory',
    // info 依赖本机 gh CLI,未安装时工厂抛错;由用户显式启用后按需创建
    autoStart: false,
    defaultAutoApproveTools: [],
    factory: async () => (await import('./github/index')).createGithubServer(),
  },
  {
    builtinId: 'builtin.video-vision',
    name: 'video-vision',
    displayName: '视频理解',
    description:
      '视频理解工具族（核心 vendor 自 dsh-video-vision,MIT）：video_probe 容器元数据、video_outline 全文件文字地图（零图片 token）、' +
      'video_storyboard 接触表+时间码索引、video_zoom 短窗口细看、video_read 讲座/录屏 OCR 转文字;B站链接直读',
    transport: 'inMemory',
    // info 重计算能力（ffmpeg 解码/OCR）按需开启：probe/outline 纯读自动批准,storyboard/zoom/read 产生图片内容需审批
    autoStart: false,
    defaultAutoApproveTools: ['video_probe', 'video_outline'],
    factory: async () => (await import('./videoVision/index')).createVideoVisionServer(),
  },
  {
    builtinId: 'builtin.feed-scroll',
    name: 'feed-scroll',
    displayName: '内容聚合',
    description:
      '内容聚合工具族（核心 vendor 自 dsh-feed-scroll，MIT）：feed_scroll 多源内容拉取（B站/知乎/掘金/HN 等 11 源，兴趣加权去重）、' +
      'feed_read 正文/热评/字幕/关键帧读取、grab_image 图片直链落盘（Referer+转码）、feed_history 浏览历史与兴趣画像、' +
      'feed_share 分享准备（封面落盘+记账）、feed_watch 定时刷（接入 Gateway cron）',
    transport: 'inMemory',
    // info 外部 HTTP 拉取能力按需开启：feed_history 本地读自动批准，其余外网请求需审批
    autoStart: false,
    defaultAutoApproveTools: ['feed_history'],
    factory: async () => (await import('./feedScroll/index')).createFeedScrollServer(),
  },
  {
    builtinId: 'builtin.filee',
    name: 'filee',
    displayName: '文件转换',
    description:
      '文件格式转换工具族（依托 filee-cli，MIT）：263+ 格式离线转换（图片/PDF/Office文档/电子书/音视频/压缩包/字体/3D/地理数据），' +
      '含 PDF 合并/拆分/压缩、压缩包解压/打包、文件夹监听自动转换；CLI 引擎需经设置面板或 filee_install 下载',
    transport: 'inMemory',
    // info 本地文件转换能力按需开启：status/list_formats 纯读自动批准，转换类写入文件需审批
    autoStart: false,
    defaultAutoApproveTools: ['filee_status', 'filee_list_formats', 'filee_task_list'],
    factory: async () => (await import('./filee/index')).createFileeServer(),
  },
  {
    builtinId: 'builtin.mcp-admin',
    name: 'mcp-admin',
    displayName: 'MCP 管理',
    description:
      '模型自主安装/卸载 MCP server 的管理工具（默认审批档：每次写配置前需用户确认；开启全自主白名单后命中项可免审批）',
    transport: 'inMemory',
    // info 默认审批档：安装/卸载均不自动批准，逐次走既有工具审批链路；全自主仅对白名单入参生效
    autoStart: true,
    defaultAutoApproveTools: [],
    factory: async () => (await import('./mcpAdmin/index')).createMcpAdminServer(),
  },
];

export { defaultFilesystemRoots, MEMORY_AUTO_APPROVE_TOOLS };
