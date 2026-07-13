// info MemoryService — 本地文件记忆核心服务（单例）
// info 参考 openclaw 的文件记忆设计：MEMORY.md（长期记忆）+ notes/*.md（详细笔记）
// info 检索引擎：better-sqlite3 + FTS5 trigram tokenizer + BM25 评分（中文友好）
// info 存储层：文件（MEMORY.md + notes/*.md）做持久化 + 人类可读 + 注入
// info SQLite 为唯一索引真源（memory_items + memory_fts），JSON index 已移除

import { randomUUID } from 'crypto';
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  unlinkSync,
  renameSync,
} from 'fs';
import { join, basename } from 'path';
import Database from 'better-sqlite3';
import { MEMORY_FOLDER_PATH } from '../../../../config/folderAssets';
import { aiLogger } from '../../../logger';
import {
  type MemoryItem,
  type SaveMemoryInput,
  type MemorySearchHit,
  type MemoryNamespace,
} from './types';

// info 长期记忆文件路径（{MEMORY_FOLDER_PATH}/MEMORY.md）
function getMemoryFilePath(): string {
  return join(MEMORY_FOLDER_PATH, 'MEMORY.md');
}

// info 笔记目录路径（{MEMORY_FOLDER_PATH}/notes）
function getNotesDir(): string {
  return join(MEMORY_FOLDER_PATH, 'notes');
}

// info SQLite 数据库路径（{MEMORY_FOLDER_PATH}/memory.sqlite）
function getDbPath(): string {
  return join(MEMORY_FOLDER_PATH, 'memory.sqlite');
}

// info SQLite 索引表中的行结构
interface MemoryDbRow {
  id: string;
  namespace: MemoryNamespace;
  name: string;
  description: string;
  type: string;
  file_name: string;
  created_at: number;
  updated_at: number;
}

// info 文件名白名单校验（防止路径遍历）
const FILE_NAME_PATTERN = /^[0-9]+-[a-zA-Z0-9_-]+\.md$/;

// info ─── MEMORY.md 治理常量（对齐 openclaw memory-budget.ts + bootstrap.ts）───
// info 写入预算：MEMORY.md 在磁盘上的最大字符数，超限时按日期 FIFO 淘汰自动段落
// info 选 10K 是为了安全低于注入上限（20K），确保自动段落能完整注入而非被截断丢弃
const MEMORY_FILE_MAX_CHARS = 10_000;
// info 注入上限：MEMORY.md 注入 system prompt 时的最大字符数
const MEMORY_INJECTION_MAX_CHARS = 20_000;
// info head/tail 截断比例（对齐 openclaw bootstrap.ts BOOTSTRAP_HEAD_RATIO/TAIL_RATIO）
// info 75% 头部保留最新重要内容，25% 尾部保留末尾条目
const MEMORY_HEAD_RATIO = 0.75;
const MEMORY_TAIL_RATIO = 0.25;
// info 自动段落标题正则（识别 "## Auto-Saved (YYYY-MM-DD)" 格式的自动提升段落）
// info 自动段落可被预算压缩淘汰，用户手写内容（非此格式的段落）永不丢失
const AUTO_SAVED_HEADING_RE = /^## Auto-Saved \((\d{4}-\d{2}-\d{2})\)\s*$/;

