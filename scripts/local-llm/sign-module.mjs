#!/usr/bin/env node
/**
 * 本地 LLM 模块签名工具。
 *
 * 扫描模块目录、生成 local-llm-module.json、用 Ed25519 私钥对清单原始字节签名，
 * 并写出 local-llm-module.sig.json。用法见 --help。
 */

import { createHash, createPrivateKey, sign } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

// 清单文件名，与共享契约保持一致
const MANIFEST_FILE_NAME = 'local-llm-module.json';

// 分离签名文件名，与共享契约保持一致
const SIGNATURE_FILE_NAME = 'local-llm-module.sig.json';

// 清单类型标识
const MODULE_KIND = 'yuna-local-llm-module';

// 清单 schema 版本
const SCHEMA_VERSION = 1;

// 模块 ID 格式
const MODULE_ID_REGEX = /^[a-z0-9][a-z0-9._-]{0,127}$/;

// 模块版本格式
const MODULE_VERSION_REGEX = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

// 模块内相对路径格式：仅允许正斜杠、无绝对路径、无空段、无点段、无 NUL、无盘符
const SAFE_RELATIVE_PATH_REGEX =
  /^(?![A-Za-z]:)(?!\/)(?!.*\\)(?!.*\u0000)(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)(?!.*\/$).+$/;

// 支持的宿主平台
const SUPPORTED_PLATFORMS = new Set(['win32', 'darwin', 'linux']);

// 支持的 CPU 架构
const SUPPORTED_ARCHS = new Set(['x64', 'arm64']);

// 需要取值的参数到字段名的映射
const VALUE_FLAGS = new Map([
  ['--module-dir', 'moduleDir'],
  ['--module-id', 'moduleId'],
  ['--module-version', 'moduleVersion'],
  ['--platform', 'platform'],
  ['--arch', 'arch'],
  ['--entrypoint', 'entrypoint'],
  ['--models-dir', 'modelsDir'],
  ['--logs-dir', 'logsDir'],
  ['--host-protocol-min', 'hostProtocolMin'],
  ['--host-protocol-max', 'hostProtocolMax'],
  ['--key-id', 'keyId'],
  ['--private-key', 'privateKey'],
]);

// 必填字段清单
const REQUIRED_FIELDS = [
  ['moduleDir', '--module-dir'],
  ['moduleId', '--module-id'],
  ['moduleVersion', '--module-version'],
  ['platform', '--platform'],
  ['arch', '--arch'],
  ['entrypoint', '--entrypoint'],
  ['keyId', '--key-id'],
  ['privateKey', '--private-key'],
];

// 工具自身的可预期错误类型
class SignModuleError extends Error {}

// 用法说明文本
const HELP_TEXT = `本地 LLM 模块签名工具

用法:
  node scripts/local-llm/sign-module.mjs --module-dir <目录> --module-id <ID> \\
    --module-version <版本> --platform <平台> --arch <架构> \\
    --entrypoint <相对路径> --key-id <公钥标识> --private-key <私钥路径>

必填参数:
  --module-dir <目录>          模块根目录（已存在的目录）
  --module-id <ID>             模块唯一标识，例如 developer.local-llm
  --module-version <版本>      语义化版本，例如 1.0.0
  --platform <平台>            win32、darwin 或 linux
  --arch <架构>                x64 或 arm64
  --entrypoint <相对路径>      入口文件相对路径，必须位于 files 列表中
  --key-id <公钥标识>          签名使用的 keyId，例如 yuna-local-llm-dev-20261219
  --private-key <私钥路径>     PKCS#8 PEM 格式的 Ed25519 私钥（仅读取，不输出内容）

可选参数:
  --models-dir <相对路径>      数据布局的模型目录，默认 models
  --logs-dir <相对路径>        数据布局的日志目录，默认 logs
  --host-protocol-min <版本>   宿主协议最低版本，默认 1
  --host-protocol-max <版本>   宿主协议最高版本，默认 1
  --exclude <相对路径>         额外排除的文件或目录，可重复传入
  --include-data-dirs          不排除 modelsDir 与 logsDir，默认会排除这两个数据目录
  --help, -h                   显示本帮助

行为约定:
  1. 清单文件与签名文件自身始终不参与哈希计算。
  2. 默认排除 dataLayout 声明的 modelsDir、logsDir；需要签名其中文件时加 --include-data-dirs。
  3. 符号链接一律拒绝；文件路径统一使用正斜杠，不允许目录穿越与绝对路径。
  4. 清单以 2 空格缩进加末尾换行写出，签名覆盖写出的原始字节，不做任何重排或规范化。
  5. 私钥内容不会写入日志或标准输出；签名失败时以非零退出码结束。

示例:
  node scripts/local-llm/sign-module.mjs --module-dir "D:\\modules\\local-llm" \\
    --module-id developer.local-llm --module-version 1.0.0 --platform win32 --arch x64 \\
    --entrypoint bin/yuna-local-llm.exe --key-id yuna-local-llm-dev-20261219 \\
    --private-key "D:\\code\\me\\local-llm-dev-keys\\dev-signing-key.pem"
`;

