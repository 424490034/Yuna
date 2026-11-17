#!/usr/bin/env node

/**
 * 生成随安装包分发的第三方依赖清单与 SPDX SBOM。
 * 数据来源为 pnpm 的生产依赖许可证清单。
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// 仓库根目录
const ROOT = process.cwd();
// 输出目录
const OUTPUT_DIR = join(ROOT, 'build', 'legal');

/**
 * 读取项目版本号
 * @returns {string} 版本号
 */
function readVersion() {
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * 读取 pnpm 生产依赖许可证分组
 * @returns {Record<string, Array<{name: string, versions?: string[], license?: string, homepage?: string}>>} 许可证分组
 */
function readLicenseGroups() {
  const isWindows = process.platform === 'win32';
  const command = isWindows ? process.env.ComSpec || 'cmd.exe' : 'pnpm';
  const args = isWindows
    ? ['/d', '/s', '/c', 'pnpm licenses list --json --prod']
    : ['licenses', 'list', '--json', '--prod'];
  const raw = execFileSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

/**
 * 生成稳定且合法的 SPDX 标识
 * @param {string} name 包名
 * @param {string} version 版本
 * @param {number} index 序号
 * @returns {string} SPDX 标识
 */
function toSpdxId(name, version, index) {
  const normalized = `${name}-${version}-${index}`
    .replace(/[^A-Za-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `SPDXRef-Package-${normalized}`;
}

/**
 * 生成 SPDX 包条目
 * @param {Record<string, Array<{name: string, versions?: string[], license?: string, homepage?: string}>>} groups 许可证分组
 * @returns {Array<object>} SPDX 包条目
 */
function buildPackages(groups) {
  const packages = [];
  let index = 0;
  for (const license of Object.keys(groups).sort()) {
    for (const item of groups[license]) {
      const versions = Array.isArray(item.versions) && item.versions.length > 0 ? item.versions : ['NOASSERTION'];
      for (const version of versions) {
        index += 1;
        packages.push({
          SPDXID: toSpdxId(item.name, version, index),
          name: item.name,
          versionInfo: version,
          downloadLocation: item.homepage || 'NOASSERTION',
          filesAnalyzed: false,
          licenseConcluded: license || 'NOASSERTION',
          licenseDeclared: item.license || license || 'NOASSERTION',
          copyrightText: 'NOASSERTION',
        });
      }
    }
  }
  return packages;
}

/**
 * 生成许可证文本清单
 * @param {Record<string, Array<{name: string, versions?: string[], homepage?: string}>>} groups 许可证分组
 * @returns {string} Markdown 文本
 */
function buildLicenseReport(groups) {
  const lines = [
    '# Third-Party Dependency Licenses',
    '',
    'This file is generated from production dependencies. See THIRD_PARTY_NOTICES.md for bundled assets and trademarks.',
    '',
  ];
  for (const license of Object.keys(groups).sort()) {
    lines.push(`## ${license}`, '');
    for (const item of groups[license]) {
      const versions = Array.isArray(item.versions) ? item.versions.join(', ') : 'unknown';
      const homepage = item.homepage ? ` - ${item.homepage}` : '';
      lines.push(`- ${item.name}@${versions}${homepage}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * 主流程
 */
function main() {
  const version = readVersion();
  const groups = readLicenseGroups();
  const packages = buildPackages(groups);
  const now = new Date().toISOString();
  const sbom = {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: `yuna-${version}`,
    documentNamespace: `https://github.com/424490034/yuan-platform/sbom/${version}/${Date.now()}`,
    creationInfo: {
      created: now,
      creators: ['Tool: yuna-generate-sbom'],
    },
    packages,
  };

  mkdirSync(OUTPUT_DIR, { recursive: true });
  writeFileSync(join(OUTPUT_DIR, 'sbom.spdx.json'), `${JSON.stringify(sbom, null, 2)}\n`, 'utf8');
  writeFileSync(join(OUTPUT_DIR, 'THIRD_PARTY_LICENSES.txt'), buildLicenseReport(groups), 'utf8');

  console.log(`[sbom] 已生成 ${packages.length} 个生产依赖条目`);
}

main();
