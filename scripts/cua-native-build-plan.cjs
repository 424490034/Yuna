// CUA 原生构建计划与校验工具：Windows C# 全量编译步骤、macOS Swift 全量编译清单、签名身份解析与 helper 元数据。
// 供构建脚本调用与单元测试断言，确保原生源码全量参与编译且各平台产物元数据可验证。
const { createHash } = require('node:crypto');
const { lstatSync, readdirSync, readFileSync } = require('node:fs');
const { join, relative, resolve, sep } = require('node:path');

// 打包校验要求的 Windows helper 元数据字段顺序
const WINDOWS_MANIFEST_FIELDS = [
  'schemaVersion',
  'platform',
  'buildKey',
  'version',
  'commit',
  'architecture',
  'executable',
  'sha256',
  'signing',
  'files',
];

// 递归收集时跳过的构建产物与版本库目录
const SKIPPED_DIRECTORIES = ['bin', 'obj', '.build', '.git', '.swiftpm', 'target'];

/** 递归收集指定扩展名文件（跳过构建产物目录），返回仓库相对 posix 路径并排序 */
function collectFiles(root, extension) {
  const collected = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (SKIPPED_DIRECTORIES.includes(entry.name)) {
        continue;
      }
      const fullPath = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(extension)) {
        collected.push(relative(root, fullPath).split(sep).join('/'));
      }
    }
  };
  visit(root);
  return collected.sort();
}

/** 收集 Windows 原生 C# 源文件清单 */
function collectWindowsCsFiles(repoRoot) {
  return collectFiles(resolve(repoRoot, 'native', 'cua-windows'), '.cs');
}

/** 收集 macOS 原生 Swift 源文件清单 */
function collectMacSwiftFiles(repoRoot) {
  return collectFiles(resolve(repoRoot, 'native', 'cua-macos', 'native'), '.swift');
}

/** 判断 Windows C# 文件由哪个编译入口承接 */
function classifyWindowsCsFile(relativePath) {
  if (relativePath.startsWith('capture-probe/')) {
    return 'capture-probe';
  }
  if (
    relativePath.startsWith('entry/')
    || relativePath.startsWith('protocol/')
    || relativePath.startsWith('tests/')
    || relativePath.startsWith('desktop-tests/')
  ) {
    return 'solution';
  }
  return 'uncovered';
}

/** 解析 macOS 签名身份：优先与主应用一致的显式身份，其次钥匙串自动发现，缺省降级 ad-hoc */
function resolveMacSigningIdentity(options = {}) {
  const env = options.env ?? process.env;
  const discover = options.discoverIdentity ?? (() => undefined);
  const explicitCandidates = [
    { name: 'CSC_NAME', value: env.CSC_NAME },
    { name: 'APPLE_SIGNING_IDENTITY', value: env.APPLE_SIGNING_IDENTITY },
    { name: 'CUA_MAC_SIGN_IDENTITY', value: env.CUA_MAC_SIGN_IDENTITY },
  ];
  for (const candidate of explicitCandidates) {
    const trimmed = typeof candidate.value === 'string' ? candidate.value.trim() : '';
    if (trimmed !== '') {
      return { identity: trimmed, source: `env:${candidate.name}`, degraded: false };
    }
  }
  if (env.CSC_IDENTITY_AUTO_DISCOVERY === 'false') {
    return { identity: '-', source: 'adhoc', degraded: true };
  }
  let discovered;
  try {
    discovered = discover();
  } catch {
    discovered = undefined;
  }
  const discoveredTrimmed = typeof discovered === 'string' ? discovered.trim() : '';
  if (discoveredTrimmed !== '') {
    return { identity: discoveredTrimmed, source: 'keychain', degraded: false };
  }
  return { identity: '-', source: 'adhoc', degraded: true };
}

