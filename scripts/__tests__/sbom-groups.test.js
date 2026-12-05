'use strict';

const {
  groupInstalledPackages,
  mergeLicenseGroups,
  buildPackages,
  buildLicenseReport,
} = require('../lib/sbomGroups.cjs');

describe('SBOM 许可证分组', () => {
  it('按许可证归并并合并同名依赖的多版本', () => {
    const groups = groupInstalledPackages([
      { name: 'alpha', version: '1.0.0', license: 'MIT', homepage: 'https://a.example' },
      { name: 'alpha', version: '1.2.0', license: 'MIT', homepage: 'https://a.example' },
      { name: 'beta', version: '2.0.0', license: 'MIT' },
      { name: 'gamma', version: '3.0.0', license: 'Apache-2.0' },
    ]);

    expect(Object.keys(groups).sort()).toEqual(['Apache-2.0', 'MIT']);
    expect(groups.MIT).toEqual([
      { name: 'alpha', versions: ['1.0.0', '1.2.0'], license: 'MIT', homepage: 'https://a.example' },
      { name: 'beta', versions: ['2.0.0'], license: 'MIT', homepage: undefined },
    ]);
  });

  it('缺失许可证标记为 UNKNOWN 并跳过非法条目', () => {
    const groups = groupInstalledPackages([
      { name: 'alpha', version: '1.0.0' },
      { name: '', version: '1.0.0', license: 'MIT' },
      { name: 'beta', version: '', license: 'MIT' },
    ]);

    expect(groups).toEqual({
      UNKNOWN: [{ name: 'alpha', versions: ['1.0.0'], license: 'UNKNOWN', homepage: undefined }],
    });
  });

  it('生成稳定的 SPDX 标识与许可证文本', () => {
    const groups = {
      MIT: [{ name: 'alpha', versions: ['1.0.0', '1.2.0'], license: 'MIT', homepage: 'https://a.example' }],
    };
    const packages = buildPackages(groups);

    expect(packages).toHaveLength(2);
    expect(packages[0]).toMatchObject({
      SPDXID: 'SPDXRef-Package-alpha-1.0.0-1',
      name: 'alpha',
      versionInfo: '1.0.0',
      downloadLocation: 'https://a.example',
      licenseConcluded: 'MIT',
      licenseDeclared: 'MIT',
    });
    expect(packages[1].SPDXID).toBe('SPDXRef-Package-alpha-1.2.0-2');
    expect(buildLicenseReport(groups)).toContain('- alpha@1.0.0, 1.2.0 - https://a.example');
  });

  it('合并主仓与 worker 许可证分组时保留多版本并去重', () => {
    const groups = mergeLicenseGroups(
      { MIT: [{ name: 'alpha', versions: ['1.0.0'], license: 'MIT', homepage: 'https://a.example' }] },
      { MIT: [{ name: 'alpha', versions: ['1.2.0'], license: 'MIT' }], 'Apache-2.0': [{ name: 'beta', versions: ['2.0.0'], license: 'Apache-2.0' }] },
    );

    expect(groups.MIT).toEqual([
      { name: 'alpha', versions: ['1.0.0', '1.2.0'], license: 'MIT', homepage: 'https://a.example' },
    ]);
    expect(groups['Apache-2.0']).toEqual([
      { name: 'beta', versions: ['2.0.0'], license: 'Apache-2.0', homepage: undefined },
    ]);
  });
});
