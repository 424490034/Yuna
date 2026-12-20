// info 管理知识项工具
// info 支持添加/删除/刷新知识项
import { deadline } from '@deepseek-ai/dsh-timeout';
import * as z from 'zod';
import * as path from 'path';
import * as fs from 'fs';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { jobManager } from './JobManager';
import { reindexItem } from './ReindexService';
import { aiLogger } from '../../../logger';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info 管理知识项参数类型
type ManageKnowledgeItemParams = {
  operation: 'add' | 'delete' | 'refresh';
  baseId: number;
  itemId?: string;
  source?: 'url' | 'note';
  name?: string;
  url?: string;
  noteContent?: string;
};

// info 管理知识项参数 Schema
const parameters = z.object({
  operation: z.enum(['add', 'delete', 'refresh']).describe('操作类型：add=添加, delete=删除, refresh=刷新'),
  baseId: z.number().describe('知识库ID'),
  itemId: z.string().describe('知识项ID（delete/refresh 操作必填）').optional(),
  source: z.enum(['url', 'note']).describe('添加操作的知识项来源类型').optional(),
  name: z.string().describe('添加操作的知识项名称').optional(),
  url: z.string().describe('添加操作中 URL 来源的地址').optional(),
  noteContent: z.string().describe('添加操作中笔记来源的文本内容').optional(),
});

// info 抓取 URL 内容为 markdown 文本（30s 超时）
async function fetchUrlContent(url: string): Promise<string> {
  const requestDeadline = deadline(undefined, 30_000, 'KNOWLEDGE_FETCH_TIMEOUT');
  try {
    const response = await fetch(url, {
      signal: requestDeadline.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    const html = await response.text();

    // info 简单提取文本内容（去除 HTML 标签）
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, '\n')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    return `# ${url}\n\n${text}`;
  } finally {
    requestDeadline[Symbol.dispose]();
  }
}

/** 管理知识项工具：添加/删除/刷新知识库中的文档 */
export const manageKnowledgeItem: AnyAgentTool<ManageKnowledgeItemParams> = {
  name: 'manageKnowledgeItem',
  description:
    '管理知识库中的知识项。支持三种操作：' +
    'add — 添加URL或笔记到知识库；' +
    'delete — 删除知识库中的指定项；' +
    'refresh — 刷新（重新索引）知识库中的指定项。',
  parameters,
  execute: async (params: ManageKnowledgeItemParams) => {
    const { operation, baseId, itemId, source, name, url, noteContent } = params;

    try {
      // info 验证知识库存在
      const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
      if (!base) {
        return JSON.stringify({ error: `知识库不存在: baseId=${baseId}` });
      }

      if (operation === 'add') {
        // info 添加操作
        if (!source || !name) {
          return JSON.stringify({ error: '添加操作需要 source 和 name 参数' });
        }

        let content: string;
        let snapshotFileName: string;

        if (source === 'url') {
          if (!url) {
            return JSON.stringify({ error: 'URL 来源需要 url 参数' });
          }
          aiLogger.info(`[manageKnowledgeItem] 抓取 URL: ${url}`);
          content = await fetchUrlContent(url);
          const urlHash = Buffer.from(url).toString('base64').replace(/[/+=]/g, '_').slice(0, 32);
          snapshotFileName = `url_${urlHash}.md`;
        } else if (source === 'note') {
          if (!noteContent) {
            return JSON.stringify({ error: '笔记来源需要 noteContent 参数' });
          }
          content = noteContent;
          snapshotFileName = `note_${Date.now()}.md`;
        } else {
          return JSON.stringify({ error: `不支持的知识项来源: ${source}` });
        }

        // info 保存快照文件
        const snapshotPath = path.join(base.rootPath, snapshotFileName);
        fs.mkdirSync(base.rootPath, { recursive: true });
        fs.writeFileSync(snapshotPath, content, 'utf-8');

        // info 创建知识项记录
        const now = Date.now();
        const item = await AIKnowledgeStore.createItem({
          baseId,
          type: source,
          path: snapshotFileName,
          name,
          source,
          data: JSON.stringify({
            url: url || undefined,
            snapshotPath,
            createdAt: now,
          }),
          status: 'preparing',
          chunkCount: 0,
          createdAt: now,
          updatedAt: now,
        });

        // info 入队索引任务
        jobManager
          .enqueueJob('add-item', baseId, item.id, `manage-add-${baseId}-${item.id}`)
          .catch((err) => {
            aiLogger.error(`[manageKnowledgeItem] 入队索引任务失败: ${String(err)}`);
          });

        return JSON.stringify({
          success: true,
          operation: 'add',
          itemId: item.id,
          name: item.name,
          message: `知识项已添加并开始索引: ${item.name}`,
        });
      }

      if (operation === 'delete') {
        // info 删除操作
        if (!itemId) {
          return JSON.stringify({ error: '删除操作需要 itemId 参数' });
        }

        const item = await AIKnowledgeStore.getItemById(itemId);
        if (!item) {
          return JSON.stringify({ error: `知识项不存在: itemId=${itemId}` });
        }

        // info 入队删除任务
        jobManager
          .enqueueJob('delete-item', baseId, itemId, `manage-delete-${baseId}-${itemId}`)
          .catch((err) => {
            aiLogger.error(`[manageKnowledgeItem] 入队删除任务失败: ${String(err)}`);
          });

        return JSON.stringify({
          success: true,
          operation: 'delete',
          itemId,
          message: '知识项已加入删除队列，正在异步清理',
        });
      }

      if (operation === 'refresh') {
        // info 刷新（重新索引）操作
        if (!itemId) {
          return JSON.stringify({ error: '刷新操作需要 itemId 参数' });
        }

        const item = await AIKnowledgeStore.getItemById(itemId);
        if (!item) {
          return JSON.stringify({ error: `知识项不存在: itemId=${itemId}` });
        }

        // info 验证源文件存在
        const fullPath = path.isAbsolute(item.path)
          ? item.path
          : path.join(base.rootPath, item.path);

        if (!fs.existsSync(fullPath)) {
          return JSON.stringify({
            error: `源文件不存在: ${fullPath}。请先检查文件是否已被移动或删除。`,
          });
        }

        // info 异步触发重新索引
        reindexItem(base, itemId, fullPath).catch((err) => {
          aiLogger.error(`[manageKnowledgeItem] 刷新索引失败: itemId=${itemId}, error=${String(err)}`);
        });

        return JSON.stringify({
          success: true,
          operation: 'refresh',
          itemId,
          message: '知识项已开始重新索引',
        });
      }

      return JSON.stringify({ error: `未知操作类型: ${operation}` });
    } catch (error) {
      return JSON.stringify({ error: `管理知识项失败: ${String(error)}` });
    }
  },
};