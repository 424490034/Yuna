// info 知识库工作流编排服务
// info 提供 addItems/deleteItems/reindexItems 的统一编排层
// info 包含冲突检测、原子性保障、源文件验证等完整流程
import * as path from 'path';
import * as fs from 'fs';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { jobManager } from './JobManager';
import { KnowledgePathStorage } from './KnowledgePathStorage';
import { reindexItem, reindexBase } from './ReindexService';
import { aiLogger } from '../../../logger';

// info 工作流操作结果
export interface WorkflowResult {
  success: boolean;
  data?: unknown;
  error?: string;
}

// info 添加知识项输入
export interface AddItemInput {
  baseId: number;
  source: 'url' | 'note';
  name: string;
  url?: string;
  noteContent?: string;
  idempotencyKey?: string;
}

// info 删除知识项输入
export interface DeleteItemInput {
  baseId: number;
  itemId: string;
}

// info 重新索引知识项输入
export interface ReindexItemInput {
  baseId: number;
  itemId: string;
}

// info 重新索引整个知识库输入
export interface ReindexBaseInput {
  baseId: number;
  idempotencyKey?: string;
}

class KnowledgeWorkflowServiceClass {
  // info 添加知识项（URL/笔记）
  // info 包含：幂等性检查 → 快照创建 → 知识项记录创建 → 任务入队
  // info 任何步骤失败时回滚已创建的资源
  async addItems(input: AddItemInput): Promise<WorkflowResult> {
    const { baseId, source, name, url, noteContent, idempotencyKey } = input;

    try {
      // info 幂等性检查：如果提供了 idempotencyKey，检查是否已处理
      if (idempotencyKey) {
        const alreadyProcessed = await AIKnowledgeStore.checkIdempotency(idempotencyKey);
        if (alreadyProcessed) {
          aiLogger.info(`[KnowledgeWorkflowService] 幂等性检查命中: idempotencyKey=${idempotencyKey}，跳过重复处理`);
          return {
            success: true,
            data: { idempotencyKey, message: '操作已处理（幂等性跳过）' },
          };
        }
      }

      // info 验证知识库存在
      const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
      if (!base) {
        return { success: false, error: `知识库不存在: baseId=${baseId}` };
      }

      // info 获取内容快照
      let content: string;
      let snapshotFileName: string;

      if (source === 'url') {
        if (!url) {
          return { success: false, error: 'URL 来源需要 url 参数' };
        }
        aiLogger.info(`[KnowledgeWorkflowService] 抓取 URL: ${url}`);
        content = await this.fetchUrlContent(url);
        const urlHash = Buffer.from(url).toString('base64').replace(/[/+=]/g, '_').slice(0, 32);
        snapshotFileName = `url_${urlHash}.md`;
      } else if (source === 'note') {
        if (!noteContent) {
          return { success: false, error: '笔记来源需要 noteContent 参数' };
        }
        content = noteContent;
        snapshotFileName = `note_${Date.now()}.md`;
      } else {
        return { success: false, error: `不支持的知识项来源: ${source}` };
      }

      // info 保存快照文件（使用 KnowledgePathStorage 统一管理路径）
      const storage = new KnowledgePathStorage(path.dirname(base.rootPath));
      const snapshotDir = storage.getSourceDir(baseId);
      const snapshotPath = path.join(snapshotDir, snapshotFileName);
      try {
        fs.mkdirSync(snapshotDir, { recursive: true });
        fs.writeFileSync(snapshotPath, content, 'utf-8');
      } catch (fileErr) {
        return { success: false, error: `快照文件写入失败: ${String(fileErr)}` };
      }

      // info 创建知识项记录
      const now = Date.now();
      let item;
      try {
        item = await AIKnowledgeStore.createItem({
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
      } catch (dbErr) {
        // info 回滚：数据库创建失败时清理已写入的快照文件
        try {
          if (fs.existsSync(snapshotPath)) {
            fs.unlinkSync(snapshotPath);
          }
        } catch {
          // info 清理文件失败不影响主错误
        }
        return { success: false, error: `知识项创建失败: ${String(dbErr)}` };
      }

      // info 入队索引任务
      try {
        await jobManager.enqueueJob('add-item', baseId, item.id, `wf-add-${baseId}-${item.id}`);
      } catch (jobErr) {
        // info 任务入队失败：标记知识项为失败状态，但不回滚（文件已写入）
        aiLogger.error(`[KnowledgeWorkflowService] 任务入队失败: ${String(jobErr)}`);
        await AIKnowledgeStore.updateItem(item.id, {
          status: 'failed',
          error: `任务入队失败: ${String(jobErr)}`,
        }).catch(() => {
          // info 更新状态失败不影响主流程
        });
        return {
          success: true,
          data: { itemId: item.id, name: item.name, warning: '知识项已创建但索引任务入队失败，请手动重新索引' },
        };
      }

      // info 保存幂等性 key（操作成功时记录）
      if (idempotencyKey) {
        await AIKnowledgeStore.saveIdempotency(idempotencyKey).catch(() => {
          // info 幂等性保存失败不影响主流程
        });
      }

      return {
        success: true,
        data: { itemId: item.id, name: item.name },
      };
    } catch (error) {
      return { success: false, error: `添加知识项失败: ${String(error)}` };
    }
  }

  // info 删除知识项
  // info 包含：状态验证 → 任务入队
  async deleteItems(input: DeleteItemInput): Promise<WorkflowResult> {
    const { baseId, itemId } = input;

    try {
      // info 验证知识项存在
      const item = await AIKnowledgeStore.getItemById(itemId);
      if (!item) {
        return { success: false, error: `知识项不存在: itemId=${itemId}` };
      }

      // info 验证知识项属于指定知识库
      if (item.baseId !== baseId) {
        return { success: false, error: `知识项不属于该知识库` };
      }

      // info 验证知识库存在
      const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
      if (!base) {
        return { success: false, error: `知识库不存在: baseId=${baseId}` };
      }

      // info 入队删除任务
      try {
        await jobManager.enqueueJob('delete-item', baseId, itemId, `wf-delete-${baseId}-${itemId}`);
      } catch (jobErr) {
        return { success: false, error: `删除任务入队失败: ${String(jobErr)}` };
      }

      return {
        success: true,
        data: { itemId, message: '知识项已加入删除队列，正在异步清理' },
      };
    } catch (error) {
      return { success: false, error: `删除知识项失败: ${String(error)}` };
    }
  }

  // info 重新索引知识项
  // info 包含：源文件验证 → 重新索引
  async reindexItems(input: ReindexItemInput): Promise<WorkflowResult> {
    const { baseId, itemId } = input;

    try {
      // info 验证知识库存在
      const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
      if (!base) {
        return { success: false, error: `知识库不存在: baseId=${baseId}` };
      }

      // info 验证知识项存在
      const item = await AIKnowledgeStore.getItemById(itemId);
      if (!item) {
        return { success: false, error: `知识项不存在: itemId=${itemId}` };
      }

      // info 验证源文件存在（使用 KnowledgePathStorage 统一管理路径）
      const storage = new KnowledgePathStorage(path.dirname(base.rootPath));
      const sourceDir = storage.getSourceDir(baseId);
      const fullPath = path.isAbsolute(item.path)
        ? item.path
        : path.join(sourceDir, item.path);

      // 兼容旧路径：如果文件不在新 source 目录中，尝试旧根目录
      if (!fs.existsSync(fullPath)) {
        const legacyPath = path.join(base.rootPath, item.path);
        if (!fs.existsSync(legacyPath)) {
          return {
            success: false,
            error: `源文件不存在: ${fullPath}。请先检查文件是否已被移动或删除。`,
          };
        }
        // 使用旧路径
        reindexItem(base, itemId, legacyPath).catch((err) => {
          aiLogger.error(`[KnowledgeWorkflowService] 重新索引失败: itemId=${itemId}, error=${String(err)}`);
        });
      } else {
        reindexItem(base, itemId, fullPath).catch((err) => {
          aiLogger.error(`[KnowledgeWorkflowService] 重新索引失败: itemId=${itemId}, error=${String(err)}`);
        });
      }

      return {
        success: true,
        data: { itemId, message: '知识项已开始重新索引' },
      };
    } catch (error) {
      return { success: false, error: `重新索引失败: ${String(error)}` };
    }
  }

  // info 重新索引单个知识项（同步执行，支持幂等性）
  // info 包含：幂等性检查 → 源文件验证 → 重新索引 → 幂等性记录
  async reindexItem(input: ReindexItemInput & { idempotencyKey?: string }): Promise<WorkflowResult> {
    const { baseId, itemId, idempotencyKey } = input;

    try {
      // info 幂等性检查：如果提供了 idempotencyKey，检查是否已处理
      if (idempotencyKey) {
        const alreadyProcessed = await AIKnowledgeStore.checkIdempotency(idempotencyKey);
        if (alreadyProcessed) {
          aiLogger.info(`[KnowledgeWorkflowService] 幂等性检查命中: idempotencyKey=${idempotencyKey}，跳过重复处理`);
          return {
            success: true,
            data: { idempotencyKey, message: '操作已处理（幂等性跳过）' },
          };
        }
      }

      // info 验证知识库存在
      const base = await AIKnowledgeStore.getKnowledgeDetail(baseId);
      if (!base) {
        return { success: false, error: `知识库不存在: baseId=${baseId}` };
      }

      // info 验证知识项存在
      const item = await AIKnowledgeStore.getItemById(itemId);
      if (!item) {
        return { success: false, error: `知识项不存在: itemId=${itemId}` };
      }

      // info 验证源文件存在（使用 KnowledgePathStorage 统一管理路径）
      const storage = new KnowledgePathStorage(path.dirname(base.rootPath));
      const sourceDir = storage.getSourceDir(baseId);
      let fullPath = path.isAbsolute(item.path)
        ? item.path
        : path.join(sourceDir, item.path);

      // 兼容旧路径：如果文件不在新 source 目录中，尝试旧根目录
      if (!fs.existsSync(fullPath)) {
        const legacyPath = path.join(base.rootPath, item.path);
        if (fs.existsSync(legacyPath)) {
          fullPath = legacyPath;
        }
      }

      if (!fs.existsSync(fullPath)) {
        return {
          success: false,
          error: `源文件不存在: ${fullPath}。请先检查文件是否已被移动或删除。`,
        };
      }

      // info 执行重新索引
      await reindexItem(base, itemId, fullPath);

      // info 保存幂等性 key（操作成功时记录）
      if (idempotencyKey) {
        await AIKnowledgeStore.saveIdempotency(idempotencyKey).catch(() => {
          // info 幂等性保存失败不影响主流程
        });
      }

      return {
        success: true,
        data: { itemId, message: '知识项重新索引完成' },
      };
    } catch (error) {
      return { success: false, error: `重新索引失败: ${String(error)}` };
    }
  }

  // info 重新索引整个知识库（同步执行，支持幂等性）
  // info 包含：幂等性检查 → 全量重新索引 → 幂等性记录
  async reindexBase(input: ReindexBaseInput): Promise<WorkflowResult> {
    const { baseId, idempotencyKey } = input;

    try {
      // info 幂等性检查：如果提供了 idempotencyKey，检查是否已处理
      if (idempotencyKey) {
        const alreadyProcessed = await AIKnowledgeStore.checkIdempotency(idempotencyKey);
        if (alreadyProcessed) {
          aiLogger.info(`[KnowledgeWorkflowService] 幂等性检查命中: idempotencyKey=${idempotencyKey}，跳过重复处理`);
          return {
            success: true,
            data: { idempotencyKey, message: '操作已处理（幂等性跳过）' },
          };
        }
      }

      // info 执行全量重新索引
      await reindexBase(baseId);

      // info 保存幂等性 key（操作成功时记录）
      if (idempotencyKey) {
        await AIKnowledgeStore.saveIdempotency(idempotencyKey).catch(() => {
          // info 幂等性保存失败不影响主流程
        });
      }

      return {
        success: true,
        data: { baseId, message: '知识库全量重新索引完成' },
      };
    } catch (error) {
      return { success: false, error: `全量重新索引失败: ${String(error)}` };
    }
  }

  // info 抓取 URL 内容为 markdown 文本（30s 超时）
  private async fetchUrlContent(url: string): Promise<string> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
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
      clearTimeout(timeoutId);
    }
  }
}

export const knowledgeWorkflowService = new KnowledgeWorkflowServiceClass();