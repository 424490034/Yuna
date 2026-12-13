/**
 * claudeCchCore 测试：cch 计算、就地改写、非 billing 透传与真实请求链集成
 *
 * @jest-environment node
 */

import { createClaudeOAuthFetch } from '../claudeOAuthFetch';
import {
  computeClaudeCch,
  patchClaudeCch,
  CLAUDE_CCH_PLACEHOLDER,
} from '../claudeCchCore';

/** 固定 billing 请求体（system 首块含 cch 占位），期望 cch 由标准 XXH64 独立计算 */
const BILLING_BODY = `{"model":"claude-sonnet-4-5","system":[{"type":"text","text":"x-anthropic-billing-header: cc_version=2.1.336.abc; cc_entrypoint=cli; cch=00000; cc_prompt_id=11111111-1111-4111-8111-111111111111; cc_turn_origin=human; cc_prompt_index=1; cc_turn_index=2;"},{"type":"text","text":"You are Claude Code, Anthropic's official CLI for Claude."}],"messages":[{"role":"user","content":"hello world"}],"metadata":{"user_id":"device:abc"}}`;

/** 固定 billing 请求体对应的期望 cch */
const BILLING_EXPECTED_CCH = '81f09';

describe('computeClaudeCch', () => {
  it('对含占位请求体命中期望 cch', () => {
    expect(computeClaudeCch(BILLING_BODY)).toBe(BILLING_EXPECTED_CCH);
  });
});

describe('patchClaudeCch', () => {
  it('就地改写占位为计算值且其余字节不变', () => {
    const result = patchClaudeCch(BILLING_BODY);
    expect(result.status).toBe('patched');
    expect(result.body).not.toBe(BILLING_BODY);
    expect(result.body).toContain(`cch=${BILLING_EXPECTED_CCH}`);
    expect(result.body).not.toContain(CLAUDE_CCH_PLACEHOLDER);
    // 还原占位后再次计算可复现同一 cch
    const restored = result.body.replace(
      `cch=${BILLING_EXPECTED_CCH}`,
      CLAUDE_CCH_PLACEHOLDER,
    );
    expect(restored).toBe(BILLING_BODY);
    expect(computeClaudeCch(restored)).toBe(BILLING_EXPECTED_CCH);
  });

  it('非 billing 请求原样透传', () => {
    const plain = '{"messages":[{"role":"user","content":"cch=00000"}]}';
    const result = patchClaudeCch(plain);
    expect(result.status).toBe('no-billing-header');
    expect(result.body).toBe(plain);
  });

  it('占位超出窗口时判定无法定位并保持未篡改', () => {
    const body = `{"system":[{"type":"text","text":"x-anthropic-billing-header: ${'a'.repeat(200)} ${CLAUDE_CCH_PLACEHOLDER};"}]}`;
    const result = patchClaudeCch(body);
    expect(result.status).toBe('unanchored');
    expect(result.body).toBe(body);
  });
});

describe('createClaudeOAuthFetch 集成', () => {
  it('真实请求链改写 cch 且还原占位可复现', async () => {
    const sink: string[] = [];
    const capture = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ): Promise<Response> => {
      const request = input instanceof Request ? input : new Request(input, init);
      sink.push(await request.clone().text());
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const fetchImpl = createClaudeOAuthFetch(capture, { sessionId: () => 'session-cch' });
    await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { authorization: 'Bearer token-a', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'claude',
        messages: [{ role: 'user', content: 'hello world' }],
      }),
    });
    const body = sink[0];
    const cch = /cch=([0-9a-f]{5})/.exec(body)?.[1];
    expect(cch).toBeDefined();
    expect(cch).not.toBe('00000');
    const withPlaceholder = body.replace(/cch=[0-9a-f]{5}/, CLAUDE_CCH_PLACEHOLDER);
    expect(cch).toBe(computeClaudeCch(withPlaceholder));
  });
});
