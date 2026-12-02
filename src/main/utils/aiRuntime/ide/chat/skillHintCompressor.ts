/**
 * skillHintCompressor — 技能路由提示后台压缩执行器。
 * 走 smol 辅助角色模型，并发上限 4，失败按 (key, model) 记忆同模型不再重试。
 * 渲染同步路径永不等待模型：collectCachedHints 同步返回命中，压缩 fire-and-forget。
 * 缓存存储与开关读取在 skillHintStore。
 */

import { generateText } from 'ai';
import { aiLogger } from '../../../logger';
import { createLanguageModel } from '../../core/modelFactory';
import { waitBeforeModelCall } from '../../core/pause/pauseBoundary';
import { getSkillHintStore, freezeSkillHints, getFrozenSkillHints, type SkillHintStore } from './skillHintStore';
import {
  buildCompressPrompt,
  buildSkillHintRequest,
  isValidHint,
  type SkillHintRequest,
} from './skillRoutingHintCore';

/** 后台压缩并发上限 */
const HINT_COMPRESS_CONCURRENCY = 4;

/** 单次压缩超时（后台任务不阻塞主流程，超时即放弃） */
const HINT_COMPRESS_TIMEOUT_MS = 30_000;

/**
 * 单次压缩输出预算：推理型模型会先产出思考内容再给正文，
 * 预算过小（如 256）会被思考吃满导致正文为空、压缩整体失效，故放宽到 1024。
 */
const HINT_COMPRESS_MAX_OUTPUT_TOKENS = 1024;

/** 压缩模型配置（含命中条目 id 作失败记忆的 model 标识） */
export interface HintModelSelection {
  /** 模型条目 id（失败答案按此维度记忆） */
  entryId: string;
  /** 运行时配置 */
  config: Parameters<typeof createLanguageModel>[0];
}

/** 模型解析注入面（测试可替换；缺省走 ideChatService smol 辅助角色解析链） */
export interface HintModelResolver {
  /** 解析 smol 辅助角色模型；无可用模型返回 undefined（降级不压缩） */
  resolveModel(): HintModelSelection | undefined;
}

/**
 * 模型解析注入位：装配侧（ideChatService）启动时经 setHintModelResolver 注入 smol 辅助角色解析，
 * 避免本模块反向 import 巨型服务模块造成双向依赖。未注入时降级不压缩。
 */
let injectedResolver: HintModelResolver | undefined;

/**
 * 注入压缩模型解析器（装配侧调用一次；传 undefined 关闭注入）。
 * @param resolver 模型解析实现
 */
export function setHintModelResolver(resolver: HintModelResolver | undefined): void {
  injectedResolver = resolver;
}

/**
 * 缺省解析器兜底：未注入时返回 undefined（降级不压缩，渲染层用 preview 占位）。
 * info 本仓辅助角色域无 tiny 档（仅 slow/smol），压缩统一走 smol。
 */
const defaultModelResolver: HintModelResolver = {
  resolveModel(): HintModelSelection | undefined {
    return injectedResolver?.resolveModel();
  },
};

