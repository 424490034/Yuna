// info IDE 工具 worker 开发产物准备核心逻辑：源码指纹、stamp 读写与就绪判定（纯文件操作，供脚本与测试复用）

const crypto = require('node:crypto');
const {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} = require('node:fs');
const path = require('node:path');

/** worker 产物入口（相对仓库根） */
const IDE_WORKER_DIST_ENTRY = path.join('build', 'ide', 'dist', 'ide-tool-worker.js');
/** worker 引擎版本清单（相对仓库根） */
const IDE_WORKER_ENGINE_VERSION = path.join('build', 'ide', 'dist', 'engine-version.json');
/** worker 产物 stamp（相对仓库根） */
const IDE_WORKER_ARTIFACTS_STAMP = path.join('build', 'ide', '.ide-worker-artifacts.json');
/** worker 原生包 vendor 目录（相对仓库根） */
const IDE_WORKER_VENDOR_DIR = path.join('build', 'ide', 'vendor');
/** worker 开发运行期 node_modules（相对仓库根；worker 从 dist 向上解析外置原生包） */
const IDE_WORKER_RUNTIME_NODE_MODULES = path.join('build', 'ide', 'node_modules');
/** 内置原生包相对 vendor 的路径段 */
const IDE_WORKER_INTERNAL_NATIVE_SEGMENTS = ['@yuna-platform', 'ide-natives'];
/** 兼容别名原生包相对 vendor 的路径段 */
const IDE_WORKER_ALIAS_NATIVE_SEGMENTS = ['@oh-my-pi', 'pi-natives'];
/** 内置原生包清单（相对仓库根） */
const IDE_WORKER_INTERNAL_NATIVE_MANIFEST = path.join(
  IDE_WORKER_VENDOR_DIR,
  '@yuna-platform',
  'ide-natives',
  'package.json',
);
/** 兼容别名原生包清单（相对仓库根） */
const IDE_WORKER_ALIAS_NATIVE_MANIFEST = path.join(
  IDE_WORKER_VENDOR_DIR,
  '@oh-my-pi',
  'pi-natives',
  'package.json',
);

/** 参与打包的源码目录（与 bundle-ide-tool 镜像范围一致） */
const IDE_WORKER_SOURCE_DIRS = [
  path.join('src', 'main', 'utils', 'ai'),
  path.join('src', 'main', 'utils', 'aiRuntime', 'ide', 'browser', 'v2'),
  path.join('src', 'main', 'utils', 'aiRuntime', 'securityCore'),
];

/** 参与打包的脚本与版本清单文件 */
const IDE_WORKER_SOURCE_FILES = [
  path.join('scripts', 'bundle-ide-tool.mjs'),
  path.join('scripts', 'lib', 'native-alias-core.ts'),
  path.join('scripts', 'lib', 'engine-version.mjs'),
  path.join('build', 'ide-tool-poc', 'package.json'),
];

