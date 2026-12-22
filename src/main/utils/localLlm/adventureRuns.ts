/**
 * Adventure 模式的生成任务：调用本地模型写段落与选项，管理任务状态与中止。
 */
import {
  emptyState,
  pathTo,
  type Adventure,
  type AdventureJob,
  type AdventureJobKind,
  type AdventureJobStatus,
  type AdventureSetup,
  type NodeInput,
  type PlayRequest,
  type RetryRequest,
} from '../../../shared/localLlm/adventure';
import {
  choosingFinal,
  choosingSchema,
  cleanPassage,
  fitStory,
  parseChoosing,
  passageFinal,
  systemMessage,
  type StoryMessage,
} from '../../../shared/localLlm/adventurePrompts';
import { modePromptExtra, resolveModeLoad, resolveModeSampling, withPromptExtra } from '../../../shared/localLlm/modes';
import type {
  LocalLlmAppMode,
  LocalLlmChatMessage,
  LocalLlmLoadRequest,
  LocalLlmModeDefaults,
  LocalLlmModeSampling,
  LocalLlmSnapshot,
  LocalLlmChatRequest,
} from '../../../shared/localLlm/contracts';
import type { LocalLlmHttpClient } from './LocalLlmHttpClient';
import { checkAdventureId, type AdventureStore } from './adventureStore';
import { CLOUD_ID_PREFIX, isCloudModelId } from '../../../shared/localLlm/cloud';
import { getOpenRouterRuntime } from './openRouterRuntime';
import { REMOTE_MODEL_PREFIX, isRemoteModelId } from '../../../shared/localLlm/remote';
import { getRemoteRuntime } from './remoteRuntime';

// 生成任务依赖的服务端口
export interface AdventureRunsService {
  getSnapshot(): LocalLlmSnapshot;
  refreshInstances(): Promise<unknown>;
  loadInstance(request: LocalLlmLoadRequest): Promise<{ fault: unknown }>;
  getSupervisor(): { getHttpClient(): LocalLlmHttpClient | null };
  // 配置目录（用于 OpenRouter 等服务）；测试假服务可缺省
  getConfigFilePath?: () => string;
}

// 生成任务依赖
export interface AdventureRunsDeps {
  store: AdventureStore;
  service: AdventureRunsService;
  emit: (job: AdventureJob) => void;
  modeDefaults?: (
    modelId: string,
  ) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined;
  now?: () => number;
  newId?: () => string;
  seed?: () => number;
  maxFinishedPerAdventure?: number;
  waitReadyMs?: number;
}

// 运行中的任务状态
const RUNNING: AdventureJobStatus[] = ['queued', 'preparing', 'waiting', 'writing', 'choosing'];
// 默认保留的已结束任务数
const DEFAULT_MAX_FINISHED = 20;
// 选项回复的 token 预算
const CHOOSING_TOKENS = 1536;

// 可中止的错误
class Stopped extends Error {}

// 任务计划
interface Plan {
  kind: AdventureJobKind;
  nodeId: string | null;
  input: NodeInput | null;
  parentId: string | null;
  uses: Set<string>;
}

// 任务内部记录
interface JobRec {
  job: AdventureJob;
  stopRequested: boolean;
  controller: AbortController | null;
  uses: Set<string>;
}

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 错误文本
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 把错误对象转为可显示文本
function faultMessage(fault: unknown): string {
  if (typeof fault === 'string') return fault;
  if (fault && typeof fault === 'object' && 'code' in fault) {
    return String((fault as { code: unknown }).code);
  }
  return '未知错误';
}

// 解析模型实例是否已就绪
function isReady(state: string): boolean {
  return state === 'ready' || state === 'busy' || state === 'idle';
}

// 把故事消息转换为对话请求消息
function toChatMessages(messages: StoryMessage[]): LocalLlmChatMessage[] {
  return messages.map((message) => ({ role: message.role, content: message.content }));
}

