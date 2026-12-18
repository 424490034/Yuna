// info IDE worker JSONL RPC 协议层测试：帧编解码、粘包/半包、损坏行、超限、类型守卫

import {
  encodeOmpFrame,
  isMainToWorkerFrame,
  isIdeCapabilityToolName,
  isIdeToolName,
  isWorkerToMainFrame,
  IDE_CAPABILITY_TOOL_NAMES,
  IDE_TOOL_MAX_FRAME_CHARS,
  IDE_TOOL_NAMES,
  IdeToolJsonlParser,
  type IdeToolWorkerToMainFrame,
} from '../protocol';

// info 构造一条合法的 worker → 主进程 ok 帧
function makeOkFrame(id: number): IdeToolWorkerToMainFrame {
  return { type: 'ok', id, result: { content: [{ type: 'text', text: 'done' }] } };
}

describe('encodeOmpFrame', () => {
  it('输出单行 JSON 且以换行结尾', () => {
    const line = encodeOmpFrame({ op: 'ping', id: 1 });
    expect(line.endsWith('\n')).toBe(true);
    expect(line.split('\n')).toHaveLength(2); // 正文 + 结尾换行产生的空串
    expect(JSON.parse(line)).toEqual({ op: 'ping', id: 1 });
  });

  it('参数中的换行与中文被转义，不产生裸换行', () => {
    const line = encodeOmpFrame({
      op: 'call',
      id: 2,
      sessionKey: 's1',
      cwd: 'D:\\工作区',
      tool: 'read',
      params: { path: 'a\nb.txt' },
    });
    expect(line.split('\n')).toHaveLength(2);
    const frame = JSON.parse(line) as { params: { path: string }; cwd: string };
    expect(frame.params.path).toBe('a\nb.txt');
    expect(frame.cwd).toBe('D:\\工作区');
  });

  it('行/段分隔符被转义，一帧仍是单行并可 round-trip', () => {
    const text = 'N:"\u0085",L:"\u2028",P:"\u2029"';
    const line = encodeOmpFrame({ op: 'ping', id: 4, note: text });
    // info Python str.splitlines 的行边界语义
    expect(`${line}`.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/)).toHaveLength(2);
    expect(JSON.parse(line)).toEqual({ op: 'ping', id: 4, note: text });
  });

  it('超过帧大小上限时抛错（fail-loud）', () => {
    const big = { op: 'ping', id: 3, payload: 'x'.repeat(IDE_TOOL_MAX_FRAME_CHARS) };
    expect(() => encodeOmpFrame(big)).toThrow();
  });
});