/** 简单信号量（计数 + 等待队列；单线程事件循环下无竞态） */
class HintSemaphore {
  private running = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  /** 占用一个名额（满则挂起等待） */
  async acquire(): Promise<void> {
    if (this.running < this.limit) {
      this.running += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
    this.running += 1;
  }

  /** 释放名额并唤醒队首等待者 */
  release(): void {
    this.running -= 1;
    const next = this.waiters.shift();
    if (next) {
      next();
    }
  }
}

/** 后台压缩并发闸（进程级共享） */
const compressSlots = new HintSemaphore(HINT_COMPRESS_CONCURRENCY);

/** 在途压缩键集合（同 key+模型单飞，避免多轮重复排队） */
const inflightCompressions = new Set<string>();

/** 单条后台压缩：模型不可用 / 失败记忆命中 / 结果非法均按约定落库或静默 */
async function compressOne(
  store: SkillHintStore,
  request: SkillHintRequest,
  resolver: HintModelResolver,
): Promise<void> {
  try {
    const model = resolver.resolveModel();
    if (!model) {
      return;
    }
    // info 失败答案按模型记忆：同模型不重试，换模型可重新询问
    if (store.hasUnusable(request.key, model.entryId)) {
      return;
    }
    // info 单飞：同 key + 同模型已有在途压缩时不重复发起
    const flightKey = `${request.key}\u0000${model.entryId}`;
    if (inflightCompressions.has(flightKey)) {
      return;
    }
    inflightCompressions.add(flightKey);
    try {
      await compressSlots.acquire();
      try {
        // info 暂停边界透传：全局暂停期间后台压缩同步挂起
        await waitBeforeModelCall({});
        const res = await generateText({
          model: createLanguageModel(model.config),
          prompt: buildCompressPrompt(request.name, request.description),
          maxOutputTokens: HINT_COMPRESS_MAX_OUTPUT_TOKENS,
          temperature: 0,
          abortSignal: AbortSignal.timeout(HINT_COMPRESS_TIMEOUT_MS),
        });
        const text = res.text?.trim() ?? '';
        if (isValidHint(text)) {
          store.putHint(request.key, text, model.entryId);
        } else {
          store.putUnusable(request.key, model.entryId);
        }
      } finally {
        compressSlots.release();
      }
    } finally {
      inflightCompressions.delete(flightKey);
    }
  } catch (err) {
    // info 后台压缩失败静默：渲染层已用 preview 占位，失败不影响本轮
    aiLogger.debug(
      `[skill-hints] 后台压缩失败: ${request.name} ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * 批量命中缓存并调度后台压缩（同步返回命中 Map，不 await 压缩）：
 * 传入 scopeKey 时会话首渲染结果被冻结（命中用压缩结果，未命中用确定性 preview），
 * 后续轮次即使压缩完成也不再改写已冻结文本，避免索引前缀跨轮漂移。
 * 未命中条目 fire-and-forget 后台压缩（失败记忆由 compressOne 按 (key, model) 拦截）。
 * @param workspaceRoot 工作区根（缓存定位 .yuna/cache/skill-hints.db）
 * @param requests 待查请求（调用方经 buildHintRequestsFromSkills 过滤短描述后产出）
 * @param resolver 模型解析注入面（缺省 smol 辅助角色链）
 * @param scopeKey 会话作用域键（提供时启用首渲染冻结；缺省保持旧行为）
 * @returns key → 渲染提示文本的命中 Map
 */
export function collectCachedHints(
  workspaceRoot: string,
  requests: readonly SkillHintRequest[],
  resolver: HintModelResolver = defaultModelResolver,
  scopeKey?: string,
): Map<string, string> {
  const store = getSkillHintStore(workspaceRoot);
  const hits = new Map<string, string>();
  const misses: SkillHintRequest[] = [];
  for (const request of requests) {
    const cached = store.getHint(request.key);
    if (cached) {
      hits.set(request.key, cached);
    } else {
      misses.push(request);
    }
  }
  // info 会话首渲染冻结：已有冻结文本优先；新 key 以「缓存命中 or preview」入快照
  if (scopeKey) {
    const frozen = getFrozenSkillHints(scopeKey);
    if (frozen) {
      // info 已冻结：本轮只返回冻结文本，未命中条目的压缩仍后台补热未来会话
      const merged = new Map(frozen);
      for (const request of misses) {
        if (!merged.has(request.key)) {
          merged.set(request.key, request.placeholder);
        }
      }
      freezeSkillHints(scopeKey, merged);
      for (const request of misses) {
        void compressOne(store, request, resolver);
      }
      return merged;
    }
    const initial = new Map<string, string>();
    for (const request of requests) {
      initial.set(request.key, hits.get(request.key) ?? request.placeholder);
    }
    freezeSkillHints(scopeKey, initial);
    // info 首轮未命中仍调度压缩，供后续会话直接使用压缩结果
    for (const request of misses) {
      void compressOne(store, request, resolver);
    }
    return initial;
  }
  // info 后台压缩 fire-and-forget：不 await、失败静默（渲染同步路径永不等待模型）
  for (const request of misses) {
    void compressOne(store, request, resolver);
  }
  return hits;
}

/** 装配后技能批量构建压缩请求（短描述/空描述跳过，零模型开销） */
export function buildHintRequestsFromSkills(
  skills: ReadonlyArray<{ slug: string; name?: string; description?: string }>,
): SkillHintRequest[] {
  const requests: SkillHintRequest[] = [];
  for (const skill of skills) {
    // info 单条构建委托核心纯函数（短描述返回 undefined 自动跳过）
    const request = skill.description
      ? buildSkillHintRequest(skill.name?.trim() || skill.slug, skill.description)
      : undefined;
    if (request) {
      requests.push(request);
    }
  }
  return requests;
}