// 把模式采样转为对话请求字段
function samplingRequest(
  sampling: LocalLlmModeSampling,
  maxTokens: number,
  seed: number,
  temperatureOverride: number | null,
): Partial<LocalLlmChatRequest> {
  const request: Partial<LocalLlmChatRequest> = { max_tokens: maxTokens, seed };
  const temperature = temperatureOverride ?? sampling.temperature;
  if (temperature !== undefined) request.temperature = temperature;
  if (sampling.top_p !== undefined) request.top_p = sampling.top_p;
  if (sampling.top_k !== undefined) request.top_k = sampling.top_k;
  if (sampling.min_p !== undefined) request.min_p = sampling.min_p;
  if (sampling.repeat_penalty !== undefined) request.repeat_penalty = sampling.repeat_penalty;
  if (sampling.presence_penalty !== undefined) request.presence_penalty = sampling.presence_penalty;
  if (sampling.frequency_penalty !== undefined) request.frequency_penalty = sampling.frequency_penalty;
  return request;
}

// Adventure 生成任务管理
export class AdventureRuns {
  // 全部任务
  private jobs = new Map<string, JobRec>();
  // 仍在执行的任务
  private running = new Set<JobRec>();
  // 当前时间
  private readonly now: () => number;
  // 生成 ID
  private readonly newId: () => string;
  // 生成随机种子
  private readonly seed: () => number;
  // 每个冒险保留的已结束任务数
  private readonly maxFinished: number;
  // 等待模型就绪的超时
  private readonly waitReadyMs: number;

  constructor(private readonly deps: AdventureRunsDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? (() => globalThis.crypto.randomUUID());
    this.seed = deps.seed ?? (() => Math.floor(Math.random() * 2_000_000_000));
    this.maxFinished = deps.maxFinishedPerAdventure ?? DEFAULT_MAX_FINISHED;
    this.waitReadyMs = deps.waitReadyMs ?? 120000;
  }

  // 开始写新段落
  async play(req: PlayRequest): Promise<AdventureJob> {
    if (!req || typeof req !== 'object') throw new Error('请求缺失。');
    return this.begin(req.adventureId, (adv) => this.planPlay(adv, req));
  }

  // 重试段落或重新生成选项
  async retry(req: RetryRequest): Promise<AdventureJob> {
    if (!req || typeof req !== 'object') throw new Error('请求缺失。');
    return this.begin(req.adventureId, (adv) => this.planRetry(adv, req));
  }

  // 列出某冒险的任务
  list(adventureId: string): AdventureJob[] {
    checkAdventureId(adventureId);
    return [...this.jobs.values()]
      .filter((r) => r.job.adventureId === adventureId)
      .map((r) => this.snapshot(r));
  }

  // 中止任务
  abort(jobId: string): void {
    const rec = this.jobs.get(jobId);
    if (!rec || !RUNNING.includes(rec.job.status)) return;
    rec.stopRequested = true;
    rec.controller?.abort();
  }

  // 忘掉一个任务
  dismiss(jobId: string): void {
    const rec = this.jobs.get(jobId);
    if (!rec) return;
    if (RUNNING.includes(rec.job.status)) this.abort(jobId);
    this.jobs.delete(jobId);
  }

  // 某冒险是否有运行中的任务
  hasRunning(adventureId: string): boolean {
    for (const r of this.running) if (r.job.adventureId === adventureId) return true;
    return false;
  }

  // 某分支是否被运行中的任务使用
  branchInUse(adventureId: string, nodeIds: Set<string>): boolean {
    for (const r of this.running) {
      if (r.job.adventureId !== adventureId) continue;
      for (const id of r.uses) if (nodeIds.has(id)) return true;
      if (r.job.resultNodeId && nodeIds.has(r.job.resultNodeId)) return true;
    }
    return false;
  }

