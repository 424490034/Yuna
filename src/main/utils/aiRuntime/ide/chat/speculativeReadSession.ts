/**
 * speculativeReadSession — 推测读流式会话
 *
 * 会话随单轮流式响应创建：参数增量阶段从部分 JSON 增量提取路径字段，满足"仅路径字段"时
 * 提前登记候选（并发受控启动暂存执行）；tool-call 落定时以最终参数对账，指纹漂移即丢弃；
 * 流结束/中止时关闭（未认领候选全部丢弃）。
 * 注册表：工具集构建末端登记绑定（含宿主），会话按线程键取用——仅主流会话开启推测；
 * 子代理工具集不登记（无对应会话），其工具执行自然直通常规路径。
 */

import { canonicalJson } from './speculativeExecutionCore';
import {
  SpeculativeOperationCoordinator,
  type SpeculativeExecutionTelemetry,
} from './speculativeExecutionCore';
import type { SpeculativeOperationHost } from './speculativeExecutionCore';
import type { SpeculativeReadToolBinding } from './speculativeReadToolBinding';

/** 线程推测键（子代理带 agentId 区分；无线程标识返回空串表示不可用） */
export function speculativeReadCoordinatorKey(
  threadId?: string,
  agentId?: string,
): string {
  if (!threadId) {
    return '';
  }
  return agentId ? `${threadId}\u0001${agentId}` : threadId;
}

/** 工具集侧登记项（绑定 + 宿主） */
export interface SpeculativeReadSetup {
  bindings: Map<string, SpeculativeReadToolBinding>;
  host: SpeculativeOperationHost;
}

/** 已登记的工具集（键 → 登记项；同键重建覆盖） */
const setups = new Map<string, SpeculativeReadSetup>();

/** 活跃协调器（键 → 协调器；会话开启时挂载、关闭时摘除） */
const activeCoordinators = new Map<string, SpeculativeOperationCoordinator>();

/** 登记工具集推测读配置（工具集构建末端调用；键相同时覆盖） */
export function registerSpeculativeReadSetup(key: string, setup: SpeculativeReadSetup): void {
  if (!key) {
    return;
  }
  setups.set(key, setup);
}

/** 摘除工具集推测读配置（测试/缓存清理用） */
export function clearSpeculativeReadSetups(): void {
  setups.clear();
}

/** 取当前活跃协调器（认领包装查询入口） */
export function getActiveSpeculativeCoordinator(
  key: string,
): SpeculativeOperationCoordinator | undefined {
  return activeCoordinators.get(key);
}

/** 清空活跃协调器（测试/异常兜底用；正常路径由会话关闭摘除） */
export function clearActiveSpeculativeCoordinators(): void {
  activeCoordinators.clear();
}

/** 会话开启入参 */
export interface SpeculativeReadSessionOptions {
  key: string;
  enabled: boolean;
  maxInFlight?: number;
  signal?: AbortSignal;
  onTelemetry?: (event: SpeculativeExecutionTelemetry) => void;
}

/** 推测读会话（事件喂入 + 关闭） */
export interface SpeculativeReadSession {
  onToolInputStart: (toolCallId?: string, toolName?: string) => void;
  onToolInputDelta: (toolCallId?: string, delta?: string) => void;
  onToolCallFinal: (toolCallId?: string, toolName?: string, args?: unknown) => void;
  close: (reason: string) => void;
}

/** 参数累积槽（单次工具调用） */
interface ReadAccumulator {
  toolName: string;
  raw: string;
  argsJson?: string;
  admitted: boolean;
  complex: boolean;
}

/**
 * 从部分 JSON 中提取字符串字段值（要求闭引号已到齐；转义经 JSON 反序列化还原）
 * @param rawJson 累积的部分 JSON 文本
 * @param key 目标字段名
 * @returns 字段值或 undefined（未到达/解析失败）
 */
