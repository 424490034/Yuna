/**
 * 评审服务：后台逐个对比回答并给出裁决（可正反各问一次）。
 */
import { randomUUID } from 'node:crypto';
import {
  cleanJob,
  combineOrders,
  judgeMessages,
  parseJudgeAnswer,
  winnerOf,
  type JudgeJob,
  type JudgeProgress,
  type JudgeVerdict,
  type JudgeVerdictEvent,
  type JudgeWinner,
} from '../../../shared/localLlm/judge';
import { resolveModeLoad } from '../../../shared/localLlm/modes';
import type { LocalLlmAppMode, LocalLlmModeDefaults } from '../../../shared/localLlm/contracts';
import type { CodingChatService } from './codingChat';
import { isCloudModelId } from '../../../shared/localLlm/cloud';
import { getIdeCloudRuntime } from './ideCloudRuntime';

// 评审服务依赖
export interface JudgeServiceDeps {
  service: CodingChatService;
  modeDefaults?: (
    modelId: string,
  ) => Partial<Record<LocalLlmAppMode, LocalLlmModeDefaults>> | undefined;
  onProgress?: (p: JudgeProgress) => void;
  onVerdict?: (v: JudgeVerdictEvent) => void;
  now?: () => number;
  newId?: () => string;
}

// 运行中的评审
interface Running {
  job: JudgeJob;
  progress: JudgeProgress;
  stop: boolean;
  controller: AbortController | null;
  done: Promise<void>;
}

// 一次评审最大 token
const JUDGE_MAX_TOKENS = 4096;

// 评审服务
export class JudgeService {
  private jobs = new Map<string, Running>();
  private verdicts = new Map<string, JudgeVerdictEvent[]>();
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly deps: JudgeServiceDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
  }

  // 运行中的任务
  active(): JudgeProgress[] {
    return [...this.jobs.values()].map((r) => ({ ...r.progress }));
  }

  // 某任务的裁决
  getVerdicts(jobId: string): JudgeVerdictEvent[] {
    return this.verdicts.get(jobId) ?? [];
  }

  // 开始一个评审任务
  start(raw: JudgeJob): string {
    const job = cleanJob(raw);
    const snapshot = this.deps.service.getSnapshot();
    if (!isCloudModelId(job.modelId) && !snapshot.models.some((m) => m.id === job.modelId)) {
      throw new Error('评审模型不在模型库中。');
    }
    for (const r of this.jobs.values()) {
      if (r.job.source === job.source && r.job.sourceId === job.sourceId) {
        throw new Error('这个对象已经在评审中。');
      }
    }
    const jobId = this.newId();
    const r: Running = {
      job,
      progress: {
        jobId,
        source: job.source,
        sourceId: job.sourceId,
        done: 0,
        total: job.items.length,
        note: null,
      },
      stop: false,
      controller: null,
      done: Promise.resolve(),
    };
    this.jobs.set(jobId, r);
    this.verdicts.set(jobId, []);
    r.done = this.loop(r).finally(() => this.jobs.delete(jobId));
    this.deps.onProgress?.({ ...r.progress });
    return jobId;
  }

  // 停止一个任务
  stop(jobId: string): void {
    const r = this.jobs.get(jobId);
    if (!r) return;
    r.stop = true;
    r.controller?.abort();
  }

  // 停止全部
  async stopAll(): Promise<void> {
    for (const id of this.jobs.keys()) this.stop(id);
    await Promise.all([...this.jobs.values()].map((r) => r.done));
  }

  // 评审循环
  private async loop(r: Running): Promise<void> {
    try {
      if (!isCloudModelId(r.job.modelId)) await this.ensureModel(r.job.modelId);
      for (const item of r.job.items) {
        if (r.stop) break;
        try {
          const verdict = await this.judgeItem(r, item.task, item.a, item.b);
          if (verdict) {
            const event: JudgeVerdictEvent = {
              jobId: r.progress.jobId,
              source: r.job.source,
              sourceId: r.job.sourceId,
              key: item.key,
              verdict,
            };
            this.verdicts.get(r.progress.jobId)?.push(event);
            this.deps.onVerdict?.(event);
          }
        } catch (error) {
          r.progress.note = error instanceof Error ? error.message : String(error);
        }
        r.progress.done += 1;
        this.deps.onProgress?.({ ...r.progress });
      }
      r.progress.ended = r.stop ? 'stopped' : 'done';
    } catch (error) {
      r.progress.ended = { error: error instanceof Error ? error.message : String(error) };
    } finally {
      this.deps.onProgress?.({ ...r.progress });
    }
  }

  // 评审一对回答
  private async judgeItem(
    r: Running,
    task: string,
    a: string,
    b: string,
  ): Promise<JudgeVerdict | null> {
    const first = await this.ask(r, task, a, b);
    if (!first) return null;
    let winner: JudgeWinner = winnerOf(first.pick, false);
    let reason = first.reason;
    let consistent: boolean | undefined;
    if (r.job.bothOrders) {
      const second = await this.ask(r, task, b, a);
      if (!second) return null;
      const combined = combineOrders(
        { winner, reason },
        { winner: winnerOf(second.pick, true), reason: second.reason },
      );
      winner = combined.winner;
      reason = combined.reason;
      consistent = combined.consistent;
    }
    return {
      winner,
      reason,
      model: r.job.modelId,
      at: new Date(this.now()).toISOString(),
      ...(consistent === undefined ? {} : { consistent }),
    };
  }

  // 问一次评审模型
  private async ask(
    r: Running,
    task: string,
    first: string,
    second: string,
  ): Promise<{ pick: '1' | '2' | 'tie'; reason: string } | null> {
    const controller = new AbortController();
    r.controller = controller;
    try {
      let content = '';
      if (isCloudModelId(r.job.modelId)) {
        const result = await getIdeCloudRuntime(this.deps.service).chat({
          model: r.job.modelId,
          messages: judgeMessages(task, first, second, r.job.criteria),
          max_tokens: JUDGE_MAX_TOKENS,
          temperature: 0.2,
        });
        if (!result.ok) throw new Error('评审模型调用失败。');
        content = result.value.choices[0]?.message.content ?? '';
      } else {
        const client = this.deps.service.getSupervisor().getHttpClient();
        if (!client) throw new Error('本地模型引擎尚未就绪。');
        const result = await client.chatCompletions(
          {
            model: r.job.modelId,
            messages: judgeMessages(task, first, second, r.job.criteria),
            max_tokens: JUDGE_MAX_TOKENS,
            temperature: 0.2,
          },
          { signal: controller.signal },
        );
        if (!result.ok) throw new Error('评审模型调用失败。');
        content = result.value.choices[0]?.message?.content ?? '';
      }
      return parseJudgeAnswer(content);
    } finally {
      r.controller = null;
    }
  }

  // 确保评审模型已就绪
  private async ensureModel(modelId: string): Promise<void> {
    const snapshot = this.deps.service.getSnapshot();
    const ready = snapshot.instances.find(
      (item) =>
        item.modelId === modelId &&
        (item.state === 'ready' || item.state === 'busy' || item.state === 'idle'),
    );
    if (ready) return;
    const preset = resolveModeLoad({}, this.deps.modeDefaults?.(modelId), 'writing');
    await this.deps.service.loadInstance({ modelId, preset });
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
      if (found) return;
    }
    throw new Error('评审模型加载超时。');
  }
}
