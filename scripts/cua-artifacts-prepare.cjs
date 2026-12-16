// CUA 原生产物准备计划：校验已落位产物的完整性与摘要，判定是否缺失、损坏或过期需要重建。
// 供 scripts/prepare-cua-artifacts.mjs 与单元测试调用。
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { REQUIRED_RESOURCE_LAYOUT } = require('./package-resources-manifest.cjs');

// 产物落位目录内的构建时间戳文件名
const CUA_ARTIFACTS_STAMP_FILENAME = '.cua-artifacts-stamp.json';
// 平台 key 与资源清单条目 id 映射
const PLATFORM_ENTRY_IDS = {
  win: 'cua.win-artifacts',
  mac: 'cua.mac-artifacts',
};
// 收集源码时间戳时跳过的构建产物目录
const SKIPPED_SOURCE_DIRECTORIES = new Set([
  'bin',
  'obj',
  '.build',
  '.git',
  '.swiftpm',
  'target',
]);

/** 将 Node 平台名转换为资源清单平台 key */
function resolveArtifactPlatformKey(platformId) {
  if (platformId === 'win32') {
    return 'win';
  }
  if (platformId === 'darwin') {
    return 'mac';
  }
  return undefined;
}

/** 读取指定平台的 CUA 资源清单条目 */
function resolveCuaArtifactEntry(platformKey, layout = REQUIRED_RESOURCE_LAYOUT) {
  const id = PLATFORM_ENTRY_IDS[platformKey];
  const entry = layout.find((item) => item && item.id === id);
  if (!entry) {
    throw new Error(`cua-artifacts-prepare: 未找到 CUA 资源清单条目 ${String(id)}`);
  }
  return entry;
}

