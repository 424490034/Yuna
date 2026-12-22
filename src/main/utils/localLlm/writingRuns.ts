/**
 * Writing 模式的生成任务：调用本地模型续写或起草场景，管理任务状态与中止。
 */
import { resolveModeLoad, resolveModeSampling, modePromptExtra, withPromptExtra } from '../../../shared/localLlm/modes';
import type { LocalLlmAppMode, LocalLlmModeDefaults, LocalLlmChatRequest } from '../../../shared/localLlm/contracts';
import {
  findWritingScene,
  writingSystemMessage,
  writingUserMessage,
} from '../../../shared/localLlm/writingPrompts';
import type {
  WritingJob,
  WritingJobKind,
  WritingJobStatus,
} from '../../../shared/localLlm/writing';
import { WRITING_JOB_KINDS } from '../../../shared/localLlm/writing';
import type { AdventureRunsService } from './adventureRuns';
import { checkWritingId, type WritingStore } from './writingStore';
import type { LocalLlmModeSampling } from '../../../shared/localLlm/contracts';
import { CLOUD_ID_PREFIX, isCloudModelId } from '../../../shared/localLlm/cloud';
import { getOpenRouterRuntime } from './openRouterRuntime';
import { REMOTE_MODEL_PREFIX, isRemoteModelId } from '../../../shared/localLlm/remote';
import { getRemoteRuntime } from './remoteRuntime';

// 写作任务依赖
export interface WritingRunsDeps {
  store: WritingStore;
  service: AdventureRunsService;
  emit?: (job: WritingJob) => void;
  // 任务成功结束回调（带本次请求的提示词，用于训练记录）
  onFinished?: (
    job: WritingJob,
    prompt: { system: string; user: string; modelId: string },
  ) => void;
  modeDefaults?: (
    modelId: string,
  ) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined;
  now?: () => number;
  newId?: () => string;
  seed?: () => number;
  waitReadyMs?: number;
  maxFinishedPerProject?: number;
}

// 运行中的任务状态
const RUNNING: WritingJobStatus[] = ['queued', 'preparing', 'writing'];

// 任务内部记录
interface JobRec {
  job: WritingJob;
  stopRequested: boolean;
  controller: AbortController | null;
}

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 解析模型实例是否已就绪
function isReady(state: string): boolean {
  return state === 'ready' || state === 'busy' || state === 'idle';
}

// 把模式采样转为对话请求字段
function samplingRequest(
  sampling: LocalLlmModeSampling,
  maxTokens: number,
  seed: number,
): Partial<LocalLlmChatRequest> {
  const request: Partial<LocalLlmChatRequest> = { max_tokens: maxTokens, seed };
  if (sampling.temperature !== undefined) request.temperature = sampling.temperature;
  if (sampling.top_p !== undefined) request.top_p = sampling.top_p;
  if (sampling.top_k !== undefined) request.top_k = sampling.top_k;
  if (sampling.min_p !== undefined) request.min_p = sampling.min_p;
  if (sampling.repeat_penalty !== undefined) request.repeat_penalty = sampling.repeat_penalty;
  if (sampling.presence_penalty !== undefined) request.presence_penalty = sampling.presence_penalty;
  if (sampling.frequency_penalty !== undefined) request.frequency_penalty = sampling.frequency_penalty;
  return request;
}

// Writing 生成任务管理
export class WritingRuns {
  // 全部任务
  private jobs = new Map<string, JobRec>();
  // 仍在执行的任务
  private running = new Set<JobRec>();
  // 当前时间
  private readonly now: () => number;
  // 生成 ID
  private readonly newId: () => string;
  // 随机种子
  private readonly seed: () => number;
  // 等待模型就绪的超时
  private readonly waitReadyMs: number;
  // 每个项目保留的已结束任务
  private readonly maxFinished: number;

  constructor(private readonly deps: WritingRunsDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? (() => globalThis.crypto.randomUUID());
    this.seed = deps.seed ?? (() => Math.floor(Math.random() * 2_000_000_000));
    this.waitReadyMs = deps.waitReadyMs ?? 120000;
    this.maxFinished = deps.maxFinishedPerProject ?? 10;
  }

