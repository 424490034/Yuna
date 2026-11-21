/**
 * 七期运行时域客户端测试 — 各域动作表与按域助手行为。
 */

import type { AxiosResponse } from 'axios';
import { NodeIPCServerUrl } from '../../consts/request';

/** 请求器替身 */
jest.mock('../../utils/request', () => ({ request: jest.fn() }));

import { request } from '../../utils/request';
import {
  PHASE7_RUNTIME_ACTIONS,
  createPhase7DomainClient,
  phase7RuntimeClients,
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

describe('七期运行时域动作表', () => {
  it('覆盖全部域且 action 列表与其处理器一致', () => {
    expect(Object.keys(PHASE7_RUNTIME_ACTIONS)).toEqual([
      'eval',
      'webkit',
      'proTools',
      'downloads',
      'launch',
      'ovnfs',
      'predict',
      'tiny',
      'spotlight',
      'disasm',
    ]);
    expect(PHASE7_RUNTIME_ACTIONS.eval).toContain('run');
    expect(PHASE7_RUNTIME_ACTIONS.ovnfs).toContain('write');
    expect(PHASE7_RUNTIME_ACTIONS.spotlight).toContain('query');
    expect(PHASE7_RUNTIME_ACTIONS.disasm).toContain('open');
  });

  it('预置全部域的客户端并绑定域标识', () => {
    expect(phase7RuntimeClients.eval.domain).toBe('eval');
    expect(phase7RuntimeClients.tiny.domain).toBe('tiny');
    expect(phase7RuntimeClients.spotlight.domain).toBe('spotlight');
  });
});

describe('七期运行时域客户端', () => {
  beforeEach(() => {
    requestMock.mockReset();
    requestMock.mockResolvedValue(successResponse({ domain: 'spotlight' }));
  });

  it('status 与 health 复用固定动作名', async () => {
    const client = createPhase7DomainClient('spotlight');

    await client.status();
    await client.health();

    expect(requestMock).toHaveBeenNthCalledWith(1, {
      url: NodeIPCServerUrl.IdePhase7RuntimeRpc,
      method: 'post',
      data: { domain: 'spotlight', action: 'status', payload: undefined },
    });
    expect(requestMock).toHaveBeenNthCalledWith(2, {
      url: NodeIPCServerUrl.IdePhase7RuntimeRpc,
      method: 'post',
      data: { domain: 'spotlight', action: 'health', payload: undefined },
    });
  });

  it('按域白名单动作携带负载执行', async () => {
    const client = createPhase7DomainClient('ovnfs');

    const result = await client.action('write', { taskId: 't1', content: 'x' });

    expect(requestMock).toHaveBeenCalledWith({
      url: NodeIPCServerUrl.IdePhase7RuntimeRpc,
      method: 'post',
      data: {
        domain: 'ovnfs',
        action: 'write',
        payload: { taskId: 't1', content: 'x' },
      },
    });
    expect(result).toEqual({ ok: true, data: { domain: 'spotlight' } });
  });

  it('透传服务端失败结果而非抛出', async () => {
    requestMock.mockResolvedValue({
      data: { ok: false, code: 'unknown-action', error: 'unknown action: tiny.nope' },
      status: 200,
      statusText: 'OK',
      headers: {},
      config: { headers: {} },
    } as AxiosResponse<Phase7RuntimeResponse>);
    const client = createPhase7DomainClient('tiny');

    const result = await client.action('delete', { id: 'x' });

    expect(result).toEqual({
      ok: false,
      code: 'unknown-action',
      error: 'unknown action: tiny.nope',
    });
  });
});
