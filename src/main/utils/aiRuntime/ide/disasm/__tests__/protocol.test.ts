/** @jest-environment node */

import { DisasmProtocolError } from '../errors';
import {
  formatDatabaseHandle,
  parseDatabaseHandle,
  parseDisasmUnitParams,
  parseHostRequest,
  parseHostResponse,
  parseHostStatus,
  parseRetainedReference,
} from '../protocol';

const INSTANCE = '123e4567-e89b-12d3-a456-426614174000';

describe('数据库句柄', () => {
  it('往返编码保持后端、id 与实例', () => {
    const handle = formatDatabaseHandle({ backend: 'ghidra', id: 'abc-123', instance: INSTANCE });
    expect(handle).toBe(`dsm://ghidra/abc-123/${INSTANCE}`);
    expect(parseDatabaseHandle(handle)).toEqual({
      backend: 'ghidra',
      id: 'abc-123',
      instance: INSTANCE,
    });
  });

  it('普通路径返回 undefined', () => {
    expect(parseDatabaseHandle('/tmp/a.i64')).toBeUndefined();
  });

  it('非法句柄抛协议错误', () => {
    expect(() => parseDatabaseHandle('dsm://nope/a/' + INSTANCE)).toThrow(DisasmProtocolError);
    expect(() => parseDatabaseHandle('dsm://ida/id-not-uuid/x')).toThrow(DisasmProtocolError);
    expect(() => parseDatabaseHandle('dsm://ida')).toThrow(DisasmProtocolError);
  });
});

describe('host 请求与响应', () => {
  it('解析 call 帧', () => {
    const request = parseHostRequest(
      JSON.stringify({ id: 3, op: 'call', method: 'view', params: { kind: 'overview' }, timeoutMs: 5 }),
    );
    expect(request).toEqual({
      id: 3,
      op: 'call',
      method: 'view',
      params: { kind: 'overview' },
      timeoutMs: 5,
    });
  });

  it('解析 retain/release/close 帧', () => {
    expect(parseHostRequest('{"id":1,"op":"retain","handle":"dsm://ida/a/b"}')).toEqual({
      id: 1,
      op: 'retain',
      handle: 'dsm://ida/a/b',
    });
    expect(parseHostRequest('{"id":2,"op":"release","lease":"l","save":true}')).toEqual({
      id: 2,
      op: 'release',
      lease: 'l',
      save: true,
    });
    expect(parseHostRequest('{"id":4,"op":"close","save":false}')).toEqual({
      id: 4,
      op: 'close',
      save: false,
    });
  });

  it('拒绝未知方法与非法字段', () => {
    expect(() => parseHostRequest('{"id":1,"op":"call","method":"nope","params":{}}')).toThrow(
      DisasmProtocolError,
    );
    expect(() => parseHostRequest('{"id":1,"op":"call","method":"view"}')).toThrow(
      DisasmProtocolError,
    );
    expect(() => parseHostRequest('not json')).toThrow(DisasmProtocolError);
    expect(() => parseHostRequest('{"id":"x","op":"status"}')).toThrow(DisasmProtocolError);
  });

  it('解析成功与失败响应', () => {
    expect(parseHostResponse('{"id":1,"ok":true,"result":{"a":1}}')).toEqual({
      id: 1,
      ok: true,
      result: { a: 1 },
    });
    expect(parseHostResponse('{"id":2,"ok":false,"error":"boom","gone":true}')).toEqual({
      id: 2,
      ok: false,
      error: 'boom',
      gone: true,
    });
    expect(() => parseHostResponse('{"id":3,"ok":"yes"}')).toThrow(DisasmProtocolError);
  });
});

describe('状态与租约校验', () => {
  it('校验 status 结构', () => {
    const status = parseHostStatus({
      id: 'db',
      ref: '/tmp/a',
      handle: `dsm://ida/db/${INSTANCE}`,
      references: 1,
      idbPath: '/tmp/a.i64',
      info: { module: 'a', format: 'ELF', arch: 'x86_64', bitness: 64 },
      state: 'open',
      busy: false,
      lastUsed: 10,
      current: null,
      dirty: false,
    });
    expect(status.state).toBe('open');
    expect(status.info.bitness).toBe(64);
  });

  it('非法状态被拒绝', () => {
    expect(() => parseHostStatus({ state: 'nope' })).toThrow(DisasmProtocolError);
    expect(() => parseRetainedReference({ lease: 'l' })).toThrow(DisasmProtocolError);
  });

  it('校验单元参数', () => {
    const params = parseDisasmUnitParams({
      backend: 'ida',
      loc: { id: 'db' },
      runtime: { command: 'python', baseArgs: ['-u', 'w.py'], env: { A: '1', B: 2 } },
      idleCloseMs: 1000,
      maxOpen: 2,
    });
    expect(params.backend).toBe('ida');
    expect(params.runtime.baseArgs).toEqual(['-u', 'w.py']);
    expect(params.runtime.env).toEqual({ A: '1' });
    expect(() =>
      parseDisasmUnitParams({ backend: 'nope', loc: {}, runtime: {}, idleCloseMs: 0, maxOpen: 1 }),
    ).toThrow(DisasmProtocolError);
  });
});
