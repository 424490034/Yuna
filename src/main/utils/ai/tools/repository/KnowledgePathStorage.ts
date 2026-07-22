// info 知识库文件路径存储抽象
// info 统一管理知识库的 source/processed/vector 文件路径
import * as path from 'path';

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