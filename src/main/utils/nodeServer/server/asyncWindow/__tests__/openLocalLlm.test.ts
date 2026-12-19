/**
 * @jest-environment node
 */

// 打开本地 LLM 管理窗口的动作分派测试（窗口工厂整体桩掉，不创建真实窗口）
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  resolveYunaWindowHostId: jest.fn(() => 'host-window'),
  openLocalLlmWindow: jest.fn(() => 'created'),
}));

import openHandler from '../open';
import { openLocalLlmWindow, resolveYunaWindowHostId } from '../../../../routerWin/ide/yunaAppWindow';

describe('openLocalLlm 窗口动作', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('按调用方 yunaWinId 定位宿主并创建本地 LLM 窗口', async () => {
    const result = await openHandler({
      requestBody: { body: { action: 'openLocalLlm', yunaWinId: 'caller-1' } },
    } as never);
    expect(resolveYunaWindowHostId).toHaveBeenCalledWith('caller-1');
    expect(openLocalLlmWindow).toHaveBeenCalledWith({ hostYunaWinId: 'host-window' });
    expect(result).toEqual({ ok: true, action: 'created' });
  });

  it('窗口已存在时返回 focused', async () => {
    (openLocalLlmWindow as jest.Mock).mockReturnValueOnce('focused');
    const result = await openHandler({
      requestBody: { body: { action: 'openLocalLlm', yunaWinId: 'caller-2' } },
    } as never);
    expect(result).toEqual({ ok: true, action: 'focused' });
  });

  it('缺少调用方窗口标识时返回参数错误', async () => {
    const result = await openHandler({
      requestBody: { body: { action: 'openLocalLlm' } },
    } as never);
    expect(result).toEqual({ ok: false, error: 'invalid-params' });
    expect(openLocalLlmWindow).not.toHaveBeenCalled();
  });
});
