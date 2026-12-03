'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { collectInstalledPackages } = require('../lib/sbomWorker.cjs');

/**
 * 写入临时包清单
 * @param {string} dir 包目录
 * @param {object} pkg 包清单
 */
function writePackage(dir, pkg) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg), 'utf8');
}

describe('SBOM worker 依赖扫描', () => {
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sbom-worker-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('扫描普通包、scope 包与嵌套依赖并从许可证文件回退', () => {
    const modules = path.join(root, 'node_modules');
    writePackage(path.join(modules, 'alpha'), { name: 'alpha', version: '1.0.0', license: 'MIT' });
    writePackage(path.join(modules, '@scope', 'beta'), { name: '@scope/beta', version: '2.0.0' });
    fs.writeFileSync(path.join(modules, '@scope', 'beta', 'LICENSE'), 'Apache License Version 2.0', 'utf8');
    writePackage(path.join(modules, 'alpha', 'node_modules', 'gamma'), {
      name: 'gamma',
      version: '3.0.0',
      license: 'ISC',
    });

    const installed = collectInstalledPackages(modules);

    expect(installed).toHaveLength(3);
    expect(installed).toEqual(
      expect.arrayContaining([
        { name: 'alpha', version: '1.0.0', license: 'MIT', homepage: undefined },
        { name: '@scope/beta', version: '2.0.0', license: 'Apache-2.0', homepage: undefined },
        { name: 'gamma', version: '3.0.0', license: 'ISC', homepage: undefined },
      ]),
    );
  });

  it('缺少同版本包时返回空列表', () => {
    const modules = path.join(root, 'node_modules');
    fs.mkdirSync(modules, { recursive: true });

    expect(collectInstalledPackages(modules)).toEqual([]);
  });
});