  // 开始写作任务
  async start(input: {
    projectId: string;
    sceneId: string;
    kind: WritingJobKind;
  }): Promise<WritingJob> {
    const projectId = checkWritingId(input.projectId);
    if (!WRITING_JOB_KINDS.includes(input.kind)) {
      throw new Error('未知的写作任务类型。');
    }
    const state = await this.deps.store.get(projectId);
    if (!findWritingScene(state, input.sceneId)) {
      throw new Error('没有找到这个场景。');
    }
    const jobId = this.newId();
    const rec: JobRec = {
      job: {
        id: jobId,
        projectId,
        sceneId: input.sceneId,
        kind: input.kind,
        status: 'preparing',
        text: '',
        error: null,
        warnings: [],
        startedAt: this.now(),
        endedAt: null,
      },
      stopRequested: false,
      controller: null,
    };
    this.trim(projectId);
    this.jobs.set(jobId, rec);
    this.running.add(rec);
    this.send(rec);
    void this.execute(rec).catch((error) => this.fail(rec, error));
    return this.snapshot(rec);
  }

  // 列出项目的任务
  list(projectId: string): WritingJob[] {
    return [...this.jobs.values()]
      .filter((rec) => rec.job.projectId === projectId)
      .map((rec) => this.snapshot(rec));
  }

  // 中止任务
  abort(jobId: string): void {
    const rec = this.jobs.get(jobId);
    if (!rec || !RUNNING.includes(rec.job.status)) return;
    rec.stopRequested = true;
    rec.controller?.abort();
  }

  // 忘掉任务
  dismiss(jobId: string): void {
    const rec = this.jobs.get(jobId);
    if (!rec) return;
    if (RUNNING.includes(rec.job.status)) this.abort(jobId);
    this.jobs.delete(jobId);
  }

  // 对外快照
  private snapshot(rec: JobRec): WritingJob {
    return { ...rec.job, warnings: [...rec.job.warnings] };
  }

  // 保留最多 maxFinished 个已结束任务
  private trim(projectId: string): void {
    const finished = [...this.jobs.values()].filter(
      (rec) => rec.job.projectId === projectId && !RUNNING.includes(rec.job.status),
    );
    for (let i = 0; i < finished.length - this.maxFinished + 1; i += 1) {
      this.jobs.delete(finished[i].job.id);
    }
  }

  // 发送快照
  private send(rec: JobRec): void {
    this.deps.emit?.(this.snapshot(rec));
  }

  // 设置状态
  private setStatus(rec: JobRec, status: WritingJobStatus, over: Partial<WritingJob> = {}): void {
    Object.assign(rec.job, over, { status });
    this.send(rec);
  }

  // 结束任务
  private finish(rec: JobRec, status: 'done' | 'stopped' | 'error', over: Partial<WritingJob> = {}): void {
    if (!RUNNING.includes(rec.job.status)) return;
    rec.controller = null;
    this.running.delete(rec);
    this.setStatus(rec, status, { endedAt: this.now(), ...over });
  }

  // 失败
  private fail(rec: JobRec, error: unknown): void {
    if (!RUNNING.includes(rec.job.status)) return;
    if (rec.stopRequested) return this.finish(rec, 'stopped');
    this.finish(rec, 'error', {
      error: error instanceof Error ? error.message : String(error),
    });
  }

  // 执行任务
  private async execute(rec: JobRec): Promise<void> {
    try {
      await this.run(rec);
    } catch (error) {
      if (rec.stopRequested) this.finish(rec, 'stopped');
      else this.fail(rec, error);
    } finally {
      this.running.delete(rec);
    }
  }

  // 等待模型就绪，必要时加载
  private async resolveModel(modelId: string | null): Promise<{ modelId: string; contextLength: number }> {
    const service = this.deps.service;
    const findReady = (snapshot: ReturnType<AdventureRunsService['getSnapshot']>) => {
      const candidates = modelId
        ? snapshot.instances.filter((item) => item.modelId === modelId)
        : snapshot.instances;
      return candidates.find((item) => isReady(item.state)) ?? null;
    };
    let snapshot = service.getSnapshot();
    let instance = findReady(snapshot);
    if (!instance) {
      if (modelId === null) {
        throw new Error('当前没有已加载的模型。请先加载一个模型，或在项目设置里选择模型。');
      }
      const modes = this.deps.modeDefaults?.(modelId);
      const preset = resolveModeLoad({}, modes, 'writing');
      const loaded = await service.loadInstance({ modelId, preset });
      if (loaded.fault) throw new Error('无法加载该写作项目的模型。');
      const deadline = Date.now() + this.waitReadyMs;
      while (Date.now() < deadline) {
        await sleep(200);
        await service.refreshInstances().catch(() => undefined);
        snapshot = service.getSnapshot();
        instance = findReady(snapshot);
        if (instance) break;
      }
      if (!instance) throw new Error('等待模型加载超时。');
    }
    const model = snapshot.models.find((item) => item.id === instance.modelId);
    return { modelId: instance.modelId, contextLength: model?.contextLength ?? 8192 };
  }