// 解析命令行参数，支持 --flag=value 与重复的 --exclude
function parseArguments(argv) {
  // 单值参数
  const values = {};
  // 额外排除项
  const excludes = [];
  // 是否把数据布局目录也纳入签名
  let includeDataDirs = false;
  // 是否请求帮助
  let help = false;
  for (let index = 0; index < argv.length; index += 1) {
    const rawToken = argv[index];
    let token = rawToken;
    let inlineValue = null;
    const equalsIndex = token.startsWith('--') ? token.indexOf('=') : -1;
    if (equalsIndex > 0) {
      inlineValue = token.slice(equalsIndex + 1);
      token = token.slice(0, equalsIndex);
    }
    if (token === '--help' || token === '-h') {
      help = true;
      continue;
    }
    if (token === '--include-data-dirs') {
      if (inlineValue !== null) {
        throw new SignModuleError('--include-data-dirs 不接受取值');
      }
      includeDataDirs = true;
      continue;
    }
    if (token === '--exclude') {
      const value = inlineValue ?? argv[(index += 1)];
      if (value === undefined || value.length === 0) {
        throw new SignModuleError('--exclude 需要一个相对路径');
      }
      excludes.push(value);
      continue;
    }
    if (!VALUE_FLAGS.has(token)) {
      throw new SignModuleError(`未知参数：${rawToken}（使用 --help 查看用法）`);
    }
    const value = inlineValue ?? argv[(index += 1)];
    if (value === undefined) {
      throw new SignModuleError(`${token} 需要一个取值`);
    }
    values[VALUE_FLAGS.get(token)] = value;
  }
  return { values, excludes, includeDataDirs, help };
}

// 判断是否缺少必填参数
function assertRequiredFields(values) {
  const missing = REQUIRED_FIELDS.filter(([field]) => {
    const value = values[field];
    return typeof value !== 'string' || value.length === 0;
  }).map(([, flag]) => flag);
  if (missing.length > 0) {
    throw new SignModuleError(`缺少必填参数：${missing.join('、')}（使用 --help 查看用法）`);
  }
}

// 校验契约格式的相对路径
function assertSafeRelativePath(value, label) {
  if (typeof value !== 'string' || !SAFE_RELATIVE_PATH_REGEX.test(value)) {
    throw new SignModuleError(`${label} 必须是模块目录内的安全相对路径（正斜杠，不允许绝对路径或 ..）：${String(value)}`);
  }
  return value;
}

// 校验正整数参数
function parsePositiveInteger(value, label, fallback) {
  const text = value ?? fallback;
  if (!/^[1-9]\d*$/.test(text)) {
    throw new SignModuleError(`${label} 必须是正整数：${text}`);
  }
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed)) {
    throw new SignModuleError(`${label} 超出安全整数范围：${text}`);
  }
  return parsed;
}

// 规范化并校验排除项，允许用户用反斜杠书写相对路径
function normalizeExclude(value) {
  const normalized = value.replace(/\\/g, '/').replace(/\/+$/g, '');
  return assertSafeRelativePath(normalized, '--exclude');
}

// 按路径是否等于前缀或位于前缀目录之下判断排除
function isExcluded(relativePath, excludePrefixes) {
  return excludePrefixes.some(
    (prefix) => relativePath === prefix || relativePath.startsWith(`${prefix}/`),
  );
}

// 稳定的字符串比较，保证清单文件顺序确定
function compareText(left, right) {
  if (left < right) {
    return -1;
  }
  return left > right ? 1 : 0;
}

