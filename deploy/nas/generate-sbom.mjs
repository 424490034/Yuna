#!/usr/bin/env node

/**
 * 生成 Headless 容器依赖的 SPDX SBOM 与许可证清单。
 * 用法：node generate-sbom.mjs [node_modules] [输出目录]
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * 判断路径是否为目录
 * @param {import('node:fs').Dirent} entry 目录项
 * @returns {boolean} 是否目录
 */
const isDirectory = (entry) => entry.isDirectory() || entry.isSymbolicLink();

/**
 * 读取 JSON 文件
 * @param {string} file 文件路径
 * @returns {Promise<unknown | null>} 解析结果
 */
const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
};

/**
 * 读取许可证表达式
 * @param {unknown} value package.json license 字段
 * @returns {string} 许可证表达式
 */
const readLicense = (value) => {
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  if (typeof value === 'object' && value !== null) {
    const type = value.type;
    if (typeof type === 'string' && type.trim()) {
      return type.trim();
    }
  }
  return 'NOASSERTION';
};

/**
 * 读取包清单
 * @param {string} directory 包目录
 * @returns {Promise<{ name: string, version: string, license: string } | null>} 包信息
 */
const readManifest = async (directory) => {
  const manifest = await readJson(path.join(directory, 'package.json'));
  if (typeof manifest !== 'object' || manifest === null) {
    return null;
  }
  const name = manifest.name;
  const version = manifest.version;
  if (typeof name !== 'string' || !name.trim()) {
    return null;
  }
  return {
    name: name.trim(),
    version: typeof version === 'string' ? version.trim() : '',
    license: readLicense(manifest.license),
  };
};

/**
 * 递归收集 node_modules 包
 * @param {string} root node_modules 目录
 * @param {Map<string, { name: string, version: string, license: string }>} seen 去重表
 * @returns {Promise<void>}
 */
const collectPackages = async (root, seen) => {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!isDirectory(entry) || entry.name.startsWith('.')) {
      continue;
    }
    const current = path.join(root, entry.name);
    if (entry.name.startsWith('@')) {
      await collectPackages(current, seen);
      continue;
    }
    const manifest = await readManifest(current);
    if (manifest) {
      seen.set(`${manifest.name}@${manifest.version}`, manifest);
    }
    await collectPackages(path.join(current, 'node_modules'), seen);
  }
};

/**
 * 从 Debian copyright 文件提取许可证名称
 * @param {string} packageName 包名
 * @returns {Promise<string[]>} 许可证名称
 */
const readSystemLicenses = async (packageName) => {
  const file = path.join('/usr/share/doc', packageName, 'copyright');
  const content = await readFile(file, 'utf8').catch(() => null);
  if (!content) {
    return [];
  }
  const names = new Set();
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*License:\s*(.+)$/i.exec(line);
    if (match) {
      names.add(match[1].trim());
    }
  }
  return Array.from(names).sort();
};

/**
 * 收集 Debian 系统包，非 Debian 环境返回空数组
 * @returns {Promise<Array<{name: string, version: string, architecture: string, maintainer: string, licenses: string[]}>>} 系统包
 */
const collectSystemPackages = async () => {
  if (!existsSync('/var/lib/dpkg/status')) {
    return [];
  }
  let raw;
  try {
    raw = execFileSync(
      'dpkg-query',
      ['-W', '-f=${Package}\t${Version}\t${Architecture}\t${Maintainer}\n'],
      { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );
  } catch {
    return [];
  }
  const packages = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const [name, version, architecture, maintainer] = line.split('\t');
    if (!name) {
      continue;
    }
    packages.push({
      name,
      version: version || 'NOASSERTION',
      architecture: architecture || 'NOASSERTION',
      maintainer: maintainer || 'NOASSERTION',
      licenses: await readSystemLicenses(name),
    });
  }
  return packages.sort((left, right) => {
    const nameOrder = left.name.localeCompare(right.name);
    return nameOrder !== 0 ? nameOrder : left.version.localeCompare(right.version);
  });
};

/**
 * 生成 SPDX 标识片段
 * @param {string} value 原始值
 * @returns {string} 安全片段
 */
const toSpdxId = (value) =>
  value.replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '') || 'package';

/**
 * 规范化 SPDX supplier
 * @param {string} value Debian Maintainer
 * @returns {string} SPDX supplier
 */
const toSpdxSupplier = (value) => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return 'NOASSERTION';
  }
  return /^(Person|Organization):/i.test(trimmed)
    ? trimmed
    : `Organization: ${trimmed}`;
};

/**
 * 计算稳定摘要
 * @param {string} value 输入
 * @returns {string} 十六进制摘要
 */
const digest = (value) => createHash('sha256').update(value).digest('hex');

/**
 * 主流程
 */
