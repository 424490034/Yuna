// info 准入 gate：纯确定性判定，零 I/O、零模型调用
// info 回答两件事：这条 Trigger 的强度（explicit / inferred / 不接纳）与依据（basis）
// info 未寻址永不 explicit；机器人最多 inferred；Thread 已有自有工单时的跟进绕过 admission 表

import {
  ADMISSION_DEFAULTS,
  ADMISSION_OPTIONS,
  type AcceptMode,
} from '../../../../shared/ide/superagent/constants';

/** 准入强度 */
export type GateStrength = 'explicit' | 'inferred';

/** 准入表单元格 */
export type AdmissionCell = keyof typeof ADMISSION_OPTIONS;

/** 准入表取值 */
export type Admission = 'explicit' | 'inferred' | 'ignore';

/** 准入表一行：按发送者是否在名单、是否寻址选择单元格 */
export type AdmissionRow = Partial<Record<AdmissionCell, Admission>>;

/** 名单项（允许的人或机器人） */
export interface AllowedEntry {
  /** 稳定标识（login / open_id / app id） */
  id: string;
  /** 可读名（缺省回退 id） */
  name?: string;
}

/** 单个 Source 的策略分片 */
export interface SourcePolicyPart {
  /** 白名单 */
  allowed?: AllowedEntry[];
  /** 机器人名单（其消息最多 inferred） */
  bots?: AllowedEntry[];
  /** 准入表：行键 → 单元格取值 */
  admission?: Record<string, AdmissionRow>;
}

/** gate 依赖的策略配置 */
export interface GateSettings {
  /** 接受模式三档 */
  acceptMode: AcceptMode;
  /** 各 Source 策略分片（键为 Source 类别） */
  sources: Record<string, SourcePolicyPart>;
}

/** 待判定 Trigger（已由 Source 归一） */
export interface GateTrigger {
  /** Source 类别 */
  source: string;
  /** 发送者（无人发送的系统/CI 事件为空 id） */
  actor: { source: string; id: string };
  /** 是否由人发送 */
  human: boolean;
  /** 是否寻址 Agent（mention=@，direct=私聊） */
  addressed?: 'mention' | 'direct';
  /** Source 原生元数据（用于计算接收范围） */
  meta: Record<string, unknown>;
}

/** 接收范围（由 Source 的 scope 函数给出） */
export interface GateScope {
  /** 是否在监听范围内 */
  listened: boolean;
  /** 该范围是否接收全部消息（非仅 @） */
  observed: boolean;
  /** 范围标识（准入表行键） */
  row?: string;
}

/** 不接纳原因 */
export type GateReason = 'not_human' | 'not_a_member' | 'admission_ignored' | 'no_mention';

/** gate 依据（记入 Mandate，供重校验与审计） */
export interface GateBasis {
  /** Source 类别 */
  source: string;
  /** 接收范围原生元数据 */
  scope?: Record<string, unknown>;
  /** 准入表行键 */
  row?: string;
  /** 白名单名（在名单时） */
  sender?: string;
  /** 准入路径 */
  via: 'addressed' | 'followup' | 'admission' | 'bot';
  /** 准入表单元格（via=admission 时） */
  cell?: AdmissionCell;
  /** 寻址方式 */
  addressed?: 'mention' | 'direct';
  /** 观察模式（inferred 时记录，重校验要求仍为 auto） */
  observation?: { mode: AcceptMode };
}

/** gate 结果 */
export interface GateResult {
  /** 是否接纳 */
  admissible: boolean;
  /** 强度（接纳时必有） */
  strength?: GateStrength;
  /** 依据（接纳时必有） */
  basis?: GateBasis;
  /** 不接纳原因 */
  reason?: GateReason;
}

/** 强度排序（用于比较准入表当前取值是否足以支撑原强度） */
export const GATE_STRENGTH_RANK: Readonly<Record<Admission, number>> = {
  ignore: 0,
  inferred: 1,
  explicit: 2,
};

