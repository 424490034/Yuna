// info 知识库快照读取器
// info 从知识库的索引存储中读取快照，用于恢复和迁移场景
// info 快照包含知识库的基本配置和索引元数据
import Database from 'better-sqlite3';
import * as path from 'path';
import fs from 'fs';
import { app } from 'electron';
import { aiLogger } from '../../logger';
import { KnowledgePathStorage } from '../../ai/tools/repository/KnowledgePathStorage';

// info 快照读取结果
export interface SnapshotResult {
  success: boolean;
  data?: {
    config: KnowledgeSnapshotConfig;
    indexMetadata: IndexMetadata;
    chunkCount: number;
    readAt: number;
  };
  error?: string;
}

// info 知识库快照配置
// info 包含索引的基本参数：文档数、向量维度、距离度量等
export interface KnowledgeSnapshotConfig {
  totalDocs: number;
  dimension: number;
  metric: string;
  lastOptimizedAt?: number;
  docCount: number;
}

// info 索引元数据
// info 包含索引版本、创建/更新时间、各状态块计数和整体健康状态
export interface IndexMetadata {
  version: number;
  createdAt?: number;
  updatedAt?: number;
  totalChunks: number;
  indexedChunks: number;
  failedChunks: number;
  status: 'healthy' | 'degraded' | 'corrupted';
}

