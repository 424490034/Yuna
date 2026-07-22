// info 知识库模块 Zod Schema 类型契约
// info 定义所有核心数据模型的运行时验证规则

import { z } from 'zod';

// info 知识库模型 Schema
export const KnowledgeBaseSchema = z.object({
  // info 知识库 ID
  id: z.number(),
  // info 知识库名称，1-200 字符
  name: z.string().min(1).max(200),
  // info 知识库描述
  description: z.string().optional(),
  // info 知识库所在文件夹路径
  rootPath: z.string(),
  // info 分块大小，默认 1024
  chunkSize: z.number().int().positive().default(1024),
  // info 分块重叠，默认 200
  chunkOverlap: z.number().int().min(0).default(200),
  // info 分块策略：structured（结构化）| simple（简单）
  chunkStrategy: z.enum(['structured', 'simple']).default('structured'),
  // info 分块分隔符，默认双换行
  chunkSeparator: z.string().default('\n\n'),
  // info 搜索模式：hybrid（混合）| vector（向量）| keyword（关键词）
  searchMode: z.enum(['hybrid', 'vector', 'keyword']).default('hybrid'),
  // info 嵌入模型 ID，可为空
  embeddingModelId: z.string().nullable().optional(),
  // info 文件处理器 ID，默认 auto（自动检测）
  fileProcessorId: z.string().default('auto'),
  // info 知识库状态：active（活跃）| archived（归档）
  status: z.enum(['active', 'archived']).default('active'),
  // info 创建时间戳
  createdAt: z.number(),
  // info 更新时间戳
  updatedAt: z.number(),
});

// info 知识项模型 Schema
export const KnowledgeItemSchema = z.object({
  // info 知识项 ID
  id: z.string(),
  // info 关联知识库 ID
  baseId: z.number(),
  // info 知识项类型：file（文件）| directory（目录）| url（链接）| note（笔记）
  type: z.enum(['file', 'directory', 'url', 'note']),
  // info 相对路径
  path: z.string(),
  // info 知识项名称
  name: z.string(),
  // info 来源类型
  source: z.string().optional(),
  // info 处理状态
  status: z.enum([
    'preparing',
    'processing',
    'reading',
    'embedding',
    'completed',
    'failed',
    'deleting',
  ]),
  // info 分块数量，默认 0
  chunkCount: z.number().int().min(0).default(0),
  // info 错误信息，可为空
  error: z.string().nullable().optional(),
  // info 创建时间戳
  createdAt: z.number(),
  // info 更新时间戳
  updatedAt: z.number(),
});

// info 知识块模型 Schema
export const KnowledgeChunkSchema = z.object({
  // info 知识块 ID
  id: z.string(),
  // info 关联知识项 ID
  itemId: z.string(),
  // info 文本内容
  content: z.string(),
  // info token 数量
  tokenCount: z.number().int().optional(),
  // info 分块索引，从 0 开始
  chunkIndex: z.number().int().min(0),
  // info 元数据（JSON 字符串）
  metadata: z.string().optional(),
  // info 创建时间戳
  createdAt: z.number().optional(),
});

// info 知识库分组模型 Schema
export const KnowledgeGroupSchema = z.object({
  // info 分组 ID
  id: z.number(),
  // info 分组名称
  name: z.string(),
  // info 分组描述
  description: z.string().optional(),
  // info 父分组 ID，可为空
  parentId: z.number().nullable().optional(),
  // info 创建时间戳
  createdAt: z.number().optional(),
});

// info 从 Schema 推导的 TypeScript 类型
export type KnowledgeBase = z.infer<typeof KnowledgeBaseSchema>;
export type KnowledgeItem = z.infer<typeof KnowledgeItemSchema>;
export type KnowledgeChunk = z.infer<typeof KnowledgeChunkSchema>;
export type KnowledgeGroup = z.infer<typeof KnowledgeGroupSchema>;

// info 知识引用 — 搜索结果中携带的引用元数据
// info 用于在聊天消息中展示 AI 回复引用了哪些知识库来源
export interface KnowledgeReference {
  /** 来源标识（知识库名称） */
  source: string;
  /** 文档标题 */
  title: string;
  /** 引用的块内容 */
  chunkContent: string;
  /** 相关度分数（0-1） */
  score: number;
  /** 知识库 ID */
  baseId: string;
  /** 知识项 ID */
  itemId: string;
}