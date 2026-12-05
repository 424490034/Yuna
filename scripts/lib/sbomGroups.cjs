'use strict';

/**
 * 将已安装依赖归并为许可证分组
 * @param {Array<{name: string, version: string, license: string, homepage?: string}>} installed 依赖列表
 * @returns {Record<string, Array<{name: string, versions: string[], license: string, homepage?: string}>>} 许可证分组
 */
function groupInstalledPackages(installed) {
  const groups = {};
  for (const item of installed) {
    if (!item?.name || !item?.version) continue;
    const license = item.license || 'UNKNOWN';
    const list = groups[license] ?? (groups[license] = []);
    let entry = list.find((candidate) => candidate.name === item.name);
    if (!entry) {
      entry = { name: item.name, versions: [], license, homepage: item.homepage };
      list.push(entry);
    }
    if (!entry.versions.includes(item.version)) {
      entry.versions.push(item.version);
    }
  }
  for (const list of Object.values(groups)) {
    for (const entry of list) {
      entry.versions.sort();
    }
  }
  return groups;
}

/**
 * 构造稳定且合法的 SPDX 标识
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
 * 构造 SPDX 包条目
 * @param {Record<string, Array<{name: string, versions?: string[], license?: string, homepage?: string}>>} groups 许可证分组
 * @returns {Array<object>} SPDX 包条目
 */
function buildPackages(groups) {
  const packages = [];
  let index = 0;
  for (const license of Object.keys(groups).sort()) {
    for (const item of groups[license]) {
      const versions =
        Array.isArray(item.versions) && item.versions.length > 0
          ? item.versions
          : ['NOASSERTION'];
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
 * 构造第三方许可证文本清单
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
 * 合并多组许可证分组
 * @param {...Record<string, Array<{name: string, versions?: string[], license?: string, homepage?: string}>>} groupSets 许可证分组
 * @returns {Record<string, Array<{name: string, versions: string[], license: string, homepage?: string}>>} 合并后的许可证分组
 */
function mergeLicenseGroups(...groupSets) {
  const merged = {};
  for (const groups of groupSets) {
    if (!groups) continue;
    for (const [license, items] of Object.entries(groups)) {
      const list = merged[license] ?? (merged[license] = []);
      for (const item of items) {
        if (!item || typeof item.name !== 'string') continue;
        const versions = Array.isArray(item.versions) ? item.versions : [];
        let entry = list.find((candidate) => candidate.name === item.name);
        if (!entry) {
          entry = {
            name: item.name,
            versions: [],
            license: item.license || license,
            homepage: item.homepage,
          };
          list.push(entry);
        }
        for (const version of versions) {
          if (!entry.versions.includes(version)) entry.versions.push(version);
        }
      }
    }
  }
  for (const list of Object.values(merged)) {
    for (const entry of list) {
      entry.versions.sort();
    }
  }
  return merged;
}

module.exports = { groupInstalledPackages, mergeLicenseGroups, buildPackages, buildLicenseReport };
