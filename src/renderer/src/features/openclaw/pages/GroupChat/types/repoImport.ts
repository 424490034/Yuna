/**
 * 仓库导入类型定义
 * 渲染进程侧所有类型统一放此文件
 */
import type { RoleApiResponse } from './role';

/* ── 扫描请求参数 ── */

/** 扫描请求参数 */
export interface RepoScanParams {
  /* 本地文件夹路径 */
  folderPath: string;
  /* 是否递归扫描子目录（默认true） */
  recursive?: boolean;
  /* 最大扫描深度（默认3） */
  maxDepth?: number;
}

/* ── 解析后的Agent定义 ── */

/** 解析后的Agent定义（中间态，前后端共用） */
export interface ParsedAgentDefinition {
  /* 来源文件相对路径 */
  sourcePath: string;
  /* 来源文件名 */
  sourceFileName: string;
  /* Agent名称 */
  name: string;
  /* Agent描述 */
  description: string;
  /* 角色职责（对应Role） */
  role: string;
  /* 角色目标（对应Goal） */
  goal: string;
  /* 背景故事（对应Backstory） */
  backstory: string;
  /* 能力标签（原始字符串数组，映射时转换为RoleCapability[]） */
  capabilities: string[];
  /* 触发关键词（仅前端展示/分组用，不持久化） */
  triggerKeywords: string[];
  /* 完整提示词内容 */
  promptContent: string;
  /* 分类（来自目录结构或frontmatter，仅前端展示/分组用，不持久化） */
  category: string | null;
  /* 图标emoji */
  icon: string | null;
  /* frontmatter原始数据 */
  frontmatter: Record<string, unknown> | null;
}

/* ── 扫描结果 ── */

/** 扫描结果 */
export interface RepoScanResult {
  /* 解析成功的Agent定义 */
  agents: ParsedAgentDefinition[];
  /* 解析失败的文件 */
  failures: Array<{ filePath: string; reason: string }>;
  /* 自动检测到的适配器名称 */
  detectedAdapter: string;
}

/* ── 错误码 ── */

/** 仓库导入错误码 */
export enum RepoImportErrorCode {
  /* 路径不能为空 */
  PATH_REQUIRED = 'PATH_REQUIRED',
  /* 路径不存在 */
  PATH_NOT_FOUND = 'PATH_NOT_FOUND',
  /* 路径不是目录 */
  PATH_NOT_DIRECTORY = 'PATH_NOT_DIRECTORY',
  /* 路径不安全 */
  PATH_UNSAFE = 'PATH_UNSAFE',
  /* 扫描失败 */
  SCAN_FAILED = 'SCAN_FAILED',
  /* 未发现Markdown文件 */
  NO_MD_FILES = 'NO_MD_FILES',
}

/* ── API响应类型 ── */

/** 扫描接口响应类型（复用RoleApiResponse） */
export type RepoScanResponse = RoleApiResponse<RepoScanResult>;

/* ── Store 相关类型 ── */

/** 导入进度项 */
export interface ImportProgressItem {
  /* 角色名称 */
  name: string;
  /* 导入状态 */
  status: 'pending' | 'importing' | 'success' | 'skipped' | 'failed';
  /* 失败/跳过原因 */
  reason?: string;
  /* 对应scanResult.agents的全局索引（用于重试时定位原始数据） */
  agentIndex?: number;
}

/** 导入进度 */
export interface ImportProgress {
  /* 当前索引 */
  current: number;
  /* 总数 */
  total: number;
  /* 逐项结果 */
  items: ImportProgressItem[];
}
