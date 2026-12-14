// info OpenCode 网关会话/请求身份解析单测：显式优先、内容哈希稳定/区分、请求自增、有界淘汰

import {
  __getOpencodeSessionCountForTest,
  __resetOpencodeSessionsForTest,
  resolveOpencodeSessionIdentity,
} from '../opencodeSessionIdentity';
import { conversationAnchor } from '../opencodeConversationAnchor';

/** opencode 会话 ID 格式：ses_ 前缀 + 12 位小写十六进制 + 14 位 [0-9A-Za-z] */
const SES_PATTERN = /^ses_[0-9a-f]{12}[0-9A-Za-z]{14}$/;

/** openai chat 体：system + 首条 user */
function chatBody(system: string, user: string): unknown {
  return {
    model: 'deepseek-v4.1-flash',
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
}

describe('resolveOpencodeSessionIdentity', () => {
  beforeEach(() => {
    __resetOpencodeSessionsForTest();
  });

  it('显式 x-opencode-session 头原样透传，请求 id 每请求自增', () => {
    const headers = { 'x-opencode-session': 'ses_client-native' };
    const first = resolveOpencodeSessionIdentity({ headers, body: {}, protocol: 'openai' });
    const second = resolveOpencodeSessionIdentity({ headers, body: {}, protocol: 'openai' });
    expect(first.sessionId).toBe('ses_client-native');
    expect(first.hadClientSession).toBe(true);
    expect(first.source).toBe('explicit');
    expect(first.requestId).toBe('msg_1');
    expect(second.requestId).toBe('msg_2');
  });

  it('约定头/体内会话字段作种子派生稳定 ses_，同值稳定、异值区分', () => {
    const headerA = resolveOpencodeSessionIdentity({
      headers: { 'x-yuna-session': 'thread-9' },
      body: {},
      protocol: 'openai',
    });
    const headerB = resolveOpencodeSessionIdentity({
      headers: { 'x-yuna-session': 'thread-9' },
      body: {},
      protocol: 'openai',
    });
    const bodyA = resolveOpencodeSessionIdentity({
      headers: {},
      body: { session_id: 'thread-10' },
      protocol: 'openai',
    });
    expect(headerA.hadClientSession).toBe(true);
    expect(headerA.sessionId).toMatch(SES_PATTERN);
    expect(headerB.sessionId).toBe(headerA.sessionId);
    expect(bodyA.hadClientSession).toBe(true);
    expect(bodyA.sessionId).toMatch(SES_PATTERN);
    expect(bodyA.sessionId).not.toBe(headerA.sessionId);
  });

  it('无显式会话时按 system+首条 user 内容哈希派生稳定 ses_', () => {
    const first = resolveOpencodeSessionIdentity({
      headers: {},
      body: chatBody('系统提示', '第一条用户消息'),
      protocol: 'openai',
    });
    const second = resolveOpencodeSessionIdentity({
      headers: {},
      body: chatBody('系统提示', '第一条用户消息'),
      protocol: 'openai',
    });
    const third = resolveOpencodeSessionIdentity({
      headers: {},
      body: chatBody('系统提示', '另一条用户消息'),
      protocol: 'openai',
    });
    expect(first.sessionId).toMatch(SES_PATTERN);
    expect(first.source).toBe('content-hash');
    expect(first.hadClientSession).toBe(false);
    expect(second.sessionId).toBe(first.sessionId);
    expect(second.requestId).not.toBe(first.requestId);
    expect(third.sessionId).not.toBe(first.sessionId);
  });

  it('不同协议（anthropic / responses / gemini）均能派生稳定会话', () => {
    const cases: Array<{ protocol: 'anthropic' | 'openai-responses' | 'gemini'; body: unknown }> = [
      { protocol: 'anthropic', body: { system: 'S', messages: [{ role: 'user', content: 'U' }] } },
      {
        protocol: 'openai-responses',
        body: { instructions: 'S', input: [{ role: 'user', content: [{ type: 'input_text', text: 'U' }] }] },
      },
      {
        protocol: 'gemini',
        body: {
          systemInstruction: { parts: [{ text: 'S' }] },
          contents: [{ role: 'user', parts: [{ text: 'U' }] }],
        },
      },
    ];
    for (const item of cases) {
      const first = resolveOpencodeSessionIdentity({ headers: {}, body: item.body, protocol: item.protocol });
      const second = resolveOpencodeSessionIdentity({ headers: {}, body: item.body, protocol: item.protocol });
      expect(first.sessionId).toMatch(SES_PATTERN);
      expect(second.sessionId).toBe(first.sessionId);
    }
  });

  it('无任何会话线索时回退进程兜底会话', () => {
    const result = resolveOpencodeSessionIdentity({ headers: {}, body: {}, protocol: 'openai' });
    expect(result.source).toBe('fallback');
    expect(result.hadClientSession).toBe(false);
    expect(result.sessionId).toMatch(SES_PATTERN);
  });

  it('非法显式会话（含空格/超长）被拒后回退内容哈希', () => {
    const invalid = resolveOpencodeSessionIdentity({
      headers: { 'x-opencode-session': 'bad id!' },
      body: chatBody('S', 'U'),
      protocol: 'openai',
    });
    expect(invalid.hadClientSession).toBe(false);
    expect(invalid.source).toBe('content-hash');
  });

  it('会话表有界（超过上限淘汰最旧，不无限增长）', () => {
    for (let index = 0; index < 300; index += 1) {
      resolveOpencodeSessionIdentity({
        headers: { 'x-opencode-session': `ses_${index}` },
        body: {},
        protocol: 'openai',
      });
    }
    expect(__getOpencodeSessionCountForTest()).toBeLessThanOrEqual(256);
    expect(__getOpencodeSessionCountForTest()).toBeGreaterThan(0);
  });
});

describe('conversationAnchor', () => {
  it('anthropic：system + 首条 user', () => {
    expect(
      conversationAnchor('anthropic', { system: 'SYS', messages: [{ role: 'user', content: 'HI' }] }),
    ).toBe('SYS\nHI');
  });

  it('openai-responses：instructions + input 文本块', () => {
    expect(
      conversationAnchor('openai-responses', {
        instructions: 'SYS',
        input: [{ role: 'user', content: [{ type: 'input_text', text: 'HI' }] }],
      }),
    ).toBe('SYS\nHI');
  });

  it('gemini：systemInstruction.parts + contents.parts', () => {
    expect(
      conversationAnchor('gemini', {
        systemInstruction: { parts: [{ text: 'SYS' }] },
        contents: [{ role: 'user', parts: [{ text: 'HI' }] }],
      }),
    ).toBe('SYS\nHI');
  });

  it('空体返回空串（交由兜底）', () => {
    expect(conversationAnchor('openai', {})).toBe('');
  });
});
