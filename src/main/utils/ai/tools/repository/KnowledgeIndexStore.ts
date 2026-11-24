import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { app } from 'electron';
import { createHash } from 'crypto';
import { aiLogger } from '../../../logger';
import type { VectorSearchDriver } from './VectorSearchDriver';
import { SqliteVecDriver, JsCosineDriver } from './VectorSearchDriver';
import { normalizeBm25Scores } from './knowledgeBm25Score';
import { KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE } from './knowledgeIndexTargetType';

// info 批量删除 yield 预算（ms），超过此时间则让出主线程
const DELETE_YIELD_BUDGET_MS = 50;

// info 搜索模式
export type KnowledgeIndexSearchMode = 'bm25' | 'vector' | 'hybrid';

// info 搜索输入
export interface KnowledgeIndexSearchInput {
  query: string;
  materialId?: string;
  mode: KnowledgeIndexSearchMode;
  topK: number;
  queryVector?: Float32Array;
  alpha?: number; // hybrid 模式权重（0=纯BM25，1=纯向量）
}

// info 索引一致性对账结果
export interface KnowledgeIndexConsistency {
  unitCount: number;
  // info 缺少 FTS 正文行的分块：全文检索永远召不回
  missingSearchTextUnitIds: string[];
  // info 缺少向量的分块：向量检索永远召不回
  missingEmbeddingUnitIds: string[];
  // info 指向已删除分块的孤立 FTS 行数量：内容已失效但仍可能被召回
  orphanSearchTextCount: number;
}

// info 搜索输出项
export interface KnowledgeIndexSearchOutputItem {
  unitId: string;
  body: string;
  score: number;
}

// info 重建材料输入
export interface KnowledgeIndexRebuildMaterialInput {
  chunkId: string;
  content: string;
  embedding?: Float32Array;
}

// info 知识库向量索引存储（每个知识库独立 index.sqlite）
// info 支持 FTS5 全文搜索 + 向量搜索 + 混合搜索
export class KnowledgeIndexStore {
  private db: Database.Database | null = null;
  private readonly baseId: string;
  private searchDriver: VectorSearchDriver | null = null;
  // info 索引版本：写入/删除后递增，供查询结果缓存按版本失效
  private indexVersion = 0;

  constructor(baseId: string) {
    this.baseId = baseId;
    // info 构造函数自动调用 open() 初始化，保持向后兼容
    this.open();
  }

  // info 创建/打开 SQLite 数据库连接并初始化 schema
  // info 在 close() 后调用可重新打开连接
  open(): void {
    // info 如果已打开则跳过
    if (this.db) {
      return;
    }

    const dbDir = this.getIndexDir();
    // info 确保目录存在
    fs.mkdirSync(dbDir, { recursive: true });
    const dbPath = path.join(dbDir, 'index.sqlite');
    this.db = new Database(dbPath);
    this.initSchema();

    // info 尝试加载 sqlite-vec 原生扩展，失败则回退到 JS 余弦相似度
    let driver: VectorSearchDriver;
    try {
      driver = new SqliteVecDriver(this.db);
      aiLogger.info('[KnowledgeIndexStore] 已启用 SqliteVecDriver（原生向量搜索）');
    } catch {
      driver = new JsCosineDriver(this.db);
      aiLogger.warn('[KnowledgeIndexStore] 已回退到 JsCosineDriver（JS 余弦相似度）');
    }
    this.searchDriver = driver;
  }

  // info 当前索引版本：任何索引写入/删除都会推进
  getIndexVersion(): number {
    return this.indexVersion;
  }

  // info 推进索引版本，使按版本缓存的查询结果失效
  private bumpIndexVersion(): void {
    this.indexVersion += 1;
  }

  // info 获取索引存储目录
  private getIndexDir(): string {
    const userDataPath = app.getPath('userData');
    return path.join(userDataPath, 'knowledge', this.baseId);
  }

