// info Memory 内置 MCP Server
// info 本地知识图谱(实体/关系/观察),持久化到文件,纯内存操作安全,全部自动批准

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import path from 'node:path';
import { DATABASE_PATH } from '../../../../../config/folderAssets';
import { aiLogger } from '../../../../logger';
import { getBuiltinMcpSettings } from '../builtinSettings';
import { KnowledgeGraphManager } from './knowledgeGraph';

// info 图谱默认存储路径(数据库同级 mcp/memory 目录下)
const DEFAULT_GRAPH_PATH = path.join(DATABASE_PATH, 'mcp', 'memory', 'graph.json');

// info 创建 Memory server 实例
export async function createMemoryServer(): Promise<McpServer> {
  // info 读取全局设置中的图谱路径(空则用默认路径)
  const settings = getBuiltinMcpSettings();
  const graphPath = settings.memory.graphFilePath.trim() || DEFAULT_GRAPH_PATH;
  const manager = new KnowledgeGraphManager(graphPath);
  await manager.initialize();
  aiLogger.info(`[Builtin:Memory] 知识图谱已加载: ${graphPath}`);

  const server = new McpServer(
    { name: 'memory', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 创建实体
  server.registerTool(
    'create_entities',
    {
      description: '创建若干实体(知识图谱节点)。已存在的同名实体会被跳过。',
      inputSchema: {
        entities: z
          .array(
            z.object({
              name: z.string().describe('实体名(唯一键)'),
              entityType: z.string().describe('实体类型'),
              observations: z.array(z.string()).describe('观察列表'),
            }),
          )
          .describe('待创建的实体列表'),
      },
    },
    async (args) => {
      const created = await manager.createEntities(args.entities);
      return { content: [{ type: 'text', text: JSON.stringify(created, null, 2) }] };
    },
  );

  // info 创建关系
  server.registerTool(
    'create_relations',
    {
      description: '在已存在的实体间创建关系。两端实体必须已存在,已存在的关系会被跳过。',
      inputSchema: {
        relations: z
          .array(
            z.object({
              from: z.string().describe('起始实体名'),
              to: z.string().describe('目标实体名'),
              relationType: z.string().describe('关系类型'),
            }),
          )
          .describe('待创建的关系列表'),
      },
    },
    async (args) => {
      const created = await manager.createRelations(args.relations);
      return { content: [{ type: 'text', text: JSON.stringify(created, null, 2) }] };
    },
  );

  // info 添加观察
  server.registerTool(
    'add_observations',
    {
      description: '向已存在实体追加观察,重复观察会被跳过。',
      inputSchema: {
        observations: z
          .array(
            z.object({
              name: z.string().describe('实体名'),
              observations: z.array(z.string()).describe('新增观察列表'),
            }),
          )
          .describe('观察追加项列表'),
      },
    },
    async (args) => {
      const added = await manager.addObservations(args.observations);
      return { content: [{ type: 'text', text: JSON.stringify(added, null, 2) }] };
    },
  );

  // info 删除实体
  server.registerTool(
    'delete_entities',
    {
      description: '删除实体,并级联删除涉及该实体的关系。',
      inputSchema: {
        entityNames: z.array(z.string()).describe('待删除的实体名列表'),
      },
    },
    async (args) => {
      await manager.deleteEntities(args.entityNames);
      return { content: [{ type: 'text', text: '实体已删除' }] };
    },
  );

  // info 删除观察
  server.registerTool(
    'delete_observations',
    {
      description: '删除指定实体的特定观察。',
      inputSchema: {
        deletions: z
          .array(
            z.object({
              entityName: z.string().describe('实体名'),
              observations: z.array(z.string()).describe('待删除的观察列表'),
            }),
          )
          .describe('删除项列表'),
      },
    },
    async (args) => {
      await manager.deleteObservations(args.deletions);
      return { content: [{ type: 'text', text: '观察已删除' }] };
    },
  );

  // info 删除关系
  server.registerTool(
    'delete_relations',
    {
      description: '删除指定的关系。',
      inputSchema: {
        relations: z
          .array(
            z.object({
              from: z.string(),
              to: z.string(),
              relationType: z.string(),
            }),
          )
          .describe('待删除的关系列表'),
      },
    },
    async (args) => {
      await manager.deleteRelations(args.relations);
      return { content: [{ type: 'text', text: '关系已删除' }] };
    },
  );

  // info 读取全图
  server.registerTool(
    'read_graph',
    {
      description: '读取整个知识图谱(实体与关系)。',
      inputSchema: {},
    },
    async () => {
      const graph = manager.readGraph();
      return { content: [{ type: 'text', text: JSON.stringify(graph, null, 2) }] };
    },
  );

  // info 搜索节点
  server.registerTool(
    'search_nodes',
    {
      description: '按关键字搜索节点(匹配 name/entityType/observations,大小写不敏感),返回匹配节点及其相关关系。',
      inputSchema: {
        query: z.string().describe('搜索关键字'),
      },
    },
    async (args) => {
      const result = manager.searchNodes(args.query);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    },
  );

  // info 打开节点
  server.registerTool(
    'open_nodes',
    {
      description: '按名称打开节点及其相关关系。',
      inputSchema: {
        names: z.array(z.string()).describe('实体名列表'),
      },
    },
    async (args) => {
      const result = manager.openNodes(args.names);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    },
  );

  return server;
}

