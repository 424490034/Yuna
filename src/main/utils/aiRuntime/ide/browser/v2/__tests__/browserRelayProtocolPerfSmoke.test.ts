/**
 * @jest-environment node
 */
/**
 * Browser Relay v2 协议性能冒烟
 *
 * 覆盖：原生消息帧编解码、超长行分片重组、RPC 请求形状校验，
 * 全部走真实协议实现，并校验往返结果完整。
 */

import {
  assertPerfBudget,
  assertPerfScaling,
  bestPerfSync,
  evaluatePerfBudget,
  evaluatePerfScaling,
} from '../../../../perf/perfBudgetCore';
import {
  NativeMessageDecoder,
  RelayChunkAssembler,
  encodeNativeMessageFrame,
  isRelayRpcRequest,
  splitRelayLine,
} from '../protocol';

/** 单用例超时上限（大分片编解码） */
jest.setTimeout(30_000);

/** 计时取样次数 */
const BEST_ATTEMPTS = 3;

/** 帧编解码规模（小） */
const SMALL_FRAMES = 1_000;

/** 帧编解码规模（大） */
const LARGE_FRAMES = 5_000;

/** 超长 relay 行字符数（约 2MB） */
const LARGE_LINE_CHARS = 2_000_000;

/** 帧编码预算（毫秒） */
const ENCODE_BUDGET_MS = 2_000;

/** 帧解码预算（毫秒） */
const DECODE_BUDGET_MS = 2_000;

/** 分片重组预算（毫秒） */
const CHUNK_BUDGET_MS = 3_000;

/** RPC 校验预算（毫秒） */
const VALIDATE_BUDGET_MS = 1_000;

/** 规模放大后每帧解码成本允许倍数 */
const MAX_PER_UNIT_RATIO = 4;

/** 构造指定数量的原生消息帧载荷 */
function buildMessages(count: number): unknown[] {
  return Array.from({ length: count }, (_, index) => ({
    t: 'relay',
    line: JSON.stringify({ t: 'rpcResult', id: index, ok: true }),
  }));
}

/** 把多条消息编码为连续帧 */
function encodeFrames(count: number): Uint8Array[] {
  return buildMessages(count).map((message) => encodeNativeMessageFrame(message));
}

/** 编码并解码指定数量的帧，返回解析条数 */
function roundTripFrames(count: number): number {
  const frames = encodeFrames(count);
  const total = frames.reduce((sum, frame) => sum + frame.byteLength, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const frame of frames) {
    joined.set(frame, offset);
    offset += frame.byteLength;
  }
  const decoder = new NativeMessageDecoder();
  return decoder.push(joined).length;
}

/** 超长行分片后重组 */
function splitAndReassemble(line: string): string {
  const assembler = new RelayChunkAssembler();
  let restored = '';
  for (const frame of splitRelayLine('relay', line, 11)) {
    if (frame.t !== 'chunk') {
      throw new Error('分片结果出现非分片帧');
    }
    const value = assembler.push(frame);
    if (value !== null) {
      restored = value;
    }
  }
  return restored;
}

/** 校验 RPC 形状的次数 */
function validateRpcBatch(count: number): number {
  let accepted = 0;
  for (let index = 0; index < count; index += 1) {
    // info 奇偶交替合法与非法形状，确保校验函数走完整分支
    const message =
      index % 2 === 0
        ? { op: 'send', tabId: index, method: 'Runtime.enable' }
        : { op: 'send', tabId: index };
    if (isRelayRpcRequest(message)) {
      accepted += 1;
    }
  }
  return accepted;
}

describe('Browser Relay v2 协议性能冒烟', () => {
  it('大规模原生帧编码在预算内且帧数完整', () => {
    const measured = bestPerfSync(() => encodeFrames(LARGE_FRAMES).length, BEST_ATTEMPTS);
    expect(measured.result).toBe(LARGE_FRAMES);
    assertPerfBudget(
      evaluatePerfBudget({
        label: `原生帧编码 ${LARGE_FRAMES} 条`,
        durationMs: measured.durationMs,
        budgetMs: ENCODE_BUDGET_MS,
      }),
    );
  });

  it('大规模原生帧解码在预算内且消息数完整', () => {
    const measured = bestPerfSync(() => roundTripFrames(LARGE_FRAMES), BEST_ATTEMPTS);
    expect(measured.result).toBe(LARGE_FRAMES);
    assertPerfBudget(
      evaluatePerfBudget({
        label: `原生帧解码 ${LARGE_FRAMES} 条`,
        durationMs: measured.durationMs,
        budgetMs: DECODE_BUDGET_MS,
      }),
    );
  });

  it('超长 relay 行分片重组在预算内且内容一致', () => {
    const line = 'x'.repeat(LARGE_LINE_CHARS);
    const measured = bestPerfSync(() => splitAndReassemble(line), BEST_ATTEMPTS);
    expect(measured.result).toBe(line);
    assertPerfBudget(
      evaluatePerfBudget({
        label: `超长行分片重组 ${LARGE_LINE_CHARS} 字符`,
        durationMs: measured.durationMs,
        budgetMs: CHUNK_BUDGET_MS,
      }),
    );
  });

  it('RPC 形状校验在预算内且结果确定', () => {
    const measured = bestPerfSync(() => validateRpcBatch(LARGE_FRAMES), BEST_ATTEMPTS);
    expect(measured.result).toBe(LARGE_FRAMES / 2);
    assertPerfBudget(
      evaluatePerfBudget({
        label: `RPC 形状校验 ${LARGE_FRAMES} 条`,
        durationMs: measured.durationMs,
        budgetMs: VALIDATE_BUDGET_MS,
      }),
    );
  });

  it('帧解码规模放大后单位成本不退化', () => {
    const small = bestPerfSync(() => roundTripFrames(SMALL_FRAMES), BEST_ATTEMPTS);
    const large = bestPerfSync(() => roundTripFrames(LARGE_FRAMES), BEST_ATTEMPTS);
    assertPerfScaling(
      evaluatePerfScaling({
        label: '原生帧解码规模',
        smallDurationMs: small.durationMs,
        smallUnits: SMALL_FRAMES,
        largeDurationMs: large.durationMs,
        largeUnits: LARGE_FRAMES,
        maxPerUnitRatio: MAX_PER_UNIT_RATIO,
      }),
    );
  });
});
