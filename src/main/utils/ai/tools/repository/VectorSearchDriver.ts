import Database from 'better-sqlite3';
import path from 'path';
import { app } from 'electron';
import { getLoadablePath } from '@aiany/sqlite-vec';
import { aiLogger } from '../../../logger';
import { KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE } from './knowledgeIndexTargetType';

// info 向量搜索驱动接口
export interface VectorSearchDriver {
  /** 向量搜索，返回 unitId 和相似度分数 */
  search(
    queryVector: Float32Array,
    topK: number,
    materialId?: string,
  ): Array<{ unitId: string; score: number }>;

  /** 写入向量到 embedding 表 */
  insert(embeddingTextHash: string, vector: Float32Array): void;

  /** 从 embedding 表删除向量 */
  delete(embeddingTextHash: string): void;

  /** 向量总数 */
  count(): number;
}

// info 将 asar 内的路径重写为 asar.unpacked 路径（用于加载原生扩展）
function toAsarUnpackedPath(filePath: string): string {
  if (!app.isPackaged) {
    return filePath;
  }
  const appAsarPath = app.getAppPath();
  if (!appAsarPath.endsWith('.asar')) {
    return filePath;
  }
  const unpackedAppPath = appAsarPath.replace(/\.asar$/, '.asar.unpacked');
  if (filePath === appAsarPath) {
    return unpackedAppPath;
  }
  const appPathPrefix = `${appAsarPath}${path.sep}`;
  if (!filePath.startsWith(appPathPrefix)) {
    return filePath;
  }
  return path.join(unpackedAppPath, path.relative(appAsarPath, filePath));
}

// info 使用 sqlite-vec 原生扩展的向量搜索驱动
// info 通过 vec_distance_cosine 在 SQLite 内计算余弦距离，避免全量数据加载到 JS
export class SqliteVecDriver implements VectorSearchDriver {
  private db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
    this.loadExtension();
  }

  // info 加载 sqlite-vec 原生扩展
  private loadExtension(): void {
    try {
      const extPath = toAsarUnpackedPath(getLoadablePath());
      this.db.loadExtension(extPath);
      aiLogger.info('[SqliteVecDriver] sqlite-vec 扩展加载成功');
    } catch (error) {
      aiLogger.error('[SqliteVecDriver] sqlite-vec 扩展加载失败:', error);
      throw error;
    }
  }

  search(
    queryVector: Float32Array,
    topK: number,
    materialId?: string,
  ): Array<{ unitId: string; score: number }> {
    const queryBlob = Buffer.from(queryVector.buffer);

    const sql = `
      SELECT su.unit_id, vec_distance_cosine(e.vector_blob, ?) AS dist
      FROM embedding e
      JOIN search_text st ON st.embedding_text_hash = e.embedding_text_hash
      JOIN search_unit su ON su.unit_id = st.target_id
      WHERE st.target_type = '${KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE}' AND st.kind = 'body'
      ${materialId ? 'AND su.material_id = ?' : ''}
      AND dist IS NOT NULL
      ORDER BY dist ASC, su.unit_id ASC
      LIMIT ?
    `;

    const params: Array<string | number | Buffer> = [queryBlob];
    if (materialId) {
      params.push(materialId);
    }
    params.push(topK);

    const rows = this.db.prepare(sql).all(...params) as Array<{
      unit_id: string;
      dist: number | null;
    }>;

    // info vec_distance_cosine 返回余弦距离（0=相同，2=相反），
    // info 转换为余弦相似度（1=相同，0=无关，-1=相反）
    return rows.map((row) => ({
      unitId: row.unit_id,
      score: row.dist !== null ? 1 - row.dist : 0,
    }));
  }

  insert(embeddingTextHash: string, vector: Float32Array): void {
    this.db
      .prepare(
        'INSERT OR REPLACE INTO embedding (embedding_text_hash, vector_blob) VALUES (?, ?)',
      )
      .run(embeddingTextHash, Buffer.from(vector.buffer));
  }

  delete(embeddingTextHash: string): void {
    this.db
      .prepare('DELETE FROM embedding WHERE embedding_text_hash = ?')
      .run(embeddingTextHash);
  }

  count(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM embedding')
      .get() as { count: number };
    return row.count;
  }
}

// info 使用 JS 暴力余弦相似度计算的向量搜索驱动（sqlite-vec 不可用时的回退方案）
export class JsCosineDriver implements VectorSearchDriver {
  private db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
    aiLogger.info('[JsCosineDriver] 使用 JS 余弦相似度作为向量搜索驱动');
  }

  search(
    queryVector: Float32Array,
    topK: number,
    materialId?: string,
  ): Array<{ unitId: string; score: number }> {
    const queryVec = Array.from(queryVector);
    const queryNorm = Math.sqrt(queryVec.reduce((s, v) => s + v * v, 0));
    if (queryNorm === 0) {
      return [];
    }

    const sql = `
      SELECT su.unit_id, e.vector_blob
      FROM embedding e
      JOIN search_text st ON st.embedding_text_hash = e.embedding_text_hash
      JOIN search_unit su ON su.unit_id = st.target_id
      WHERE st.target_type = '${KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE}' AND st.kind = 'body'
      ${materialId ? 'AND su.material_id = ?' : ''}
    `;

    const params: Array<string | number> = [];
    if (materialId) {
      params.push(materialId);
    }

    const rows = this.db.prepare(sql).all(...params) as Array<{
      unit_id: string;
      vector_blob: Buffer;
    }>;

    const scored: Array<{ unitId: string; score: number }> = [];
    for (const row of rows) {
      const vec = Array.from(
        new Float32Array(
          row.vector_blob.buffer,
          row.vector_blob.byteOffset,
          row.vector_blob.length / 4,
        ),
      );
      let dot = 0;
      let norm = 0;
      const len = Math.min(queryVec.length, vec.length);
      for (let i = 0; i < len; i++) {
        dot += queryVec[i] * vec[i];
        norm += vec[i] * vec[i];
      }
      const similarity = dot / (queryNorm * Math.sqrt(norm) || 1);
      scored.push({ unitId: row.unit_id, score: similarity });
    }

    return scored
      .sort((a, b) => b.score - a.score || a.unitId.localeCompare(b.unitId))
      .slice(0, topK);
  }

  insert(embeddingTextHash: string, vector: Float32Array): void {
    this.db
      .prepare(
        'INSERT OR REPLACE INTO embedding (embedding_text_hash, vector_blob) VALUES (?, ?)',
      )
      .run(embeddingTextHash, Buffer.from(vector.buffer));
  }

  delete(embeddingTextHash: string): void {
    this.db
      .prepare('DELETE FROM embedding WHERE embedding_text_hash = ?')
      .run(embeddingTextHash);
  }

  count(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM embedding')
      .get() as { count: number };
    return row.count;
  }
}