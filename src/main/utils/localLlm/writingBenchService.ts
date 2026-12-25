/**
 * 写作基准服务：运行文件与提示词的存储、后台逐条生成候选输出并配对。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BenchOutput,
  BenchPrompt,
  BenchRunEntry,
  WritingBenchRun,
} from '../../../shared/localLlm/writingBench';
import {
  addPairs,
  benchMessages,
  cleanPrompts,
  cleanRun,
  nextOutput,
} from '../../../shared/localLlm/writingBench';
import { resolveModeLoad, modeSamplingRequestFields } from '../../../shared/localLlm/modes';
import type { LocalLlmAppMode, LocalLlmModeDefaults } from '../../../shared/localLlm/contracts';
import { readJson, writeJsonAtomic } from './adventureJsonFile';
import type { CodingChatService } from './codingChat';
import { isCloudModelId } from '../../../shared/localLlm/cloud';
import { getIdeCloudRuntime } from './ideCloudRuntime';

// 服务依赖
export interface WritingBenchServiceDeps {
  // 运行与提示词目录
  dir: string;
  service: CodingChatService;
  modeDefaults?: (
    modelId: string,
  ) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined;
}

// 运行中的任务
interface ActiveBench {
  stop: boolean;
  controller: AbortController | null;
  done: Promise<void>;
}

// 写作基准服务
export class WritingBenchService {
  private active = new Map<string, ActiveBench>();
  private runs = new Map<string, WritingBenchRun>();
  private loaded: Promise<void> | null = null;

  constructor(private readonly deps: WritingBenchServiceDeps) {}

  // 运行文件路径
  private file(id: string): string {
    return path.join(this.deps.dir, 'runs', `${id}.json`);
  }

  // 读取全部运行
  private load(): Promise<void> {
    this.loaded ??= (async () => {
      const dir = path.join(this.deps.dir, 'runs');
      const names = await fs.readdir(dir).catch(() => [] as string[]);
      for (const name of names.filter((x) => x.endsWith('.json'))) {
        const raw = await readJson<unknown>(path.join(dir, name), null).catch(() => null);
        const result = cleanRun(raw);
        if (result.ok && `${result.run.id}.json` === name) this.runs.set(result.run.id, result.run);
      }
    })();
    return this.loaded;
  }

  // 列出运行（损坏的文件也列出）
  async list(): Promise<BenchRunEntry[]> {
    await this.load();
    const dir = path.join(this.deps.dir, 'runs');
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    const out: BenchRunEntry[] = [];
    for (const name of names.filter((x) => x.endsWith('.json'))) {
      const raw = await readJson<unknown>(path.join(dir, name), null).catch(() => null);
      const result = cleanRun(raw);
      if (result.ok) out.push({ ok: true, run: result.run });
      else out.push({ ok: false, id: name.replace(/\.json$/, ''), file: name, problem: result.problem });
    }
    return out;
  }

  // 读取一个运行
  async get(id: string): Promise<WritingBenchRun> {
    await this.load();
    const run = this.runs.get(id);
    if (!run) throw new Error('这个写作基准运行不存在。');
    return structuredClone(run);
  }

  // 保存运行
  async save(raw: WritingBenchRun): Promise<WritingBenchRun> {
    const result = cleanRun(raw);
    if (!result.ok) throw new Error('无效的写作基准运行。');
    await fs.mkdir(path.join(this.deps.dir, 'runs'), { recursive: true });
    await this.load();
    const run = { ...result.run, updatedAt: new Date().toISOString() };
    this.runs.set(run.id, run);
    await writeJsonAtomic(this.file(run.id), run);
    return structuredClone(run);
  }

  // 删除运行
  async remove(id: string): Promise<void> {
    const active = this.active.get(id);
    if (active) {
      active.stop = true;
      active.controller?.abort();
      await active.done;
    }
    this.runs.delete(id);
    await fs.rm(this.file(id), { force: true });
  }

  // 用户自定义提示词
  async prompts(): Promise<BenchPrompt[]> {
    const raw = await readJson<unknown>(path.join(this.deps.dir, 'prompts.json'), null);
    return cleanPrompts(raw);
  }

  // 保存用户提示词
  async savePrompts(prompts: BenchPrompt[]): Promise<BenchPrompt[]> {
    const clean = cleanPrompts(prompts);
    await writeJsonAtomic(path.join(this.deps.dir, 'prompts.json'), clean);
    return clean;
  }

  // 开始 / 继续生成
  async start(id: string): Promise<WritingBenchRun> {
    const run = await this.get(id);
    if (this.active.has(id)) return run;
    if (!run.outputs.some((o) => o.status === 'pending')) {
      run.status = 'done';
      return this.save(run);
    }
    const active: ActiveBench = { stop: false, controller: null, done: Promise.resolve() };
    this.active.set(id, active);
    run.status = 'running';
    await this.save(run);
    active.done = this.loop(run, active).finally(() => this.active.delete(id));
    return structuredClone(run);
  }

  // 停止
  stop(id: string): void {
    const active = this.active.get(id);
    if (!active) return;
    active.stop = true;
    active.controller?.abort();
  }

  // 生成循环
  private async loop(run: WritingBenchRun, active: ActiveBench): Promise<void> {
    try {
      await this.ensureModels(run);
      for (;;) {
        if (active.stop) break;
        const output = nextOutput(run);
        if (!output) break;
        await this.generate(run, output, active);
        run.updatedAt = new Date().toISOString();
        await writeJsonAtomic(this.file(run.id), run);
      }
    } finally {
      const left = run.outputs.some((o) => o.status === 'pending' || o.status === 'running');
      run.status = left ? 'stopped' : 'done';
      if (!left) run.pairs = addPairs(run, Math.random).pairs;
      await writeJsonAtomic(this.file(run.id), run).catch(() => undefined);
      this.runs.set(run.id, run);
    }
  }

  // 生成一条输出
  private async generate(
    run: WritingBenchRun,
    output: BenchOutput,
    active: ActiveBench,
  ): Promise<void> {
    const prompt = run.prompts.find((p) => p.id === output.promptId);
    const candidate = run.candidates.find((c) => c.id === output.candidateId);
    if (!prompt || !candidate) {
      output.status = 'failed';
      output.error = '找不到对应的提示词或候选。';
      return;
    }
    output.status = 'running';
    const started = Date.now();
    try {
      const controller = new AbortController();
      active.controller = controller;
      const body = {
          model: candidate.modelId,
          messages: benchMessages(prompt),
          ...modeSamplingRequestFields(candidate.sampling, {
            maxTokens: run.maxTokens,
            seed: output.seed,
          }),
      };
      let choice: { message?: { content?: string | null }; finish_reason?: string | null } | undefined;
      if (isCloudModelId(candidate.modelId)) {
        const result = await getIdeCloudRuntime(this.deps.service).chat(body);
        if (!result.ok) throw new Error(result.error || '模型调用失败。');
        choice = result.value.choices[0];
      } else {
        const client = this.deps.service.getSupervisor().getHttpClient();
        if (!client) throw new Error('本地模型引擎尚未就绪。');
        const result = await client.chatCompletions(body, { signal: controller.signal });
        if (!result.ok) throw new Error('模型调用失败。');
        choice = result.value.choices[0];
      }
      active.controller = null;
      output.text = (choice?.message?.content ?? '').trim();
      output.finish = choice?.finish_reason === 'length' ? 'length' : 'stop';
      output.ms = Date.now() - started;
      output.status = 'done';
    } catch (error) {
      active.controller = null;
      output.status = 'failed';
      output.finish = 'error';
      output.error = error instanceof Error ? error.message : String(error);
      output.ms = Date.now() - started;
    }
  }

  // 确保候选模型已就绪
  private async ensureModels(run: WritingBenchRun): Promise<void> {
    const snapshot = this.deps.service.getSnapshot();
    for (const candidate of run.candidates) {
      if (isCloudModelId(candidate.modelId)) continue;
      const ready = snapshot.instances.find(
        (item) =>
          item.modelId === candidate.modelId &&
          (item.state === 'ready' || item.state === 'busy' || item.state === 'idle'),
      );
      if (ready) continue;
      const preset = candidate.load ?? resolveModeLoad(
        {},
        this.deps.modeDefaults?.(candidate.modelId),
        'writing',
      );
      await this.deps.service.loadInstance({ modelId: candidate.modelId, preset }).catch(() => undefined);
      const deadline = Date.now() + 120000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        await this.deps.service.refreshInstances().catch(() => undefined);
        const next = this.deps.service.getSnapshot();
        if (
          next.instances.some(
            (item) =>
              item.modelId === candidate.modelId &&
              (item.state === 'ready' || item.state === 'busy' || item.state === 'idle'),
          )
        ) {
          break;
        }
      }
    }
  }
}