/** 解析 codesign 可选钥匙串参数（仅接受绝对路径） */
function resolveMacSignKeychain(env = process.env) {
  const raw = (env.CUA_MAC_SIGN_KEYCHAIN ?? env.CSC_KEYCHAIN ?? '').trim();
  if (raw === '' || !/^([A-Za-z]:[\\/]|\/)/u.test(raw)) {
    return undefined;
  }
  return raw;
}

/** 从 security find-identity 输出中解析首个有效 Developer ID Application 身份名 */
function parseDeveloperIdIdentity(output) {
  for (const line of String(output ?? '').split(/\r?\n/u)) {
    const match = /^\s*\d+\)\s+([0-9A-Fa-f]{40})\s+"(Developer ID Application:[^"]+)"/u.exec(line);
    if (match) {
      return match[2];
    }
  }
  return undefined;
}

/** macOS 独立 Swift 测试 fixture 的编译清单（相对 native/cua-macos/native） */
function macFixtureCompilePlan() {
  const sourcesRoot = 'Sources/CuaNative';
  // 单文件 fixture 的统一描述
  const single = (name, source, options = {}) => ({
    name,
    sources: [source],
    linkAllSources: false,
    excludeSources: [],
    parseAsLibrary: options.parseAsLibrary ?? false,
    swiftVersion: options.swiftVersion,
  });
  return [
    // 全量源码投影 fixture：链接除 Main.swift 外的全部 CuaNative 源文件
    {
      name: 'ChildProjectionFixture',
      sources: ['tests/ChildProjectionFixture.swift'],
      linkAllSources: true,
      excludeSources: [`${sourcesRoot}/Main.swift`],
      parseAsLibrary: true,
      swiftVersion: '6',
    },
    // 启动失败路径 fixture：仅链接共享启动运行时与协议源
    {
      name: 'StartupFixture',
      sources: [
        'tests/StartupFixture.swift',
        `${sourcesRoot}/SharedHelperRuntime.swift`,
        `${sourcesRoot}/Protocol.swift`,
      ],
      linkAllSources: false,
      excludeSources: [],
      parseAsLibrary: true,
      swiftVersion: '6',
    },
    single('LauncherFixture', 'tests/LauncherFixture.swift', { parseAsLibrary: true }),
    single('ActionInventoryFixture', 'tests/ActionInventoryFixture.swift'),
    single('ActivityInput', 'tests/ActivityInput.swift'),
    single('AxlessFixture', 'tests/AxlessFixture.swift'),
    single('CapabilitiesFixture', 'tests/CapabilitiesFixture.swift'),
    single('CheckScreenshotLabel', 'tests/CheckScreenshotLabel.swift'),
    single('DockObscuredFixture', 'tests/DockObscuredFixture.swift'),
    single('Fixture', 'tests/Fixture.swift'),
    single('FloatingWindowFixture', 'tests/FloatingWindowFixture.swift'),
    single('PasteFixture', 'tests/PasteFixture.swift'),
  ];
}

/** 解析 fixture 实际参与编译的源文件清单（全量链接型跳过排除项） */
function resolveMacFixtureSources(fixture, nativeRoot) {
  if (!fixture.linkAllSources) {
    return [...fixture.sources];
  }
  const excluded = new Set(fixture.excludeSources ?? []);
  const linked = collectFiles(nativeRoot, '.swift').filter(
    (file) => file.startsWith('Sources/CuaNative/') && !excluded.has(file),
  );
  return [...linked, ...fixture.sources];
}

/** 汇总 SwiftPM `--build-tests` 与独立 fixture 编译覆盖的 Swift 文件集合 */
function coveredMacSwiftFiles(repoRoot) {
  const nativeRoot = resolve(repoRoot, 'native', 'cua-macos', 'native');
  const all = collectFiles(nativeRoot, '.swift');
  const covered = new Set();
  for (const file of all) {
    if (
      file === 'Package.swift'
      || file.startsWith('Sources/')
      || file.startsWith('tests/swift/')
    ) {
      covered.add(file);
    }
  }
  for (const fixture of macFixtureCompilePlan()) {
    for (const source of resolveMacFixtureSources(fixture, nativeRoot)) {
      covered.add(source);
    }
  }
  return { all, covered, missing: all.filter((file) => !covered.has(file)) };
}

