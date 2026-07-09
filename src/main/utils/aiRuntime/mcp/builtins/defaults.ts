// info 内置 MCP Server 默认定义清单(含工厂)
// info BUILTIN_SEED 纯数据已分离到 seed.ts,持久层只 import seed.ts(零依赖,不引入 server 工厂)

import os from 'node:os';
import path from 'node:path';
import type { BuiltinServerDef } from './types';
import { createSequentialThinkingServer } from './sequentialthinking';
import { createFetchServer } from './fetch';
import { createMemoryServer } from './memory';
import { createFilesystemServer } from './filesystem';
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
    factory: async () => createSequentialThinkingServer(),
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
    factory: async () => createFetchServer(),
  },
  {
    builtinId: 'builtin.memory',
    name: 'memory',
    displayName: '记忆',
    description: '本地知识图谱(实体/关系/观察),持久化到文件',
    transport: 'inMemory',
    autoStart: true,
    defaultAutoApproveTools: MEMORY_AUTO_APPROVE_TOOLS,
    factory: async () => createMemoryServer(),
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
      const roots = settings.filesystem.allowedRoots.length > 0
        ? settings.filesystem.allowedRoots
        : defaultFilesystemRoots();
      return createFilesystemServer({ allowedRoots: roots });
    },
  },
];