  // 规划一次 play 请求
  private planPlay(adv: Adventure, req: PlayRequest): Plan {
    const input = req.input as NodeInput | undefined;
    if (!input || typeof input !== 'object') throw new Error('请求缺少步骤。');
    if (req.parentId === null) {
      if (input.kind !== 'start') throw new Error('只有开篇前面没有段落。');
      if (adv.rootId !== null) throw new Error('这个冒险已经有开篇了。');
      return { kind: 'play', nodeId: null, input, parentId: null, uses: new Set() };
    }
    if (typeof req.parentId !== 'string' || !Object.hasOwn(adv.nodes, req.parentId)) {
      throw new Error('没有找到这个段落。');
    }
    const parent = adv.nodes[req.parentId];
    if (input.kind === 'start') throw new Error('开篇只能在最开始写。');
    if (input.kind === 'choice') {
      if (parent.ended) throw new Error('故事在这里结束了。输入你的行动来继续。');
      const choice = parent.choices.find((c) => c.id === input.choiceId);
      if (!choice) throw new Error('这里已经不再提供这个选项，请重新加载段落。');
      return {
        kind: 'play',
        nodeId: parent.id,
        input: { kind: 'choice', choiceId: choice.id, text: choice.text },
        parentId: parent.id,
        uses: new Set([parent.id]),
      };
    }
    if (input.kind !== 'action') throw new Error('未知的步骤类型。');
    const text = typeof input.text === 'string' ? input.text.trim().slice(0, 2000) : '';
    if (!text) throw new Error('请先输入你要做什么。');
    return {
      kind: 'play',
      nodeId: parent.id,
      input: { kind: 'action', text },
      parentId: parent.id,
      uses: new Set([parent.id]),
    };
  }

  // 规划一次 retry 请求
  private planRetry(adv: Adventure, req: RetryRequest): Plan {
    if (typeof req.nodeId !== 'string' || !Object.hasOwn(adv.nodes, req.nodeId)) {
      throw new Error('没有找到这个段落。');
    }
    const node = adv.nodes[req.nodeId];
    if (req.what === 'choices') {
      return { kind: 'retryChoices', nodeId: node.id, input: null, parentId: null, uses: new Set([node.id]) };
    }
    if (req.what !== 'passage') throw new Error('未知的重试类型。');
    if (node.parentId === null) throw new Error('开篇不能在这里重写，请编辑它或新建冒险。');
    return {
      kind: 'retryPassage',
      nodeId: node.id,
      input: node.input,
      parentId: node.parentId,
      uses: new Set([node.id, node.parentId]),
    };
  }

  // 校验后开始任务
  private async begin(adventureId: unknown, plan: (adv: Adventure) => Plan): Promise<AdventureJob> {
    const id = checkAdventureId(adventureId);
    const adv = await this.deps.store.get(id);
    const p = plan(adv);
    const jobId = this.newId();
    const rec: JobRec = {
      job: {
        id: jobId,
        adventureId: id,
        kind: p.kind,
        nodeId: p.nodeId,
        input: p.input,
        status: 'preparing',
        progress: null,
        text: '',
        resultNodeId: null,
        error: null,
        warnings: [],
        startedAt: this.now(),
        endedAt: null,
      },
      stopRequested: false,
      controller: null,
      uses: p.uses,
    };
    this.trim(id);
    this.jobs.set(jobId, rec);
    this.running.add(rec);
    this.deps.emit(this.snapshot(rec));
    void this.execute(rec, p).catch((error) => this.fail(rec, errorMessage(error)));
    return this.snapshot(rec);
  }

  // 对外任务快照
  private snapshot(rec: JobRec): AdventureJob {
    return {
      ...rec.job,
      input: rec.job.input ? { ...rec.job.input } : null,
      warnings: [...rec.job.warnings],
    };
  }

