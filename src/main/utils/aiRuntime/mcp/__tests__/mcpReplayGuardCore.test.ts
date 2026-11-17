/**
 * @jest-environment node
 */
// info mcpReplayGuardCore 单测：只读判定 / 防重放风险分类 / 重发阻断决策 / 错误文案 / 注解提取

import {
  buildMcpReplayBlockedMessage,
  classifyMcpReplayRisk,
  extractToolAnnotations,
  isMcpToolReadonly,
  shouldBlockReplay,
} from '../mcpReplayGuardCore';

describe('isMcpToolReadonly 只读判定', () => {
  it('注解显式 readOnlyHint=true 认定只读', () => {
    expect(isMcpToolReadonly({ readOnlyHint: true })).toBe(true);
  });

  it('readOnlyHint=false 按副作用处理', () => {
    expect(isMcpToolReadonly({ readOnlyHint: false })).toBe(false);
  });

  it('无注解按副作用处理（保守）', () => {
    expect(isMcpToolReadonly(undefined)).toBe(false);
  });

  it('注解存在但未声明只读按副作用处理', () => {
    expect(isMcpToolReadonly({ title: 'demo' })).toBe(false);
  });
});

describe('classifyMcpReplayRisk 风险分类', () => {
  it('超时分类 → timeout（请求已发出且响应未达）', () => {
    const err = new Error('MCP error -32001: Timeout exceeded when calling tool');
    expect(classifyMcpReplayRisk(err, 'timeout')).toBe('timeout');
  });

  it('调用方取消不属防重放场景', () => {
    expect(classifyMcpReplayRisk(new Error('The operation was aborted'), 'caller-abort')).toBe('none');
  });

  it('连接中断文案 → connection-lost', () => {
    expect(classifyMcpReplayRisk(new Error('MCP error -32001: Connection closed'), 'other')).toBe('connection-lost');
  });

  it('连接重置文案 → connection-lost', () => {
    expect(classifyMcpReplayRisk(new Error('fetch failed: ECONNRESET'), 'other')).toBe('connection-lost');
  });

  it('ECONNRESET 叠加 aborted 文案仍判定连接中断（不误判安全重放）', () => {
    const err = new Error('socket aborted: fetch failed ECONNRESET');
    expect(classifyMcpReplayRisk(err, 'other')).toBe('connection-lost');
  });

  it('ECONNABORTED 判定连接中断（不因 Windows aborted 文案判 none）', () => {
    const err = new Error('A connection was aborted by the software') as Error & { code: string };
    err.code = 'ECONNABORTED';
    expect(classifyMcpReplayRisk(err, 'other')).toBe('connection-lost');
  });

  it('其他错误 → none', () => {
    expect(classifyMcpReplayRisk(new Error('tool crashed'), 'other')).toBe('none');
  });

  it('非 Error 输入按字符串兜底分类', () => {
    expect(classifyMcpReplayRisk('socket hang up', 'other')).toBe('connection-lost');
  });

  it('401 鉴权拒绝不误判为连接中断', () => {
    expect(classifyMcpReplayRisk(new Error('HTTP 401 Unauthorized'), 'other')).toBe('none');
  });

  it('DNS 解析失败未送达服务端 → none（允许重试）', () => {
    expect(classifyMcpReplayRisk(new Error('getaddrinfo ENOTFOUND mcp.example.com'), 'other')).toBe('none');
    expect(classifyMcpReplayRisk(new Error('getaddrinfo EAI_AGAIN mcp.example.com'), 'other')).toBe('none');
  });

  it('socket-open 失败未送达服务端 → none（允许重试）', () => {
    expect(classifyMcpReplayRisk(new Error('FailedToOpenSocket'), 'other')).toBe('none');
  });

  it('连接被拒绝未送达服务端 → none（允许重试）', () => {
    expect(classifyMcpReplayRisk(new Error('fetch failed: ECONNREFUSED'), 'other')).toBe('none');
  });
});

describe('shouldBlockReplay 重发阻断决策', () => {
  it('副作用工具 + 超时 → 阻断', () => {
    expect(shouldBlockReplay({ readonlyTool: false, risk: 'timeout' })).toBe(true);
  });

  it('副作用工具 + 连接中断 → 阻断', () => {
    expect(shouldBlockReplay({ readonlyTool: false, risk: 'connection-lost' })).toBe(true);
  });

  it('只读工具 + 超时 → 放行', () => {
    expect(shouldBlockReplay({ readonlyTool: true, risk: 'timeout' })).toBe(false);
  });

  it('无风险 → 放行', () => {
    expect(shouldBlockReplay({ readonlyTool: false, risk: 'none' })).toBe(false);
  });
});

describe('buildMcpReplayBlockedMessage 错误文案', () => {
  it('超时场景文案含工具名与「可能已执行」', () => {
    const msg = buildMcpReplayBlockedMessage('deploy', 'timeout');
    expect(msg).toContain('deploy');
    expect(msg).toContain('可能已执行');
    expect(msg).toContain('不自动重发');
    expect(msg).toContain('超时');
  });

  it('连接中断场景文案含中断原因', () => {
    const msg = buildMcpReplayBlockedMessage('write_file', 'connection-lost');
    expect(msg).toContain('连接中断');
    expect(msg).toContain('可能已执行');
  });
});

describe('extractToolAnnotations 注解提取', () => {
  it('合法注解提取声明字段', () => {
    expect(
      extractToolAnnotations({
        title: 'Deploy',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      }),
    ).toEqual({
      title: 'Deploy',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
  });

  it('非对象输入返回 undefined', () => {
    expect(extractToolAnnotations(undefined)).toBeUndefined();
    expect(extractToolAnnotations('annotations')).toBeUndefined();
    expect(extractToolAnnotations([true])).toBeUndefined();
  });

  it('类型不符的字段丢弃', () => {
    expect(extractToolAnnotations({ readOnlyHint: 'yes', title: 123 })).toBeUndefined();
  });

  it('空对象返回 undefined', () => {
    expect(extractToolAnnotations({})).toBeUndefined();
  });
});