  // info 计算内容哈希（SHA-256）
  private contentHash(text: string): string {
    return createHash('sha256').update(text, 'utf-8').digest('hex');
  }

  // info 初始化表结构
  private initSchema(): void {
    this.readyDb.exec(`
      -- info 内容表（去重文本存储）
      CREATE TABLE IF NOT EXISTS content (
        content_hash TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
      );

      -- info 材料表（映射知识项到其内容）
      CREATE TABLE IF NOT EXISTS material (
        material_id TEXT PRIMARY KEY,
        relative_path TEXT NOT NULL UNIQUE,
        current_content_hash TEXT,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
        updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
      );

      -- info 搜索单元表（材料内的块/单元）
      CREATE TABLE IF NOT EXISTS search_unit (
        unit_id TEXT PRIMARY KEY,
        material_id TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        unit_index INTEGER NOT NULL,
        char_start INTEGER NOT NULL,
        char_end INTEGER NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_search_unit_material ON search_unit(material_id);
      CREATE INDEX IF NOT EXISTS idx_search_unit_content_hash ON search_unit(content_hash);

      -- info 搜索文本表（FTS 索引的文本内容）
      CREATE TABLE IF NOT EXISTS search_text (
        search_text_id TEXT PRIMARY KEY,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'body',
        text TEXT NOT NULL,
        embedding_text_hash TEXT NOT NULL DEFAULT '',
        fts_rowid INTEGER,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_search_text_target ON search_text(target_type, target_id);
      CREATE INDEX IF NOT EXISTS idx_search_text_embedding_hash ON search_text(embedding_text_hash);
      -- info fts_rowid 索引：FTS 命中后按 fts_rowid 回表取正文，避免逐条全表扫描
      CREATE INDEX IF NOT EXISTS idx_search_text_fts_rowid ON search_text(fts_rowid);

      -- info 嵌入表（去重向量）
      CREATE TABLE IF NOT EXISTS embedding (
        embedding_text_hash TEXT PRIMARY KEY,
        vector_blob BLOB NOT NULL,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
      );

      -- info FTS5 虚拟表（trigram 分词器，支持 CJK）
      CREATE VIRTUAL TABLE IF NOT EXISTS search_text_fts USING fts5(
        text,
        content='search_text',
        content_rowid='fts_rowid',
        tokenize='trigram'
      );

      -- info FTS 触发器：插入后同步到 FTS 索引
      -- info 直接复用隐式 rowid（单调递增）作为 fts_rowid，替代 MAX(fts_rowid) 子查询，
      -- info 消除逐行全表扫描叠加的 O(N^2)；rowid 分配本身由 B 树完成，均摊 O(log N)
      DROP TRIGGER IF EXISTS search_text_ai;
      CREATE TRIGGER search_text_ai AFTER INSERT ON search_text BEGIN
        UPDATE search_text SET fts_rowid = NEW.rowid WHERE search_text_id = NEW.search_text_id;
        INSERT INTO search_text_fts(rowid, text) VALUES (NEW.rowid, NEW.text);
      END;

      -- info FTS 触发器：删除后同步从 FTS 索引移除
      -- info 与插入侧统一按 rowid 对账，避免旧 fts_rowid 为空时删除失败
      DROP TRIGGER IF EXISTS search_text_ad;
      CREATE TRIGGER search_text_ad AFTER DELETE ON search_text BEGIN
        INSERT INTO search_text_fts(search_text_fts, rowid, text) VALUES ('delete', OLD.rowid, OLD.text);
      END;
    `);
  }