/** 校验已落位的 CUA 原生产物并返回缺失、摘要与过期问题 */
function inspectCuaArtifacts(options = {}) {
  const {
    root,
    platformKey,
    arch,
    sourceMtimeMs,
    layout = REQUIRED_RESOURCE_LAYOUT,
  } = options;
  const platformId = platformKey === 'win' ? 'win32' : 'darwin';
  const entry = resolveCuaArtifactEntry(platformKey, layout);
  const issues = [];
  const issueKeys = new Set();
  const files = new Map();
  /** 记录去重后的问题 */
  const addIssue = (code, relativePath, message) => {
    const key = `${code}:${relativePath}`;
    if (issueKeys.has(key)) {
      return;
    }
    issueKeys.add(key);
    issues.push({ code, path: relativePath, message });
  };
  /** 检查单个产物文件是否存在 */
  const checkFile = (relativePath) => {
    const fullPath = path.join(root, relativePath);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile()) {
        addIssue('missing-file', relativePath, `产物不是文件: ${relativePath}`);
        return undefined;
      }
      files.set(relativePath, stat);
      return stat;
    } catch {
      addIssue('missing-file', relativePath, `缺少产物文件: ${relativePath}`);
      return undefined;
    }
  };

  // 检查基础必需文件
  for (const relativePath of entry.requiredFiles ?? []) {
    checkFile(relativePath);
  }

  // 检查应用包回执与回执展开后的文件
  if (entry.bundleReceipt) {
    const receipt = entry.bundleReceipt;
    const receiptPath = path.join(root, receipt.record);
    let record;
    try {
      record = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    } catch {
      record = undefined;
    }
    const bundle = record && typeof record === 'object' && !Array.isArray(record)
      ? record[receipt.field]
      : undefined;
    const pattern = receipt.pattern !== undefined ? new RegExp(receipt.pattern, 'u') : undefined;
    if (
      typeof bundle !== 'string'
      || (pattern !== undefined && !pattern.test(bundle))
    ) {
      addIssue('record-invalid', receipt.record, `应用包回执无效: ${receipt.record}`);
    } else {
      const expand = (template) => template.replaceAll('${bundle}', bundle);
      for (const template of receipt.files ?? []) {
        checkFile(expand(template));
      }
      for (const template of receipt.executableFiles ?? []) {
        const relativePath = expand(template);
        const stat = checkFile(relativePath);
        if (stat && process.platform !== 'win32' && (stat.mode & 0o111) === 0) {
          addIssue('missing-executable-bit', relativePath, `可执行文件缺少执行权限: ${relativePath}`);
        }
      }
    }
  }

  // 检查构建记录字段与二进制摘要
  for (const proof of entry.checksumProofs ?? []) {
    const recordPath = path.join(root, proof.record);
    let record;
    try {
      record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    } catch {
      addIssue('record-invalid', proof.record, `构建记录无法读取: ${proof.record}`);
      continue;
    }
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      addIssue('record-invalid', proof.record, `构建记录不是对象: ${proof.record}`);
      continue;
    }
    for (const field of proof.requiredRecordFields ?? []) {
      const value = record[field];
      if (value === undefined || value === null || value === '') {
        addIssue('record-invalid', proof.record, `构建记录缺少字段 ${field}: ${proof.record}`);
      }
    }
    // 校验记录声明的目标平台与当前产物目录一致
    const expectedPlatform = proof.record.startsWith('cua-windows/')
      ? 'windows'
      : `${platformId}-${arch}`;
    if (typeof record.platform === 'string' && record.platform !== expectedPlatform) {
      addIssue(
        'platform-mismatch',
        proof.record,
        `产物平台不一致: ${proof.record} 期望 ${expectedPlatform}，实际 ${record.platform}`,
      );
    }
    const hashField = proof.hashField ?? 'sha256';
    const filePath = path.join(root, proof.file);
    let actualHash;
    try {
      actualHash = createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    } catch {
      continue;
    }
    if (typeof record[hashField] !== 'string' || record[hashField].toLowerCase() !== actualHash) {
      addIssue('checksum-mismatch', proof.file, `产物摘要不一致: ${proof.file}`);
    }
  }

  // 产物中最新的修改时间
  let artifactMtimeMs = 0;
  for (const stat of files.values()) {
    if (stat.mtimeMs > artifactMtimeMs) {
      artifactMtimeMs = stat.mtimeMs;
    }
  }

  // 按源码时间戳与构建时间戳判定产物是否过期
  let stamped = false;
  if (
    issues.length === 0
    && typeof sourceMtimeMs === 'number'
    && Number.isFinite(sourceMtimeMs)
  ) {
    let stamp;
    try {
      stamp = JSON.parse(fs.readFileSync(path.join(root, CUA_ARTIFACTS_STAMP_FILENAME), 'utf8'));
    } catch {
      stamp = undefined;
    }
    if (stamp && typeof stamp === 'object' && !Array.isArray(stamp)) {
      if (
        stamp.platformKey !== platformKey
        || stamp.arch !== arch
        || typeof stamp.sourceMtimeMs !== 'number'
        || stamp.sourceMtimeMs < sourceMtimeMs
      ) {
        addIssue('source-changed', '.', '原生源码已更新，产物需要重建');
      } else {
        stamped = true;
      }
    } else if (artifactMtimeMs < sourceMtimeMs) {
      addIssue('artifact-outdated', '.', '已落位产物早于原生源码，需要重建');
    }
  }

  return {
    ready: issues.length === 0,
    stamped,
    issues,
    artifactMtimeMs,
  };
}

/** 计算原生源码路径集合的最新修改时间 */
function latestSourceMtimeMs(sourcePaths) {
  let latest = 0;
  /** 递归遍历源码目录 */
  const visit = (target) => {
    let stat;
    try {
      stat = fs.statSync(target);
    } catch {
      return;
    }
    if (stat.mtimeMs > latest) {
      latest = stat.mtimeMs;
    }
    if (!stat.isDirectory()) {
      return;
    }
    for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
      if (entry.isDirectory() && SKIPPED_SOURCE_DIRECTORIES.has(entry.name)) {
        continue;
      }
      visit(path.join(target, entry.name));
    }
  };
  for (const sourcePath of sourcePaths) {
    visit(sourcePath);
  }
  return latest;
}

/** 写入 CUA 产物构建时间戳 */
function writeCuaArtifactStamp(options) {
  const { root, platformKey, arch, sourceMtimeMs } = options;
  fs.mkdirSync(root, { recursive: true });
  const stampPath = path.join(root, CUA_ARTIFACTS_STAMP_FILENAME);
  fs.writeFileSync(
    stampPath,
    `${JSON.stringify({ schemaVersion: 1, platformKey, arch, sourceMtimeMs }, null, 2)}\n`,
  );
  return stampPath;
}

module.exports = {
  CUA_ARTIFACTS_STAMP_FILENAME,
  inspectCuaArtifacts,
  latestSourceMtimeMs,
  resolveArtifactPlatformKey,
  resolveCuaArtifactEntry,
  writeCuaArtifactStamp,
};
