/**
 * @jest-environment node
 */
import { sanitizeOptions } from '../core/optionPolicy';

describe('option policy', () => {
  it('允许安全的 aria2 选项并转换命名', () => {
    expect(
      sanitizeOptions({
        maxDownloadLimit: '1048576',
        'user-agent': 'Mozilla/5.0',
        'auto-file-renaming': true,
      }),
    ).toEqual({
      'max-download-limit': '1048576',
      'user-agent': 'Mozilla/5.0',
      'auto-file-renaming': 'true',
    });
  });

  it('阻止路径、RPC 与命令执行类选项', () => {
    const blocked = [
      { dir: '/etc' },
      { out: 'a.txt' },
      { inputFile: '/tmp/list.txt' },
      { onDownloadComplete: 'rm -rf /' },
      { rpcSecret: 'x' },
      { log: '/tmp/aria2.log' },
    ];
    for (const options of blocked) {
      expect(() => sanitizeOptions(options)).toThrow('不允许设置选项');
    }
  });

  it('拒绝非法结构与非标量值', () => {
    expect(() => sanitizeOptions([])).toThrow('options 必须为对象');
    expect(() => sanitizeOptions({ 'max-tries': ['1', '2'] })).toThrow(
      '值类型不支持',
    );
    expect(() => sanitizeOptions({ 'bad key!': '1' })).toThrow('非法选项名');
  });
});
