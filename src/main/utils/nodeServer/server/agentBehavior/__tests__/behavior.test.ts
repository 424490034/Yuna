/**
 * agent 行为档位公共路由测试：空请求走读取、带字段走合并写入
 */
jest.mock('../../ideAsync/agentBehaviorSettingsCore', () => ({
  readAgentBehaviorState: jest.fn(),
  writeAgentBehaviorState: jest.fn(),
}));

import handler from '../behavior';
import {
  readAgentBehaviorState,
  writeAgentBehaviorState,
} from '../../ideAsync/agentBehaviorSettingsCore';

/** 取读取 mock */
const readMock = readAgentBehaviorState as jest.Mock;
/** 取写入 mock */
const writeMock = writeAgentBehaviorState as jest.Mock;

/** 构造处理器入参（LogicFuncProps 最小形状） */
const makeProps = (body: unknown) =>
  ({ requestBody: { body } }) as unknown as Parameters<typeof handler>[0];

beforeEach(() => {
  readMock.mockReset();
  writeMock.mockReset();
});

describe('public agent behavior handler', () => {
  it('空请求 = 只读查询，不触发写入', async () => {
    readMock.mockResolvedValue({ ok: true, behavior: { personality: 'default' } });
    const result = (await handler(makeProps({}))) as { ok?: boolean };
    expect(readMock).toHaveBeenCalledTimes(1);
    expect(writeMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });

  it('请求体缺省（无 body）同样走只读查询', async () => {
    readMock.mockResolvedValue({ ok: true, behavior: {} });
    await handler(undefined);
    expect(readMock).toHaveBeenCalledTimes(1);
    expect(writeMock).not.toHaveBeenCalled();
  });

  it('带字段请求走部分补丁写入，返回写入结果', async () => {
    writeMock.mockResolvedValue({
      ok: true,
      behavior: { personality: 'funny', delegationBias: 'gated', customIdentity: '', customPersona: '' },
    });
    const result = (await handler(
      makeProps({ personality: 'funny' }),
    )) as { ok?: boolean; behavior?: { personality?: string } };
    expect(writeMock).toHaveBeenCalledWith({ personality: 'funny' });
    expect(readMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(result.behavior?.personality).toBe('funny');
  });
});