const main = async () => {
  const nodeModules = path.resolve(
    process.argv[2] ?? path.join(process.cwd(), 'node_modules'),
  );
  const output = path.resolve(process.argv[3] ?? path.join(process.cwd(), 'legal'));
  const seen = new Map();
  await collectPackages(nodeModules, seen);
  const rootManifest = await readManifest(path.dirname(nodeModules));
  if (rootManifest) {
    seen.set(`${rootManifest.name}@${rootManifest.version}`, rootManifest);
  }
  const packages = Array.from(seen.values()).sort((left, right) => {
    const nameOrder = left.name.localeCompare(right.name);
    return nameOrder !== 0
      ? nameOrder
      : left.version.localeCompare(right.version);
  });
  const epoch = Number(process.env.SOURCE_DATE_EPOCH ?? '');
  const createdAt = Number.isFinite(epoch) && epoch > 0
    ? new Date(epoch * 1000).toISOString()
    : new Date().toISOString();
  const namespace = `urn:yuna:sbom:${digest(
    packages.map((item) => `${item.name}@${item.version}:${item.license}`).join('|'),
  )}`;
  const spdxPackages = packages.map((item, index) => ({
    name: item.name,
    versionInfo: item.version || '0.0.0',
    SPDXID: `SPDXRef-Package-${index + 1}-${toSpdxId(item.name)}`,
    downloadLocation: 'NOASSERTION',
    filesAnalyzed: false,
    licenseConcluded: item.license,
    licenseDeclared: item.license,
    supplier: 'NOASSERTION',
  }));
  const sbom = {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: 'yuna-headless-server',
    documentNamespace: namespace,
    creationInfo: {
      created: createdAt,
      creators: [`Tool: yuna-docker-sbom-${process.version}`],
    },
    packages: spdxPackages,
    relationships: spdxPackages.map((item) => ({
      spdxElementId: 'SPDXRef-DOCUMENT',
      relationshipType: 'DESCRIBES',
      relatedSpdxElement: item.SPDXID,
    })),
  };
  const licenses = [
    '# Headless Server Third-Party Licenses',
    '',
    `Packages: ${packages.length}`,
    '',
    ...packages.map(
      (item) => `${item.name}@${item.version || '0.0.0'}  ${item.license}`,
    ),
    '',
  ].join('\n');
  await mkdir(output, { recursive: true });
  await writeFile(
    path.join(output, 'sbom.spdx.json'),
    `${JSON.stringify(sbom, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    path.join(output, 'THIRD_PARTY_LICENSES.txt'),
    licenses,
    'utf8',
  );
  process.stdout.write(
    `SBOM: ${packages.length} packages -> ${path.join(output, 'sbom.spdx.json')}\n`,
  );

  // 系统包只在实际 Debian 环境生成，非 Debian 环境不写占位文件
  const systemPackages = await collectSystemPackages();
  if (systemPackages.length === 0) {
    process.stdout.write('System SBOM: skipped (dpkg-query unavailable)\n');
    return;
  }
  const systemNamespace = `urn:yuna:system-sbom:${digest(
    systemPackages
      .map((item) => `${item.name}@${item.version}:${item.licenses.join(',')}`)
      .join('|'),
  )}`;
  const systemSpdxPackages = systemPackages.map((item, index) => ({
    name: item.name,
    versionInfo: item.version,
    SPDXID: `SPDXRef-SystemPackage-${index + 1}-${toSpdxId(item.name)}`,
    downloadLocation: 'NOASSERTION',
    filesAnalyzed: false,
    licenseConcluded: 'NOASSERTION',
    licenseDeclared: 'NOASSERTION',
    licenseComments:
      item.licenses.length > 0
        ? `Debian copyright: ${item.licenses.join(', ')}`
        : 'Debian copyright 未提取到许可证名称',
    supplier: toSpdxSupplier(item.maintainer),
    externalRefs: [
      {
        referenceCategory: 'PACKAGE-MANAGER',
        referenceType: 'purl',
        referenceLocator: `pkg:deb/debian/${encodeURIComponent(item.name)}@${encodeURIComponent(item.version)}?arch=${encodeURIComponent(item.architecture)}`,
      },
    ],
  }));
  const systemSbom = {
    spdxVersion: 'SPDX-2.3',
    dataLicense: 'CC0-1.0',
    SPDXID: 'SPDXRef-DOCUMENT',
    name: 'yuna-headless-server-system-packages',
    documentNamespace: systemNamespace,
    creationInfo: {
      created: createdAt,
      creators: [`Tool: yuna-docker-system-sbom-${process.version}`],
    },
    packages: systemSpdxPackages,
    relationships: systemSpdxPackages.map((item) => ({
      spdxElementId: 'SPDXRef-DOCUMENT',
      relationshipType: 'DESCRIBES',
      relatedSpdxElement: item.SPDXID,
    })),
  };
  const systemLicenses = [
    '# Headless Server System Package Licenses',
    '',
    'Source: dpkg-query; license names extracted from /usr/share/doc/<package>/copyright',
    `Packages: ${systemPackages.length}`,
    '',
    ...systemPackages.map(
      (item) =>
        `${item.name}@${item.version} (${item.architecture})  ${
          item.licenses.length > 0 ? item.licenses.join('; ') : 'NOASSERTION'
        }`,
    ),
    '',
  ].join('\n');
  await writeFile(
    path.join(output, 'system-packages.spdx.json'),
    `${JSON.stringify(systemSbom, null, 2)}\n`,
    'utf8',
  );
  await writeFile(
    path.join(output, 'SYSTEM_PACKAGE_LICENSES.txt'),
    systemLicenses,
    'utf8',
  );
  process.stdout.write(
    `System SBOM: ${systemPackages.length} packages -> ${path.join(output, 'system-packages.spdx.json')}\n`,
  );
};

void main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
