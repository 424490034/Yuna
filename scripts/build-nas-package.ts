import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { create as createTar } from 'tar';
import {
  buildNasArchiveName,
  findNasPlaceholders,
  isValidVersion,
  replaceNasPlaceholders,
  toFnosPlatform,
  type NasPlatform,
} from './nasPackageCore';

/** 构建参数 */
interface BuildOptions {
  /** 平台 */
  platform: NasPlatform;
  /** 版本 */
  version: string;
  /** 架构 */
  arch: string;
  /** Server 构建目录 */
  serverDir: string;
  /** Web 静态目录 */
  webDir: string;
  /** Node 运行时目录或可执行文件 */
  nodeRuntime: string;
  /** 输出目录 */
  outputDir: string;
  /** 仅校验已有产物 */
  verifyOnly: boolean;
  /** 覆盖已有目录 */
  force: boolean;
  /** 输出 JSON */
  json: boolean;
}

/** 帮助文本 */
const HELP = `用法：tsx scripts/build-nas-package.ts --platform <synology|fnos> [选项]

选项：
  --version <版本>       包版本，默认读取 package.json
  --arch <架构>          包架构，默认 x64
  --server-dir <目录>    Server 构建目录，默认 dist-server
  --web-dir <目录>       Web 静态目录，默认 src/server/web
  --node-runtime <路径>  Node 运行时目录（含 bin/node）或可执行文件
  --output-dir <目录>    输出目录，默认 release/nas
  --verify-only          只校验已有 staging 与包文件
  --force                覆盖已有 staging 与包文件
  --json                 输出 JSON
  --help                 显示帮助

说明：
  构建前先执行 pnpm run server:build。包内 checksum 字段留空，校验和写入 .sha256 旁文件。`;

/**
 * 读取参数值
 * @param argv 参数列表
 * @param index 当前下标
 * @param name 参数名
 * @returns 参数值
 */
const readValue = (
  argv: string[],
  index: number,
  name: string,
): string => {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`${name} 需要参数值`);
  }
  return value;
};

/**
 * 读取 JSON 文件
 * @param filePath 文件路径
 * @returns 解析结果
 */
const readJson = async (filePath: string): Promise<unknown> => {
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw) as unknown;
};

/**
 * 读取 package.json 版本
 * @param cwd 项目根目录
 * @returns 版本号
 */
const readPackageVersion = async (cwd: string): Promise<string> => {
  const parsed = await readJson(path.join(cwd, 'package.json'));
  if (typeof parsed !== 'object' || parsed === null) {
    return '';
  }
  const version = (parsed as { version?: unknown }).version;
  return typeof version === 'string' ? version : '';
};

/**
 * 解析构建参数
 * @param argv 参数列表
 * @param cwd 项目根目录
 * @returns 构建参数
 */
const parseArgs = async (
  argv: string[],
  cwd: string,
): Promise<BuildOptions> => {
  const options: BuildOptions = {
    platform: 'synology',
    version: await readPackageVersion(cwd),
    arch: 'x64',
    serverDir: 'dist-server',
    webDir: 'src/server/web',
    nodeRuntime: '',
    outputDir: 'release/nas',
    verifyOnly: false,
    force: false,
    json: false,
  };
  let platformSet = false;
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === '--help' || item === '-h') {
      process.stdout.write(`${HELP}\n`);
      process.exit(0);
    }
    if (item === '--verify-only') {
      options.verifyOnly = true;
      continue;
    }
    if (item === '--force') {
      options.force = true;
      continue;
    }
    if (item === '--json') {
      options.json = true;
      continue;
    }
    if (item === '--platform') {
      const value = readValue(argv, index, item);
      if (value !== 'synology' && value !== 'fnos') {
        throw new Error(`不支持的平台：${value}`);
      }
      options.platform = value;
      platformSet = true;
      index += 1;
      continue;
    }
    if (item === '--version') {
      options.version = readValue(argv, index, item);
      index += 1;
      continue;
    }
    if (item === '--arch') {
      options.arch = readValue(argv, index, item);
      index += 1;
      continue;
    }
    if (item === '--server-dir') {
      options.serverDir = readValue(argv, index, item);
      index += 1;
      continue;
    }
    if (item === '--web-dir') {
      options.webDir = readValue(argv, index, item);
      index += 1;
      continue;
    }
    if (item === '--node-runtime') {
      options.nodeRuntime = readValue(argv, index, item);
      index += 1;
      continue;
    }
    if (item === '--output-dir') {
      options.outputDir = readValue(argv, index, item);
      index += 1;
      continue;
    }
    throw new Error(`未知参数：${item}`);
  }
  if (!platformSet) {
    throw new Error('必须指定 --platform <synology|fnos>');
  }
  if (!isValidVersion(options.version)) {
    throw new Error(`版本号非法：${options.version || '(空)'}`);
  }
  if (!/^[A-Za-z0-9_-]+$/.test(options.arch)) {
    throw new Error(`架构非法：${options.arch}`);
  }
  return options;
};

