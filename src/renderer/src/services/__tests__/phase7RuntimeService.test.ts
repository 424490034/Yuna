/**
 * 七期运行时渲染端服务测试 — 请求描述、响应映射与传输失败归一化。
 */

import type { AxiosResponse } from 'axios';
import { NodeIPCServerUrl } from '../../consts/request';

/** 请求器替身 */
jest.mock('../../utils/request', () => ({ request: jest.fn() }));

import { request } from '../../utils/request';
import {
  createPhase7RuntimeBody,
  createPhase7RuntimeRequest,
  mapPhase7RuntimeResponse,
  phase7RuntimeRequest,
  toPhase7RuntimeFailure,
} from '../phase7RuntimeService';
import type { Phase7RuntimeResponse } from '../../../../main/utils/nodeServer/server/ideAsync/phase7Runtime/types';

/** 请求器 mock 视图 */
const requestMock = request as unknown as jest.MockedFunction<
  (config: unknown) => Promise<AxiosResponse<Phase7RuntimeResponse>>
>;

/** 构造成功响应 */
function successResponse(data: unknown): AxiosResponse<Phase7RuntimeResponse> {
  return {
    data: { ok: true, data },
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: {} },
  } as AxiosResponse<Phase7RuntimeResponse>;
}

/** 构造失败响应 */
function failureResponse(data: Phase7RuntimeResponse): AxiosResponse<Phase7RuntimeResponse> {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config: { headers: {} },
  } as AxiosResponse<Phase7RuntimeResponse>;
}

describe('七期运行时请求描述', () => {
  beforeEach(() => {
    requestMock.mockReset();
  });

  it('生成统一 RPC 路径与 POST 方法', () => {
    const descriptor = createPhase7RuntimeRequest({
      domain: 'eval',
      action: 'status',
      payload: { limit: 1 },
    });

    expect(descriptor).toEqual({
      url: NodeIPCServerUrl.IdePhase7RuntimeRpc,
      method: 'post',
      data: { domain: 'eval', action: 'status', payload: { limit: 1 } },
    });
  });

  it('缺少负载时保留空负载对象', () => {
    expect(createPhase7RuntimeBody({ domain: 'tiny', action: 'list' })).toEqual({
      domain: 'tiny',
      action: 'list',
      payload: undefined,
    });
  });
});

describe('七期运行时响应映射', () => {
  it('成功响应映射为可辨识成功结果', () => {
    expect(mapPhase7RuntimeResponse({ ok: true, data: { domain: 'eval' } })).toEqual({
      ok: true,
      data: { domain: 'eval' },
    });
  });

  it('失败响应映射为可辨识失败结果', () => {
    expect(
      mapPhase7RuntimeResponse({
        ok: false,
        code: 'unknown-domain',
        error: 'unknown domain: nope',
      }),
    ).toEqual({
      ok: false,
      code: 'unknown-domain',
      error: 'unknown domain: nope',
    });
  });

  it('畸形响应归一化为 invalid-response', () => {
    expect(mapPhase7RuntimeResponse(undefined as unknown as Phase7RuntimeResponse)).toEqual({
      ok: false,
      code: 'invalid-response',
      error: 'phase7 runtime response is invalid',
    });
  });
});

describe('七期运行时请求执行', () => {
  beforeEach(() => {
    requestMock.mockReset();
  });

  it('使用统一路径、POST 与请求体重放成功结果', async () => {
    requestMock.mockResolvedValue(successResponse({ domain: 'webkit' }));

    const result = await phase7RuntimeRequest({
      domain: 'webkit',
      action: 'status',
      payload: { force: false },
    });

    expect(requestMock).toHaveBeenCalledWith({
      url: NodeIPCServerUrl.IdePhase7RuntimeRpc,
      method: 'post',
      data: { domain: 'webkit', action: 'status', payload: { force: false } },
    });
    expect(result).toEqual({ ok: true, data: { domain: 'webkit' } });
  });

  it('服务端失败响应直接透出稳定失败码', async () => {
    requestMock.mockResolvedValue(
      failureResponse({ ok: false, code: 'unknown-action', error: 'unknown action: eval.nope' }),
    );

    const result = await phase7RuntimeRequest({ domain: 'eval', action: 'nope' });

    expect(result).toEqual({
      ok: false,
      code: 'unknown-action',
      error: 'unknown action: eval.nope',
    });
  });

  it('传输异常归一化为 transport-error', async () => {
    requestMock.mockRejectedValue(new Error('network down'));

    const result = await phase7RuntimeRequest({ domain: 'launch', action: 'status' });

    expect(result).toEqual({ ok: false, code: 'transport-error', error: 'network down' });
  });

  it('异常携带服务端失败体时优先采用其失败码', async () => {
    requestMock.mockRejectedValue({
      response: { data: { ok: false, code: 'denied', error: 'denied by policy' } },
    });

    const result = await phase7RuntimeRequest({ domain: 'launch', action: 'start' });

    expect(result).toEqual({ ok: false, code: 'denied', error: 'denied by policy' });
  });
});

describe('七期运行时失败归一化', () => {
  it('未知异常文本兜底为可读错误', () => {
    expect(toPhase7RuntimeFailure('boom')).toEqual({
      ok: false,
      code: 'transport-error',
      error: 'boom',
    });
  });
});
