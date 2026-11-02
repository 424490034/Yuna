// info 内置 MCP Server 纯数据 seed
// info 独立文件,零依赖(不引入 server 工厂),供持久层 ensureBuiltinServers
// info 与 defaults.ts 的 BUILTIN_SERVER_DEFS 保持一致,二者由 buildServerId 统一

import type { BuiltinSeedRow } from './types';

// info 内置 server 确定性 serverId 生成(非 uuid,便于 seed 幂等去重)
export function buildServerId(name: string): string {
  return `builtin.${name}`;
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

// info 内置 seed 数据(纯数据,与 BUILTIN_SERVER_DEFS 字段保持一致)
// info 新增内置 server 时,此处与 defaults.ts 的 BUILTIN_SERVER_DEFS 同步追加
export const BUILTIN_SEED: BuiltinSeedRow[] = [
  {
    builtinId: 'builtin.sequentialthinking',
    serverId: buildServerId('sequentialthinking'),
    name: 'sequentialthinking',
    displayName: '思维链',
    autoApproveTools: ['sequentialthinking'],
  },
  {
    builtinId: 'builtin.fetch',
    serverId: buildServerId('fetch'),
    name: 'fetch',
    displayName: '网页抓取',
    autoApproveTools: [],
  },
  {
    builtinId: 'builtin.memory',
    serverId: buildServerId('memory'),
    name: 'memory',
    displayName: '记忆',
    autoApproveTools: MEMORY_AUTO_APPROVE_TOOLS,
  },
  {
    builtinId: 'builtin.filesystem',
    serverId: buildServerId('filesystem'),
    name: 'filesystem',
    displayName: '文件系统',
    autoApproveTools: ['read', 'ls', 'glob', 'grep'],
  },
  {
    builtinId: 'builtin.skills',
    serverId: buildServerId('skills'),
    name: 'skills',
    displayName: '技能管理',
    autoApproveTools: ['skills'],
  },
  {
    builtinId: 'builtin.python',
    serverId: buildServerId('python'),
    name: 'python',
    displayName: 'Python 执行',
    autoApproveTools: [],
  },
  {
    builtinId: 'builtin.brave-search',
    serverId: buildServerId('brave-search'),
    name: 'brave-search',
    displayName: 'Brave 搜索',
    autoApproveTools: ['brave_web_search', 'brave_local_search'],
  },
  {
    builtinId: 'builtin.dify-knowledge',
    serverId: buildServerId('dify-knowledge'),
    name: 'dify-knowledge',
    displayName: 'Dify 知识库',
    // info 需配置 DIFY_KEY 等密钥,默认不注册,由用户显式启用
    autoStart: false,
    autoApproveTools: [],
  },
  {
    builtinId: 'builtin.didi-mcp',
    serverId: buildServerId('didi-mcp'),
    name: 'didi-mcp',
    displayName: '滴滴出行',
    // info 需配置 DIDI_API_KEY 密钥,默认不注册,由用户显式启用
    autoStart: false,
    autoApproveTools: [],
  },
  {
    builtinId: 'builtin.browser',
    serverId: buildServerId('browser'),
    name: 'browser',
    displayName: '浏览器',
    // info 通过 CDP 控制器驱动内置浏览器，默认注册可用
    autoStart: true,
    autoApproveTools: [
      'open',
      'list_tabs',
      'switch_tab',
      'close_tab',
      'screenshot',
      'snapshot',
    ],
  },
  {
    builtinId: 'builtin.workspace-memory',
    serverId: buildServerId('workspace-memory'),
    name: 'workspace-memory',
    displayName: '工作区记忆',
    autoApproveTools: [],
  },
  {
    builtinId: 'builtin.builtin-tools',
    serverId: buildServerId('yuna-tools'),
    name: 'yuna-tools',
    displayName: '内置工具',
    autoApproveTools: ['web_search', 'web_fetch', 'kb_search', 'kb_read', 'kb_list', 'report_artifacts'],
  },
  {
    builtinId: 'builtin.autonomy-tools',
    serverId: buildServerId('autonomy-tools'),
    name: 'autonomy-tools',
    displayName: '自主工具',
    autoApproveTools: ['cron_list', 'config_get'],
  },
  {
    builtinId: 'builtin.cli-tools',
    serverId: buildServerId('cli-tools'),
    name: 'cli-tools',
    displayName: 'CLI 工具',
    // info 与 defaults.ts defaultAutoApproveTools 一致：读操作自动批准，cli_install 需审批
    autoApproveTools: ['cli_list', 'cli_search'],
  },
  {
    builtinId: 'builtin.github',
    serverId: buildServerId('github'),
    name: 'github',
    displayName: 'GitHub CLI',
    // info 依赖本机 gh CLI,未安装时工厂抛错,默认不注册,由用户显式启用
    autoStart: false,
    autoApproveTools: [],
  },
  {
    builtinId: 'builtin.video-vision',
    serverId: buildServerId('video-vision'),
    name: 'video-vision',
    displayName: '视频理解',
    // info 重计算能力（ffmpeg 解码/OCR）按需开启,默认不自动启动,由用户显式启用
    autoStart: false,
    autoApproveTools: ['video_probe', 'video_outline'],
  },
  {
    builtinId: 'builtin.feed-scroll',
    serverId: buildServerId('feed-scroll'),
    name: 'feed-scroll',
    displayName: '内容聚合',
    // info 外部 HTTP 拉取能力按需开启,默认不自动启动,由用户显式启用
    autoStart: false,
    autoApproveTools: ['feed_history'],
  },
];

