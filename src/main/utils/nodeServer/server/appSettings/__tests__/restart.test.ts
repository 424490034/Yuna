import restartApp from '../restart';
import { restartApplication } from '../../../../appSettings/runtime';

jest.mock('../../../../appSettings/runtime', () => ({
  restartApplication: jest.fn(),
}));

/** 重启模拟句柄 */
const restartMock = restartApplication as unknown as jest.Mock;

describe('重启应用接口', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('先返回响应再触发重启', async () => {
    const result = await restartApp({
      requestBody: { body: {} },
    } as never);

    expect(result).toEqual({ restarting: true });
    expect(restartMock).not.toHaveBeenCalled();

    jest.advanceTimersByTime(120);
    expect(restartMock).toHaveBeenCalledTimes(1);
  });
});
