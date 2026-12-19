/**
 * 稳定前缀轮次复用器（生产接线）
 *
 * 口径：在冻结器（身份/指纹两级判定）之上，把「压缩前缀线上产物」
 * （system 文本 + tools 线上定义）随冻结条目按作用域驻留：
 * - 前缀指纹一致且线上工具序一致时复用产物，跳过 system 渲染与 tools 形状重建；
 * - 指纹变化、工具序漂移或槽位缺失时现算并替换驻留（记录未复用原因）；
 * - 行为等价保证：指纹覆盖 system 文本与工具名/描述/schema 内容，工具序独立校验，
 *   同指纹同序下复用产物与现算产物逐字节一致（等价测试背书）。
 */
import {
  readToolName,
  type StablePrefix,
} from './stablePrefix';
import {
  createStablePrefixFreezer,
  STABLE_PREFIX_FREEZER_MAX_ENTRIES,
  type StablePrefixFreezeReason,
  type StablePrefixFreezer,
  type StablePrefixIdentityInput,
} from './stablePrefixFreezer';
import { recordStablePrefixHit, recordStablePrefixMiss } from './stablePrefixStats';

/** 压缩前缀线上产物（system 文本可选；tools 为线上定义数组） */
export interface FrozenCompactionPrefix {
  /** system 文本（空时缺省） */
  system?: string;
  /** tools 线上定义数组 */
  tools: unknown[];
}

/** 轮次全量前缀线上产物（主请求发送形状：system 线上文本 + wire 工具定义数组） */
export interface FrozenTurnPrefix {
  /** system 线上文本（空时缺省） */
  systemText?: string;
  /** wire 工具定义数组（与实际发送同口径） */
  tools: unknown[];
}

/** 轮次复用读取入参 */
export interface StablePrefixTurnReuseRequest {
  /** 作用域（threadId|modelId；模型切换即隔离失效） */
  scope: string;
  /** system 身份文本（与线上 system 文本同口径） */
  system: string;
  /** wire 工具定义（与发送工具同口径；数组顺序即线上序） */
  tools: readonly unknown[];
  /** 工具集修订号（变化即前缀身份失效；缺省为空串） */
  toolsRevision?: string;
}

/** 构建回调集合 */
export interface StablePrefixTurnRebuildCallbacks {
  /** 前缀重建（仅身份漂移轮执行） */
  buildPrefix: (input: StablePrefixIdentityInput) => StablePrefix;
  /** 压缩前缀产物现算（复用未命中时执行） */
  buildCompaction: () => FrozenCompactionPrefix;
  /** 轮次全量前缀产物现算（升格层：复用未命中时执行；缺省时轮次产物层直通不驻留） */
  buildTurn?: () => FrozenTurnPrefix;
}

/** 压缩产物未复用原因（复用时为 'hit'） */
export type StablePrefixCompactionReuseReason =
  /** 命中：产物驻留复用 */
  | 'hit'
  /** 前缀指纹变化（首建/漂移替换），产物随之现算 */
  | 'prefix-miss'
  /** 前缀指纹一致但线上工具序漂移，产物按新序现算 */
  | 'order-drift'
  /** 槽位缺失（容量淘汰/首次出现），产物重建 */
  | 'slot-miss';

/** 轮次复用结果 */
export interface StablePrefixTurnReuseResult {
  /** 冻结前缀产物（复用对象或新算对象，同输入下逐字节一致） */
  prefix: StablePrefix;
  /** 前缀本次是否复用 */
  reused: boolean;
  /** 前缀复用/未复用原因 */
  reason: StablePrefixFreezeReason;
  /** 压缩前缀产物（复用或现算，同指纹同序下逐字节一致） */
  compaction: FrozenCompactionPrefix;
  /** 压缩产物本次是否复用 */
  compactionReused: boolean;
  /** 压缩产物复用/未复用原因 */
  compactionReason: StablePrefixCompactionReuseReason;
  /** 轮次全量前缀产物（升格层：复用或现算；未提供 buildTurn 时为直通产物） */
  turn: FrozenTurnPrefix;
  /** 轮次全量前缀产物本次是否复用 */
  turnReused: boolean;
  /** 轮次全量前缀产物复用/未复用原因 */
  turnReason: StablePrefixCompactionReuseReason;
}