// info 格式化日期为 YYYY-MM-DD（用于自动段落标题）
function formatDateForHeading(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

class MemoryServiceClass {
  // info SQLite 实例（懒加载，首次调用时初始化）
  private db: Database.Database | null = null;

  // info 确保记忆目录结构存在
  private ensureDirs(): void {
    if (!existsSync(MEMORY_FOLDER_PATH)) {
      mkdirSync(MEMORY_FOLDER_PATH, { recursive: true });
    }
    const notesDir = getNotesDir();
    if (!existsSync(notesDir)) {
      mkdirSync(notesDir, { recursive: true });
    }
  }

  // info 初始化 SQLite + FTS5 索引（幂等，首次调用时执行）
  private ensureDb(): Database.Database {
    if (this.db) return this.db;

    this.ensureDirs();
    const db = new Database(getDbPath());

    // info 设置 busy_timeout 对齐项目基线（openclaw-auth-sqlite.ts）
    db.pragma('busy_timeout = 5000');

    // info 创建 metadata 表
    db.exec(`
      CREATE TABLE IF NOT EXISTS memory_items (
        id TEXT PRIMARY KEY,
        namespace TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        type TEXT NOT NULL,
        file_name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);

    // info 创建 FTS5 全文索引表（trigram tokenizer，中文友好）
    // info  的 search_text_fts 设计
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(
        id UNINDEXED,
        search_text,
        tokenize='trigram'
      )
    `);

    this.db = db;
    aiLogger.info('[MemoryService] SQLite + FTS5 索引已就绪');
    return db;
  }

  // info 关闭 SQLite 连接（供 before-quit 调用，对齐项目基线）
  close(): void {
    if (this.db) {
      try {
        this.db.close();
        aiLogger.info('[MemoryService] SQLite 连接已关闭');
      } catch (err) {
        aiLogger.warn(
          `[MemoryService] 关闭 SQLite 连接失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      this.db = null;
    }
  }

  // info 原子写入文件（先写 tmp 再 rename，防止崩溃导致文件截断）
  private atomicWriteFile(filePath: string, content: string): void {
    const tmpPath = `${filePath}.tmp`;
    writeFileSync(tmpPath, content, 'utf-8');
    renameSync(tmpPath, filePath);
  }

  // info MEMORY.md 预算压缩 — 超限时按日期 FIFO 淘汰自动段落（对齐 openclaw compactMemoryForBudget）
  // info 策略：自动段落（## Auto-Saved (DATE)）可淘汰，用户手写内容永不丢失
  // info 淘汰顺序：日期升序（最旧的自动段落先淘汰），一旦满足预算即停止
  // info 不重排段落顺序：仅删除被淘汰的自动块，保持原文件顺序（对齐 openclaw）
  // info 块解析对齐 openclaw memory-budget.ts:66-80：遇到任何 ## 标题都 flush
  // info 若用户块本身已超预算，保留所有内容（log and continue）
  private compactMemoryForBudget(content: string, budgetChars: number): string {
    if (content.length <= budgetChars) {
      return content;
    }

    // info 解析内容为块：遇到任何 ## 标题都 flush（对齐 openclaw，避免用户手写段落被误归入自动块）
    // info 根据是否匹配 AUTO_SAVED_HEADING_RE 决定块类型（自动块 vs 用户块）
    const lines = content.split('\n');
    const blocks: Array<{ isAuto: boolean; date: string; text: string }> = [];

    let currentBlock: string[] = [];
    let currentAutoDate: string | null = null;

    // info flush 当前块到 blocks 数组
    const flushBlock = (): void => {
      if (currentBlock.length === 0) return;
      blocks.push({
        isAuto: currentAutoDate !== null,
        date: currentAutoDate ?? '',
        text: currentBlock.join('\n'),
      });
      currentBlock = [];
      currentAutoDate = null;
    };

    for (const line of lines) {
      // info 遇到任何 ## 标题都 flush（对齐 openclaw memory-budget.ts:66-80）
      if (/^## /.test(line)) {
        flushBlock();
        const match = line.match(AUTO_SAVED_HEADING_RE);
        if (match) {
          currentAutoDate = match[1];
        }
      }
      currentBlock.push(line);
    }
    flushBlock();

    // info 计算用户块总长度（永不淘汰）
    const userBlocksLen = blocks
      .filter((b) => !b.isAuto)
      .reduce((sum, b) => sum + b.text.length + 1, 0);

    // info 计算自动块总长度
    let autoBlocksLen = blocks
      .filter((b) => b.isAuto)
      .reduce((sum, b) => sum + b.text.length + 1, 0);

    if (userBlocksLen >= budgetChars) {
      // info 用户块本身已超预算，无法通过淘汰自动块解决（log and continue）
      aiLogger.warn(
        `[MemoryService] MEMORY.md 用户手写内容(${userBlocksLen}字符)已超预算(${budgetChars})，保留所有内容`,
      );
      return content.replace(/\n+$/, '\n');
    }

    // info FIFO 淘汰：从最旧的自动块开始淘汰，一旦满足预算即停止（对齐 openclaw memory-budget.ts:149-156）
    const evicted = new Set<number>();
    if (userBlocksLen + autoBlocksLen > budgetChars) {
      // info 按日期升序遍历自动块（最旧在前），逐个淘汰
      const autoBlockIndices = blocks
        .map((b, i) => ({ block: b, index: i }))
        .filter((x) => x.block.isAuto)
        .sort((a, b) => a.block.date.localeCompare(b.block.date));

      for (const { block, index } of autoBlockIndices) {
        if (userBlocksLen + autoBlocksLen <= budgetChars) break;
        evicted.add(index);
        autoBlocksLen -= block.text.length + 1;
      }
    }

    // info 重组内容：保持原顺序，仅删除被淘汰的自动块（不重排，对齐 openclaw）
    const survivingBlocks = blocks.filter((_, i) => !evicted.has(i));
    const result = survivingBlocks.map((b) => b.text).join('\n');

    const evictedCount = evicted.size;
    if (evictedCount > 0) {
      aiLogger.info(
        `[MemoryService] MEMORY.md 预算压缩：淘汰 ${evictedCount} 个最旧自动段落`,
      );
    }

    // info 只 trim 末尾换行再补一个（保留用户有意的首部空行，对齐 openclaw 行为）
    return result.replace(/\n+$/, '\n');
  }

  // info MEMORY.md 注入截断 — 超长时 head/tail 智能截断（对齐 openclaw bootstrap.ts trimBootstrapContent）
  // info 策略：75% 头部 + 25% 尾部，中间插入截断告警标记
  // info 头部保留标题和最新重要内容，尾部保留末尾条目
  private trimForInjection(content: string, maxChars: number): string {
    if (content.length <= maxChars) {
      return content;
    }

    const headChars = Math.floor(maxChars * MEMORY_HEAD_RATIO);
    const tailChars = Math.floor(maxChars * MEMORY_TAIL_RATIO);

    const head = content.slice(0, headChars);
    const tail = content.slice(content.length - tailChars);

    // info 截断告警标记（对齐 openclaw bootstrap truncation warning）
    const warning = `\n\n[... MEMORY.md 已截断，完整内容请直接读取文件 ...]\n\n`;

    const trimmed = `${head}${warning}${tail}`;
    aiLogger.warn(
      `[MemoryService] MEMORY.md 注入截断：原文 ${content.length} 字符 → 截断后 ${trimmed.length} 字符`,
    );
    return trimmed;
  }

  // info 读取长期记忆文件（MEMORY.md），用于对话开始时注入 system prompt
  // info 文件不存在则返回空串，不阻断
  // info TD-001：注入时做长度截断（对齐 openclaw bootstrap.ts），防止 MEMORY.md 超长撑爆上下文
  readLongTermMemory(): string {
    try {
      const file = getMemoryFilePath();
      if (!existsSync(file)) return '';
      const raw = readFileSync(file, 'utf-8');
      // info 注入截断：超过 MEMORY_INJECTION_MAX_CHARS 时 head/tail 智能截断
      return this.trimForInjection(raw, MEMORY_INJECTION_MAX_CHARS);
    } catch {
      return '';
    }
  }

  // info 读取今日笔记摘要（参考 openclaw 的 daily memory 自动注入）
  // info 加载今天创建的笔记的 name + description（不含 body，控制 token）
  // info 返回格式：每条一行 "- [type/namespace] name: description"
  readTodayNotesSummary(): string {
    try {
      const db = this.ensureDb();
      const today = new Date();
      const todayStart = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate(),
      ).getTime();
      const todayEnd = todayStart + 24 * 60 * 60 * 1000;

      const rows = db
        .prepare(
          `SELECT id, namespace, name, description, type FROM memory_items WHERE created_at >= ? AND created_at < ? ORDER BY created_at DESC`,
        )
        .all(todayStart, todayEnd) as Array<{
        id: string;
        namespace: MemoryNamespace;
        name: string;
        description: string;
        type: string;
      }>;

      if (rows.length === 0) return '';

      const lines = rows.map(
        (r) => `- [${r.type}/${r.namespace}] ${r.name}: ${r.description}`,
      );
      return lines.join('\n');
    } catch {
      return '';
    }
  }

  // info 保存记忆 — 写入 notes/*.md + SQLite（事务包裹）+ MEMORY.md
  // info 若 namespace='global' 且 type='user'/'feedback'，额外追加到 MEMORY.md
  async save(input: SaveMemoryInput): Promise<MemoryItem | null> {
    try {
      this.ensureDirs();
      const db = this.ensureDb();
      const id = randomUUID();
      const now = Date.now();

      // info 生成笔记文件名：{timestamp}-{name}.md
      const safeName = input.name.replace(/[^a-zA-Z0-9-_]/g, '-').slice(0, 60);
      const fileName = `${now}-${safeName}.md`;
      const filePath = join(getNotesDir(), fileName);

      // info 写入笔记文件（Markdown 格式，含 frontmatter + body）
      const content = `# ${input.name}

> namespace: ${input.namespace}
> type: ${input.type}
> created: ${new Date(now).toISOString()}

${input.description}

---

${input.body}
`;
      writeFileSync(filePath, content, 'utf-8');

      // info SQLite 两表写入用事务包裹（保证原子性）
      const searchText = `${input.name} ${input.description} ${input.body}`;
      const insertItems = db.prepare(
        'INSERT INTO memory_items (id, namespace, name, description, type, file_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      );
      const insertFts = db.prepare(
        'INSERT INTO memory_fts (id, search_text) VALUES (?, ?)',
      );

      db.transaction(() => {
        insertItems.run(
          id,
          input.namespace,
          input.name,
          input.description,
          input.type,
          fileName,
          now,
          now,
        );
        insertFts.run(id, searchText);
      })();

      // info 用户偏好和行为反馈额外追加到 MEMORY.md（长期记忆，每次对话注入）
      if (
        input.namespace === 'global' &&
        (input.type === 'user' || input.type === 'feedback')
      ) {
        this.appendToLongTermMemory(input.name, input.description);
      }

      aiLogger.info(
        `[MemoryService] 记忆已保存: ${input.name} (ns=${input.namespace}, file=${fileName})`,
      );
      return {
        id,
        namespace: input.namespace,
        name: input.name,
        description: input.description,
        type: input.type as MemoryItem['type'],
        body: input.body,
        createdAt: now,
        updatedAt: now,
      };
    } catch (err) {
      aiLogger.warn(
        `[MemoryService] 保存记忆失败: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  // info 追加到长期记忆文件 MEMORY.md（原子写入 + 预算压缩）
  // info TD-001：新格式按日期分组到 "## Auto-Saved (YYYY-MM-DD)" 段落，便于 FIFO 淘汰
  // info 旧格式的扁平条目视为用户手写内容，永不淘汰（向后兼容）
  // info 独立 try-catch：MEMORY.md 追加失败属于"尽力而为"的增强写入，不阻断 save 主流程
  private appendToLongTermMemory(name: string, description: string): void {
    try {
      this.appendToLongTermMemoryInner(name, description);
    } catch (err) {
      aiLogger.warn(
        `[MemoryService] 追加长期记忆失败（不阻断主流程）: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // info appendToLongTermMemory 的内部实现（实际写入逻辑）
  private appendToLongTermMemoryInner(name: string, description: string): void {
    const file = getMemoryFilePath();
    let existing = '';
    if (existsSync(file)) {
      existing = readFileSync(file, 'utf-8');
    }

    // info 检查是否已存在同名条目（避免重复）
    if (existing.includes(`- **${name}**`)) {
      return;
    }

    const today = formatDateForHeading(new Date());
    const line = `- **${name}** — ${description}`;
    const todayHeading = `## Auto-Saved (${today})`;

    let newContent: string;
    if (!existing) {
      // info 首次创建：写入标题 + 今日自动段落
      newContent = `# 长期记忆\n\n${todayHeading}\n${line}\n`;
    } else {
      // info 检查是否已有今日的自动段落
      const todaySectionRegex = new RegExp(
        `^## Auto-Saved \\(${today.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)\\s*$`,
        'm',
      );
      const match = existing.match(todaySectionRegex);
      if (match && match.index !== undefined) {
        // info 已有今日段落：在段落末尾追加新条目
        const sectionStart = match.index;
        // info 查找下一个 ## 标题或文件末尾
        // info 阻塞修复：原 /\n## (?!Auto-Saved)/ 会跳过 Auto-Saved 段落，导致 sectionEnd 错误
        // info 改为匹配任何 ## 标题，对齐 compactMemoryForBudget 的块解析逻辑
        const afterSection = existing.slice(sectionStart);
        const nextHeadingMatch = afterSection.match(/\n## /);
        const sectionEnd =
          nextHeadingMatch && nextHeadingMatch.index !== undefined
            ? sectionStart + nextHeadingMatch.index
            : existing.length;
        const before = existing.slice(0, sectionEnd);
        const after = existing.slice(sectionEnd);
        // info 在段落末尾插入新条目（处理末尾换行）
        const beforeTrimmed = before.endsWith('\n')
          ? before.slice(0, -1)
          : before;
        newContent = `${beforeTrimmed}\n${line}\n${after && !after.startsWith('\n') ? '\n' : ''}${after}`;
      } else {
        // info 无今日段落：在文件末尾追加新段落
        const existingTrimmed = existing.endsWith('\n')
          ? existing
          : `${existing}\n`;
        newContent = `${existingTrimmed}\n${todayHeading}\n${line}\n`;
      }
    }

    // info 预算压缩：超限时按日期 FIFO 淘汰最旧的自动段落
    const compacted = this.compactMemoryForBudget(
      newContent,
      MEMORY_FILE_MAX_CHARS,
    );

    this.atomicWriteFile(file, compacted);
  }

  // info FTS5 trigram + BM25 检索 — 在指定 namespace 集合内搜索
  // info trigram tokenizer 对中文友好：将文本分成三元组索引，支持子串匹配
  async search(
    query: string,
    namespaces: MemoryNamespace[],
    topK: number = 5,
  ): Promise<MemorySearchHit[]> {
    try {
      const db = this.ensureDb();

      // info 构建 namespace 占位符
      const nsPlaceholders = namespaces.map(() => '?').join(',');
      const nsParams = namespaces as string[];

      // info FTS5 MATCH 查询转义：将整个查询用双引号包裹为短语查询
      // info 避免用户输入的 FTS5 语法字符（如 " * ( ) AND OR NOT）触发语法错误
      const escapedQuery = `"${query.replace(/"/g, '""')}"`;

      // info FTS5 MATCH 查询 + BM25 评分排序
      // info bm25() 返回负值（越小越相关），取绝对值作为 score
      const rows = db
        .prepare(
          `
        SELECT m.id, m.namespace, m.name, m.description, m.type, m.created_at, m.updated_at,
               -bm25(memory_fts) AS score
        FROM memory_fts
        JOIN memory_items m ON m.id = memory_fts.id
        WHERE memory_fts MATCH ?
          AND m.namespace IN (${nsPlaceholders})
        ORDER BY score DESC
        LIMIT ?
      `,
        )
        .all(escapedQuery, ...nsParams, topK) as Array<{
        id: string;
        namespace: MemoryNamespace;
        name: string;
        description: string;
        type: string;
        created_at: number;
        updated_at: number;
        score: number;
      }>;

      return rows.map((row) => ({
        id: row.id,
        namespace: row.namespace,
        name: row.name,
        description: row.description,
        type: row.type as MemorySearchHit['type'],
        body: '',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        score: row.score,
      }));
    } catch (err) {
      aiLogger.warn(
        `[MemoryService] 搜索记忆失败: ${err instanceof Error ? err.message : String(err)}`,
      );
      return [];
    }
  }

  // info 列出记忆 — 从 SQLite 查询（唯一真源，不再依赖 JSON index）
  async list(namespace?: MemoryNamespace): Promise<MemoryItem[]> {
    try {
      const db = this.ensureDb();
      const rows = namespace
        ? (db
            .prepare(
              'SELECT * FROM memory_items WHERE namespace = ? ORDER BY created_at DESC',
            )
            .all(namespace) as MemoryDbRow[])
        : (db
            .prepare('SELECT * FROM memory_items ORDER BY created_at DESC')
            .all() as MemoryDbRow[]);

      return rows.map((row) => ({
        id: row.id,
        namespace: row.namespace,
        name: row.name,
        description: row.description,
        type: row.type as MemoryItem['type'],
        body: '',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }));
    } catch {
      return [];
    }
  }

  // info 删除记忆 — 删笔记文件 + SQLite 索引（事务包裹）
  // info fileName 从 SQLite 查询（不再依赖 JSON index）
  async delete(id: string): Promise<boolean> {
    try {
      const db = this.ensureDb();

      // info 从 SQLite 查询 fileName（消除 JSON 单点依赖）
      const row = db
        .prepare('SELECT file_name, name FROM memory_items WHERE id = ?')
        .get(id) as { file_name: string; name: string } | undefined;
      if (!row) return false;

      // info 文件名白名单校验（防止路径遍历）
      if (!FILE_NAME_PATTERN.test(row.file_name)) {
        aiLogger.warn(
          `[MemoryService] 文件名校验失败，拒绝删除: ${row.file_name}`,
        );
        return false;
      }

      // info 删除笔记文件（basename 二次剥离目录分量）
      const filePath = join(getNotesDir(), basename(row.file_name));
      if (existsSync(filePath)) {
        unlinkSync(filePath);
      }

      // info SQLite 两表删除用事务包裹
      const deleteItems = db.prepare('DELETE FROM memory_items WHERE id = ?');
      const deleteFts = db.prepare('DELETE FROM memory_fts WHERE id = ?');

      db.transaction(() => {
        deleteItems.run(id);
        deleteFts.run(id);
      })();

      aiLogger.info(`[MemoryService] 记忆已删除: ${row.name} (id=${id})`);
      return true;
    } catch (err) {
      aiLogger.warn(
        `[MemoryService] 删除记忆失败: ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  // info 读取指定记忆的完整内容（供 memory__get 工具或召回时使用）
  // info 从 SQLite 查询（不再依赖 JSON index）
  async get(id: string): Promise<MemoryItem | null> {
    try {
      const db = this.ensureDb();
      const row = db
        .prepare('SELECT * FROM memory_items WHERE id = ?')
        .get(id) as MemoryDbRow | undefined;
      if (!row) return null;

      // info 文件名白名单校验
      if (!FILE_NAME_PATTERN.test(row.file_name)) {
        aiLogger.warn(
          `[MemoryService] 文件名校验失败，拒绝读取: ${row.file_name}`,
        );
        return null;
      }

      const filePath = join(getNotesDir(), basename(row.file_name));
      if (!existsSync(filePath)) return null;

      const body = readFileSync(filePath, 'utf-8');
      return {
        id: row.id,
        namespace: row.namespace,
        name: row.name,
        description: row.description,
        type: row.type as MemoryItem['type'],
        body,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    } catch {
      return null;
    }
  }
}

// info 进程级单例
export const MemoryService = new MemoryServiceClass();