  // info 批量删除索引数据（带 yield 预算，防止阻塞主线程）
  async deleteByChunkIds(chunkIds: string[]): Promise<void> {
    if (chunkIds.length === 0) return;
    const delSearchUnit = this.readyDb.prepare('DELETE FROM search_unit WHERE unit_id = ?');
    const delSearchText = this.readyDb.prepare('DELETE FROM search_text WHERE target_id = ? AND target_type = ?');
    let index = 0;

    while (index < chunkIds.length) {
      const batchStart = Date.now();
      while (index < chunkIds.length) {
        const chunkId = chunkIds[index];
        delSearchUnit.run(chunkId);
        delSearchText.run(chunkId, KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE);
        index++;
        if (Date.now() - batchStart >= DELETE_YIELD_BUDGET_MS) {
          break;
        }
      }
      if (index < chunkIds.length) {
        // info 超过预算，让出主线程
        await new Promise<void>((resolve) => setImmediate(() => resolve()));
      }
    }

    // info 索引内容已变化，推进版本使查询缓存失效
    this.bumpIndexVersion();
  }

  // info 获取数据库实例（含空安全守卫）
  private get readyDb(): Database.Database {
    if (!this.db) {
      throw new Error('KnowledgeIndexStore 未打开，请先调用 open()');
    }
    return this.db;
  }

  // info 获取搜索驱动实例（含空安全守卫）
  private get readySearchDriver(): VectorSearchDriver {
    if (!this.searchDriver) {
      throw new Error('KnowledgeIndexStore 未打开，请先调用 open()');
    }
    return this.searchDriver;
  }

