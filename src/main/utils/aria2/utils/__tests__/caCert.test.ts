import path from 'node:path';
import { resolveAria2CaCertPath } from '../caCert';

describe('Aria2 CA 证书路径', () => {
  it('从引擎目录解析到 aria2 根目录证书', () => {
    const engineDir = path.join(
      'C:',
      'app',
      'assets',
      'aria2',
      'win32',
      'x64',
      'engine',
    );

    expect(resolveAria2CaCertPath(engineDir)).toBe(
      path.join('C:', 'app', 'assets', 'aria2', 'ca-bundle.crt'),
    );
  });
});
