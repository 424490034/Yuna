import { executeDownloadPluginCommand } from '../../../../../downloadPlugins';
import executeDownloadPluginCommandRoute from '../command';

jest.mock('../../../../../downloadPlugins', () => ({
  executeDownloadPluginCommand: jest.fn(),
}));

/** 命令执行模拟 */
const executeMock = executeDownloadPluginCommand as jest.MockedFunction<
  typeof executeDownloadPluginCommand
>;

describe('download plugin command route', () => {
  it('校验参数并转发命令执行', async () => {
    executeMock.mockResolvedValue({ ok: true });
    const response = await executeDownloadPluginCommandRoute({
      requestBody: {
        body: {
          pluginId: 'example.command',
          commandId: 'refresh',
          payload: { force: true },
        },
      },
    } as never);

    expect(response).toEqual({ result: { ok: true } });
    expect(executeMock).toHaveBeenCalledWith(
      'example.command',
      'refresh',
      { force: true },
    );
  });

  it('拒绝缺失标识', async () => {
    await expect(
      executeDownloadPluginCommandRoute({
        requestBody: { body: { pluginId: '', commandId: 'refresh' } },
      } as never),
    ).rejects.toThrow('插件标识');
    await expect(
      executeDownloadPluginCommandRoute({
        requestBody: { body: { pluginId: 'example.command', commandId: '' } },
      } as never),
    ).rejects.toThrow('命令标识');
  });
});