/** 计算文件内容 sha256 */
function sha256File(filePath) {
  return crypto.createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

/** 递归收集目录文件（跳过测试目录） */
function collectDirectoryFiles(root, relativeDir, out) {
  const absoluteDir = path.join(root, relativeDir);
  if (!existsSync(absoluteDir)) return;
  if (!statSync(absoluteDir).isDirectory()) return;
  for (const name of readdirSync(absoluteDir)) {
    if (name === '__tests__') continue;
    const relativeChild = path.join(relativeDir, name);
    const absoluteChild = path.join(root, relativeChild);
    const stat = statSync(absoluteChild);
    if (stat.isDirectory()) {
      collectDirectoryFiles(root, relativeChild, out);
      continue;
    }
    if (!stat.isFile()) continue;
    out.push(relativeChild);
  }
}

/** 计算源码指纹（路径归一为 POSIX 并排序，逐文件计入内容哈希） */
function computeIdeWorkerSourceFingerprint(root) {
  const files = [];
  for (const dir of IDE_WORKER_SOURCE_DIRS) {
    collectDirectoryFiles(root, dir, files);
  }
  for (const file of IDE_WORKER_SOURCE_FILES) {
    const absolute = path.join(root, file);
    if (existsSync(absolute) && statSync(absolute).isFile()) {
      files.push(file);
    }
  }
  const sorted = [...new Set(files)]
    .map((file) => file.replace(/\\/g, '/'))
    .sort((a, b) => a.localeCompare(b));
  const digest = crypto.createHash('sha256');
  for (const relative of sorted) {
    const absolute = path.join(root, relative);
    digest.update(relative);
    digest.update('\0');
    digest.update(sha256File(absolute));
    digest.update('\0');
  }
  return digest.digest('hex');
}

/** 读取 vendor 原生包版本（缺失返回 null） */
function readVendorManifestVersion(root, relativeManifest) {
  const absolute = path.join(root, relativeManifest);
  if (!existsSync(absolute)) return null;
  try {
    const parsed = JSON.parse(readFileSync(absolute, 'utf8'));
    return typeof parsed.version === 'string' && parsed.version.length > 0
      ? parsed.version
      : null;
  } catch {
    return null;
  }
}

/** 读取内置与兼容别名原生包版本 */
function readIdeWorkerVendorVersions(root) {
  return {
    internal: readVendorManifestVersion(root, IDE_WORKER_INTERNAL_NATIVE_MANIFEST),
    alias: readVendorManifestVersion(root, IDE_WORKER_ALIAS_NATIVE_MANIFEST),
  };
}

/**
 * 计算 worker 产物综合指纹：源码 + 引擎版本 + 平台架构 + vendor 原生包版本。
 * @param root 仓库根
 * @param engineVersion 引擎版本
 * @param platform 平台
 * @param arch 架构
 * @returns sha256 指纹
 */
function computeIdeWorkerFingerprint(root, engineVersion, platform, arch) {
  const vendor = readIdeWorkerVendorVersions(root);
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        source: computeIdeWorkerSourceFingerprint(root),
        engineVersion: String(engineVersion ?? ''),
        platform: String(platform ?? ''),
        arch: String(arch ?? ''),
        internalNative: vendor.internal,
        aliasNative: vendor.alias,
      }),
    )
    .digest('hex');
}

/** 判定开发运行期外置原生包是否可被 worker 模块解析 */
function inspectIdeWorkerRuntimeDependencies(root) {
  const issues = [];
  const internalManifest = path.join(
    root,
    IDE_WORKER_RUNTIME_NODE_MODULES,
    ...IDE_WORKER_INTERNAL_NATIVE_SEGMENTS,
    'package.json',
  );
  const aliasPathEntry = path.join(
    root,
    IDE_WORKER_RUNTIME_NODE_MODULES,
    ...IDE_WORKER_ALIAS_NATIVE_SEGMENTS,
    'path.js',
  );
  if (!existsSync(internalManifest) || !existsSync(aliasPathEntry)) {
    issues.push({
      code: 'missing-runtime-dependencies',
      message: 'worker 开发运行期原生包依赖缺失：build/ide/node_modules 需包含内置原生包与兼容别名',
    });
  }
  return issues;
}

/**
 * 将 vendor 中的原生包同步到开发运行期 node_modules，供 dist 产物向上解析外置模块。
 * @param root 仓库根
 * @returns 是否完成同步
 */
function ensureIdeWorkerRuntimeDependencies(root) {
  const vendor = readIdeWorkerVendorVersions(root);
  if (!vendor.internal || !vendor.alias || vendor.internal !== vendor.alias) return false;
  if (inspectIdeWorkerRuntimeDependencies(root).length === 0) return true;
  const targets = [
    [IDE_WORKER_INTERNAL_NATIVE_SEGMENTS, IDE_WORKER_INTERNAL_NATIVE_MANIFEST],
    [IDE_WORKER_ALIAS_NATIVE_SEGMENTS, IDE_WORKER_ALIAS_NATIVE_MANIFEST],
  ];
  for (const [segments, vendorManifest] of targets) {
    const source = path.join(root, IDE_WORKER_VENDOR_DIR, ...segments);
    const target = path.join(root, IDE_WORKER_RUNTIME_NODE_MODULES, ...segments);
    if (!existsSync(path.join(root, vendorManifest))) return false;
    mkdirSync(path.dirname(target), { recursive: true });
    cpSync(source, target, { recursive: true });
  }
  return inspectIdeWorkerRuntimeDependencies(root).length === 0;
}