// 递归扫描模块目录，返回待签名的文件与按路径排序的清单
async function scanModuleFiles(input) {
  // 收集到的文件条目
  const collected = [];
  // 递归遍历目录
  async function walk(relativeDir) {
    const absoluteDir =
      relativeDir.length === 0 ? input.rootDir : path.join(input.rootDir, ...relativeDir.split('/'));
    let entries;
    try {
      entries = await readdir(absoluteDir, { withFileTypes: true });
    } catch {
      throw new SignModuleError(`无法读取目录：${relativeDir || '.'}`);
    }
    entries.sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      const relativePath = relativeDir.length === 0 ? entry.name : `${relativeDir}/${entry.name}`;
      if (isExcluded(relativePath, input.excludePrefixes)) {
        continue;
      }
      const absolutePath = path.join(absoluteDir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new SignModuleError(`模块目录内不允许符号链接：${relativePath}`);
      }
      if (entry.isDirectory()) {
        await walk(relativePath);
        continue;
      }
      if (!entry.isFile()) {
        throw new SignModuleError(`模块目录内只允许普通文件与目录：${relativePath}`);
      }
      assertSafeRelativePath(relativePath, '模块文件路径');
      collected.push({ relativePath, absolutePath });
    }
  }
  await walk('');
  collected.sort((left, right) => compareText(left.relativePath, right.relativePath));
  return collected;
}

// 以流式方式计算文件 sha256 十六进制摘要
function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', () => reject(new Error('file_read_failed')));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

// 读取并校验 Ed25519 私钥，错误信息不包含私钥内容
async function readEd25519PrivateKey(privateKeyPath) {
  let raw;
  try {
    raw = await readFile(privateKeyPath, 'utf8');
  } catch {
    throw new SignModuleError(`无法读取私钥文件：${privateKeyPath}`);
  }
  let privateKey;
  try {
    privateKey = createPrivateKey(raw);
  } catch {
    throw new SignModuleError('私钥文件不是有效的 PEM 私钥');
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new SignModuleError('私钥必须是 Ed25519 算法');
  }
  return privateKey;
}

// 通过临时文件加原子替换写入目标文件
async function writeFileAtomic(filePath, contents) {
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  try {
    await writeFile(temporaryPath, contents, { mode: 0o644 });
    await rename(temporaryPath, filePath);
  } catch {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw new SignModuleError(`无法写入文件：${filePath}`);
  }
}

// 构建并校验清单所需字段
function buildManifestInput(values) {
  const moduleId = values.moduleId;
  if (!MODULE_ID_REGEX.test(moduleId)) {
    throw new SignModuleError(`moduleId 格式非法：${moduleId}`);
  }
  const moduleVersion = values.moduleVersion;
  if (!MODULE_VERSION_REGEX.test(moduleVersion)) {
    throw new SignModuleError(`moduleVersion 必须是语义化版本：${moduleVersion}`);
  }
  const platform = values.platform;
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new SignModuleError('platform 只能是 win32、darwin 或 linux');
  }
  const arch = values.arch;
  if (!SUPPORTED_ARCHS.has(arch)) {
    throw new SignModuleError('arch 只能是 x64 或 arm64');
  }
  const keyId = values.keyId;
  if (keyId.length === 0 || keyId.length > 128) {
    throw new SignModuleError('keyId 长度必须在 1 到 128 之间');
  }
  const hostProtocolMin = parsePositiveInteger(values.hostProtocolMin, '--host-protocol-min', '1');
  const hostProtocolMax = parsePositiveInteger(values.hostProtocolMax, '--host-protocol-max', '1');
  if (hostProtocolMin > hostProtocolMax) {
    throw new SignModuleError('--host-protocol-min 不能大于 --host-protocol-max');
  }
  const entrypoint = assertSafeRelativePath(values.entrypoint, '--entrypoint');
  const modelsDir = assertSafeRelativePath(values.modelsDir ?? 'models', '--models-dir');
  const logsDir = assertSafeRelativePath(values.logsDir ?? 'logs', '--logs-dir');
  return { moduleId, moduleVersion, platform, arch, keyId, hostProtocolMin, hostProtocolMax, entrypoint, modelsDir, logsDir };
}

