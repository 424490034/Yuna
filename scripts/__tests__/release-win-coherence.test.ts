// 发版产物同源校验测试：latest.yml 与 blockmap 必须描述同一个 exe
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

import {
  parseBlockmapInstallerSize,
  parseLatestYmlInstallerInfo,
  verifyReleaseArtifactCoherence,
} from '../lib/release-win-core';

// 测试用安装包内容与摘要
const INSTALLER_BYTES = Buffer.from('yuna-installer-fixture-bytes');
const INSTALLER_SHA512 = createHash('sha512').update(INSTALLER_BYTES).digest('base64');

// 构造与安装包一致的 latest.yml 原文
function makeCoherentYml(): string {
  return [
    'version: 9.9.9',
    'files:',
    '  - url: Yuna_Setup_9.9.9.exe',
    `    sha512: ${INSTALLER_SHA512}`,
    `    size: ${INSTALLER_BYTES.length}`,
    'path: Yuna_Setup_9.9.9.exe',
    `sha512: ${INSTALLER_SHA512}`,
    "releaseDate: '2026-12-28T00:00:00.000Z'",
    '',
  ].join('\n');
}

// 构造与安装包一致的 blockmap 原文（块大小之和等于安装包字节数）
function makeCoherentBlockmap(): string {
  return JSON.stringify({
    version: '2',
    files: [{ name: 'file', offset: 0, checksums: ['aa', 'bb'], sizes: [20, INSTALLER_BYTES.length - 20] }],
  });
}

// 构造同源校验入参，允许逐字段覆盖以模拟不同源产物
function makeCoherenceInput(overrides?: {
  installerSha512?: string;
  installerSize?: number;
  latestYmlRaw?: string;
  blockmapRaw?: string | Uint8Array;
}): Parameters<typeof verifyReleaseArtifactCoherence>[0] {
  return {
    installerName: 'Yuna_Setup_9.9.9.exe',
    installerSize: overrides?.installerSize ?? INSTALLER_BYTES.length,
    installerSha512: overrides?.installerSha512 ?? INSTALLER_SHA512,
    latestYmlRaw: overrides?.latestYmlRaw ?? makeCoherentYml(),
    blockmapRaw: overrides?.blockmapRaw ?? makeCoherentBlockmap(),
  };
}

describe('发版产物同源校验', () => {
  test('一致的三件套通过校验', () => {
    expect(() => verifyReleaseArtifactCoherence(makeCoherenceInput())).not.toThrow();
  });

  test('latest.yml sha512 与 exe 不一致时报错并提示重新完整打包', () => {
    expect(() =>
      verifyReleaseArtifactCoherence(makeCoherenceInput({ installerSha512: 'Zm9vYmFy' })),
    ).toThrow(/sha512 与安装包实际校验和不一致/);
  });

  test('latest.yml 声明大小与 exe 不一致时报错', () => {
    expect(() =>
      verifyReleaseArtifactCoherence(makeCoherenceInput({ installerSize: 12345 })),
    ).toThrow(/声明大小 28 与安装包实际大小 12345 不一致/);
  });

  test('latest.yml 指向的安装包名与待上传 exe 不一致时报错', () => {
    const yml = makeCoherentYml().replace('Yuna_Setup_9.9.9.exe', 'Other_Setup_9.9.9.exe');
    expect(() => verifyReleaseArtifactCoherence(makeCoherenceInput({ latestYmlRaw: yml }))).toThrow(
      /指向 Other_Setup_9.9.9\.exe/,
    );
  });

  test('latest.yml 缺少 files 条目、size 或 sha512 时抛出解析错误', () => {
    expect(() => parseLatestYmlInstallerInfo('version: 9.9.9\n')).toThrow(
      /未找到 files 安装包条目/,
    );
    expect(() =>
      parseLatestYmlInstallerInfo('files:\n  - url: a.exe\n    sha512: abc\n'),
    ).toThrow(/未找到安装包大小 size/);
    expect(() => parseLatestYmlInstallerInfo('files:\n  - url: a.exe\n    size: 3\n')).toThrow(
      /未找到 sha512 校验和/,
    );
  });

  test('blockmap 总块大小与 exe 不一致时报错', () => {
    const blockmap = JSON.stringify({
      version: '2',
      files: [{ name: 'file', offset: 0, checksums: ['aa'], sizes: [999] }],
    });
    expect(() =>
      verifyReleaseArtifactCoherence(makeCoherenceInput({ blockmapRaw: blockmap })),
    ).toThrow(/blockmap 描述大小 999 与安装包实际大小/);
  });

  test('blockmap 非法 JSON、缺 sizes 或非法块大小时抛出解析错误', () => {
    expect(() => parseBlockmapInstallerSize('not-json')).toThrow(/不是合法 JSON/);
    expect(() => parseBlockmapInstallerSize('{"files": []}')).toThrow(/未找到 files\[0\]\.sizes/);
    expect(() =>
      parseBlockmapInstallerSize('{"files": [{"sizes": [10, -2]}]}'),
    ).toThrow(/非法块大小/);
  });

  test('gzip 压缩的 blockmap 同样能解析并完成同源校验', () => {
    const gzipped = gzipSync(Buffer.from(makeCoherentBlockmap(), 'utf8'));

    expect(parseBlockmapInstallerSize(gzipped)).toBe(INSTALLER_BYTES.length);
    expect(() =>
      verifyReleaseArtifactCoherence(makeCoherenceInput({ blockmapRaw: gzipped })),
    ).not.toThrow();
  });
});
