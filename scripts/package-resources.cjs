/**
 * package-resources.cjs
 *
 * 打包资源校验入口：extraResources 清单、安装落位、缺失、重复与路径穿越。
 * platformId 采用 Node 平台名，对应 electron-builder 的 win/mac/linux 字段。
 */

const fs = require('node:fs');
const path = require('node:path');
const core = require('./package-resources-core.cjs');

const {
  REQUIRED_RESOURCE_LAYOUT,
  PLATFORM_KEYS,
  createError,
  normalizeResourcePath,
  isUnsafeResourcePath,
  readBuildConfig,
  toEntryArray,
  validateManifest,
  inspectScope,
  getEffectiveExtraResources,
  findCoveringEntry,
  resolveCoveredFrom,
} = core;

// 校验资源清单与 extraResources、安装落位及关键文件
function validateExtraResources(options) {
  const {
    buildConfig,
    platformId,
    root = process.cwd(),
    manifest = REQUIRED_RESOURCE_LAYOUT,
    requireBuildOutputs = false,
    // info electron-builder 的 from 支持 ${arch} 模板，比较前按目标架构展开
    arch = process.arch,
  } = options;

  const errors = validateManifest(manifest);
  const platformKey = PLATFORM_KEYS[platformId] ?? platformId;
  const platformConfig = PLATFORM_KEYS[platformId]
    ? buildConfig && buildConfig[PLATFORM_KEYS[platformId]]
    : undefined;
  const commonScope = inspectScope(
    toEntryArray(buildConfig && buildConfig.extraResources),
    '公共',
    manifest,
  );
  const platformScope = inspectScope(
    toEntryArray(platformConfig && platformConfig.extraResources),
    platformKey,
    manifest,
  );
  errors.push(...commonScope.errors, ...platformScope.errors);

  const effective = getEffectiveExtraResources(buildConfig, platformId);
  const checked = [];
  const skipped = [];

  for (const item of manifest) {
    if (!item || typeof item.id !== 'string') {
      continue;
    }
    // info 平台过滤：manifest 条目可声明 platforms（win/mac/linux），未声明则全平台生效
    if (Array.isArray(item.platforms) && !item.platforms.includes(platformKey)) {
      skipped.push(item.id);
      continue;
    }
    const target = normalizeResourcePath(item.to);
    const source = normalizeResourcePath(item.from);

    const covering = findCoveringEntry(effective, target);
    if (!covering) {
      errors.push(
        createError('missing-entry', `extraResources 缺少安装目标: ${target}（${item.id}）`, {
          id: item.id,
          path: target,
        }),
      );
      continue;
    }

    const expectedSource = resolveCoveredFrom(covering, target).replaceAll('${arch}', arch);
    if (expectedSource !== source) {
      errors.push(
        createError(
          'source-mismatch',
          `资源源目录不一致: ${item.id} 期望 ${source}，配置为 ${expectedSource}`,
          { id: item.id, path: expectedSource },
        ),
      );
      continue;
    }

    if (item.sourceKind !== 'static' && !requireBuildOutputs) {
      skipped.push(item.id);
      continue;
    }

    checked.push(item.id);
    const sourcePath = path.resolve(root, source);
    let sourceStat;
    try {
      sourceStat = fs.statSync(sourcePath);
    } catch {
      sourceStat = null;
    }
    if (!sourceStat || !sourceStat.isDirectory()) {
      errors.push(
        createError('missing-source', `资源源目录缺失: ${source}（${item.id}）`, {
          id: item.id,
          path: sourcePath,
        }),
      );
      continue;
    }

    for (const relative of item.requiredFiles ?? []) {
      const filePath = path.join(sourcePath, relative);
      let fileStat;
      try {
        fileStat = fs.statSync(filePath);
      } catch {
        fileStat = null;
      }
      if (!fileStat || !fileStat.isFile()) {
        errors.push(
          createError('missing-file', `资源文件缺失: ${relative}（${item.id}）`, {
            id: item.id,
            path: filePath,
          }),
        );
      }
    }
  }

  return { ok: errors.length === 0, errors, checked, skipped };
}

// 生成便于命令行阅读的校验报告
function formatValidationReport(result) {
  const lines = [];
  lines.push(result.ok ? '[OK] 打包资源布局校验通过' : '[FAIL] 打包资源布局校验失败');
  if (result.checked.length > 0) {
    lines.push(`已检查: ${result.checked.join(', ')}`);
  }
  if (result.skipped.length > 0) {
    lines.push(`构建后检查: ${result.skipped.join(', ')}`);
  }
  for (const error of result.errors) {
    lines.push(`[${error.code}] ${error.message}`);
  }
  return lines.join('\n');
}

module.exports = {
  ...core,
  REQUIRED_RESOURCE_LAYOUT,
  normalizeResourcePath,
  isUnsafeResourcePath,
  readBuildConfig,
  getEffectiveExtraResources,
  validateManifest,
  validateExtraResources,
  formatValidationReport,
};
