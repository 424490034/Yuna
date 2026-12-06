/**
 * cordis logger 适配器测试：scope 化方法与宿主日志转发。
 */
import { createCordisLoggerAdapter } from '../cordis/cordisLoggerAdapter';
import { aiLogger } from '../../../../logger';

describe('createCordisLoggerAdapter', () => {
  test('自身与 scope 化日志均可调用并转发宿主主日志', () => {
    const adapter = createCordisLoggerAdapter();
    const infoSpy = jest.spyOn(aiLogger, 'info').mockImplementation(() => undefined);
    const errorSpy = jest.spyOn(aiLogger, 'error').mockImplementation(() => undefined);
    try {
      adapter.info('runtime started');
      adapter('loader').error(new TypeError('entry broken'));
      expect(infoSpy).toHaveBeenCalledWith('[cordis] runtime started');
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('[cordis:loader] TypeError: entry broken'));
    } finally {
      infoSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