describe('IdeToolJsonlParser', () => {
  it('解析单帧', () => {
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>();
    const frames = parser.push(encodeOmpFrame(makeOkFrame(1)));
    expect(frames).toHaveLength(1);
    expect(frames[0]).toEqual({ type: 'ok', id: 1, result: { content: [{ type: 'text', text: 'done' }] } });
  });

  it('粘包：一个 chunk 携带两帧', () => {
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>();
    const frames = parser.push(encodeOmpFrame(makeOkFrame(1)) + encodeOmpFrame(makeOkFrame(2)));
    expect(frames).toHaveLength(2);
    expect(frames.map((f) => (f as { id: number }).id)).toEqual([1, 2]);
  });

  it('半包：分片推送后补全', () => {
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>();
    const full = encodeOmpFrame(makeOkFrame(7));
    const cut = Math.floor(full.length / 2);
    expect(parser.push(full.slice(0, cut))).toHaveLength(0);
    const frames = parser.push(full.slice(cut));
    expect(frames).toHaveLength(1);
    expect((frames[0] as { id: number }).id).toBe(7);
  });

  it('容忍 \\r\\n 行结尾', () => {
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>();
    const frames = parser.push(encodeOmpFrame(makeOkFrame(1)).replace('\n', '\r\n'));
    expect(frames).toHaveLength(1);
  });

  it('损坏行跳过并回调 onCorrupt，不影响后续帧', () => {
    const corrupt: string[] = [];
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>((reason) => corrupt.push(reason));
    const input = `不是JSON\n${encodeOmpFrame(makeOkFrame(5))}`;
    const frames = parser.push(input);
    expect(frames).toHaveLength(1);
    expect((frames[0] as { id: number }).id).toBe(5);
    expect(corrupt).toHaveLength(1);
  });

  it('非对象 JSON 行视为损坏', () => {
    const corrupt: string[] = [];
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>(() => corrupt.push('bad'));
    const frames = parser.push('"just a string"\n');
    expect(frames).toHaveLength(0);
    expect(corrupt).toHaveLength(1);
  });

  it('超限残帧清空缓冲并回调 onCorrupt', () => {
    const corrupt: string[] = [];
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>(() => corrupt.push('too-big'));
    // info 构造超过上限但无换行的残帧
    parser.push('x'.repeat(IDE_TOOL_MAX_FRAME_CHARS + 1));
    expect(corrupt).toHaveLength(1);
    // info 缓冲已清空，后续帧正常解析
    const frames = parser.push(encodeOmpFrame(makeOkFrame(9)));
    expect(frames).toHaveLength(1);
  });

  it('flush 将残留残帧按损坏处理', () => {
    const corrupt: string[] = [];
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>(() => corrupt.push('leftover'));
    parser.push('{"type":"ok","id":1');
    expect(parser.flush()).toHaveLength(0);
    expect(corrupt).toHaveLength(1);
    expect(parser.flush()).toHaveLength(0); // 二次 flush 无副作用
  });
});