  // info 关闭数据库连接
  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.searchDriver = null;
    }
  }

  // info 删除索引文件（用于删除知识库时清理）
  static deleteIndex(baseId: string): void {
    const userDataPath = app.getPath('userData');
    const indexDir = path.join(userDataPath, 'knowledge', baseId);
    if (fs.existsSync(indexDir)) {
      fs.rmSync(indexDir, { recursive: true, force: true });
    }
  }

  // ---- 新方法（FTS5 + 向量 + 混合搜索） ----

  // info 检查给定的嵌入哈希哪些已存在
  listExistingEmbeddingHashes(hashes: string[]): string[] {
    if (hashes.length === 0) return [];
    const placeholders = hashes.map(() => '?').join(',');
    const stmt = this.readyDb.prepare(
      `SELECT embedding_text_hash FROM embedding WHERE embedding_text_hash IN (${placeholders})`,
    );
    const rows = stmt.all(...hashes) as Array<{ embedding_text_hash: string }>;
    return rows.map((r) => r.embedding_text_hash);
  }

  // info 原子替换材料的所有索引数据
  // info 在单个事务中：删除旧数据 → 写入新 search_unit / search_text / embedding
  rebuildMaterial(
    materialId: string,
    relativePath: string,
    input: KnowledgeIndexRebuildMaterialInput[],
  ): void {
    const transaction = this.readyDb.transaction(() => {
      // info 1. 收集旧 search_unit 的 unit_id / content_hash 用于后续清理
      const oldUnits = this.readyDb
        .prepare('SELECT unit_id, content_hash FROM search_unit WHERE material_id = ?')
        .all(materialId) as Array<{ unit_id: string; content_hash: string }>;

      // info 2. 删除旧 search_unit 及其关联的 search_text
      // info search_text 以 chunkId（即 unit_id）为 target_id，必须按旧分块逐条删除，
      // info 传入 materialId 会删不到任何行，导致旧 FTS 行残留
      this.readyDb.prepare('DELETE FROM search_unit WHERE material_id = ?').run(materialId);
      const delOldSearchText = this.readyDb.prepare(
        'DELETE FROM search_text WHERE target_type = ? AND target_id = ?',
      );
      for (const oldUnit of oldUnits) {
        delOldSearchText.run(KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE, oldUnit.unit_id);
      }

      // info 3. UPSERT material 记录
      this.readyDb.prepare(`
        INSERT INTO material (material_id, relative_path, current_content_hash, created_at, updated_at)
        VALUES (?, ?, ?, strftime('%s', 'now'), strftime('%s', 'now'))
        ON CONFLICT(material_id) DO UPDATE SET
          relative_path = excluded.relative_path,
          current_content_hash = excluded.current_content_hash,
          updated_at = strftime('%s', 'now')
      `).run(materialId, relativePath, null);

      // info 4. 插入新数据
      for (let i = 0; i < input.length; i++) {
        const item = input[i];
        const cHash = this.contentHash(item.content);

        // info 4a. 确保 content 去重存在
        this.readyDb.prepare(
          'INSERT OR IGNORE INTO content (content_hash, text) VALUES (?, ?)',
        ).run(cHash, item.content);

        // info 4b. 插入 search_unit
        this.readyDb.prepare(`
          INSERT INTO search_unit (unit_id, material_id, content_hash, unit_index, char_start, char_end)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(item.chunkId, materialId, cHash, i, 0, item.content.length);

        // info 4c. 插入 search_text（FTS 触发器自动同步到 search_text_fts）
        const eHash = item.embedding ? this.contentHash(item.content) : '';
        this.readyDb.prepare(`
          INSERT INTO search_text (search_text_id, target_type, target_id, kind, text, embedding_text_hash)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(
          `${item.chunkId}_body`,
          KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE,
          item.chunkId,
          'body',
          item.content,
          eHash,
        );

        // info 4d. 插入 embedding（如果提供了向量）
        if (item.embedding) {
          this.readySearchDriver.insert(eHash, item.embedding);
        }
      }

      // info 5. 清理旧 content 的孤儿记录
      for (const oldUnit of oldUnits) {
        if (!oldUnit.content_hash) continue;
        const count = this.readyDb.prepare(
          'SELECT COUNT(*) as count FROM search_unit WHERE content_hash = ?',
        ).get(oldUnit.content_hash) as { count: number };
        if (count.count === 0) {
          this.readyDb.prepare('DELETE FROM content WHERE content_hash = ?').run(oldUnit.content_hash);
        }
      }
    });
    transaction();

    // info 材料索引已原子替换，推进版本使查询缓存失效
    this.bumpIndexVersion();
  }

  // info 搜索入口：支持 bm25 / vector / hybrid 三种模式
  search(input: KnowledgeIndexSearchInput): KnowledgeIndexSearchOutputItem[] {
    if (input.mode === 'vector') {
      return this.searchVector(input);
    }
    if (input.mode === 'hybrid') {
      return this.searchHybrid(input);
    }
    return this.searchFts(input);
  }

  // info FTS5 BM25 搜索
  // info 召回策略：AND 精确优先 → OR 扩召回 → LIKE 整串兜底，逐级放宽
  private searchFts(input: KnowledgeIndexSearchInput): KnowledgeIndexSearchOutputItem[] {
    const andQuery = this.prepareFtsQuery(input.query, 'AND');
    if (!andQuery) return [];

    // info bm25 返回负值且越小越相关，runFtsQuery 内已归一为「越大越相关」的正分
    let results = this.runFtsQuery(input, andQuery);

    // info AND 要求所有词元同时精确命中，多词元查询下过严（几乎必空），
    // info 故无命中时先降级 OR 扩召回，而非直接跌到 LIKE 整串匹配
    if (results.length === 0) {
      const orQuery = this.prepareFtsQuery(input.query, 'OR');
      // info 单词元查询两种连接等价，无需重复查询
      if (orQuery !== andQuery) {
        results = this.runFtsQuery(input, orQuery);
      }
    }

    // info FTS5 完全不可用（如 trigram 无法索引短词元）时回退到 LIKE 搜索
    if (results.length === 0) {
      results = this.searchLike(input);
    }

    return results;
  }

  // info 执行单条 FTS5 BM25 查询并把 bm25 负值归一为正分
  // info 权重个数必须与 FTS 表列数一致（本表仅 text 一列，传两个权重会使 bm25 恒为 0）
  private runFtsQuery(
    input: KnowledgeIndexSearchInput,
    ftsQuery: string,
  ): KnowledgeIndexSearchOutputItem[] {
    try {
      const sql = `
        SELECT su.unit_id, st.text AS body, bm25(search_text_fts, 1.0) AS score
        FROM search_text_fts
        JOIN search_text st ON st.fts_rowid = search_text_fts.rowid
        JOIN search_unit su ON su.unit_id = st.target_id
        WHERE search_text_fts MATCH ?
        ${input.materialId ? 'AND su.material_id = ?' : ''}
        ORDER BY score ASC, su.unit_id ASC
        LIMIT ?
      `;
      const params = input.materialId
        ? [ftsQuery, input.materialId, input.topK]
        : [ftsQuery, input.topK];

      const rows = this.readyDb.prepare(sql).all(...params) as Array<{
        unit_id: string;
        body: string;
        score: number;
      }>;
      if (rows.length === 0) return [];

      // info bm25 越负越相关，经归一后转为「越大越相关」的正分，保持原有排序方向
      const normalized = normalizeBm25Scores(rows.map((r) => r.score));
      return rows.map((r, index) => ({
        unitId: r.unit_id,
        body: r.body,
        score: normalized[index],
      }));
    } catch {
      // info FTS5 查询失败（如 trigram 无法索引短 CJK 词元）时交由调用方降级
      return [];
    }
  }

  // info LIKE 回退搜索（适用于短 CJK 词元或 FTS5 查询异常）
  // info 改进的排序：使用匹配位置和密度
  // info 分数 = 1 / (1 + 匹配位置/总长度 * 0.5 + 内容长度/最长长度 * 0.5)
  // info 匹配越靠前、内容越短的越优先，但确保不单纯按长度排序
  private searchLike(input: KnowledgeIndexSearchInput): KnowledgeIndexSearchOutputItem[] {
    const likePattern = `%${input.query}%`;
    const sql = `
      SELECT su.unit_id, st.text AS body
      FROM search_text st
      JOIN search_unit su ON su.unit_id = st.target_id
      WHERE st.text LIKE ?
      ${input.materialId ? 'AND su.material_id = ?' : ''}
    `;
    const params = input.materialId
      ? [likePattern, input.materialId]
      : [likePattern];

    const rows = this.readyDb.prepare(sql).all(...params) as Array<{
       unit_id: string;
       body: string;
     }>;

    const maxLen = Math.max(...rows.map(r => r.body.length), 1);
    const queryLower = input.query.toLowerCase();

    const scoredResults = rows.map(r => {
      const matchPos = r.body.toLowerCase().indexOf(queryLower);
      const posScore = matchPos >= 0 ? matchPos / r.body.length : 1;
      const lenScore = r.body.length / maxLen;
      const score = 1 / (1 + posScore * 0.5 + lenScore * 0.5);
      return { unitId: r.unit_id, body: r.body, score };
    });

    return scoredResults
      .sort((a, b) => b.score - a.score || a.unitId.localeCompare(b.unitId))
      .slice(0, input.topK);
  }

  // info 向量搜索（使用 VectorSearchDriver）
  private searchVector(input: KnowledgeIndexSearchInput): KnowledgeIndexSearchOutputItem[] {
    if (!input.queryVector) return [];

    const results = this.readySearchDriver.search(input.queryVector, input.topK, input.materialId);
    if (results.length === 0) return [];

    // info 批量查询 body 文本
    const unitIds = results.map((r) => r.unitId);
    const placeholders = unitIds.map(() => '?').join(',');
    const bodyRows = this.readyDb
      .prepare(
        `SELECT st.target_id, st.text
         FROM search_text st
         WHERE st.target_type = '${KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE}' AND st.kind = 'body' AND st.target_id IN (${placeholders})`,
      )
      .all(...unitIds) as Array<{ target_id: string; text: string }>;

    const bodyMap = new Map(bodyRows.map((r) => [r.target_id, r.text]));

    return results.map((r) => ({
      unitId: r.unitId,
      body: bodyMap.get(r.unitId) ?? '',
      score: r.score,
    }));
  }

  // info 混合搜索：RRF 合并 BM25 + 向量结果
  // info 融合结果是 RRF 排名倒数（量级 1/(k+rank)，约 0.008~0.017），
  // info 属于 ranking 分数而非相似度，阈值过滤由上层按 scoreKind 判定，此处不做过滤
  private searchHybrid(input: KnowledgeIndexSearchInput): KnowledgeIndexSearchOutputItem[] {
    const alpha = input.alpha ?? 0.7;

    // info 并行执行 BM25 和向量搜索
    const bm25Results = this.searchFts({ ...input, mode: 'bm25' });
    const vectorResults = input.queryVector
      ? this.searchVector({ ...input, mode: 'vector' })
      : [];

    // info 使用加权 RRF 合并
    const scoreMap = new Map<string, { item: KnowledgeIndexSearchOutputItem; rankBm25: number | null; rankVec: number | null }>();

    bm25Results.forEach((r, i) => {
      scoreMap.set(r.unitId, { item: r, rankBm25: i, rankVec: null });
    });

    vectorResults.forEach((r, i) => {
      const existing = scoreMap.get(r.unitId);
      if (existing) {
        existing.rankVec = i;
      } else {
        scoreMap.set(r.unitId, { item: r, rankBm25: null, rankVec: i });
      }
    });

    const k = 60;
    const merged: KnowledgeIndexSearchOutputItem[] = [];

    for (const [, entry] of scoreMap) {
      let score = 0;
      if (entry.rankBm25 !== null) {
        score += (1 - alpha) * (1 / (k + entry.rankBm25 + 1));
      }
      if (entry.rankVec !== null) {
        score += alpha * (1 / (k + entry.rankVec + 1));
      }
      merged.push({
        unitId: entry.item.unitId,
        body: entry.item.body,
        score: Number(score.toFixed(4)),
      });
    }

    return merged
      .sort((a, b) => b.score - a.score || a.unitId.localeCompare(b.unitId))
      .slice(0, input.topK);
  }

  // info 索引一致性对账：检出「有分块无正文行」「有正文行无向量」「正文行指向已删除分块」三类静默失效
  // info expectEmbedding 为 true 时（知识库配置了嵌入模型），正文行未写入向量哈希也算缺失向量
  getConsistency(options?: { expectEmbedding?: boolean }): KnowledgeIndexConsistency {
    const expectEmbedding = options?.expectEmbedding ?? false;

    const unitCountRow = this.readyDb
      .prepare('SELECT COUNT(*) AS count FROM search_unit')
      .get() as { count: number };

    // info 缺少 FTS 正文行：左连接后 search_text 侧为空即为缺失，全文检索永远召不回该分块
    const missingSearchText = this.readyDb
      .prepare(
        `SELECT su.unit_id
         FROM search_unit su
         LEFT JOIN search_text st
           ON st.target_id = su.unit_id
          AND st.target_type = ?
          AND st.kind = 'body'
         WHERE st.search_text_id IS NULL`,
      )
      .all(KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE) as Array<{ unit_id: string }>;

    // info 缺少向量：正文行的向量哈希为空，或该哈希在 embedding 表中查不到对应向量
    const embeddingRows = this.readyDb
      .prepare(
        `SELECT su.unit_id, st.embedding_text_hash AS hash, e.embedding_text_hash AS resolved
         FROM search_unit su
         JOIN search_text st
           ON st.target_id = su.unit_id
          AND st.target_type = ?
          AND st.kind = 'body'
         LEFT JOIN embedding e ON e.embedding_text_hash = st.embedding_text_hash`,
      )
      .all(KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE) as Array<{
      unit_id: string;
      hash: string;
      resolved: string | null;
    }>;
    const missingEmbedding = embeddingRows
      .filter(
        (row) =>
          (expectEmbedding && row.hash === '') ||
          (row.hash !== '' && row.resolved === null),
      )
      .map((row) => row.unit_id);

    // info 孤立正文行：目标分块已不存在，属旧索引清理不彻底的残留
    const orphanRow = this.readyDb
      .prepare(
        `SELECT COUNT(*) AS count
         FROM search_text st
         LEFT JOIN search_unit su ON su.unit_id = st.target_id
         WHERE st.target_type = ? AND su.unit_id IS NULL`,
      )
      .get(KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE) as { count: number };

    return {
      unitCount: unitCountRow.count,
      missingSearchTextUnitIds: missingSearchText.map((row) => row.unit_id),
      missingEmbeddingUnitIds: missingEmbedding,
      orphanSearchTextCount: orphanRow.count,
    };
  }

  // info 清理孤立正文行（目标分块已不存在），返回删除条数
  deleteOrphanSearchText(): number {
    const result = this.readyDb
      .prepare(
        `DELETE FROM search_text
         WHERE target_type = ?
           AND target_id NOT IN (SELECT unit_id FROM search_unit)`,
      )
      .run(KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE);
    const removed = Number(result.changes ?? 0);
    // info 有实际删除时才推进版本
    if (removed > 0) {
      this.bumpIndexVersion();
    }
    return removed;
  }

  // info 列出索引中已有的材料 ID（material_id 即知识项 ID）
  listMaterialIds(): string[] {
    const rows = this.readyDb
      .prepare('SELECT DISTINCT material_id FROM search_unit')
      .all() as Array<{ material_id: string }>;
    return rows.map((row) => row.material_id);
  }

  // info 分块 → 材料（知识项）映射，用于把索引级问题归属到具体知识项
  getUnitMaterialMap(): Map<string, string> {
    const rows = this.readyDb
      .prepare('SELECT unit_id, material_id FROM search_unit')
      .all() as Array<{ unit_id: string; material_id: string }>;
    return new Map(rows.map((row) => [row.unit_id, row.material_id]));
  }

  // info 准备 FTS5 查询字符串
  // info trigram 分词器会自动处理 CJK，我们将查询转为 FTS5 MATCH 语法
  // info @param operator 词元连接符：AND 精确（全部词元须同时命中）/ OR 宽松（任一命中即可）
  private prepareFtsQuery(query: string, operator: 'AND' | 'OR' = 'AND'): string {
    const trimmed = query.trim();
    if (!trimmed) return '';

    // info 按常见分隔符分词
    const tokens = trimmed
      .split(/[\s,，。.!！?？;；:：、()（）[\]【】{}「」"']+/)
      .filter((t) => t.length > 0);

    if (tokens.length === 0) return trimmed;

    // info 对每个词元用双引号包裹（精确匹配短语），按 operator 连接
    return tokens.map((t) => `"${t}"`).join(` ${operator} `);
  }

  // info 收集索引垃圾：清理孤儿嵌入和内容
  // info 此方法不在事务内执行，但为保持简单不实现 yield 分步
  collectIndexGarbage(): { removedContent: number; removedEmbedding: number } {
    let removedEmbedding = 0;
    let removedContent = 0;
    const startTime = Date.now();

    // info 清理孤儿 embedding（没有被任何 search_text 引用）
    const orphanEmbeddings = this.readyDb.prepare(`
      SELECT e.embedding_text_hash
      FROM embedding e
      LEFT JOIN search_text st ON st.embedding_text_hash = e.embedding_text_hash
      WHERE st.search_text_id IS NULL
    `).all() as Array<{ embedding_text_hash: string }>;

    const delEmbedding = this.readyDb.prepare('DELETE FROM embedding WHERE embedding_text_hash = ?');
    for (const e of orphanEmbeddings) {
      delEmbedding.run(e.embedding_text_hash);
      removedEmbedding++;
    }

    const embeddingElapsed = Date.now() - startTime;
    if (embeddingElapsed >= DELETE_YIELD_BUDGET_MS) {
      aiLogger.warn(
        `[KnowledgeIndexStore] 清理孤儿嵌入超过预算: ${embeddingElapsed}ms（${orphanEmbeddings.length} 条）`,
      );
    }

    // info 清理孤儿 content（没有被任何 search_unit 引用）
    const orphanContent = this.readyDb.prepare(`
      SELECT c.content_hash
      FROM content c
      LEFT JOIN search_unit su ON su.content_hash = c.content_hash
      WHERE su.unit_id IS NULL
    `).all() as Array<{ content_hash: string }>;

    const delContent = this.readyDb.prepare('DELETE FROM content WHERE content_hash = ?');
    for (const c of orphanContent) {
      delContent.run(c.content_hash);
      removedContent++;
    }

    const contentElapsed = Date.now() - startTime;
    if (contentElapsed >= DELETE_YIELD_BUDGET_MS) {
      aiLogger.warn(
        `[KnowledgeIndexStore] 清理孤儿内容超过预算: ${contentElapsed}ms（${orphanContent.length} 条）`,
      );
    }

    // info 清理到垃圾时推进版本，避免查询缓存继续命中旧结果
    if (removedContent > 0 || removedEmbedding > 0) {
      this.bumpIndexVersion();
    }

    return { removedContent, removedEmbedding };
  }

  // info 回收空间（VACUUM）
  reclaimSpace(): void {
    this.readyDb.exec('VACUUM');
  }

  // ---- 概念读取方法（按 relative_path 查询） ----

  // info 通过相对路径获取材料记录
  getMaterialByRelativePath(relativePath: string): {
    material_id: string;
    relative_path: string;
    current_content_hash: string | null;
  } | null {
    const row = this.readyDb
      .prepare(
        'SELECT material_id, relative_path, current_content_hash FROM material WHERE relative_path = ?',
      )
      .get(relativePath) as
      | { material_id: string; relative_path: string; current_content_hash: string | null }
      | undefined;
    return row ?? null;
  }

  // info 获取所有材料记录
  getAllMaterials(): Array<{
    material_id: string;
    relative_path: string;
    current_content_hash: string | null;
  }> {
    const rows = this.readyDb
      .prepare('SELECT material_id, relative_path, current_content_hash FROM material')
      .all() as Array<{
      material_id: string;
      relative_path: string;
      current_content_hash: string | null;
    }>;
    return rows;
  }

  // info 读取材料的全部搜索单元内容（按 unit_index 排序拼接）
  readMaterialContent(materialId: string): string {
    const rows = this.readyDb
      .prepare(
        `SELECT c.text
         FROM search_unit su
         JOIN content c ON c.content_hash = su.content_hash
         WHERE su.material_id = ?
         ORDER BY su.unit_index`,
      )
      .all(materialId) as Array<{ text: string }>;

    return rows.map((r) => r.text).join('\n');
  }

  // info 在材料内容中执行正则搜索
  // info 返回最多 200 条匹配，每条匹配行最多 2000 字符
  grepMaterialContent(
    materialId: string,
    pattern: string,
  ): Array<{ line: string; lineNumber: number; content: string }> {
    const fullText = this.readMaterialContent(materialId);
    const lines = fullText.split(/\r?\n/);

    const matches: Array<{ line: string; lineNumber: number; content: string }> = [];
    const regex = new RegExp(pattern, 'gi');

    for (let i = 0; i < lines.length; i++) {
      regex.lastIndex = 0; // info 重置正则状态
      if (regex.test(lines[i])) {
        const lineContent = lines[i];
        const line =
          lineContent.length > 2000
            ? lineContent.substring(0, 2000) + '...'
            : lineContent;
        matches.push({ line, lineNumber: i + 1, content: lineContent });
        if (matches.length >= 200) break;
      }
    }

    return matches;
  }
}