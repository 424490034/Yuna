/**
 * @jest-environment node
 */
import { closeServer } from '../http/closeServer';

describe('HTTP 服务关闭', () => {
  it('关闭服务并强制断开存活连接', async () => {
    const close = jest.fn((callback: (error?: Error) => void) => {
      callback();
    });
    const closeAllConnections = jest.fn();

    await closeServer({ listening: true, close, closeAllConnections });

    expect(close).toHaveBeenCalledTimes(1);
    expect(closeAllConnections).toHaveBeenCalledTimes(1);
  });

  it('未监听时直接完成且可重复调用', async () => {
    const close = jest.fn();
    const closeAllConnections = jest.fn();
    const server = { listening: false, close, closeAllConnections };

    await closeServer(server);
    await closeServer(server);

    expect(close).not.toHaveBeenCalled();
    expect(closeAllConnections).toHaveBeenCalledTimes(2);
  });

  it('关闭失败时向上抛出异常', async () => {
    const error = new Error('close failed');
    const server = {
      listening: true,
      close: (callback: (err?: Error) => void) => callback(error),
      closeAllConnections: jest.fn(),
    };

    await expect(closeServer(server)).rejects.toThrow('close failed');
  });
});