/**
 * 计算文件 SHA-256
 * @param filePath 文件路径
 * @returns 十六进制摘要
 */
const hashFile = async (filePath: string): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });

/**
 * 确认文件存在
 * @param filePath 文件路径
 * @param label 标签
 */
const requireFile = async (filePath: string, label: string): Promise<void> => {
  if (!existsSync(filePath)) {
    throw new Error(`${label}不存在：${filePath}`);
  }
};

/**
 * 解析 Node 运行时文件
 * @param runtime 运行时目录或文件
 * @returns 可执行文件路径与可复制目录
 */
const resolveNodeRuntime = async (
  runtime: string,
): Promise<{ binary: string; runtimeDir: string | null }> => {
  const direct = path.resolve(runtime);
  if (existsSync(direct)) {
    const stat = await fs.stat(direct);
    if (stat.isFile()) {
      return { binary: direct, runtimeDir: null };
    }
    const binary = path.join(direct, 'bin', 'node');
    if (existsSync(binary)) {
      return { binary, runtimeDir: direct };
    }
  }
  throw new Error(
    `Node 运行时不存在，请传 --node-runtime <目录|可执行文件>：${runtime}`,
  );
};

/**
 * 复制目录
 * @param source 源目录
 * @param target 目标目录
 */
const copyDirectory = async (
  source: string,
  target: string,
): Promise<void> => {
  await requireFile(source, '源目录');
  await fs.cp(source, target, { recursive: true, force: true });
};

/**
 * 校验 staging 与包文件
 * @param stageDir staging 目录
 * @param archivePath 包文件
 * @param platform 平台
 */
const verifyPackage = async (
  stageDir: string,
  archivePath: string,
  platform: NasPlatform,
): Promise<void> => {
  await requireFile(path.join(stageDir, 'server', 'server', 'index.js'), 'Server 入口');
  await requireFile(path.join(stageDir, 'server', 'web', 'index.html'), 'Web 入口');
  await requireFile(path.join(stageDir, 'runtime', 'bin', 'node'), 'Node 运行时');
  const manifestName = platform === 'synology' ? 'INFO' : 'manifest';
  const manifestPath = path.join(stageDir, manifestName);
  const manifest = await fs.readFile(manifestPath, 'utf8');
  const placeholders = findNasPlaceholders(manifest);
  if (placeholders.length > 0) {
    throw new Error(`${manifestName} 仍有占位符：${placeholders.join(', ')}`);
  }
  await requireFile(archivePath, '包文件');
  const sidecar = `${archivePath}.sha256`;
  await requireFile(sidecar, '校验和文件');
  const expected = (await fs.readFile(sidecar, 'utf8')).trim().split(/\s+/)[0];
  const actual = await hashFile(archivePath);
  if (expected !== actual) {
    throw new Error(`包校验和不匹配：${archivePath}`);
  }
};

/**
 * 构建 NAS 包
 * @param options 构建参数
 * @param cwd 项目根目录
 * @returns 产物信息
 */
