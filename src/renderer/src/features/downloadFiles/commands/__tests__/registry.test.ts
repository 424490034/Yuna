import {
  executeDownloadCommand,
  hasDownloadCommandHandler,
  registerCommandHandler,
} from '../registry';

describe('命令处理器注册表', () => {
  it('注册后执行并支持取消注册', () => {
    const handler = jest.fn();
    const dispose = registerCommandHandler('app.new-task', handler);
    expect(hasDownloadCommandHandler('app.new-task')).toBe(true);
    expect(executeDownloadCommand('app.new-task')).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    dispose();
    expect(hasDownloadCommandHandler('app.new-task')).toBe(false);
    expect(executeDownloadCommand('app.new-task')).toBe(false);
  });
});
