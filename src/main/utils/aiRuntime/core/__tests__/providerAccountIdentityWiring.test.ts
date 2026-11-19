/**
 * 账户身份接线测试：OAuth 请求元数据稳定派生 + 轮换重绑保持会话
 *
 * @jest-environment node
 */

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  createClaudeOAuthFetch,
  rebindClaudeOAuthRequestBodyIdentity,
} from '../oauthRequestAdapter';
import { clearAuthRotationState, withAuthKeyRotation } from '../authRotationFetch';
import { deriveProviderAccountUuid } from '../providerAccountIdentityCore';

/** 捕获的请求体 */
interface CapturedBody {
  /** 请求头 */
  headers: Headers;
  /** JSON 请求体 */
  body: Record<string, unknown>;
}

/** 会话标识 */
const SESSION = 'session-1';

/** 解析元数据 */
function metadataOf(body: Record<string, unknown>): Record<string, unknown> {
  const metadata = body.metadata;
  return metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
}

/** 请求体 user_id 解析后的字段 */
function userIdFields(body: Record<string, unknown>): Record<string, unknown> {
  const userId = metadataOf(body).user_id;
  return JSON.parse(String(userId)) as Record<string, unknown>;
}

/** 构造带元数据的请求 */
function buildInit(token: string): RequestInit {
  return {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'claude', messages: [] }),
  };
}

describe('createClaudeOAuthFetch 身份稳定', () => {
  const captured: CapturedBody[] = [];
  const baseFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const rawBody = await request.clone().text();
    captured.push({
      headers: request.headers,
      body: (rawBody ? JSON.parse(rawBody) : {}) as Record<string, unknown>,
    });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  beforeEach(() => {
    captured.length = 0;
  });

  it('同一凭证与会话多次请求身份一致', async () => {
    const oauthFetch = createClaudeOAuthFetch(baseFetch, { sessionId: () => SESSION });
    await oauthFetch('https://api.anthropic.com/v1/messages', buildInit('token-a'));
    await oauthFetch('https://api.anthropic.com/v1/messages', buildInit('token-a'));
    expect(userIdFields(captured[0].body)).toEqual(userIdFields(captured[1].body));
    expect(userIdFields(captured[0].body).session_id).toBe(SESSION);
  });

  it('不同凭证只更换账户维度，会话不变', async () => {
    const oauthFetch = createClaudeOAuthFetch(baseFetch, { sessionId: () => SESSION });
    await oauthFetch('https://api.anthropic.com/v1/messages', buildInit('token-a'));
    await oauthFetch('https://api.anthropic.com/v1/messages', buildInit('token-b'));
    const first = userIdFields(captured[0].body);
    const second = userIdFields(captured[1].body);
    expect(first.account_uuid).toBe(deriveProviderAccountUuid('token-a'));
    expect(second.account_uuid).toBe(deriveProviderAccountUuid('token-b'));
    expect(second.session_id).toBe(first.session_id);
    expect(second.device_id).not.toBe(first.device_id);
  });
});

describe('轮换重绑请求体身份', () => {
  beforeEach(() => {
    clearAuthRotationState();
  });

  it('401 轮换后身份属于新服务账户，会话断点保持', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const baseFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const rawBody = await request.clone().text();
      bodies.push((rawBody ? JSON.parse(rawBody) : {}) as Record<string, unknown>);
      const authorization = request.headers.get('authorization') ?? '';
      return authorization.includes('key-b')
        ? new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
        : new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    const rotatingFetch = withAuthKeyRotation('anthropic', ['key-a', 'key-b'], baseFetch, {
      rewriteBodyOnAccountSwitch: (body, _from, to) =>
        rebindClaudeOAuthRequestBodyIdentity(body, to, SESSION),
    });

    const initialBody = JSON.stringify({
      model: 'claude',
      messages: [],
      metadata: {
        user_id: JSON.stringify({
          device_id: 'device-a',
          session_id: SESSION,
          account_uuid: deriveProviderAccountUuid('key-a'),
        }),
      },
    });
    const response = await rotatingFetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'authorization': 'Bearer key-a', 'content-type': 'application/json' },
      body: initialBody,
    });

    expect(response.status).toBe(200);
    expect(bodies).toHaveLength(2);
    const accountUuid = userIdFields(bodies[1]).account_uuid;
    expect(accountUuid).toBe(deriveProviderAccountUuid('key-b'));
    expect(userIdFields(bodies[1]).session_id).toBe(SESSION);
  });
});