// 执行签名主流程
async function runSigning(values, excludes, includeDataDirs) {
  // 校验并整理清单输入字段
  const input = buildManifestInput(values);
  // 模块根目录绝对路径
  const rootDir = path.resolve(values.moduleDir);
  let rootStat;
  try {
    rootStat = await lstat(rootDir);
  } catch {
    throw new SignModuleError(`模块目录不存在或不可读：${rootDir}`);
  }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new SignModuleError(`--module-dir 必须是真实目录（不允许符号链接）：${rootDir}`);
  }
  // 额外排除项
  const extraExcludes = excludes.map(normalizeExclude);
  // 始终排除清单与签名文件自身
  const excludePrefixes = [...extraExcludes, MANIFEST_FILE_NAME, SIGNATURE_FILE_NAME];
  if (!includeDataDirs) {
    excludePrefixes.push(input.modelsDir, input.logsDir);
  }
  // 读取 Ed25519 私钥，失败时不会输出私钥内容
  const privateKey = await readEd25519PrivateKey(path.resolve(values.privateKey));
  // 扫描模块文件
  const scanned = await scanModuleFiles({ rootDir, excludePrefixes });
  // 清单文件条目
  const files = [];
  for (const entry of scanned) {
    let sha256;
    try {
      sha256 = await sha256File(entry.absolutePath);
    } catch {
      throw new SignModuleError(`无法读取模块文件：${entry.relativePath}`);
    }
    files.push({ path: entry.relativePath, sha256 });
  }
  if (files.length === 0) {
    throw new SignModuleError('模块目录内没有可签名的文件（请检查 --exclude 与数据目录参数）');
  }
  if (!files.some((file) => file.path === input.entrypoint)) {
    throw new SignModuleError(`入口文件不在待签名文件列表中：${input.entrypoint}`);
  }
  // 最终清单对象，字段顺序与契约示例保持一致
  const manifest = {
    kind: MODULE_KIND,
    schemaVersion: SCHEMA_VERSION,
    moduleId: input.moduleId,
    moduleVersion: input.moduleVersion,
    hostProtocol: { min: input.hostProtocolMin, max: input.hostProtocolMax },
    platform: input.platform,
    arch: input.arch,
    entrypoint: input.entrypoint,
    files,
    dataLayout: { modelsDir: input.modelsDir, logsDir: input.logsDir },
  };
  // 清单原始字节：缩进 2 空格并以换行结尾，签名必须覆盖这份字节
  const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
  const manifestBytes = Buffer.from(manifestText, 'utf8');
  // 对清单原始字节签名，签名文件本身不参与签名
  let signatureBase64;
  try {
    signatureBase64 = sign(null, manifestBytes, privateKey).toString('base64');
  } catch {
    throw new SignModuleError('清单签名失败，请检查私钥');
  }
  const signature = {
    algorithm: 'ed25519',
    keyId: input.keyId,
    signature: signatureBase64,
  };
  // 先写清单，再写签名，二者均采用临时文件原子替换
  await writeFileAtomic(path.join(rootDir, MANIFEST_FILE_NAME), manifestBytes);
  await writeFileAtomic(
    path.join(rootDir, SIGNATURE_FILE_NAME),
    `${JSON.stringify(signature, null, 2)}\n`,
  );
  return { manifest, filesCount: files.length, manifestPath: path.join(rootDir, MANIFEST_FILE_NAME), signaturePath: path.join(rootDir, SIGNATURE_FILE_NAME) };
}

// 程序入口
async function main() {
  let parsed;
  try {
    parsed = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(`签名失败：${error instanceof SignModuleError ? error.message : '参数解析失败'}`);
    process.exitCode = 1;
    return;
  }
  if (parsed.help) {
    console.log(HELP_TEXT);
    return;
  }
  try {
    assertRequiredFields(parsed.values);
    const result = await runSigning(parsed.values, parsed.excludes, parsed.includeDataDirs);
    console.log(`已写入清单：${result.manifestPath}`);
    console.log(`已写入签名：${result.signaturePath}`);
    console.log(`模块：${result.manifest.moduleId}@${result.manifest.moduleVersion}`);
    console.log(`keyId：${parsed.values.keyId}`);
    console.log(`文件数：${result.filesCount}`);
  } catch (error) {
    console.error(`签名失败：${error instanceof SignModuleError ? error.message : '未知错误'}`);
    process.exitCode = 1;
  }
}

await main();
