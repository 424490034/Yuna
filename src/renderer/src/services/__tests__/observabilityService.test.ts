/**
 * observabilityService 测试 — 请求描述、成功/失败映射与传输异常归一。
 */

import type { AxiosResponse } from 'axios';
import { NodeIPCServerUrl } from '../../consts/request';

jest.mock('../../utils/request', () => ({ request: jest.fn() }));

import { request } from '../../utils/request';
import {
  createObservabilityRequest,
  mapObservabilityResponse,
  observabilityRequest,
  toObservabilityFailure,
} from '../observabilityService';
import type { ObservabilityRpcResponse } from '../../../../main/utils/nodeServer/server/ideAsync/observabilityRpcCore';

/** 请求器 mock 视图 */
const requestMock = request as unknown as jest.MockedFunction<
  (config: unknown) => Promise<AxiosResponse<ObservabilityRpcResponse>>
>;

/** 构造响应 */
function responseOf(data: ObservabilityRpcResponse): AxiosResponse<ObservabilityRpcResponse> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: {} },
  } as AxiosResponse<ObservabilityRpcResponse>;
}

beforeEach(() => {
  requestMock.mockReset();
});

describe('observabilityService 请求描述', () => {
  it('固定路径与 POST 请求体', () => {
    const descriptor = createObservabilityRequest({
      action: 'usageJournalRange',
      payload: { fromMs: 1, toMs: 2 },
    });

    expect(descriptor).toEqual({
      url: NodeIPCServerUrl.IdeObservabilityRpc,
      method: 'post',
      data: { action: 'usageJournalRange', payload: { fromMs: 1, toMs: 2 } },
    });
  });
});

describe('observabilityService 结果映射', () => {
  it('成功响应提取 data', () => {
    expect(mapObservabilityResponse({ ok: true, data: { entries: [] } })).toEqual({
      ok: true,
      data: { entries: [] },
    });
  });

  it('服务端失败透传稳定失败码', () => {
    expect(
      mapObservabilityResponse({
        ok: false,
        code: 'session-unavailable',
        error: 'session is unavailable',
      }),
    ).toEqual({ ok: false, code: 'session-unavailable', error: 'session is unavailable' });
  });

  it('畸形响应归一为 invalid-response', () => {
    expect(mapObservabilityResponse({ ok: 'nope' } as unknown as ObservabilityRpcResponse)).toEqual({
      ok: false,
      code: 'invalid-response',
      error: 'observability response is invalid',
    });
  });

  it('传输异常读取 response.data 中的失败体', () => {
    expect(
      toObservabilityFailure({
        response: {
          data: { ok: false, code: 'usage-statistics-disabled', error: 'disabled' },
        },
      }),
    ).toEqual({ ok: false, code: 'usage-statistics-disabled', error: 'disabled' });
  });

  it('未知异常归一为 transport-error', () => {
    expect(toObservabilityFailure(new Error('socket closed'))).toEqual({
      ok: false,
      code: 'transport-error',
      error: 'socket closed',
    });
  });
});

describe('observabilityRequest', () => {
  it('执行请求并映射成功结果', async () => {
    requestMock.mockResolvedValue(responseOf({ ok: true, data: { fromMs: 1, toMs: 2 } }));

    const result = await observabilityRequest({
      action: 'usageJournalRange',
      payload: { fromMs: 1, toMs: 2 },
    });

    expect(requestMock).toHaveBeenCalledWith({
      url: NodeIPCServerUrl.IdeObservabilityRpc,
      method: 'post',
      data: { action: 'usageJournalRange', payload: { fromMs: 1, toMs: 2 } },
    });
    expect(result).toEqual({ ok: true, data: { fromMs: 1, toMs: 2 } });
  });

  it('请求异常不抛出而是返回失败结果', async () => {
    requestMock.mockRejectedValue(new Error('offline'));

    await expect(
      observabilityRequest({ action: 'approvalReplay', payload: { threadId: 't1' } }),
    ).resolves.toEqual({ ok: false, code: 'transport-error', error: 'offline' });
  });
});