const buildPackage = async (
  options: BuildOptions,
  cwd: string,
): Promise<{ stageDir: string; archivePath: string; checksum: string }> => {
  const suffix = options.platform === 'synology' ? 'spk' : 'fpk';
  const archiveName = buildNasArchiveName(
    options.platform,
    options.version,
    options.arch,
  );
  const outputDir = path.resolve(cwd, options.outputDir);
  const stageDir = path.join(
    outputDir,
    `stage-${options.platform}-${options.arch}-${options.version}`,
  );
  const archivePath = path.join(outputDir, archiveName);
  const templateDir = path.resolve(cwd, 'deploy', 'nas', options.platform);
  const serverDir = path.resolve(cwd, options.serverDir);
  const webDir = path.resolve(cwd, options.webDir);

  if (options.verifyOnly) {
    await verifyPackage(stageDir, archivePath, options.platform);
    return { stageDir, archivePath, checksum: await hashFile(archivePath) };
  }
  if (!options.nodeRuntime) {
    throw new Error('构建包必须传 --node-runtime <目录|可执行文件>');
  }

  await requireFile(templateDir, '平台模板目录');
  await requireFile(path.join(serverDir, 'server', 'index.js'), 'Server 入口');
  await requireFile(path.join(webDir, 'index.html'), 'Web 入口');
  const nodeRuntime = await resolveNodeRuntime(options.nodeRuntime);

  if (existsSync(stageDir) || existsSync(archivePath)) {
    if (!options.force) {
      throw new Error(`产物已存在，使用 --force 覆盖：${stageDir}`);
    }
    await fs.rm(stageDir, { recursive: true, force: true });
    await fs.rm(archivePath, { force: true });
    await fs.rm(`${archivePath}.sha256`, { force: true });
  }
  await fs.mkdir(outputDir, { recursive: true });
  await fs.cp(templateDir, stageDir, { recursive: true, force: true });
  await copyDirectory(serverDir, path.join(stageDir, 'server'));
  await copyDirectory(webDir, path.join(stageDir, 'server', 'web'));
  if (nodeRuntime.runtimeDir) {
    await fs.cp(nodeRuntime.runtimeDir, path.join(stageDir, 'runtime'), {
      recursive: true,
      force: true,
    });
  }
  await fs.mkdir(path.join(stageDir, 'runtime', 'bin'), { recursive: true });
  await fs.copyFile(
    nodeRuntime.binary,
    path.join(stageDir, 'runtime', 'bin', 'node'),
  );
  await fs.chmod(path.join(stageDir, 'runtime', 'bin', 'node'), 0o755);

  const values = {
    version: options.version,
    arch: options.arch,
    checksum: '',
    fnosPlatform: toFnosPlatform(options.arch),
  };
  const manifestName = options.platform === 'synology' ? 'INFO' : 'manifest';
  const manifestPath = path.join(stageDir, manifestName);
  const manifest = await fs.readFile(manifestPath, 'utf8');
  await fs.writeFile(
    manifestPath,
    replaceNasPlaceholders(manifest, values),
    'utf8',
  );
  const placeholders = findNasPlaceholders(
    await fs.readFile(manifestPath, 'utf8'),
  );
  if (placeholders.length > 0) {
    throw new Error(`${manifestName} 仍有占位符：${placeholders.join(', ')}`);
  }

  await createTar(
    { gzip: true, file: archivePath, cwd: stageDir, portable: true },
    ['.'],
  );
  const checksum = await hashFile(archivePath);
  await fs.writeFile(
    `${archivePath}.sha256`,
    `${checksum}  ${path.basename(archivePath)}\n`,
    'utf8',
  );
  await verifyPackage(stageDir, archivePath, options.platform);
  return { stageDir, archivePath, checksum };
};

/**
 * 命令行入口
 */
const main = async (): Promise<void> => {
  const cwd = process.cwd();
  const options = await parseArgs(process.argv.slice(2), cwd);
  const result = await buildPackage(options, cwd);
  if (options.json) {
    process.stdout.write(
      `${JSON.stringify({ platform: options.platform, ...result }, null, 2)}\n`,
    );
    return;
  }
  process.stdout.write(`platform: ${options.platform}\n`);
  process.stdout.write(`stage: ${result.stageDir}\n`);
  process.stdout.write(`package: ${result.archivePath}\n`);
  process.stdout.write(`sha256: ${result.checksum}\n`);
};

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