  // 保留最多 maxFinished 个已结束任务
  private trim(adventureId: string): void {
    const finished = [...this.jobs.values()].filter(
      (r) => r.job.adventureId === adventureId && !RUNNING.includes(r.job.status),
    );
    for (let i = 0; i < finished.length - this.maxFinished + 1; i += 1) {
      this.jobs.delete(finished[i].job.id);
    }
  }

  // 发送任务快照
  private send(rec: JobRec): void {
    this.deps.emit(this.snapshot(rec));
  }

  // 设置状态并立即发送
  private setStatus(rec: JobRec, status: AdventureJobStatus, over: Partial<AdventureJob> = {}): void {
    Object.assign(rec.job, over, { status });
    this.send(rec);
  }

  // 结束任务
  private finish(rec: JobRec, status: 'done' | 'stopped' | 'error', over: Partial<AdventureJob> = {}): void {
    if (!RUNNING.includes(rec.job.status)) return;
    rec.controller = null;
    this.running.delete(rec);
    const text = status !== 'done' && !rec.job.resultNodeId ? '' : rec.job.text;
    this.setStatus(rec, status, { progress: null, text, endedAt: this.now(), ...over });
  }

  // 标记失败
  private fail(rec: JobRec, error: string): void {
    if (!RUNNING.includes(rec.job.status)) return;
    if (rec.stopRequested) return this.finish(rec, 'stopped');
    this.finish(rec, 'error', { error });
  }

  // 检查是否被中止
  private checkStop(rec: JobRec): void {
    if (rec.stopRequested) throw new Stopped();
  }

  // 追加警告
  private warn(rec: JobRec, text: string): void {
    if (!rec.job.warnings.includes(text)) rec.job.warnings.push(text);
  }

  // 执行任务
  private async execute(rec: JobRec, plan: Plan): Promise<void> {
    try {
      await this.run(rec, plan);
    } catch (error) {
      if (error instanceof Stopped || rec.stopRequested) this.finish(rec, 'stopped');
      else this.fail(rec, errorMessage(error));
    } finally {
      this.running.delete(rec);
    }
  }

  // 等待指定模型就绪，必要时加载
  private async resolveModel(setup: AdventureSetup): Promise<{ modelId: string; contextLength: number }> {
    // 云模型：不加载本地实例
    if (setup.modelId && isCloudModelId(setup.modelId)) {
      return { modelId: setup.modelId, contextLength: 32768 };
    }
    // 租用实例模型：经隧道访问，不加载本地实例
    if (setup.modelId && isRemoteModelId(setup.modelId)) {
      return { modelId: setup.modelId, contextLength: 8192 };
    }
    const service = this.deps.service;
    const findReady = (snapshot: LocalLlmSnapshot) => {
      const candidates = setup.modelId
        ? snapshot.instances.filter((item) => item.modelId === setup.modelId)
        : snapshot.instances;
      return candidates.find((item) => isReady(item.state)) ?? null;
    };
    let snapshot = service.getSnapshot();
    let instance = findReady(snapshot);
    if (!instance) {
      if (setup.modelId === null) {
        throw new Error('当前没有已加载的模型。请先加载一个模型，或在冒险设置里选择模型。');
      }
      const modes = this.deps.modeDefaults?.(setup.modelId);
      const preset = resolveModeLoad({}, modes, 'adventure');
      const loaded = await service.loadInstance({ modelId: setup.modelId, preset });
      if (loaded.fault) {
        throw new Error(`无法加载该冒险的模型：${faultMessage(loaded.fault)}`);
      }
      const deadline = Date.now() + this.waitReadyMs;
      while (Date.now() < deadline) {
        await sleep(200);
        await service.refreshInstances().catch(() => undefined);
        snapshot = service.getSnapshot();
        instance = findReady(snapshot);
        if (instance) break;
        const faulted = snapshot.instances.find(
          (item) => item.modelId === setup.modelId && item.state === 'faulted',
        );
        if (faulted) throw new Error('模型加载失败，请先在本地模型窗口确认模型可加载。');
      }
      if (!instance) throw new Error('等待模型加载超时。');
    }
    const model = snapshot.models.find((item) => item.id === instance.modelId);
    return { modelId: instance.modelId, contextLength: model?.contextLength ?? 8192 };
  }

