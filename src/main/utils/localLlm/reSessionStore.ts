/**
 * RE 会话存储：`<配置目录>/re/sessions.json`，保存会话消息与工具调用记录。
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { ReClone, ReSession, ReSessionPatch, ReSessionSummary } from '../../../shared/localLlm/re';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// RE 会话存储
export class ReSessionStore {
  constructor(private readonly dir: string) {}

  // 会话文件路径
  private filePath(): string {
    return path.join(this.dir, 'sessions.json');
  }

  // 读取全部会话
  private async readAll(): Promise<ReSession[]> {
    const raw = await readJson<unknown>(this.filePath(), null);
    if (typeof raw !== 'object' || raw === null) return [];
    const sessions = (raw as { sessions?: unknown }).sessions;
    if (!Array.isArray(sessions)) return [];
    return sessions
      .filter(
        (item): item is ReSession =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as ReSession).id === 'string' &&
          Array.isArray((item as ReSession).messages),
      )
      .map((session) => ({
        ...session,
        target: typeof session.target === 'string' ? session.target : '',
        goal: typeof session.goal === 'string' ? session.goal : '',
        outcome:
          session.outcome === 'solved' ||
          session.outcome === 'partial' ||
          session.outcome === 'failed'
            ? session.outcome
            : 'unrated',
        notes: typeof session.notes === 'string' ? session.notes : '',
      }));
  }

  // 写入全部会话
  private async writeAll(sessions: ReSession[]): Promise<void> {
    await writeJsonAtomic(this.filePath(), { format: 1, sessions });
  }

  // 列出会话摘要（最近更新的在前）
  async list(): Promise<ReSessionSummary[]> {
    const sessions = await this.readAll();
    return sessions
      .map((session) => ({
        id: session.id,
        title: session.title,
        updatedAt: session.updatedAt,
        messageCount: session.messages.length,
        outcome: session.outcome,
        target: session.target,
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  // 读取全部会话（含消息）
  async all(): Promise<ReSession[]> {
    return this.readAll();
  }

  // 读取一个会话
  async get(id: string): Promise<ReSession | null> {
    const sessions = await this.readAll();
    return sessions.find((session) => session.id === id) ?? null;
  }

  // 新建会话
  async create(
    title: string,
    modelId: string | null = null,
    clone?: ReClone | null,
  ): Promise<ReSession> {
    const now = Date.now();
    const session: ReSession = {
      id: `re-${randomUUID().slice(0, 12)}`,
      title: title.trim() || '新的逆向会话',
      createdAt: now,
      updatedAt: now,
      modelId,
      messages: [],
      target: '',
      goal: '',
      outcome: 'unrated',
      notes: '',
      ...(clone ? { clone } : {}),
    };
    const sessions = await this.readAll();
    sessions.push(session);
    await this.writeAll(sessions);
    return session;
  }

  // 保存会话
  async save(session: ReSession): Promise<void> {
    const sessions = await this.readAll();
    const index = sessions.findIndex((item) => item.id === session.id);
    const next = { ...session, updatedAt: Date.now() };
    if (index >= 0) sessions[index] = next;
    else sessions.push(next);
    await this.writeAll(sessions);
  }

  // 更新会话字段
  async patch(id: string, patch: ReSessionPatch): Promise<ReSession | null> {
    const sessions = await this.readAll();
    const index = sessions.findIndex((item) => item.id === id);
    if (index < 0) return null;
    const next: ReSession = {
      ...sessions[index],
      ...(patch.title !== undefined ? { title: patch.title.trim() || sessions[index].title } : {}),
      ...(patch.modelId !== undefined ? { modelId: patch.modelId } : {}),
      ...(patch.target !== undefined ? { target: patch.target } : {}),
      ...(patch.goal !== undefined ? { goal: patch.goal } : {}),
      ...(patch.outcome !== undefined ? { outcome: patch.outcome } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      updatedAt: Date.now(),
    };
    sessions[index] = next;
    await this.writeAll(sessions);
    return next;
  }

  // 删除会话
  async delete(id: string): Promise<void> {
    const sessions = await this.readAll();
    await this.writeAll(sessions.filter((session) => session.id !== id));
  }
}
