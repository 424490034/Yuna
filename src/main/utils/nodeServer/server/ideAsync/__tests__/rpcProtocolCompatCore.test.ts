/**
 * RPC 协议增量兼容核心测试：
 * - 未知事件/未知字段不抛错，按忽略处理；
 * - bash movedCwd/errexit 宽容读取与事件透传；
 * - queue liveSteered 窄化计数；
 * - 中止 detachTools 与 cancelled 区分；
 * - rewind 新会话语义模式。
 */

import {
  countLiveSteered,
  readBashResultFields,
  readBashResultFieldsFromEvent,
  readRpcAsyncSettlement,
  resolveAbortToolDisposition,
  resolveRewindMode,
} from '../rpcProtocolCompatCore';

describe('未知事件与未知字段防御', () => {
  it('非对象/未知形状的事件安全返回空结算，不抛错', () => {
    expect(readRpcAsyncSettlement(null)).toBeNull();
    expect(readRpcAsyncSettlement(undefined)).toBeNull();
    expect(readRpcAsyncSettlement('future-event')).toBeNull();
    expect(readRpcAsyncSettlement([])).toBeNull();
    expect(readRpcAsyncSettlement({})).toBeNull();
    expect(readRpcAsyncSettlement({ status: 42 })).toBeNull();
  });

  it('未知事件类型不会被误判为已知结算', () => {
    expect(readRpcAsyncSettlement({ type: 'config_warnings_changed' })).toBeNull();
    expect(readRpcAsyncSettlement({ status: 'paused' })).toBeNull();
  });

  it('cancelled 与 failed 区分为独立结算状态', () => {
    expect(readRpcAsyncSettlement({ status: 'cancelled' })).toBe('cancelled');
    expect(readRpcAsyncSettlement({ status: 'failed' })).toBe('failed');
    expect(readRpcAsyncSettlement({ status: 'completed' })).toBe('completed');
  });
});

describe('bash movedCwd/errexit 字段', () => {
  it('仅 true 时透出，false/缺失/非布尔一律忽略', () => {
    expect(readBashResultFields({ movedCwd: true, errexit: true })).toEqual({
      movedCwd: true,
      errexit: true,
    });
    expect(readBashResultFields({ movedCwd: false, errexit: 'yes' })).toEqual({});
    expect(readBashResultFields(undefined)).toEqual({});
    expect(readBashResultFields('not-object')).toEqual({});
  });

  it('兼容字段直接挂载与 rawOutput/result 子对象两种形状', () => {
    expect(readBashResultFieldsFromEvent({ movedCwd: true })).toEqual({ movedCwd: true });
    expect(readBashResultFieldsFromEvent({ rawOutput: { errexit: true } })).toEqual({
      errexit: true,
    });
    expect(readBashResultFieldsFromEvent({ result: { movedCwd: true, errexit: true } })).toEqual({
      movedCwd: true,
      errexit: true,
    });
    expect(readBashResultFieldsFromEvent(null)).toEqual({});
  });
});

describe('queue liveSteered 窄化计数', () => {
  it('只统计队首连续 promoted 条数', () => {
    expect(
      countLiveSteered([
        { status: 'promoted' },
        { status: 'promoted' },
        { status: 'queued' },
        { status: 'promoted' },
      ]),
    ).toBe(2);
    expect(countLiveSteered([{ status: 'queued' }])).toBe(0);
    expect(countLiveSteered([])).toBe(0);
  });

  it('脏数据不崩溃并按 0 处理', () => {
    expect(countLiveSteered(null)).toBe(0);
    expect(countLiveSteered('queue')).toBe(0);
    expect(countLiveSteered([null, { status: 'promoted' }])).toBe(0);
  });
});

describe('中止工具处置', () => {
  it('detachTools=true 时转后台，不再按取消收口', () => {
    expect(resolveAbortToolDisposition({ detachTools: true })).toEqual({
      detachTools: true,
      cancelled: false,
    });
  });

  it('缺省/未知载荷保持取消语义', () => {
    expect(resolveAbortToolDisposition({})).toEqual({ detachTools: false, cancelled: true });
    expect(resolveAbortToolDisposition(null)).toEqual({ detachTools: false, cancelled: true });
    expect(resolveAbortToolDisposition({ detachTools: 'yes' })).toEqual({
      detachTools: false,
      cancelled: true,
    });
  });
});

describe('rewind 新会话语义', () => {
  it('newSession=true 走新会话，缺省保持分支内回退', () => {
    expect(resolveRewindMode({ newSession: true })).toBe('new-session');
    expect(resolveRewindMode({})).toBe('branch');
    expect(resolveRewindMode({ newSession: 'true' })).toBe('branch');
    expect(resolveRewindMode(null)).toBe('branch');
  });
});
