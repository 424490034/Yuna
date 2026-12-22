/**
 * Writing 项目存档：每个项目一个文件夹（project.json、outline.json、manuscript/*.md）。
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  WRITING_FORMAT,
  type WritingChapter,
  type WritingOutline,
  type WritingProject,
  type WritingProjectState,
  type WritingProjectSummary,
  type WritingScene,
  type WritingSceneStatus,
} from '../../../shared/localLlm/writing';
import type { WritingChange } from '../../../shared/localLlm/writing';
import {
  formatBibleEntry,
  parseBibleEntry,
} from '../../../shared/localLlm/writingFrontMatter';
import { checkTextHash } from '../../../shared/localLlm/writingChecks';
import type { WritingBibleEntry, WritingBibleKind } from '../../../shared/localLlm/writing';
import type {
  WritingStateFact,
  WritingStateKind,
} from '../../../shared/localLlm/writing';
import type {
  WritingCheckFinding,
  WritingCheckResult,
} from '../../../shared/localLlm/writing';
import type { WritingHistoryItem } from '../../../shared/localLlm/writing';
import type { WritingTrashItem } from '../../../shared/localLlm/writing';
import { exportWritingBook } from '../../../shared/localLlm/writingExport';
import type { WritingExportFormat } from '../../../shared/localLlm/writingExport';
import type { WritingGuidedState, WritingGuidedStep } from '../../../shared/localLlm/writing';
import { normalizeGuidedSettings } from '../../../shared/localLlm/writingGuided';
import { normalizeGuidedActs } from '../../../shared/localLlm/writingGuided';
import {
  listSnapshots,
  readSnapshot,
  takeSnapshot,
} from './writingHistory';
import { readJson, writeJsonAtomic } from './adventureJsonFile';

// 项目 ID 格式
const WRITING_ID = /^[a-z0-9-]{8,64}$/i;

// 校验项目 ID
export function checkWritingId(id: unknown): string {
  if (typeof id !== 'string' || !WRITING_ID.test(id)) {
    throw new Error('这不是一个有效的写作项目 ID。');
  }
  return id;
}

// 场景状态集合
const SCENE_STATUS: WritingSceneStatus[] = ['idea', 'beats', 'draft', 'revised'];

// 生成一个安全 ID
function newId(): string {
  return randomUUID();
}

// 场景正文文件名
function sceneFile(sceneId: string): string {
  return `${sceneId}.md`;
}

// 归一化一个场景
function normalizeScene(raw: unknown): WritingScene | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const s = raw as Record<string, unknown>;
  if (typeof s.id !== 'string' || !WRITING_ID.test(s.id)) return null;
  const stringList = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  return {
    id: s.id,
    title: typeof s.title === 'string' ? s.title : '',
    beats: typeof s.beats === 'string' ? s.beats : '',
    summary: typeof s.summary === 'string' ? s.summary : '',
    status: SCENE_STATUS.includes(s.status as WritingSceneStatus)
      ? (s.status as WritingSceneStatus)
      : 'idea',
    targetWords: typeof s.targetWords === 'number' ? s.targetWords : null,
    pov: typeof s.pov === 'string' ? s.pov : null,
    present: stringList(s.present),
    sticky: stringList(s.sticky),
  };
}

// 归一化一个章节
function normalizeChapter(raw: unknown): WritingChapter | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const c = raw as Record<string, unknown>;
  if (typeof c.id !== 'string' || !WRITING_ID.test(c.id)) return null;
  const scenes = Array.isArray(c.scenes)
    ? c.scenes.map(normalizeScene).filter((s): s is WritingScene => s !== null)
    : [];
  return {
    id: c.id,
    title: typeof c.title === 'string' ? c.title : '',
    act: typeof c.act === 'string' ? c.act : '',
    summary: typeof c.summary === 'string' ? c.summary : '',
    scenes,
  };
}

// 归一化大纲
function normalizeOutline(raw: unknown): WritingOutline {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const chapters = Array.isArray(o.chapters)
    ? o.chapters.map(normalizeChapter).filter((c): c is WritingChapter => c !== null)
    : [];
  return { format: WRITING_FORMAT, chapters };
}

// 统计字数（去掉空白）
function countWords(text: string): number {
  return text.replace(/\s+/g, '').length;
}

// Writing 项目存储
export class WritingStore {
  constructor(private readonly dir: string) {}

  // 项目目录
  private projectDir(id: string): string {
    return path.join(this.dir, checkWritingId(id));
  }

  // 读取项目
  private async readProject(id: string): Promise<WritingProject | null> {
    const raw = await readJson<unknown>(path.join(this.projectDir(id), 'project.json'), null);
    if (typeof raw !== 'object' || raw === null) return null;
    const p = raw as Record<string, unknown>;
    if (p.id !== id || typeof p.title !== 'string') return null;
    return {
      format: typeof p.format === 'number' ? p.format : WRITING_FORMAT,
      id,
      title: p.title,
      createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
      updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
      modelId: typeof p.modelId === 'string' ? p.modelId : null,
    };
  }

  // 列出全部项目
  async list(): Promise<WritingProjectSummary[]> {
    const names = await fs.readdir(this.dir).catch(() => [] as string[]);
    const out: WritingProjectSummary[] = [];
    for (const name of names) {
      if (!WRITING_ID.test(name)) continue;
      const project = await this.readProject(name).catch(() => null);
      if (!project) continue;
      const outline = await this.readOutline(name);
      const scenes = outline.chapters.flatMap((c) => c.scenes);
      let wordCount = 0;
      for (const scene of scenes) {
        const text = await this.readSceneText(name, scene.id);
        wordCount += countWords(text);
      }
      out.push({
        id: project.id,
        title: project.title,
        updatedAt: project.updatedAt,
        chapterCount: outline.chapters.length,
        sceneCount: scenes.length,
        wordCount,
      });
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  // 读取大纲
  private async readOutline(id: string): Promise<WritingOutline> {
    const raw = await readJson<unknown>(path.join(this.projectDir(id), 'outline.json'), null);
    return normalizeOutline(raw);
  }

  // 读取场景正文
  private async readSceneText(id: string, sceneId: string): Promise<string> {
    try {
      return await fs.readFile(
        path.join(this.projectDir(id), 'manuscript', sceneFile(sceneId)),
        'utf8',
      );
    } catch {
      return '';
    }
  }

  // 读取项目完整状态
  async get(id: string): Promise<WritingProjectState> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    const outline = await this.readOutline(id);
    const texts: Record<string, string> = {};
    for (const chapter of outline.chapters) {
      for (const scene of chapter.scenes) {
        texts[scene.id] = await this.readSceneText(id, scene.id);
      }
    }
    const bible = await this.listBible(id);
    const state = await this.readState(id);
    const guided = await this.readGuided(id);
    const style = await this.readStyle(id);
    const changed = await this.detectChange(
      id,
      outline.chapters.flatMap((chapter) => chapter.scenes.map((scene) => scene.id)),
    );
    return {
      project,
      outline,
      texts,
      bible,
      state,
      guided,
      style,
      ...(changed ? { changed } : {}),
    };
  }

  // 项目文件的时间戳基线（用于外部改动检测）
  private baselines = new Map<
    string,
    { projectMs: number; outlineMs: number; scenes: Map<string, number> }
  >();

  // 单个文件的修改时间（读不到为 0）
  private async fileMs(file: string): Promise<number> {
    try {
      return (await fs.stat(file)).mtimeMs;
    } catch {
      return 0;
    }
  }

  // 对比基线找出外部改动，并更新基线；首次读取返回 undefined
  private async detectChange(id: string, sceneIds: string[]): Promise<WritingChange | undefined> {
    const dir = this.projectDir(id);
    const projectMs = await this.fileMs(path.join(dir, 'project.json'));
    const outlineMs = await this.fileMs(path.join(dir, 'outline.json'));
    const scenes = new Map<string, number>();
    for (const sceneId of sceneIds) {
      scenes.set(sceneId, await this.fileMs(path.join(dir, 'manuscript', sceneFile(sceneId))));
    }
    const previous = this.baselines.get(id);
    this.baselines.set(id, { projectMs, outlineMs, scenes });
    if (!previous) return undefined;
    const changedScenes = sceneIds.filter(
      (sceneId) => (previous.scenes.get(sceneId) ?? 0) !== (scenes.get(sceneId) ?? 0),
    );
    const project = previous.projectMs !== projectMs;
    const outline = previous.outlineMs !== outlineMs;
    if (!project && !outline && changedScenes.length === 0) return undefined;
    return { project, outline, scenes: changedScenes };
  }

  // 本项目自身写入后重置基线，避免把自家保存当成外部改动
  private forgetBaseline(id: string): void {
    this.baselines.delete(id);
  }

  // 读取风格说明
  async readStyle(id: string): Promise<string> {
    try {
      return await fs.readFile(path.join(this.projectDir(id), 'style.md'), 'utf8');
    } catch {
      return '';
    }
  }

  // 保存风格说明
  async saveStyle(id: string, text: string): Promise<string> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    await fs.writeFile(path.join(this.projectDir(id), 'style.md'), text, 'utf8');
    return text;
  }

  // 默认 guided 状态
  private defaultGuided(): WritingGuidedState {
    return {
      step: 'settings',
      settings: { genre: '', premise: '', tone: '', pov: '', style: '' },
      planningChapterId: null,
      writingSceneId: null,
      updatedAt: Date.now(),
    };
  }

  // 读取 guided 状态
  async readGuided(id: string): Promise<WritingGuidedState> {
    const raw = await readJson<unknown>(path.join(this.projectDir(id), 'guided.json'), null);
    if (typeof raw !== 'object' || raw === null) return this.defaultGuided();
    const g = raw as Record<string, unknown>;
    const steps: WritingGuidedStep[] = ['settings', 'chapters', 'scenes', 'write', 'done'];
    const settings = (typeof g.settings === 'object' && g.settings !== null
      ? g.settings
      : {}) as Record<string, unknown>;
    return {
      step: steps.includes(g.step as WritingGuidedStep)
        ? (g.step as WritingGuidedStep)
        : 'settings',
      settings: normalizeGuidedSettings(settings),
      planningChapterId: typeof g.planningChapterId === 'string' ? g.planningChapterId : null,
      writingSceneId: typeof g.writingSceneId === 'string' ? g.writingSceneId : null,
      updatedAt: typeof g.updatedAt === 'number' ? g.updatedAt : Date.now(),
      acts: normalizeGuidedActs(g.acts),
    };
  }

  // 保存 guided 状态
  async saveGuided(id: string, guided: WritingGuidedState): Promise<WritingGuidedState> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    const next = { ...guided, updatedAt: Date.now() };
    await writeJsonAtomic(path.join(this.projectDir(id), 'guided.json'), next);
    return next;
  }

  // 读取状态事实
  async readState(id: string): Promise<WritingStateFact[]> {
    const raw = await readJson<unknown>(path.join(this.projectDir(id), 'state.json'), null);
    if (typeof raw !== 'object' || raw === null) return [];
    const facts = (raw as { facts?: unknown }).facts;
    if (!Array.isArray(facts)) return [];
    const kinds: WritingStateKind[] = [
      'location',
      'knows',
      'carries',
      'condition',
      'relationship',
      'other',
    ];
    const out: WritingStateFact[] = [];
    for (const item of facts) {
      if (typeof item !== 'object' || item === null) continue;
      const f = item as Record<string, unknown>;
      if (
        typeof f.id !== 'string' ||
        typeof f.entity !== 'string' ||
        typeof f.kind !== 'string' ||
        !kinds.includes(f.kind as WritingStateKind) ||
        typeof f.value !== 'string' ||
        typeof f.from !== 'string'
      ) {
        continue;
      }
      out.push({
        id: f.id,
        entity: f.entity,
        kind: f.kind as WritingStateKind,
        value: f.value,
        about: typeof f.about === 'string' ? f.about : null,
        from: f.from,
        until: typeof f.until === 'string' ? f.until : null,
      });
    }
    return out;
  }

  // 保存状态事实
  async saveState(id: string, facts: WritingStateFact[]): Promise<void> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    await writeJsonAtomic(path.join(this.projectDir(id), 'state.json'), {
      format: 1,
      facts,
    });
  }

  // 新增状态事实
  async addStateFact(
    id: string,
    input: Omit<WritingStateFact, 'id'>,
  ): Promise<WritingStateFact> {
    const value = input.value.trim();
    if (!value || value.length > 300 || /[\r\n]/.test(value)) {
      throw new Error('状态值必须是单行文本（1–300 字符）。');
    }
    const facts = await this.readState(id);
    const fact: WritingStateFact = {
      ...input,
      id: `f-${randomUUID().slice(0, 8)}`,
      value,
    };
    facts.push(fact);
    await this.saveState(id, facts);
    return fact;
  }

  // 结束一条状态事实（until = 场景 id）
  async endStateFact(id: string, factId: string, until: string): Promise<void> {
    const facts = await this.readState(id);
    const next = facts.map((fact) =>
      fact.id === factId ? { ...fact, until } : fact,
    );
    await this.saveState(id, next);
  }

  // 删除状态事实
  async deleteStateFact(id: string, factId: string): Promise<void> {
    const facts = await this.readState(id);
    await this.saveState(
      id,
      facts.filter((fact) => fact.id !== factId),
    );
  }

  // 读取全部场景的检查结果
  async readChecks(id: string): Promise<Record<string, WritingCheckResult>> {
    const raw = await readJson<unknown>(path.join(this.projectDir(id), 'checks.json'), null);
    if (typeof raw !== 'object' || raw === null) return {};
    const byScene = (raw as { byScene?: unknown }).byScene;
    if (typeof byScene !== 'object' || byScene === null) return {};
    const out: Record<string, WritingCheckResult> = {};
    for (const [sceneId, value] of Object.entries(byScene as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) continue;
      const v = value as { findings?: unknown; checkedAt?: unknown; textHash?: unknown };
      if (!Array.isArray(v.findings)) continue;
      const findings: WritingCheckFinding[] = [];
      for (const item of v.findings) {
        if (typeof item !== 'object' || item === null) continue;
        const f = item as Record<string, unknown>;
        if (typeof f.quote !== 'string' || typeof f.problem !== 'string') continue;
        findings.push({
          type: typeof f.type === 'string' ? (f.type as WritingCheckFinding['type']) : 'other',
          quote: f.quote,
          problem: f.problem,
          conflictsWith: typeof f.conflictsWith === 'string' ? f.conflictsWith : '',
          suggestion: typeof f.suggestion === 'string' ? f.suggestion : '',
          ...(f.dismissed === true ? { dismissed: true } : {}),
        });
      }
      out[sceneId] = {
        sceneId,
        findings,
        checkedAt: typeof v.checkedAt === 'number' ? v.checkedAt : 0,
        ...(typeof v.textHash === 'string' ? { textHash: v.textHash } : {}),
      };
    }
    return out;
  }

  // 保存某场景的检查结果
  async saveCheckResult(id: string, result: WritingCheckResult): Promise<void> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    const existing = await this.readChecks(id);
    existing[result.sceneId] = result;
    await writeJsonAtomic(path.join(this.projectDir(id), 'checks.json'), {
      format: 1,
      byScene: existing,
    });
  }

  // 忽略某场景检查结果里的一条发现
  async dismissCheckFinding(
    id: string,
    sceneId: string,
    index: number,
  ): Promise<WritingCheckResult | null> {
    const existing = await this.readChecks(id);
    const result = existing[sceneId];
    if (!result || index < 0 || index >= result.findings.length) return null;
    const next: WritingCheckResult = {
      ...result,
      findings: result.findings.map((finding, i) =>
        i === index ? { ...finding, dismissed: true } : finding,
      ),
    };
    await this.saveCheckResult(id, next);
    return next;
  }

  // 读取全部设定条目
  async listBible(id: string): Promise<WritingBibleEntry[]> {
    const dir = path.join(this.projectDir(id), 'bible');
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    const out: WritingBibleEntry[] = [];
    for (const name of names) {
      if (!/\.md$/i.test(name)) continue;
      const text = await fs.readFile(path.join(dir, name), 'utf8').catch(() => null);
      if (text === null) continue;
      out.push(parseBibleEntry(name.replace(/\.md$/i, ''), text));
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  // 新建设定条目
  async createBibleEntry(
    id: string,
    name: string,
    kind: WritingBibleKind,
  ): Promise<WritingBibleEntry> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    const dir = path.join(this.projectDir(id), 'bible');
    await fs.mkdir(dir, { recursive: true });
    const entryId = `bible-${randomUUID().slice(0, 8)}`;
    const entry: Omit<WritingBibleEntry, 'id' | 'problems'> = {
      name: name.trim() || '未命名条目',
      kind,
      aliases: [],
      triggers: [],
      priority: 50,
      always: false,
      body: '',
    };
    await fs.writeFile(path.join(dir, `${entryId}.md`), formatBibleEntry(entry), 'utf8');
    return parseBibleEntry(entryId, formatBibleEntry(entry));
  }

  // 保存设定条目
  async saveBibleEntry(
    id: string,
    entry: Omit<WritingBibleEntry, 'problems'>,
  ): Promise<WritingBibleEntry> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    if (!WRITING_ID.test(entry.id)) throw new Error('无效的设定条目 ID。');
    const dir = path.join(this.projectDir(id), 'bible');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${entry.id}.md`);
    const original = await fs.readFile(file, 'utf8').catch(() => undefined);
    const text = formatBibleEntry(entry, original);
    await fs.writeFile(file, text, 'utf8');
    return parseBibleEntry(entry.id, text);
  }

  // 删除设定条目
  async deleteBibleEntry(id: string, entryId: string): Promise<void> {
    if (!WRITING_ID.test(entryId)) throw new Error('无效的设定条目 ID。');
    await fs.rm(path.join(this.projectDir(id), 'bible', `${entryId}.md`), { force: true });
  }

  // 创建项目
  async create(title: string): Promise<WritingProject> {
    const id = newId();
    const now = Date.now();
    const project: WritingProject = {
      format: WRITING_FORMAT,
      id,
      title: title.trim() || '未命名小说',
      createdAt: now,
      updatedAt: now,
      modelId: null,
    };
    const chapterId = newId();
    const sceneId = newId();
    const outline: WritingOutline = {
      format: WRITING_FORMAT,
      chapters: [
        {
          id: chapterId,
          title: '第一章',
          act: '',
          summary: '',
          scenes: [
            {
              id: sceneId,
              title: '场景 1',
              beats: '',
              summary: '',
              status: 'idea',
              targetWords: null,
            },
          ],
        },
      ],
    };
    const dir = this.projectDir(id);
    await fs.mkdir(path.join(dir, 'manuscript'), { recursive: true });
    await fs.mkdir(path.join(dir, 'bible'), { recursive: true });
    await writeJsonAtomic(path.join(dir, 'project.json'), project);
    await writeJsonAtomic(path.join(dir, 'outline.json'), outline);
    await fs.writeFile(path.join(dir, 'manuscript', sceneFile(sceneId)), '', 'utf8');
    return project;
  }

  // 更新项目标题或模型
  async updateProject(
    id: string,
    patch: { title?: string; modelId?: string | null },
  ): Promise<WritingProject> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    const next: WritingProject = {
      ...project,
      title: patch.title !== undefined ? patch.title.trim() || project.title : project.title,
      modelId: patch.modelId !== undefined ? patch.modelId : project.modelId,
      updatedAt: Date.now(),
    };
    await writeJsonAtomic(path.join(this.projectDir(id), 'project.json'), next);
    this.forgetBaseline(id);
    return next;
  }

  // 保存大纲
  async saveOutline(id: string, outline: WritingOutline): Promise<WritingOutline> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    const next = normalizeOutline(outline);
    await writeJsonAtomic(path.join(this.projectDir(id), 'outline.json'), next);
    await writeJsonAtomic(path.join(this.projectDir(id), 'project.json'), {
      ...project,
      updatedAt: Date.now(),
    });
    this.forgetBaseline(id);
    return next;
  }

  // 保存场景正文
  async saveSceneText(id: string, sceneId: string, text: string): Promise<void> {
    await this.saveSceneTextChecked(id, sceneId, text);
  }

  // 带基准哈希的保存：磁盘文本已变则返回冲突且不写
  async saveSceneTextChecked(
    id: string,
    sceneId: string,
    text: string,
    baseHash?: string,
  ): Promise<'saved' | 'conflict'> {
    if (baseHash) {
      const current = await this.readSceneText(id, sceneId);
      if (checkTextHash(current ?? '') !== baseHash) return 'conflict';
    }
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    if (!WRITING_ID.test(sceneId)) throw new Error('无效的场景 ID。');
    const previous = await this.readSceneText(id, sceneId);
    if (previous && previous !== text) {
      await takeSnapshot(this.projectDir(id), sceneId, previous).catch(() => undefined);
    }
    const manuscriptDir = path.join(this.projectDir(id), 'manuscript');
    await fs.mkdir(manuscriptDir, { recursive: true });
    await fs.writeFile(path.join(manuscriptDir, sceneFile(sceneId)), text, 'utf8');
    await writeJsonAtomic(path.join(this.projectDir(id), 'project.json'), {
      ...project,
      updatedAt: Date.now(),
    });
    this.forgetBaseline(id);
    return 'saved';
  }

  // 列出某场景的历史快照
  async listSceneHistory(id: string, sceneId: string): Promise<WritingHistoryItem[]> {
    return listSnapshots(this.projectDir(id), sceneId);
  }

  // 读取某场景的历史快照文本
  async readSceneHistory(id: string, snapshotRel: string): Promise<string> {
    return readSnapshot(this.projectDir(id), snapshotRel);
  }

  // 把某场景恢复到历史快照（当前文本会先存为快照）
  async restoreSceneHistory(id: string, sceneId: string, snapshotRel: string): Promise<string> {
    const text = await readSnapshot(this.projectDir(id), snapshotRel);
    await this.saveSceneText(id, sceneId, text);
    return text;
  }

  // 回收站根目录
  private trashRoot(): string {
    return path.join(this.dir, '.trash');
  }

  // 删除项目（移入回收站）
  async delete(id: string): Promise<void> {
    const project = await this.readProject(id);
    if (!project) throw new Error('没有找到这个写作项目。');
    this.forgetBaseline(id);
    const trashId = `${id}-${Date.now()}`;
    const trashDir = path.join(this.trashRoot(), trashId);
    await fs.mkdir(this.trashRoot(), { recursive: true });
    await fs.rename(this.projectDir(id), trashDir);
    const manifest: WritingTrashItem = {
      id: trashId,
      projectId: id,
      title: project.title,
      deletedAt: Date.now(),
      label: `写作项目「${project.title}」`,
    };
    await writeJsonAtomic(path.join(trashDir, 'trash.json'), manifest);
  }

  // 列出回收站项目
  async listTrash(): Promise<WritingTrashItem[]> {
    const names = await fs.readdir(this.trashRoot()).catch(() => [] as string[]);
    const out: WritingTrashItem[] = [];
    for (const name of names) {
      const manifest = await readJson<WritingTrashItem | null>(
        path.join(this.trashRoot(), name, 'trash.json'),
        null,
      ).catch(() => null);
      if (!manifest || typeof manifest.id !== 'string') continue;
      out.push(manifest);
    }
    return out.sort((a, b) => b.deletedAt - a.deletedAt);
  }

  // 从回收站恢复项目
  async restoreTrash(trashId: string): Promise<WritingProject> {
    const trashDir = path.join(this.trashRoot(), trashId);
    const manifest = await readJson<WritingTrashItem | null>(
      path.join(trashDir, 'trash.json'),
      null,
    );
    if (!manifest) throw new Error('没有找到这个回收站项目。');
    if (await this.readProject(manifest.projectId)) {
      throw new Error('同名项目已经存在，无法恢复。');
    }
    await fs.rename(trashDir, this.projectDir(manifest.projectId));
    const project = await this.readProject(manifest.projectId);
    if (!project) throw new Error('恢复项目失败。');
    return project;
  }

  // 彻底删除回收站项目
  async purgeTrash(trashId: string): Promise<void> {
    if (!/^[\w-]+$/.test(trashId)) throw new Error('无效的回收站条目。');
    await fs.rm(path.join(this.trashRoot(), trashId), { recursive: true, force: true });
  }

  // 导出全书到项目 exports 目录
  async exportBook(
    id: string,
    format: WritingExportFormat,
  ): Promise<{ path: string; words: number }> {
    const state = await this.get(id);
    const content = exportWritingBook(state, format);
    const dir = path.join(this.projectDir(id), 'exports');
    await fs.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
    const safeTitle = state.project.title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'book';
    const file = path.join(dir, `${safeTitle}-${stamp}.${format === 'markdown' ? 'md' : 'txt'}`);
    await fs.writeFile(file, content, 'utf8');
    return { path: file, words: content.replace(/\s+/g, '').length };
  }
}