  // 一次对话请求
  private async chat(
    rec: JobRec,
    request: LocalLlmChatRequest,
  ): Promise<{ text: string; finishReason: string | null }> {
    // 云模型：经 OpenRouter 网关
    if (isCloudModelId(request.model)) {
      const router = getOpenRouterRuntime(this.deps.service);
      if (!router) throw new Error('OpenRouter 服务不可用。');
      const controller = new AbortController();
      rec.controller = controller;
      try {
        const body: Record<string, unknown> = {
          model: request.model.slice(CLOUD_ID_PREFIX.length),
          messages: request.messages,
        };
        if (request.temperature !== undefined) body.temperature = request.temperature;
        if (request.top_p !== undefined) body.top_p = request.top_p;
        if (request.max_tokens !== undefined) body.max_tokens = request.max_tokens;
        if (request.response_format !== undefined) body.response_format = request.response_format;
        const result = await router.chat(body);
        if (!result.ok) throw new Error(`模型调用失败：${result.error}`);
        const value = result.value as {
          choices?: { message?: { content?: string }; finish_reason?: string }[];
        };
        const choice = value.choices?.[0];
        return { text: choice?.message?.content ?? '', finishReason: choice?.finish_reason ?? null };
      } finally {
        rec.controller = null;
      }
    }
    // 租用实例：经隧道直连实例 llama-server
    if (isRemoteModelId(request.model)) {
      const runtime = getRemoteRuntime(this.deps.service);
      if (!runtime) throw new Error('租用运行时未就绪。');
      const body: Record<string, unknown> = {
        model: request.model.slice(REMOTE_MODEL_PREFIX.length),
        messages: request.messages,
      };
      if (request.temperature !== undefined) body.temperature = request.temperature;
      if (request.top_p !== undefined) body.top_p = request.top_p;
      if (request.max_tokens !== undefined) body.max_tokens = request.max_tokens;
      const result = await runtime.chat(String(body.model), body);
      if (!result.ok) throw new Error(`模型调用失败：${result.error}`);
      const value = result.value as {
        choices?: { message?: { content?: string }; finish_reason?: string }[];
      };
      const choice = value.choices?.[0];
      return { text: choice?.message?.content ?? '', finishReason: choice?.finish_reason ?? null };
    }
    const client = this.deps.service.getSupervisor().getHttpClient();
    if (!client) throw new Error('本地模型引擎尚未就绪。');
    const controller = new AbortController();
    rec.controller = controller;
    try {
      const result = await client.chatCompletions(request, { signal: controller.signal });
      if (!result.ok) {
        throw new Error(`模型调用失败：${faultMessage(result.fault)}`);
      }
      const choice = result.value.choices[0];
      return {
        text: choice?.message?.content ?? '',
        finishReason: choice?.finish_reason ?? null,
      };
    } finally {
      rec.controller = null;
    }
  }

