// info 知识库文件路径存储抽象
// info 统一管理知识库的 source/processed/vector 文件路径
import * as path from 'path';
import * as fs from 'fs';
import type { AIKnowledgeModel, AIKnowledgeItem } from '../../../nodeServer/types/ai/knowledgeType';

// info 知识项源文件解析结果
export interface ResolvedItemPath {
  // info 解析后的完整文件路径
  fullPath: string;
  // info 命中的解析来源：绝对路径 / source 目录 / rootPath 兼容路径
  source: 'absolute' | 'sourceDir' | 'rootPath';
}

export class KnowledgePathStorage {
  private baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = baseDir;
  }

  /** 获取 source 目录路径（存放原始源文件） */
  getSourceDir(baseId: string | number): string {
    return path.join(this.baseDir, String(baseId), 'source');
  }

  /** 获取 processed 目录路径（存放处理后的中间文件） */
  getProcessedDir(baseId: string | number): string {
    return path.join(this.baseDir, String(baseId), 'processed');
  }

  /** 获取向量索引文件路径 */
  getVectorPath(baseId: string | number): string {
    return path.join(this.baseDir, String(baseId), 'index.sqlite');
  }
}

// info 统一解析知识项源文件的完整路径
// info 优先级：绝对路径 → 知识库 source 目录（上传/笔记/快照项）→ rootPath（扫描就地项/旧数据）
// info 三种来源均不存在时抛出明确错误，避免索引任务静默失败
export function resolveItemFilePath(
  base: AIKnowledgeModel,
  item: AIKnowledgeItem,
): ResolvedItemPath {
  // info 绝对路径直接使用
  if (path.isAbsolute(item.path)) {
    return { fullPath: item.path, source: 'absolute' };
  }

  // info 优先解析到该库的 source 目录
  const storage = new KnowledgePathStorage(path.dirname(base.rootPath));
  const sourcePath = path.join(storage.getSourceDir(base.id), item.path);
  if (fs.existsSync(sourcePath)) {
    return { fullPath: sourcePath, source: 'sourceDir' };
  }

  // info 回退到 rootPath（扫描就地引用项 / 历史数据）
  const rootPath = path.join(base.rootPath, item.path);
  if (fs.existsSync(rootPath)) {
    return { fullPath: rootPath, source: 'rootPath' };
  }

  // info 两种来源均不存在，抛出明确错误供上层标记失败
  throw new Error(`源文件不存在: ${sourcePath}（备用路径: ${rootPath}）`);
}
