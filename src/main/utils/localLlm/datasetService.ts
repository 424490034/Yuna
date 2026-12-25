/**
 * 数据集运行服务：持久化运行、后台逐条生成、停止 / 重试 / 评审与导出。
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  DatasetCreate,
  DatasetItem,
  DatasetRun,
  DatasetSummary,
  DatasetVerdict,
} from '../../../shared/localLlm/dataset';
import {
  cleanRun,
  DATASET_ID_RE,
  datasetProblems,
  datasetRows,
  fillTemplate,
  planItems,
  summarize,
} from '../../../shared/localLlm/dataset';
import { readJson, writeJsonAtomic } from './adventureJsonFile';
import type { CodingChatService } from './codingChat';
import { resolveModeLoad } from '../../../shared/localLlm/modes';
import type { LocalLlmAppMode, LocalLlmModeDefaults } from '../../../shared/localLlm/contracts';
import { isCloudModelId } from '../../../shared/localLlm/cloud';
import { getIdeCloudRuntime } from './ideCloudRuntime';

// 数据集服务依赖
export interface DatasetServiceDeps {
  // 运行文件目录
  dir: string;
  // 本地模型服务
  service: CodingChatService;
  // 按模式设置（加载预设）
  modeDefaults?: (
    modelId: string,
  ) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined;
  // 事件推送（手机等订阅方）
  emit?: (event: DatasetRunEvent) => void;
}

// 运行事件
export interface DatasetRunEvent {
  type: 'item' | 'run';
  runId: string;
  itemId?: string;
  state?: string;
  status?: string;
}

// 运行中的任务
interface ActiveRun {
  stop: 'after' | 'now' | null;
  controller: AbortController | null;
  done: Promise<void>;
}

// 数据集服务
export class DatasetService {
  private runs = new Map<string, DatasetRun>();
  private loaded: Promise<void> | null = null;
  private active = new Map<string, ActiveRun>();
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly deps: DatasetServiceDeps) {
    this.now = () => Date.now();
    this.newId = () => randomUUID();
  }

  // 运行文件路径
  private file(id: string): string {
    if (!DATASET_ID_RE.test(id)) throw new Error('无效的运行 ID。');
    return path.join(this.deps.dir, `${id}.json`);
  }

  // 读取全部运行文件
  private load(): Promise<void> {
    this.loaded ??= (async () => {
      const names = await fs.readdir(this.deps.dir).catch(() => [] as string[]);
      for (const name of names.filter((x) => x.endsWith('.json'))) {
        const raw = await readJson<unknown>(path.join(this.deps.dir, name), null).catch(() => null);
        const run = cleanRun(raw);
        if (run && `${run.id}.json` === name) this.runs.set(run.id, run);
      }
    })();
    return this.loaded;
  }

  // 保存一次运行
  private async save(run: DatasetRun): Promise<void> {
    run.updatedAt = this.now();
    await writeJsonAtomic(this.file(run.id), run);
  }

  // 列出运行摘要
  async list(): Promise<DatasetSummary[]> {
    await this.load();
    return [...this.runs.values()]
      .map(summarize)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  // 读取一次运行
  async get(id: string): Promise<DatasetRun> {
    await this.load();
    const run = this.runs.get(id);
    if (!run) throw new Error('这个运行已被删除。');
    return structuredClone(run);
  }

  // 新建运行
  async create(req: DatasetCreate): Promise<DatasetRun> {
    await this.load();
    const problems = datasetProblems(req);
    if (problems.length > 0) throw new Error(problems.join(' '));
    const snapshot = this.deps.service.getSnapshot();
    const known = new Set(snapshot.models.map((m) => m.id));
      const unknown = req.config.models.find(
        (m) => !known.has(m.modelId) && !isCloudModelId(m.modelId),
      );
    if (unknown) throw new Error(`模型 ${unknown.modelId} 不在模型库中。`);
    const t = this.now();
    const id = this.newId().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
    const run: DatasetRun = {
      id,
      title: req.title.trim().slice(0, 120),
      createdAt: t,
      updatedAt: t,
      config: req.config,
      inputs: req.inputs,
      items: planItems(req.inputs, req.config, this.newId),
      status: 'idle',
      note: null,
    };
    this.runs.set(id, run);
    await this.save(run);
    return structuredClone(run);
  }

  // 删除运行
  async remove(id: string): Promise<void> {
    const run = await this.get(id);
    const active = this.active.get(id);
    if (active) {
      active.stop = 'now';
      active.controller?.abort();
      await active.done;
    }
    this.runs.delete(run.id);
    await fs.rm(this.file(id), { force: true });
  }

  // 评审 / 编辑一条输出
  async mark(
    id: string,
    itemId: string,
    patch: { verdict?: DatasetVerdict; edited?: string | null },
  ): Promise<DatasetItem> {
    const run = this.runs.get(id);
    if (!run) throw new Error('这个运行已被删除。');
    const item = run.items.find((i) => i.id === itemId);
    if (!item) throw new Error('这条输出不在运行里。');
    if (patch.verdict !== undefined) {
      if (patch.verdict !== null && patch.verdict !== 'keep' && patch.verdict !== 'reject') {
        throw new Error('无效的判定。');
      }
      item.verdict = patch.verdict;
    }
    if (patch.edited !== undefined) {
      if (patch.edited !== null && (typeof patch.edited !== 'string' || patch.edited.length > 200000)) {
        throw new Error('无效的文本。');
      }
      if (item.state === 'running') throw new Error('等这条输出写完再编辑。');
      item.edited =
        patch.edited === null || patch.edited.trim() === item.output.trim() ? null : patch.edited;
    }
    await this.save(run);
    return structuredClone(item);
  }

  // 重新生成指定条目
  async retry(id: string, itemIds: string[]): Promise<DatasetRun> {
    const run = await this.get(id);
    for (const item of run.items.filter((i) => itemIds.includes(i.id) && i.state !== 'running')) {
      Object.assign(item, {
        state: 'pending',
        output: '',
        edited: null,
        verdict: null,
        error: null,
        stopReason: null,
        tokens: null,
        tokensPerSecond: null,
        seed: Math.floor(Math.random() * 2_000_000_000),
      });
    }
    if (run.status === 'done') run.status = 'idle';
    await this.save(run);
    return this.active.has(id) ? structuredClone(run) : this.start(id);
  }

  // 停止（now = 立即中止当前条目）
  stop(id: string, now: boolean): void {
    const active = this.active.get(id);
    if (!active) return;
    active.stop = now ? 'now' : 'after';
    if (now) active.controller?.abort();
  }

  // 开始 / 继续未完成的条目
  async start(id: string): Promise<DatasetRun> {
    const run = this.runs.get(id);
    if (!run) throw new Error('这个运行已被删除。');
    if (this.active.has(id)) return structuredClone(run);
    if (!run.items.some((i) => i.state === 'pending' || i.state === 'stopped')) {
      run.status = 'done';
      await this.save(run);
      return structuredClone(run);
    }
    for (const i of run.items) if (i.state === 'stopped') i.state = 'pending';
    const active: ActiveRun = { stop: null, controller: null, done: Promise.resolve() };
    this.active.set(id, active);
    run.status = 'running';
    run.note = null;
    await this.save(run);
    active.done = this.loop(run, active).finally(() => this.active.delete(id));
    return structuredClone(run);
  }

  // 停止全部运行
  async stopAll(): Promise<void> {
    for (const id of this.active.keys()) this.stop(id, true);
    await Promise.all([...this.active.values()].map((a) => a.done));
  }

  // 生成循环
  private async loop(run: DatasetRun, active: ActiveRun): Promise<void> {
    try {
      for (;;) {
        if (active.stop || !this.runs.has(run.id)) break;
        const item = run.items.find((i) => i.state === 'pending');
        if (!item) break;
        await this.write(run, item, active);
        await this.save(run);
        // 条目结束就推送一次
        if (item.state === 'done' || item.state === 'error' || item.state === 'stopped') {
          this.deps.emit?.({ type: 'item', runId: run.id, itemId: item.id, state: item.state });
        }
        if (item.state === 'error' && item.error?.startsWith('无法加载模型')) {
          for (const x of run.items) {
            if (x.state === 'pending' && x.modelId === item.modelId) {
              Object.assign(x, { state: 'error', error: item.error });
            }
          }
        }
      }
    } finally {
      for (const i of run.items) if (i.state === 'running') i.state = 'stopped';
      const left = run.items.some((i) => i.state === 'pending' || i.state === 'stopped');
      run.status = left ? 'idle' : 'done';
      run.note = left && active.stop ? '已停止。再次开始会接着未完成的条目。' : null;
      if (this.runs.has(run.id)) await this.save(run);
      this.deps.emit?.({ type: 'run', runId: run.id, status: run.status });
    }
  }

  // 生成一个条目
  private async write(run: DatasetRun, item: DatasetItem, active: ActiveRun): Promise<void> {
    const config = run.config.models.find((x) => x.modelId === item.modelId);
    // 是否被要求立即停止（读取可变状态，避免类型收窄）
    const stoppedNow = (): boolean => active.stop === 'now';
    item.state = 'running';
    item.error = null;
    await this.save(run);
    try {
      const cloudModel = isCloudModelId(item.modelId);
      const modelId = cloudModel ? item.modelId : await this.ensureModel(item.modelId);
      if (stoppedNow()) {
        item.state = 'stopped';
        return;
      }
      const messages: { role: 'system' | 'user'; content: string }[] = [
        ...(run.config.systemPrompt.trim()
          ? [{ role: 'system' as const, content: run.config.systemPrompt }]
          : []),
        { role: 'user' as const, content: fillTemplate(run.config.template, run.inputs[item.input] ?? {}) },
      ];
      const controller = new AbortController();
      active.controller = controller;
      const request: Record<string, unknown> = {
        model: modelId,
        messages,
        max_tokens: config?.maxTokens ?? 1024,
        temperature: config?.temperature ?? 0.8,
        seed: item.seed,
      };
      if (config?.topP !== null && config?.topP !== undefined) request.top_p = config.topP;
      if (run.config.thinkingOff) request.chat_template_kwargs = { enable_thinking: false };
      let text = '';
      let finishReason: string | null = null;
      if (cloudModel) {
        const result = await getIdeCloudRuntime(this.deps.service).chat(request);
        if (!result.ok) throw new Error(result.error || '模型调用失败。');
        const choice = result.value.choices[0];
        text = choice?.message.content ?? '';
        finishReason = choice?.finish_reason ?? null;
      } else {
        const client = this.deps.service.getSupervisor().getHttpClient();
        if (!client) throw new Error('本地模型引擎尚未就绪。');
        const result = await client.chatCompletions(request as never, { signal: controller.signal });
        active.controller = null;
        if (!result.ok) throw new Error('模型调用失败。');
        const choice = result.value.choices[0];
        text = choice?.message.content ?? '';
        finishReason = choice?.finish_reason ?? null;
      }
      if (stoppedNow()) {
        item.state = 'stopped';
        return;
      }
      item.output = text.trim();
      item.stopReason = finishReason;
      item.state = 'done';
    } catch (error) {
      active.controller = null;
      if (stoppedNow()) {
        item.state = 'stopped';
      } else {
        item.state = 'error';
        item.error = error instanceof Error ? error.message : String(error);
      }
    }
  }

  // 确保模型已就绪
  private async ensureModel(modelId: string): Promise<string> {
    const snapshot = this.deps.service.getSnapshot();
    const ready = snapshot.instances.find(
      (item) =>
        item.modelId === modelId &&
        (item.state === 'ready' || item.state === 'busy' || item.state === 'idle'),
    );
    if (ready) return ready.modelId;
    try {
      const preset = resolveModeLoad({}, this.deps.modeDefaults?.(modelId), 'writing');
      await this.deps.service.loadInstance({ modelId, preset });
    } catch (error) {
      throw new Error(
        `无法加载模型：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      await this.deps.service.refreshInstances().catch(() => undefined);
      const next = this.deps.service.getSnapshot();
      const found = next.instances.find(
        (item) =>
          item.modelId === modelId &&
          (item.state === 'ready' || item.state === 'busy' || item.state === 'idle'),
      );
      if (found) return found.modelId;
    }
    throw new Error('无法加载模型：等待超时。');
  }

  // 导出训练数据（train.jsonl / pairs.jsonl / manifest.json）
  async exportRun(
    id: string,
    opts: { undecided: boolean },
  ): Promise<{ outDir: string; train: number; pairs: number; dropped: Record<string, number> }> {
    const run = await this.get(id);
    const rows = datasetRows(run, opts);
    const outDir = path.join(this.deps.dir, `${id}-export`);
    await fs.mkdir(outDir, { recursive: true });
    await fs.writeFile(
      path.join(outDir, 'train.jsonl'),
      rows.train.map((row) => JSON.stringify(row)).join('\n') + (rows.train.length ? '\n' : ''),
      'utf8',
    );
    await fs.writeFile(
      path.join(outDir, 'pairs.jsonl'),
      rows.pairs.map((row) => JSON.stringify(row)).join('\n') + (rows.pairs.length ? '\n' : ''),
      'utf8',
    );
    await fs.writeFile(
      path.join(outDir, 'manifest.json'),
      JSON.stringify(
        {
          run: run.id,
          title: run.title,
          train: rows.train.length,
          pairs: rows.pairs.length,
          dropped: rows.dropped,
          exportedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      'utf8',
    );
    return { outDir, train: rows.train.length, pairs: rows.pairs.length, dropped: rows.dropped };
  }
}