/** 产物驻留槽位（指纹 + 工具序签名 + 产物 + 轮次全量前缀产物） */
interface CompactionSlot {
  /** 驻留产物对应的前缀指纹 */
  fingerprint: string;
  /** 驻留产物对应的工具集修订号 */
  toolsRevision: string;
  /** 线上工具序签名（工具名按序拼接） */
  orderSignature: string;
  /** 驻留的压缩前缀产物 */
  artifacts: FrozenCompactionPrefix;
  /** 驻留的轮次全量前缀产物（未启用 buildTurn 时为 null） */
  turnArtifacts: FrozenTurnPrefix | null;
}

/** 轮次复用器 */
export interface StablePrefixTurnReuser {
  /**
   * 读取冻结前缀与压缩产物：前缀经冻结器两级判定；
   * 产物在「指纹一致 + 工具序一致」时复用驻留，否则现算并替换
   */
  get(
    request: StablePrefixTurnReuseRequest,
    callbacks: StablePrefixTurnRebuildCallbacks,
  ): StablePrefixTurnReuseResult;
}

/** 容量选项（沿用冻结器容量语义） */
export interface StablePrefixTurnReuserOptions {
  /** 作用域容量上限（缺省取冻结器默认常量；最小为 1） */
  maxEntries?: number;
}

/**
 * 创建稳定前缀轮次复用器（内置冻结器 + 产物槽位，均按 LRU 容量上限防无界增长）
 *
 * @param options 容量选项
 * @returns 轮次复用器实例
 */
export function createStablePrefixTurnReuser(
  options?: StablePrefixTurnReuserOptions,
): StablePrefixTurnReuser {
  const maxEntries = Math.max(1, options?.maxEntries ?? STABLE_PREFIX_FREEZER_MAX_ENTRIES);
  const freezer: StablePrefixFreezer = createStablePrefixFreezer({ maxEntries });
  const slots = new Map<string, CompactionSlot>();
  return {
    get(
      request: StablePrefixTurnReuseRequest,
      callbacks: StablePrefixTurnRebuildCallbacks,
    ): StablePrefixTurnReuseResult {
      const toolsRevision = request.toolsRevision ?? '';
      // 前缀判定：身份一致直接复用，漂移经重建后按指纹比对
      const frozen = freezer.get(
        request.scope,
        { system: request.system, tools: request.tools, toolsRevision },
        callbacks.buildPrefix,
      );
      // 线上工具序签名（廉价字符串拼接，不做序列化）
      const orderSignature = request.tools.map((tool) => readToolName(tool)).join('\u0000');
      // LRU 刷新：命中或重建路径都重插到队尾
      const stored = slots.get(request.scope);
      if (stored) {
        slots.delete(request.scope);
      }
      // 复用判定：修订号、指纹与工具序均一致时驻留产物可直接复用
      if (
        stored &&
        stored.toolsRevision === toolsRevision &&
        stored.fingerprint === frozen.prefix.fingerprint &&
        stored.orderSignature === orderSignature
      ) {
        slots.set(request.scope, stored);
        recordStablePrefixHit();
        return {
          prefix: frozen.prefix,
          reused: frozen.reused,
          reason: frozen.reason,
          compaction: stored.artifacts,
          compactionReused: true,
          compactionReason: 'hit',
          turn: stored.turnArtifacts ?? { tools: [...request.tools] },
          turnReused: stored.turnArtifacts !== null,
          turnReason: stored.turnArtifacts !== null ? 'hit' : 'slot-miss',
        };
      }
      // 未复用原因归因：槽位缺失 / 身份（修订号/指纹）变化 / 工具序漂移
      const compactionReason = !stored
        ? 'slot-miss'
        : stored.toolsRevision !== toolsRevision ||
            stored.fingerprint !== frozen.prefix.fingerprint
          ? 'prefix-miss'
          : 'order-drift';
      recordStablePrefixMiss(compactionReason);
      // 现算并替换驻留
      const artifacts = callbacks.buildCompaction();
      // 轮次全量前缀产物：启用 buildTurn 时随槽位驻留，未启用时直通不驻留
      const turnArtifacts = callbacks.buildTurn ? callbacks.buildTurn() : null;
      slots.set(request.scope, {
        fingerprint: frozen.prefix.fingerprint,
        toolsRevision,
        orderSignature,
        artifacts,
        turnArtifacts,
      });
      if (slots.size > maxEntries) {
        const oldest = slots.keys().next().value;
        if (oldest !== undefined) {
          slots.delete(oldest);
        }
      }
      return {
        prefix: frozen.prefix,
        reused: frozen.reused,
        reason: frozen.reason,
        compaction: artifacts,
        compactionReused: false,
        compactionReason,
        turn: turnArtifacts ?? { tools: [...request.tools] },
        turnReused: false,
        turnReason: compactionReason,
      };
    },
  };
}