describe('类型守卫', () => {
  it('isIdeToolName 仅放行白名单工具', () => {
    expect(isIdeToolName('read')).toBe(true);
    expect(isIdeToolName('edit')).toBe(true);
    expect(isIdeToolName('nope_tool')).toBe(false);
    expect(isIdeToolName(42)).toBe(false);
  });

  /** debug 已列入白名单（DAP 工具放行） */
  it('includes debug in IDE_TOOL_NAMES', () => {
    expect(IDE_TOOL_NAMES).toContain('debug');
    expect(isIdeToolName('debug')).toBe(true);
  });

  it('能力工具名与常驻套件白名单分离', () => {
    expect(IDE_CAPABILITY_TOOL_NAMES).toEqual(['browser']);
    expect(isIdeToolName('browser')).toBe(false);
    expect(isIdeToolName('computer')).toBe(false);
    expect(isIdeCapabilityToolName('browser')).toBe(true);
    expect(isIdeCapabilityToolName('computer')).toBe(false);
    expect(isIdeCapabilityToolName('read')).toBe(false);
    expect(isIdeCapabilityToolName(42)).toBe(false);
  });

  it('call 帧接受能力工具名', () => {
    const frame = {
      op: 'call',
      id: 1,
      sessionKey: 's',
      cwd: 'C:/tmp',
      tool: 'browser',
      params: { action: 'tabs' },
    };
    expect(isMainToWorkerFrame(frame)).toBe(true);
  });

  it('call 帧接受强制内置浏览器标记', () => {
    expect(
      isMainToWorkerFrame({
        op: 'call',
        id: 2,
        sessionKey: 's',
        cwd: 'D:\\w',
        tool: 'browser',
        params: { action: 'status' },
        forceBuiltinBrowser: true,
      }),
    ).toBe(true);
  });

  it('worker 反向主机请求帧按关键字段校验', () => {
    const frame = {
      type: 'host-invoke',
      id: 3,
      invokeId: 'browser-1',
      sessionKey: 's',
      target: 'builtin',
      request: { action: 'snapshot' },
      preferences: { relayBrowser: 'chrome', useDedicatedProfile: false },
    };
    expect(isWorkerToMainFrame(frame)).toBe(true);
    expect(
      isWorkerToMainFrame({
        type: 'host-invoke-result',
        invokeId: 'browser-1',
        ok: true,
        result: { content: [] },
      }),
    ).toBe(true);
    expect(
      isWorkerToMainFrame({
        type: 'host-invoke-result',
        invokeId: 'browser-1',
        ok: false,
        error: 'engine missing',
      }),
    ).toBe(true);
    expect(isWorkerToMainFrame({ ...frame, target: 'desktop' })).toBe(false);
    expect(isWorkerToMainFrame({ ...frame, preferences: { relayBrowser: 'chrome' } })).toBe(false);
    expect(isWorkerToMainFrame({ type: 'host-invoke-result', id: 3, ok: true })).toBe(false);
    expect(
      isWorkerToMainFrame({
        type: 'host-invoke-result',
        invokeId: 'browser-1',
        ok: false,
      }),
    ).toBe(false);
  });

  it('describe 帧接受能力工具名', () => {
    expect(isMainToWorkerFrame({ op: 'describe', id: 2, tool: 'browser' })).toBe(true);
    expect(isMainToWorkerFrame({ op: 'describe', id: 3, tool: 'computer' })).toBe(false);
    expect(isMainToWorkerFrame({ op: 'describe', id: 4, tool: 'nope_tool' })).toBe(false);
  });

  it('isWorkerToMainFrame 按帧 type 判别', () => {
    expect(isWorkerToMainFrame(makeOkFrame(1))).toBe(true);
    expect(isWorkerToMainFrame({ type: 'ready', ideToolVersion: '1', tools: [] })).toBe(true);
    expect(isWorkerToMainFrame({ type: 'error', id: 1, code: 'TIMEOUT', message: 'x', recoverable: true })).toBe(true);
    expect(isWorkerToMainFrame({ op: 'call', id: 1 })).toBe(false);
    expect(isWorkerToMainFrame('nope')).toBe(false);
    expect(isWorkerToMainFrame(null)).toBe(false);
  });

  it('isMainToWorkerFrame 按 op 判别并校验关键字段', () => {
    expect(
      isMainToWorkerFrame({ op: 'call', id: 1, sessionKey: 's', cwd: 'D:\\w', tool: 'read', params: {} }),
    ).toBe(true);
    expect(isMainToWorkerFrame({ op: 'describe', id: 2, tool: 'edit' })).toBe(true);
    expect(isMainToWorkerFrame({ op: 'dispose', id: 3, sessionKey: 's' })).toBe(true);
    expect(isMainToWorkerFrame({ op: 'cancel', targetId: 4 })).toBe(true);
    expect(isMainToWorkerFrame({ op: 'ping', id: 5 })).toBe(true);
    expect(
      isMainToWorkerFrame({
        op: 'resolve-pending',
        id: 6,
        sessionKey: 's',
        cwd: 'D:\\w',
        action: 'apply',
        reason: 'ok',
      }),
    ).toBe(true);
    expect(
      isMainToWorkerFrame({
        op: 'resolve-pending',
        id: 7,
        sessionKey: 's',
        cwd: 'D:\\w',
        action: 'bad',
        reason: '',
      }),
    ).toBe(false);
    // info snapcompact 帧：必需字段齐全才接受
    expect(
      isMainToWorkerFrame({
        op: 'snapcompact',
        id: 8,
        messages: [{ role: 'user', content: 'hi' }],
        firstKeptEntryId: 'x',
        tokensBefore: 1000,
        fileOps: { read: [], written: [], edited: [] },
      }),
    ).toBe(true);
    expect(
      isMainToWorkerFrame({
        op: 'snapcompact',
        id: 9,
        messages: [],
        firstKeptEntryId: 'x',
        tokensBefore: 1000,
        fileOps: null,
      }),
    ).toBe(false);
    // info call 缺 cwd / 非法工具名 → 拒绝
    expect(isMainToWorkerFrame({ op: 'call', id: 1, sessionKey: 's', tool: 'read', params: {} })).toBe(false);
    expect(isMainToWorkerFrame({ op: 'call', id: 1, sessionKey: 's', cwd: 'D:\\w', tool: 'nope_tool', params: {} })).toBe(
      false,
    );
    expect(isWorkerToMainFrame({ op: 'ping', id: 1 })).toBe(false);
    expect(isMainToWorkerFrame(null)).toBe(false);
  });
});