/**
 * 判定 worker 产物是否就绪（入口、版本清单、stamp、vendor 与开发运行期依赖一致）。
 * @param root 仓库根
 * @param engineVersion 期望引擎版本
 * @param fingerprint 期望综合指纹
 * @returns { ready, issues }
 */
function inspectIdeWorkerArtifacts(root, engineVersion, fingerprint) {
  const issues = [];
  const entryPath = path.join(root, IDE_WORKER_DIST_ENTRY);
  if (!existsSync(entryPath)) {
    issues.push({ code: 'missing-entry', message: `worker 入口缺失：${IDE_WORKER_DIST_ENTRY}` });
  }
  const versionPath = path.join(root, IDE_WORKER_ENGINE_VERSION);
  if (!existsSync(versionPath)) {
    issues.push({
      code: 'missing-engine-version',
      message: `worker 引擎版本清单缺失：${IDE_WORKER_ENGINE_VERSION}`,
    });
  } else {
    try {
      const parsed = JSON.parse(readFileSync(versionPath, 'utf8'));
      if (parsed.version !== engineVersion) {
        issues.push({
          code: 'engine-version-mismatch',
          message: `worker 引擎版本不一致：${String(parsed.version)} !== ${engineVersion}`,
        });
      }
    } catch {
      issues.push({
        code: 'engine-version-invalid',
        message: `worker 引擎版本清单无法解析：${IDE_WORKER_ENGINE_VERSION}`,
      });
    }
  }
  const vendor = readIdeWorkerVendorVersions(root);
  if (!vendor.internal || !vendor.alias) {
    issues.push({
      code: 'missing-vendor',
      message: 'worker 原生包 vendor 缺失（需先生成内置原生包与兼容别名）',
    });
  } else if (vendor.internal !== vendor.alias) {
    issues.push({
      code: 'vendor-version-mismatch',
      message: `worker 原生包版本不一致：alias=${vendor.alias} internal=${vendor.internal}`,
    });
  }
  const stampPath = path.join(root, IDE_WORKER_ARTIFACTS_STAMP);
  if (!existsSync(stampPath)) {
    issues.push({
      code: 'missing-stamp',
      message: `worker 产物 stamp 缺失：${IDE_WORKER_ARTIFACTS_STAMP}`,
    });
  } else {
    let parsed = null;
    try {
      parsed = JSON.parse(readFileSync(stampPath, 'utf8'));
    } catch {
      parsed = null;
    }
    if (!parsed || parsed.fingerprint !== fingerprint || parsed.engineVersion !== engineVersion) {
      issues.push({
        code: 'stale-stamp',
        message: 'worker 产物指纹与当前源码/版本不一致，需要重建',
      });
    }
  }
  issues.push(...inspectIdeWorkerRuntimeDependencies(root));
  return { ready: issues.length === 0, issues };
}

/**
 * 写入 worker 产物 stamp。
 * @param root 仓库根
 * @param engineVersion 引擎版本
 * @param fingerprint 综合指纹
 * @param extra 附加字段（平台/架构等）
 */
function writeIdeWorkerArtifactsStamp(root, engineVersion, fingerprint, extra = {}) {
  const stampPath = path.join(root, IDE_WORKER_ARTIFACTS_STAMP);
  mkdirSync(path.dirname(stampPath), { recursive: true });
  writeFileSync(
    stampPath,
    `${JSON.stringify(
      {
        engineVersion,
        fingerprint,
        ...extra,
        createdAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
}

module.exports = {
  IDE_WORKER_ALIAS_NATIVE_MANIFEST,
  IDE_WORKER_ARTIFACTS_STAMP,
  IDE_WORKER_DIST_ENTRY,
  IDE_WORKER_ENGINE_VERSION,
  IDE_WORKER_INTERNAL_NATIVE_MANIFEST,
  IDE_WORKER_SOURCE_DIRS,
  IDE_WORKER_SOURCE_FILES,
  IDE_WORKER_VENDOR_DIR,
  computeIdeWorkerFingerprint,
  computeIdeWorkerSourceFingerprint,
  ensureIdeWorkerRuntimeDependencies,
  inspectIdeWorkerArtifacts,
  inspectIdeWorkerRuntimeDependencies,
  readIdeWorkerVendorVersions,
  sha256File,
  writeIdeWorkerArtifactsStamp,
};