export function extractPartialJsonString(
  rawJson: string,
  key: string,
): string | undefined {
  const pattern = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`);
  const matched = pattern.exec(rawJson);
  if (!matched) {
    return undefined;
  }
  try {
    return JSON.parse(`"${matched[1]}"`) as string;
  } catch {
    return undefined;
  }
}

/** 列出部分 JSON 中已出现的字段名（路径值内伪键不会误判：转义反斜杠不参与匹配） */
function listPartialJsonKeys(rawJson: string): string[] {
  const keys: string[] = [];
  const pattern = /"([^"\\]+)"\s*:/g;
  let matched = pattern.exec(rawJson);
  while (matched) {
    keys.push(matched[1]);
    matched = pattern.exec(rawJson);
  }
  return keys;
}

/**
 * 开启推测读会话（未启用/无线程键/无登记绑定返回 undefined；中止信号自动关闭）
 * @param options 会话入参（键/开关/并发/中止信号/遥测）
 * @returns 会话或 undefined
 */
export function openSpeculativeReadSession(
  options: SpeculativeReadSessionOptions,
): SpeculativeReadSession | undefined {
  const { key, enabled, maxInFlight, signal, onTelemetry } = options;
  if (!enabled || !key) {
    return undefined;
  }
  const setup = setups.get(key);
  if (!setup) {
    return undefined;
  }
  const coordinator = new SpeculativeOperationCoordinator({
    maxInFlight,
    host: setup.host,
    onTelemetry,
  });
  activeCoordinators.set(key, coordinator);
  const accumulators = new Map<string, ReadAccumulator>();
  let closed = false;
  const close = (reason: string): void => {
    if (closed) {
      return;
    }
    closed = true;
    coordinator.close(reason);
    accumulators.clear();
    if (activeCoordinators.get(key) === coordinator) {
      activeCoordinators.delete(key);
    }
  };
  signal?.addEventListener('abort', () => close('aborted'), { once: true });
  return {
    onToolInputStart: (toolCallId?: string, toolName?: string): void => {
      if (closed || !toolCallId || !toolName) {
        return;
      }
      if (!setup.bindings.has(toolName)) {
        return;
      }
      accumulators.set(toolCallId, {
        toolName,
        raw: '',
        admitted: false,
        complex: false,
      });
    },
    onToolInputDelta: (toolCallId?: string, delta?: string): void => {
      if (closed || !toolCallId || !delta) {
        return;
      }
      const accumulator = accumulators.get(toolCallId);
      if (!accumulator || accumulator.complex) {
        return;
      }
      accumulator.raw += delta;
      if (accumulator.admitted) {
        return;
      }
      const binding = setup.bindings.get(accumulator.toolName);
      if (!binding) {
        return;
      }
      // info 复杂参数防线：部分 JSON 出现非路径字段即放弃预判（分页/大纲等整读不适格）
      const keys = listPartialJsonKeys(accumulator.raw);
      if (keys.some((jsonKey) => jsonKey !== binding.pathKey)) {
        accumulator.complex = true;
        return;
      }
      const value = extractPartialJsonString(accumulator.raw, binding.pathKey);
      if (value === undefined) {
        return;
      }
      const args: Record<string, unknown> = { [binding.pathKey]: value };
      const assessment = binding.policy.assess(args);
      if (!assessment.eligible) {
        accumulator.complex = true;
        return;
      }
      accumulator.admitted = true;
      accumulator.argsJson = canonicalJson(args);
      void coordinator
        .admit({
          candidateId: toolCallId,
          toolName: accumulator.toolName,
          args,
          assessment,
          policy: binding.policy,
        })
        .catch(() => {
          /* 登记失败静默：分发接缝自然回退常规执行 */
        });
    },
    onToolCallFinal: (toolCallId?: string, _toolName?: string, args?: unknown): void => {
      if (closed || !toolCallId) {
        return;
      }
      const accumulator = accumulators.get(toolCallId);
      if (!accumulator) {
        return;
      }
      accumulators.delete(toolCallId);
      // info 最终参数对账：与入队指纹漂移即丢弃（认领侧仍有第二道指纹校验）
      if (accumulator.admitted && accumulator.argsJson) {
        const finalArgs =
          args && typeof args === 'object' ? (args as Record<string, unknown>) : {};
        if (canonicalJson(finalArgs) !== accumulator.argsJson) {
          coordinator.discard(toolCallId, 'final_call_changed');
        }
      }
    },
    close,
  };
}