/** 编译单个 fixture 的 swiftc 参数 */
function macFixtureCompileArgs(fixture, nativeRoot, outputPath) {
  const args = [];
  if (fixture.parseAsLibrary) {
    args.push('-parse-as-library');
  }
  if (fixture.swiftVersion !== undefined) {
    args.push('-swift-version', fixture.swiftVersion);
  }
  for (const source of resolveMacFixtureSources(fixture, nativeRoot)) {
    args.push(join(nativeRoot, source));
  }
  args.push('-o', outputPath);
  return args;
}

/** 递归收集目录内文件（排除指定文件名），返回排序后的相对 posix 路径 */
function collectDirectoryFiles(directory, excludeNames = []) {
  const collected = [];
  const visit = (current) => {
    for (const name of readdirSync(current).sort()) {
      if (excludeNames.includes(name)) {
        continue;
      }
      const fullPath = join(current, name);
      const stat = lstatSync(fullPath);
      if (stat.isDirectory()) {
        visit(fullPath);
      } else if (stat.isFile()) {
        collected.push(relative(directory, fullPath).split(sep).join('/'));
      }
    }
  };
  visit(directory);
  return collected.sort();
}

/** 按内容计算文件 sha256 */
function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

/** 生成 Windows helper 元数据对象（字段顺序与打包校验期望一致） */
function buildWindowsHelperManifest(options) {
  const {
    directory,
    version,
    commit,
    buildKey,
    architecture,
    signing = 'unsigned',
    readFile = readFileSync,
  } = options;
  const files = {};
  for (const relativePath of collectDirectoryFiles(directory, ['cua-helper.json'])) {
    const bytes = readFile(join(directory, relativePath));
    files[relativePath] = createHash('sha256').update(bytes).digest('hex');
  }
  const manifest = {
    schemaVersion: 1,
    platform: 'windows',
    buildKey,
    version,
    commit,
    architecture,
    executable: 'dsh-cua-windows.exe',
    sha256: files['dsh-cua-windows.exe'],
    signing,
    files,
  };
  return Object.fromEntries(WINDOWS_MANIFEST_FIELDS.map((field) => [field, manifest[field]]));
}

/** 生成 macOS helper 元数据（与 npm 包内 current.json 结构保持兼容） */
function buildMacHelperManifest(options) {
  const {
    directory,
    version,
    commit,
    buildKey,
    architecture,
    identity,
    source = 'local',
  } = options;
  return {
    schemaVersion: 1,
    platform: 'darwin',
    buildKey,
    version,
    commit,
    architecture,
    identity,
    signing: identity === '-' ? 'adhoc' : 'developer-id',
    source,
    bundle: readMacBundleReceipt(directory),
  };
}

/** 读取 macOS helper 输出目录中的 current.json 回执 */
function readMacBundleReceipt(directory) {
  const receiptPath = join(directory, 'current.json');
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
  if (typeof receipt.bundle !== 'string' || !/^[a-f0-9]{64}$/u.test(receipt.bundle)) {
    throw new Error(`cua-native-build-plan: 无效的 macOS 回执 ${receiptPath}`);
  }
  return receipt.bundle;
}

module.exports = {
  buildMacHelperManifest,
  buildWindowsHelperManifest,
  classifyWindowsCsFile,
  collectDirectoryFiles,
  collectFiles,
  collectMacSwiftFiles,
  collectWindowsCsFiles,
  coveredMacSwiftFiles,
  macFixtureCompileArgs,
  macFixtureCompilePlan,
  parseDeveloperIdIdentity,
  readMacBundleReceipt,
  resolveMacFixtureSources,
  resolveMacSigningIdentity,
  resolveMacSignKeychain,
  sha256File,
};