/**
 * 名字比较（大小写不敏感，与 Source 侧标识口径一致）。
 * @param a 左值
 * @param b 右值
 * @returns 是否同名
 */
export const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** 名单项可读名（缺省回退 id） */
const senderName = (entry: AllowedEntry): string => entry.name || entry.id;

/**
 * 识别机器人标识（[bot] 后缀 / github-actions / ci- 前缀 / bot- 前缀）。
 * info 仅做形态识别，是否接纳仍以 Source 的 bots 名单为准。
 * @param id 发送者标识
 * @returns 是否形似机器人
 */
export function isBotActorId(id: string): boolean {
  return /\[bot\]$/i.test(id) || /^(github-actions|ci-|bot[-_])/i.test(id);
}

/**
 * 查白名单。
 * @param settings 策略配置
 * @param actor 发送者
 * @returns 命中的名单项
 */
export function allowedSender(settings: GateSettings, actor: GateTrigger['actor']): AllowedEntry | undefined {
  return settings.sources[actor.source]?.allowed?.find((entry) => sameName(entry.id, actor.id));
}

/**
 * 查机器人名单。
 * @param settings 策略配置
 * @param actor 发送者
 * @returns 命中的机器人项
 */
export function listedBot(settings: GateSettings, actor: GateTrigger['actor']): AllowedEntry | undefined {
  return settings.sources[actor.source]?.bots?.find((entry) => sameName(entry.id, actor.id));
}

/**
 * 是否至少一个 Source 配了白名单（用于「白名单为空」问题项）。
 * @param settings 策略配置
 * @returns 是否存在任一非空白名单
 */
export function anyoneAllowed(settings: GateSettings): boolean {
  return Object.values(settings.sources).some((part) => (part.allowed ?? []).length > 0);
}

/**
 * 按「是否在名单 + 是否寻址」选准入表单元格。
 * info 在名单且寻址时直接 explicit，不查表；其余三种组合各对应一格。
 * @param allowed 是否在名单
 * @param addressed 是否寻址
 * @returns 单元格
 */
export function admissionCell(allowed: boolean, addressed: boolean): AdmissionCell {
  if (allowed) {
    return addressed ? 'unlistedAddressed' : 'listedUnaddressed';
  }
  return addressed ? 'unlistedAddressed' : 'unlistedUnassigned';
}

/**
 * 取准入表取值（行未配置时回落默认值）。
 * @param settings 策略配置
 * @param source Source 类别
 * @param row 准入表行键
 * @param cell 单元格
 * @returns 取值
 */
export function admissionOf(
  settings: GateSettings,
  source: string,
  row: string | undefined,
  cell: AdmissionCell,
): Admission {
  const configured = row === undefined ? undefined : settings.sources[source]?.admission?.[row]?.[cell];
  return configured ?? ADMISSION_DEFAULTS[cell];
}

/** gate 调用所需的 Thread 上下文 */
export interface GateContext {
  /** 该 Thread 上是否已有工单（排除仅上下文订阅） */
  participating: boolean;
}

/** gate 函数签名 */
export type Gate = (trigger: GateTrigger, context: GateContext) => GateResult;

/**
 * 构造 gate：闭包持有策略配置与接收范围解析函数。
 * @param settings 策略配置
 * @param scopeOf 解析某 Trigger 的接收范围
 * @returns gate 函数
 */
