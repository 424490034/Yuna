/**
 * package-resources-core.cjs
 *
 * 打包资源校验基础能力：路径规整、extraResources 读取、清单与作用域检查。
 */

const fs = require('node:fs');
const path = require('node:path');
const { REQUIRED_RESOURCE_LAYOUT } = require('./package-resources-manifest.cjs');

// Node 平台名到 electron-builder 平台字段的映射
const PLATFORM_KEYS = {
  win32: 'win',
  darwin: 'mac',
  linux: 'linux',
};

// 构造统一错误对象
function createError(code, message, extra = {}) {
  return { code, message, ...extra };
}

// 规范化资源路径：统一分隔符、折叠重复斜杠、去掉相对前缀与尾斜杠
function normalizeResourcePath(value) {
  if (typeof value !== 'string') {
    return '';
  }
  let result = value.trim().replace(/\\/g, '/').replace(/\/+/g, '/');
  while (result.startsWith('./')) {
    result = result.slice(2);
  }
  return result.replace(/\/+$/, '');
}

// 判断资源路径是否越界：拒绝空值、绝对路径、盘符路径与 .. 片段
function isUnsafeResourcePath(value) {
  if (typeof value !== 'string' || value.includes('\0')) {
    return true;
  }
  const slashed = value.trim().replace(/\\/g, '/');
  if (!slashed) {
    return true;
  }
  if (slashed.startsWith('/') || /^[a-zA-Z]:\//.test(slashed)) {
    return true;
  }
  return normalizeResourcePath(value)
    .split('/')
    .some((segment) => segment === '..');
}

// 统一读取 extraResources 数组
function toEntryArray(value) {
  return Array.isArray(value) ? value : [];
}

// 读取仓库 package.json 的 electron-builder 配置
function readBuildConfig(root = process.cwd()) {
  const raw = fs.readFileSync(path.join(root, 'package.json'), 'utf8');
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === 'object' && parsed.build ? parsed.build : {};
}

// 规整单个配置条目并保留原始值用于报错
function normalizeEntry(entry, scope, index) {
  const rawFrom = entry && typeof entry === 'object' ? entry.from : undefined;
  const rawTo = entry && typeof entry === 'object' ? entry.to : undefined;
  return {
    scope,
    index,
    from: normalizeResourcePath(rawFrom),
    to: normalizeResourcePath(rawTo),
    rawFrom,
    rawTo,
    invalid: !entry || typeof entry !== 'object' || Array.isArray(entry),
  };
}

// 按安装目标查找资源清单 id，供重复项定位
function findManifestIdByTarget(manifest, target) {
  const item = manifest.find((entry) => normalizeResourcePath(entry.to) === target);
  return item ? item.id : undefined;
}

// 校验资源清单自身：id/目标重复、路径不安全、字段缺失
function validateManifest(manifest) {
  const errors = [];
  const seenIds = new Set();
  const seenTargets = new Set();

  for (const item of manifest) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) {
      errors.push(createError('invalid-manifest', '资源清单缺少 id'));
      continue;
    }
    if (seenIds.has(item.id)) {
      errors.push(createError('duplicate-manifest', `资源清单 id 重复: ${item.id}`, { id: item.id }));
      continue;
    }
    seenIds.add(item.id);

    const target = normalizeResourcePath(item.to);
    if (isUnsafeResourcePath(item.from) || isUnsafeResourcePath(item.to)) {
      errors.push(
        createError('unsafe-path', `资源清单路径不安全: ${item.from} -> ${item.to}`, { id: item.id }),
      );
      continue;
    }
    // info 同一安装目标允许按互斥平台分别登记（如平台级 binaries 目录），平台集合相同才视为重复
    const platformSignature = Array.isArray(item.platforms)
      ? [...item.platforms].sort().join(',')
      : '*';
    const targetKey = `${target}::${platformSignature}`;
    if (seenTargets.has(targetKey)) {
      errors.push(
        createError('duplicate-manifest', `资源清单安装目标重复: ${target}`, { id: item.id }),
      );
      continue;
    }
    seenTargets.add(targetKey);
  }

  return errors;
}

// 校验单个作用域的配置条目：字段、路径安全与重复目标
function inspectScope(entries, scope, manifest) {
  const normalized = entries.map((entry, index) => normalizeEntry(entry, scope, index));
  const errors = [];
  const seenTargets = new Map();

  for (const entry of normalized) {
    if (entry.invalid || !entry.from || !entry.to) {
      errors.push(
        createError('invalid-entry', `${scope} extraResources[${entry.index}] 缺少 from/to`, {
          scope,
          path: String(entry.rawTo ?? entry.rawFrom ?? ''),
        }),
      );
      continue;
    }
    if (isUnsafeResourcePath(entry.rawFrom) || isUnsafeResourcePath(entry.rawTo)) {
      errors.push(
        createError(
          'unsafe-path',
          `${scope} extraResources 路径不安全: ${entry.rawFrom} -> ${entry.rawTo}`,
          { scope, path: String(entry.rawTo) },
        ),
      );
      continue;
    }
    if (seenTargets.has(entry.to)) {
      errors.push(
        createError(
          'duplicate-target',
          `${scope} extraResources 安装目标重复: ${entry.to}`,
          { id: findManifestIdByTarget(manifest, entry.to), scope, path: entry.to },
        ),
      );
      continue;
    }
    seenTargets.set(entry.to, entry);
  }

  return { entries: normalized, errors };
}

// 计算生效条目：平台级条目按安装目标覆盖公共条目
function getEffectiveExtraResources(buildConfig, platformId) {
  const common = toEntryArray(buildConfig && buildConfig.extraResources).map((entry, index) =>
    normalizeEntry(entry, 'common', index),
  );
  const platformKey = PLATFORM_KEYS[platformId];
  const platformConfig = platformKey ? buildConfig && buildConfig[platformKey] : undefined;
  const platform = toEntryArray(platformConfig && platformConfig.extraResources).map(
    (entry, index) => normalizeEntry(entry, 'platform', index),
  );
  const platformTargets = new Set(platform.map((entry) => entry.to));
  const inherited = common.filter((entry) => !platformTargets.has(entry.to));
  return [...inherited, ...platform];
}

// 查找覆盖资源清单目标的配置条目：精确目标优先，其次最长父目录
function findCoveringEntry(entries, target) {
  const matches = entries.filter(
    (entry) => entry.to && (entry.to === target || target.startsWith(`${entry.to}/`)),
  );
  matches.sort((left, right) => right.to.length - left.to.length);
  return matches[0];
}

// 根据父目录条目推导资源清单的真实源目录
function resolveCoveredFrom(entry, target) {
  if (entry.to === target) {
    return entry.from;
  }
  const prefix = `${entry.to}/`;
  if (entry.to && target.startsWith(prefix)) {
    return normalizeResourcePath(`${entry.from}/${target.slice(prefix.length)}`);
  }
  return '';
}

module.exports = {
  REQUIRED_RESOURCE_LAYOUT,
  PLATFORM_KEYS,
  createError,
  normalizeResourcePath,
  isUnsafeResourcePath,
  toEntryArray,
  readBuildConfig,
  normalizeEntry,
  findManifestIdByTarget,
  validateManifest,
  inspectScope,
  getEffectiveExtraResources,
  findCoveringEntry,
  resolveCoveredFrom,
};