export class KnowledgeSnapshotReader {
  // info 从知识库的索引存储中读取快照
  // info 使用 KnowledgePathStorage 获取向量数据库路径，然后读取快照数据
  static async readSnapshot(baseId: string | number): Promise<SnapshotResult> {
    try {
      // info 构建 KnowledgePathStorage 实例
      // info 知识库索引存储在 userData/knowledge/ 目录下
      const userDataPath = app.getPath('userData');
      const baseDir = path.join(userDataPath, 'knowledge');
      const pathStorage = new KnowledgePathStorage(baseDir);

      // info 获取向量数据库文件路径
      const dbPath = pathStorage.getVectorPath(baseId);

      // info 委托给 readFromPath 执行实际读取
      return await KnowledgeSnapshotReader.readFromPath(dbPath);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`[KnowledgeSnapshotReader] 读取快照失败: ${errorMsg}`);
      return {
        success: false,
        error: `读取快照失败: ${errorMsg}`,
      };
    }
  }

  // info 从指定路径读取快照
  // info 直接打开 SQLite 文件，读取 index_config、chunks、index_metadata 表
  static async readFromPath(dbPath: string): Promise<SnapshotResult> {
    // info 检查文件是否存在
    if (!fs.existsSync(dbPath)) {
      const errorMsg = `索引数据库文件不存在: ${dbPath}`;
      aiLogger.warn(`[KnowledgeSnapshotReader] ${errorMsg}`);
      return {
        success: false,
        error: errorMsg,
      };
    }

    let db: Database.Database | null = null;

    try {
      // info 以只读模式打开数据库连接
      db = new Database(dbPath, { readonly: true });

      // info 记录读取时间戳
      const readAt = Date.now();

      // info 读取 index_config 表获取配置信息
      const config = KnowledgeSnapshotReader.readConfig(db);

      // info 读取 chunks 统计总块数
      const chunkCount = KnowledgeSnapshotReader.readChunkCount(db);

      // info 读取 index_metadata 表获取索引元数据
      const metadata = KnowledgeSnapshotReader.readMetadata(db, chunkCount);

      // info 组装结果
      const result: SnapshotResult = {
        success: true,
        data: {
          config,
          indexMetadata: metadata,
          chunkCount,
          readAt,
        },
      };

      aiLogger.info(
        `[KnowledgeSnapshotReader] 快照读取成功: path=${dbPath}, chunks=${chunkCount}, status=${metadata.status}`,
      );

      return result;
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`[KnowledgeSnapshotReader] 读取快照失败: ${errorMsg}`);

      // info 检查错误是否指示数据库损坏
      if (
        errorMsg.includes('corrupted') ||
        errorMsg.includes('SQLITE_CORRUPT') ||
        errorMsg.includes('database disk image is malformed')
      ) {
        aiLogger.warn('[KnowledgeSnapshotReader] 数据库文件损坏，返回部分快照数据');
        return {
          success: true,
          data: {
            config: {
              totalDocs: 0,
              dimension: 0,
              metric: '',
              docCount: 0,
            },
            indexMetadata: {
              version: 0,
              totalChunks: 0,
              indexedChunks: 0,
              failedChunks: 0,
              status: 'corrupted' as const,
            },
            chunkCount: 0,
            readAt: Date.now(),
          },
        };
      }

      return {
        success: false,
        error: `数据库读取失败: ${errorMsg}`,
      };
    } finally {
      // info 确保数据库连接被关闭
      if (db) {
        try {
          db.close();
        } catch (closeErr) {
          aiLogger.error(
            `[KnowledgeSnapshotReader] 关闭数据库连接失败: ${String(closeErr)}`,
          );
        }
      }
    }
  }

  // info 从 index_config 表读取配置信息
  // info 如果表不存在，返回默认值并标记为 degraded
  private static readConfig(db: Database.Database): KnowledgeSnapshotConfig {
    try {
      // info 检查 index_config 表是否存在
      const tableExists = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='index_config'",
      ).get() as { name: string } | undefined;

      if (!tableExists) {
        aiLogger.warn('[KnowledgeSnapshotReader] index_config 表不存在，返回默认配置');
        return {
          totalDocs: 0,
          dimension: 0,
          metric: 'unknown',
          docCount: 0,
        };
      }

      // info 读取配置行（通常只有一条记录）
      const row = db.prepare('SELECT * FROM index_config LIMIT 1').get() as {
        dimension: number;
        metric: string;
        totalDocs: number;
        lastOptimizedAt: number | null;
      } | undefined;

      if (!row) {
        aiLogger.warn('[KnowledgeSnapshotReader] index_config 表为空，返回默认配置');
        return {
          totalDocs: 0,
          dimension: 0,
          metric: 'unknown',
          docCount: 0,
        };
      }

      return {
        totalDocs: row.totalDocs ?? 0,
        dimension: row.dimension ?? 0,
        metric: row.metric ?? 'unknown',
        lastOptimizedAt: row.lastOptimizedAt ?? undefined,
        docCount: row.totalDocs ?? 0,
      };
    } catch (error) {
      aiLogger.warn(`[KnowledgeSnapshotReader] 读取 index_config 失败: ${String(error)}`);
      return {
        totalDocs: 0,
        dimension: 0,
        metric: 'unknown',
        docCount: 0,
      };
    }
  }

  // info 读取 chunks 表中的总记录数
  // info 用于统计知识库中已分块的文本单元数量
  private static readChunkCount(db: Database.Database): number {
    try {
      // info 检查 chunks 表是否存在
      const tableExists = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='chunks'",
      ).get() as { name: string } | undefined;

      if (!tableExists) {
        aiLogger.warn('[KnowledgeSnapshotReader] chunks 表不存在，返回 0');
        return 0;
      }

      // info 查询总块数
      const row = db.prepare('SELECT COUNT(*) AS count FROM chunks').get() as {
        count: number;
      };

      return row?.count ?? 0;
    } catch (error) {
      aiLogger.warn(`[KnowledgeSnapshotReader] 读取 chunks 计数失败: ${String(error)}`);
      return 0;
    }
  }

  // info 读取 index_metadata 表获取索引元数据
  // info 根据 failedChunks 数量判断状态：0=healthy，有失败=degraded
  // info 数据库整体损坏无法读取时通过外层 catch 捕获并返回 corrupted
  private static readMetadata(
    db: Database.Database,
    totalChunks: number,
  ): IndexMetadata {
    try {
      // info 检查 index_metadata 表是否存在
      const tableExists = db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='index_metadata'",
      ).get() as { name: string } | undefined;

      if (!tableExists) {
        aiLogger.warn('[KnowledgeSnapshotReader] index_metadata 表不存在，返回默认元数据');
        return {
          version: 0,
          totalChunks,
          indexedChunks: 0,
          failedChunks: 0,
          status: 'degraded',
        };
      }

      // info 读取元数据行（通常只有一条记录）
      const row = db.prepare('SELECT * FROM index_metadata LIMIT 1').get() as {
        version: number;
        createdAt: number | null;
        updatedAt: number | null;
        totalChunks: number | null;
        indexedChunks: number | null;
        failedChunks: number | null;
      } | undefined;

      if (!row) {
        aiLogger.warn('[KnowledgeSnapshotReader] index_metadata 表为空，返回默认元数据');
        return {
          version: 0,
          totalChunks,
          indexedChunks: 0,
          failedChunks: 0,
          status: 'degraded',
        };
      }

      // info 计算状态：healthy=无失败块，degraded=存在失败块
      const failedChunks = row.failedChunks ?? 0;
      const status: IndexMetadata['status'] = failedChunks > 0 ? 'degraded' : 'healthy';

      return {
        version: row.version ?? 0,
        createdAt: row.createdAt ?? undefined,
        updatedAt: row.updatedAt ?? undefined,
        totalChunks: row.totalChunks ?? totalChunks,
        indexedChunks: row.indexedChunks ?? 0,
        failedChunks,
        status,
      };
    } catch (error) {
      aiLogger.warn(`[KnowledgeSnapshotReader] 读取 index_metadata 失败: ${String(error)}`);
      return {
        version: 0,
        totalChunks,
        indexedChunks: 0,
        failedChunks: 0,
        status: 'degraded',
      };
    }
  }
}