  // 执行一次写作
  private async run(rec: JobRec): Promise<void> {
    const state = await this.deps.store.get(rec.job.projectId);
    const cloudModel = !!state.project.modelId && isCloudModelId(state.project.modelId);
    const remoteModel = !!state.project.modelId && isRemoteModelId(state.project.modelId);
    const model = cloudModel || remoteModel
      ? { modelId: state.project.modelId ?? '', contextLength: cloudModel ? 32768 : 8192 }
      : await this.resolveModel(state.project.modelId);
    if (rec.stopRequested) return this.finish(rec, 'stopped');
    const modes = this.deps.modeDefaults?.(model.modelId);
    const sampling = resolveModeSampling(modes, 'writing');
    const system = withPromptExtra(writingSystemMessage(state.project), modePromptExtra(modes, 'writing'));
    const user = writingUserMessage(state, rec.job.sceneId, rec.job.kind);
    if (!user) throw new Error('没有找到这个场景。');
    const client = cloudModel ? null : this.deps.service.getSupervisor().getHttpClient();
    if (!cloudModel && !client) throw new Error('本地模型引擎尚未就绪。');
    this.setStatus(rec, 'writing', { text: '' });
    const controller = new AbortController();
    rec.controller = controller;
    // 单次模型调用（沿用中止信号与采样）
    const chatOnce = async (userText: string): Promise<string> => {
      // 租用实例：经隧道直连实例上的 llama-server
      if (remoteModel) {
        const runtime = getRemoteRuntime(this.deps.service);
        if (!runtime) throw new Error('租用运行时未就绪。');
        const result = await runtime.chat(model.modelId.slice(REMOTE_MODEL_PREFIX.length), {
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: userText },
          ],
          ...(sampling.temperature !== undefined ? { temperature: sampling.temperature } : {}),
          ...(sampling.top_p !== undefined ? { top_p: sampling.top_p } : {}),
          max_tokens: sampling.max_tokens !== undefined && sampling.max_tokens > 0 ? sampling.max_tokens : 1024,
        });
        if (!result.ok) throw new Error(result.error);
        const value = result.value as { choices?: { message?: { content?: string } }[] };
        return value.choices?.[0]?.message?.content ?? '';
      }
      if (cloudModel) {
        const router = getOpenRouterRuntime(this.deps.service);
        if (!router) throw new Error('OpenRouter 服务不可用。');
        const result = await router.chat({
          model: model.modelId.slice(CLOUD_ID_PREFIX.length),
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: userText },
          ],
          ...(sampling.temperature !== undefined ? { temperature: sampling.temperature } : {}),
          ...(sampling.top_p !== undefined ? { top_p: sampling.top_p } : {}),
          max_tokens: sampling.max_tokens !== undefined && sampling.max_tokens > 0 ? sampling.max_tokens : 1024,
        });
        if (!result.ok) throw new Error(result.error);
        const value = result.value as { choices?: { message?: { content?: string } }[] };
        return value.choices?.[0]?.message?.content ?? '';
      }
      if (!client) throw new Error('本地模型引擎尚未就绪。');
      const result = await client.chatCompletions(
        {
          model: model.modelId,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: userText },
          ],
          ...samplingRequest(sampling, 1024, this.seed()),
        },
        { signal: controller.signal },
      );
      if (!result.ok) throw new Error('模型调用失败。');
      return result.value.choices[0]?.message?.content ?? '';
    };
    try {
      let lastUser = user;
      let text = await chatOnce(user);
      if (rec.stopRequested) return this.finish(rec, 'stopped');
      // 场景循环：先计划后成稿，两次调用
      if (rec.job.kind === 'scene') {
        const plan = text.trim();
        this.setStatus(rec, 'writing', {
          warnings: [`已生成场景计划（${plan.split(/\r?\n/).filter(Boolean).length} 行）`],
          text: '',
        });
        lastUser = `${writingUserMessage(state, rec.job.sceneId, 'draft')}\n\n按以下计划写成正文：\n${plan}`;
        text = await chatOnce(lastUser);
        if (rec.stopRequested) return this.finish(rec, 'stopped');
      }
      if (!text.trim()) throw new Error('模型没有返回文本。');
      this.finish(rec, 'done', { text });
      this.deps.onFinished?.(rec.job, { system, user: lastUser, modelId: model.modelId });
    } finally {
      rec.controller = null;
    }
  }
}
