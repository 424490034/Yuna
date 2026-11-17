/**
 * @jest-environment node
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** SBOM 结构 */
interface SbomFile {
  spdxVersion: string;
  documentNamespace: string;
  packages: Array<{
    name: string;
    versionInfo: string;
    licenseDeclared: string;
  }>;
}

/**
 * 写入测试包
 * @param directory 包目录
 * @param name 包名
 * @param version 版本
 * @param license 许可证
 */
const writePackage = async (
  directory: string,
  name: string,
  version: string,
  license: string,
): Promise<void> => {
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, 'package.json'),
    JSON.stringify({ name, version, license }),
    'utf8',
  );
};

describe('Headless Docker SBOM', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-docker-sbom-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('生成 SPDX、许可证清单并保持可复现', async () => {
    const nodeModules = path.join(root, 'node_modules');
    const output = path.join(root, 'legal');
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({
        name: 'yuna-headless-server-deps',
        version: '0.0.0',
        license: 'MIT',
      }),
      'utf8',
    );
    await writePackage(
      path.join(nodeModules, 'express'),
      'express',
      '4.22.2',
      'MIT',
    );
    await writePackage(
      path.join(nodeModules, '@scope', 'pkg'),
      '@scope/pkg',
      '1.0.0',
      'Apache-2.0',
    );
    await writePackage(
      path.join(nodeModules, 'express', 'node_modules', 'nested'),
      'nested',
      '2.0.0',
      'ISC',
    );
    const script = path.join(
      process.cwd(),
      'deploy/nas/generate-sbom.mjs',
    );
    const env = { ...process.env, SOURCE_DATE_EPOCH: '1700000000' };
    execFileSync(process.execPath, [script, nodeModules, output], { env });
    const first = JSON.parse(
      await readFile(path.join(output, 'sbom.spdx.json'), 'utf8'),
    ) as SbomFile;
    const licenses = await readFile(
      path.join(output, 'THIRD_PARTY_LICENSES.txt'),
      'utf8',
    );
    expect(first.spdxVersion).toBe('SPDX-2.3');
    expect(first.packages.map((item) => item.name)).toEqual(
      expect.arrayContaining([
        'yuna-headless-server-deps',
        'express',
        '@scope/pkg',
        'nested',
      ]),
    );
    expect(licenses).toContain('@scope/pkg@1.0.0  Apache-2.0');
    expect(licenses).toContain('nested@2.0.0  ISC');

    execFileSync(process.execPath, [script, nodeModules, output], { env });
    const second = JSON.parse(
      await readFile(path.join(output, 'sbom.spdx.json'), 'utf8'),
    ) as SbomFile;
    expect(second.documentNamespace).toBe(first.documentNamespace);
    expect(second.packages).toEqual(first.packages);
  });
});