  // 执行一个任务
  private async run(rec: JobRec, plan: Plan): Promise<void> {
    const { store } = this.deps;
    let adv = await store.get(rec.job.adventureId);
    this.checkStop(rec);
    const setup = adv.setup;
    const model = await this.resolveModel(setup);
    this.checkStop(rec);
    const modes = this.deps.modeDefaults?.(model.modelId);
    const sampling = resolveModeSampling(modes, 'adventure');
    const system = withPromptExtra(systemMessage(setup), modePromptExtra(modes, 'adventure'));
    const margin = Math.max(256, Math.ceil(model.contextLength * 0.03));
    // 用字符数粗略估算消息 token
    const countMessages = async (messages: { role: string; content: string }[]): Promise<number | null> =>
      messages.reduce((total, message) => total + Math.ceil(message.content.length / 4) + 4, 0);

    let nodeId: string;
    if (plan.kind !== 'retryChoices') {
      const input = plan.input as NodeInput;
      const parent = plan.parentId ? adv.nodes[plan.parentId] : undefined;
      if (plan.parentId && !parent) throw new Error('要继续的段落已经不存在。');
      const replyTokens = Math.max(256, (setup.length === 'short' ? 120 : setup.length === 'long' ? 450 : 250) * 2);
      const fit = await fitStory({
        system,
        path: pathTo(adv, plan.parentId),
        final: passageFinal(input, parent?.state ?? emptyState()),
        countMessages,
        limit: model.contextLength - replyTokens - margin,
      });
      this.checkStop(rec);
      this.noteFit(rec, fit);
      this.setStatus(rec, 'writing', { progress: null, text: '' });
      const res = await this.chat(rec, {
        model: model.modelId,
        messages: toChatMessages(fit.messages),
        ...samplingRequest(sampling, replyTokens, this.seed(), setup.temperature),
      });
      this.checkStop(rec);
      const text = cleanPassage(res.text);
      if (!text) throw new Error('模型没有返回文本。');
      if (res.finishReason === 'length') this.warn(rec, '段落因达到回复上限而被截断。');
      const saved = await store.addNode(adv.id, { parentId: plan.parentId, input, text });
      nodeId = saved.node.id;
      this.setStatus(rec, 'choosing', { progress: null, text, resultNodeId: nodeId });
    } else {
      nodeId = plan.nodeId as string;
      this.setStatus(rec, 'choosing', { progress: null, resultNodeId: nodeId });
    }

    this.checkStop(rec);
    adv = await store.get(adv.id);
    const node = adv.nodes[nodeId];
    if (!node) throw new Error('这个段落已经不存在。');
    const baseRev = node.rev;
    const parent = node.parentId ? adv.nodes[node.parentId] : undefined;
    const chooseTokens = Math.min(CHOOSING_TOKENS, Math.max(512, Math.floor(model.contextLength / 4)));
    const fit = await fitStory({
      system,
      path: pathTo(adv, nodeId),
      final: choosingFinal(setup, parent?.state ?? emptyState(), node.parentId === null),
      countMessages,
      limit: model.contextLength - chooseTokens - margin,
      keepNewest: true,
    });
    this.checkStop(rec);
    this.noteFit(rec, fit);
    const res = await this.chat(rec, {
      model: model.modelId,
      messages: toChatMessages(fit.messages),
      ...samplingRequest(sampling, chooseTokens, this.seed(), setup.temperature),
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'adventure_choices',
          strict: true,
          schema: choosingSchema(setup.choiceCount),
        },
      },
    });
    this.checkStop(rec);
    const parsed = parseChoosing(res.text, setup.choiceCount);
    if (!parsed.ok) {
      const why = res.finishReason === 'length' ? '回复达到上限被截断' : parsed.error;
      this.warn(rec, `无法读取选项（${why}）。请重新生成选项，或直接输入你的行动。`);
      return this.finish(rec, 'done');
    }
    for (const w of parsed.warnings) this.warn(rec, w);
    const saved = await store.setChoosing(adv.id, nodeId, parsed.value, baseRev);
    if (!saved) {
      this.warn(rec, '写选项时段落被手工编辑，选项未保存。请重新生成选项。');
    }
    this.finish(rec, 'done');
  }

  // 记录上下文裁剪警告
  private noteFit(rec: JobRec, fit: { dropped: number; tooBig: boolean }): void {
    if (fit.dropped > 0) this.warn(rec, '为适配上下文，较早的段落已被省略。');
    if (fit.tooBig) throw new Error('故事超出上下文长度，请加载更长上下文的模型。');
  }
}