export function createGate(
  settings: GateSettings,
  scopeOf: (trigger: GateTrigger) => GateScope,
): Gate {
  /** 不接纳结果 */
  const refuse = (reason: GateReason): GateResult => ({ admissible: false, reason });

  /**
   * 非人发送（机器人 / CI）的准入：只走机器人名单与准入表，永不 explicit。
   * @param trigger 触发
   * @returns 判定结果
   */
  const machineGate = (trigger: GateTrigger): GateResult => {
    const bot = trigger.actor.id ? listedBot(settings, trigger.actor) : undefined;
    // info 有人发送但不在机器人名单：一律不接纳
    if (trigger.actor.id && !bot) {
      return refuse('not_human');
    }
    const scope = scopeOf(trigger);
    // info 不在监听范围，或该范围只收 @ 消息而本条未寻址
    if (!scope.listened || !(trigger.addressed || scope.observed)) {
      return refuse('not_human');
    }
    const recorded: GateBasis = {
      source: trigger.source,
      scope: trigger.meta,
      ...(scope.row === undefined ? {} : { row: scope.row }),
      ...(trigger.addressed ? { addressed: trigger.addressed } : {}),
      via: 'admission',
    };
    if (bot) {
      if (settings.acceptMode === 'off') {
        return refuse('admission_ignored');
      }
      return {
        admissible: true,
        strength: 'inferred',
        basis: {
          ...recorded,
          via: 'bot',
          sender: senderName(bot),
          observation: { mode: settings.acceptMode },
        },
      };
    }
    // info 无发送者的系统/CI 事件：只看 ciResult 单元格
    const cell = 'ciResult' as const;
    if (admissionOf(settings, trigger.source, scope.row, cell) !== 'inferred' || settings.acceptMode === 'off') {
      return refuse('admission_ignored');
    }
    return {
      admissible: true,
      strength: 'inferred',
      basis: { ...recorded, cell, observation: { mode: settings.acceptMode } },
    };
  };

  /**
   * 人发消息的准入：白名单直接 explicit，未寻址只走准入表，Thread 跟进绕过表格。
   * @param trigger 触发
   * @param context Thread 上下文
   * @returns 判定结果
   */
  const humanGate = (trigger: GateTrigger, context: GateContext): GateResult => {
    const allowed = allowedSender(settings, trigger.actor);
    const scope = scopeOf(trigger);
    const row = scope.listened ? scope.row : undefined;
    const recorded = {
      source: trigger.source,
      scope: trigger.meta,
      ...(row === undefined ? {} : { row }),
      ...(allowed ? { sender: senderName(allowed) } : {}),
    };
    // info 白名单上的人直接寻址：最明确的一档，不查表
    if (allowed && trigger.addressed) {
      return {
        admissible: true,
        strength: 'explicit',
        basis: { ...recorded, via: 'addressed', addressed: trigger.addressed },
      };
    }
    const cell = admissionCell(Boolean(allowed), Boolean(trigger.addressed));
    // info 未寻址消息只有在「该范围接收全部消息」时才适用准入表
    const receivable = Boolean(trigger.addressed) || (scope.listened && scope.observed);
    const admission: Admission = receivable ? admissionOf(settings, trigger.source, row, cell) : 'ignore';
    const basis: GateBasis = {
      ...recorded,
      via: 'admission',
      cell,
      ...(trigger.addressed ? { addressed: trigger.addressed } : {}),
    };
    // info 显式放宽的单元格优先于 Thread 跟进，避免跟进把明确请求降级
    if (admission === 'explicit') {
      return { admissible: true, strength: 'explicit', basis };
    }
    // info 私聊 Thread 只属于一个人（他人无权跟进）；跟进要求 accept 模式非 off 或发送者在名单
    const followupEligible =
      !(trigger.addressed === 'direct' && !allowed) && (Boolean(allowed) || settings.acceptMode !== 'off');
    if (followupEligible && context.participating) {
      return {
        admissible: true,
        strength: allowed ? 'explicit' : 'inferred',
        basis: { ...recorded, via: 'followup' },
      };
    }
    if (admission === 'inferred' && settings.acceptMode !== 'off') {
      return {
        admissible: true,
        strength: 'inferred',
        basis: { ...basis, observation: { mode: settings.acceptMode } },
      };
    }
    if (!allowed) {
      return refuse('not_a_member');
    }
    return refuse(receivable && admission === 'ignore' ? 'admission_ignored' : 'no_mention');
  };

  return (trigger, context) => (trigger.human ? humanGate(trigger, context) : machineGate(trigger));
}
