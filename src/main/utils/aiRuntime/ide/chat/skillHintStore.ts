/**
 * skillHintStore — 技能路由提示缓存存储（SQLite 落盘 + 内存降级双轨）。
 * 落盘位置工作区 .yuna/cache/skill-hints.db；打开失败降级纯内存 Map 不抛出。
 * 失败答案按 (key, model) 维度记忆（空串标记），同模型不再重试。
 */

import path from 'node:path';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { aiLogger } from '../../../logger';
import { buildUnusableHintKey } from './skillRoutingHintCore';

/** 缓存行结构（读取侧只取 hint 字段） */
interface SkillHintRow {
  hint: string;
}

/** 技能路由提示缓存（SQLite 落盘 + 内存降级双轨） */
export class SkillHintStore {
  /** SQLite 连接（懒初始化；null 表示尚未初始化或降级） */
  private db: Database.Database | null = null;
  /** 初始化失败标记（降级后不再反复尝试打开 SQLite） */
  private initFailed = false;
  /** 内存兜底（成功答案与失败答案同表语义） */
  private memoryHints = new Map<string, string>();

  constructor(private readonly dbPath: string) {}

  /** 懒初始化：目录不存在则创建；打开/建表失败降级内存 Map（warn 一次，不抛出） */
  private ensureDb(): Database.Database | null {
    if (this.db) {
      return this.db;
    }
    if (this.initFailed) {
      return null;
    }
    try {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
      const db = new Database(this.dbPath);
      db.pragma('busy_timeout = 5000');
      db.exec(
        'CREATE TABLE IF NOT EXISTS skill_hints (key TEXT PRIMARY KEY, hint TEXT NOT NULL, model TEXT)',
      );
      this.db = db;
      return db;
    } catch (err) {
      this.initFailed = true;
      aiLogger.warn(
        `[skill-hints] SQLite 缓存不可用，降级内存缓存: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  /** 读缓存：命中返回 hint（失败答案标记存空串，调用方以空串判定不可用） */
  getHint(key: string): string | undefined {
    const db = this.ensureDb();
    if (!db) {
      return this.memoryHints.get(key);
    }
    try {
      const row = db.prepare('SELECT hint FROM skill_hints WHERE key = ?').get(key) as
        | SkillHintRow
        | undefined;
      return row?.hint;
    } catch (err) {
      aiLogger.warn(`[skill-hints] 读取缓存失败: ${err instanceof Error ? err.message : String(err)}`);
      return undefined;
    }
  }

  /** 写答案（成功 hint / 失败空串标记均走此入口；写失败静默不阻塞主流程） */
  putHint(key: string, hint: string, model: string): void {
    const db = this.ensureDb();
    if (!db) {
      this.memoryHints.set(key, hint);
      return;
    }
    try {
      db.prepare(
        'INSERT INTO skill_hints (key, hint, model) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET hint = excluded.hint, model = excluded.model',
      ).run(key, hint, model);
    } catch (err) {
      aiLogger.warn(`[skill-hints] 写入缓存失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** 写失败答案（key+model 维度；同模型对该技能不再重试） */
  putUnusable(key: string, model: string): void {
    this.putHint(buildUnusableHintKey(key, model), '', model);
  }

  /** 读失败答案标记：该模型对该 key 已回答不可用 */
  hasUnusable(key: string, model: string): boolean {
    return this.getHint(buildUnusableHintKey(key, model)) !== undefined;
  }
}

/** 进程级单例缓存（按工作区根懒建；同工作区共享连接与内存兜底） */
const storeByRoot = new Map<string, SkillHintStore>();

/** 获取工作区技能提示缓存（.yuna/cache/skill-hints.db；打开失败内部降级内存） */
export function getSkillHintStore(workspaceRoot: string): SkillHintStore {
  let store = storeByRoot.get(workspaceRoot);
  if (!store) {
    store = new SkillHintStore(path.join(workspaceRoot, '.yuna', 'cache', 'skill-hints.db'));
    storeByRoot.set(workspaceRoot, store);
  }
  return store;
}

/**
 * 读路由提示开关（agent.skills.routingHints.enabled）。
 * 缺省开启：描述压缩是索引预算的主要节流手段（长描述压成 12 词路由提示），
 * 关闭后长描述只能按字符硬截断、丢触发词；仅显式 false 时关闭。
 * @param snapshot agent 域设置快照
 * @returns 是否启用路由提示压缩
 */
export function isRoutingHintsEnabled(snapshot: unknown): boolean {
  if (!snapshot || typeof snapshot !== 'object') {
    return true;
  }
  const skills = (snapshot as Record<string, unknown>).skills;
  if (!skills || typeof skills !== 'object') {
    return true;
  }
  const routingHints = (skills as Record<string, unknown>).routingHints;
  if (!routingHints || typeof routingHints !== 'object') {
    return true;
  }
  // info 仅显式 false 关闭（未配置/非法值均视为启用）
  return (routingHints as Record<string, unknown>).enabled !== false;
}
