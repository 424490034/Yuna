#!/usr/bin/env node

/**
 * 生成 Headless 容器依赖的 SPDX SBOM 与许可证清单。
 * 用法：node generate-sbom.mjs [node_modules] [输出目录]
 */

import { createHash } from 'node:crypto';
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
 * 生成 SPDX 标识片段
 * @param {string} value 原始值
 * @returns {string} 安全片段
 */
const toSpdxId = (value) =>
  value.replace(/[^A-Za-z0-9.-]+/g, '-').replace(/^-+|-+$/g, '') || 'package';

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
};

void main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
