/**
 * 词表资源构建脚本
 *
 * 国产四族（qwen / deepseek / kimi / glm）本地精确计数所需的官方 tokenizer.json
 * 体积较大且随上游变动，不随仓库入库；由本脚本下载并做 SHA-256 校验后落到本地缓存目录，
 * 供计量层后端离线读取，保证构建可复现。
 *
 * 表清单从词表资源核心源码解析（单一事实来源）；词表就位而摘要未登记时，
 * 自动把实际摘要回写到源码对应条目（git diff 可人工审核）。
 *
 * 用法：node scripts/build-tokenizer-tables.mjs [--family qwen] [--verify-only] [--offline]
 *   --family <族>   仅处理指定族（qwen / deepseek / kimi / glm），缺省处理全部
 *   --verify-only   只校验已存在的词表，不做任何下载与登记回写
 *   --offline       离线模式：不联网下载，仅从本地源目录取词表
 *
 * 环境变量：
 *   YUAN_TOKENIZER_TABLE_DIR     词表缓存目录（缺省 <仓库根>/node_modules/.cache/yuna/tokenizer-tables）
 *   YUAN_TOKENIZER_TABLE_SOURCE  词表本地源目录（离线复现时从该目录拷贝，不联网）
 *
 * 退出码：0 表示全部族就绪；1 表示存在失败族。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'node:net';
import { EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';
import {
  applyTokenizerTableSha256,
  parseTokenizerTableEntriesFromSource,
} from '../src/main/utils/aiRuntime/ide/chat/tokenizer/tokenizerTableRegistryCore.ts';

/** 仓库根目录 */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 词表资源核心源文件路径 */
const CORE_SOURCE_PATH = path.join(
  REPO_ROOT,
  'src',
  'main',
  'utils',
  'aiRuntime',
  'ide',
  'chat',
  'tokenizer',
  'tokenizerTableCore.ts',
);

/** 词表缓存目录环境变量名 */
const TABLE_DIR_ENV = 'YUAN_TOKENIZER_TABLE_DIR';

/** 词表本地源目录环境变量名 */
const TABLE_SOURCE_ENV = 'YUAN_TOKENIZER_TABLE_SOURCE';

/** 下载超时（毫秒） */
const DOWNLOAD_TIMEOUT_MS = 60_000;

/** 下载最大尝试次数（首次 + 最多 2 次重试） */
const DOWNLOAD_MAX_ATTEMPTS = 3;

/** 重试间隔（毫秒） */
const RETRY_DELAY_MS = 1_000;

/** 本地代理默认地址（与 install-all.mjs 一致，缺省端口 10808） */
const PROXY_HOST = '127.0.0.1';
const DEFAULT_PROXY_PORT = 10808;

/**
 * 检测本地代理端口是否可用（TCP 连接探测，2 秒超时）
 * @param {number} port - 代理端口
 * @returns {Promise<boolean>}
 */
function checkProxyAvailable(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: PROXY_HOST, port });
    let done = false;
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        socket.destroy();
        resolve(false);
      }
    }, 2000);
    socket.on('connect', () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        socket.destroy();
        resolve(true);
      }
    });
    socket.on('error', () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        resolve(false);
      }
    });
  });
}

/**
 * 配置下载代理：Node 原生 fetch 不遵循 HTTP(S)_PROXY 环境变量，
 * 检测到本地代理时经 undici EnvHttpProxyAgent 注入，保证与 install:all 的代理注入联动生效。
 */
async function setupProxy() {
  if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy) {
    setGlobalDispatcher(new EnvHttpProxyAgent());
    console.log('[词表构建] 已按代理环境变量启用代理下载');
    return;
  }
  const port = await checkProxyAvailable(DEFAULT_PROXY_PORT);
  if (port) {
    const proxyUrl = `http://${PROXY_HOST}:${DEFAULT_PROXY_PORT}`;
    process.env.HTTP_PROXY = proxyUrl;
    process.env.HTTPS_PROXY = proxyUrl;
    process.env.http_proxy = proxyUrl;
    process.env.https_proxy = proxyUrl;
    setGlobalDispatcher(new EnvHttpProxyAgent());
    console.log(`[词表构建] 检测到本地代理 ${proxyUrl}，启用代理下载`);
  } else {
    console.log('[词表构建] 未检测到代理，直连下载');
  }
}

/** 解析命令行参数 */
function parseArgs(argv) {
  const options = { family: '', verifyOnly: false, offline: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--verify-only') {
      options.verifyOnly = true;
    } else if (arg === '--offline') {
      options.offline = true;
    } else if (arg === '--family') {
      options.family = (argv[index + 1] ?? '').trim();
      index += 1;
    } else if (arg.startsWith('--family=')) {
      options.family = arg.slice('--family='.length).trim();
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return options;
}

/** 解析词表缓存目录 */
function resolveTableDir() {
  const custom = process.env[TABLE_DIR_ENV]?.trim();
  return custom ? path.resolve(custom) : path.join(REPO_ROOT, 'node_modules', '.cache', 'yuna', 'tokenizer-tables');
}

/** 解析词表本地源目录（离线复现用） */
function resolveSourceDir() {
  const custom = process.env[TABLE_SOURCE_ENV]?.trim();
  return custom ? path.resolve(custom) : '';
}

/** 计算文件 SHA-256 摘要 */
function computeFileSha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

/** 提取可读的失败原因（含底层网络错误） */
function describeError(error) {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const cause = error.cause;
  const causeDetail = cause instanceof Error ? cause.message : cause ? String(cause) : '';
  return causeDetail ? `${error.message}（${causeDetail}）` : error.message;
}

/** 等待指定毫秒 */
function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** 下载词表到临时文件（带超时与重试） */
async function downloadToTempFile(url, tempPath) {
  let lastError = null;
  for (let attempt = 1; attempt <= DOWNLOAD_MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      await writeFile(tempPath, Buffer.from(await response.arrayBuffer()));
      return;
    } catch (error) {
      lastError = error;
      const detail = describeError(error);
      const retryHint = attempt < DOWNLOAD_MAX_ATTEMPTS ? `，${RETRY_DELAY_MS}ms 后重试` : '';
      console.log(`    [INFO] 第 ${attempt} 次尝试失败：${detail}${retryHint}`);
      if (attempt < DOWNLOAD_MAX_ATTEMPTS) {
        await delay(RETRY_DELAY_MS);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** 从本地源目录拷贝词表到临时文件 */
async function copyFromSource(sourceDir, fileName, tempPath) {
  const sourcePath = path.join(sourceDir, fileName);
  if (!existsSync(sourcePath)) {
    throw new Error(`本地源目录缺少该词表：${sourcePath}`);
  }
  await copyFile(sourcePath, tempPath);
}

/**
 * 把实际摘要登记回词表资源核心源码（回写 diff 人工可审）
 */
async function registerSha256(entry, actual) {
  const source = readFileSync(CORE_SOURCE_PATH, 'utf8');
  const updated = applyTokenizerTableSha256(source, entry.family, actual);
  await writeFile(CORE_SOURCE_PATH, updated, 'utf8');
  console.log(`  [OK] ${entry.family}：已自动登记 SHA-256 到 tokenizerTableCore.ts（${actual}）`);
}

/** 处理单个族的词表 */
async function processFamily(entry, context) {
  const targetPath = path.join(context.tableDir, entry.fileName);
  if (existsSync(targetPath)) {
    const actual = computeFileSha256(targetPath);
    if (entry.sha256 && actual !== entry.sha256) {
      console.log(`  [FAIL] ${entry.family}：失败（SHA-256 校验不通过，期望 ${entry.sha256}，实际 ${actual}）`);
      return 'failed';
    }
    // info 表已就位但摘要未登记：verify-only 保持只读，正常模式补登记
    if (!entry.sha256) {
      if (context.verifyOnly) {
        console.log(`  [WARN] ${entry.family}：已存在但未登记 SHA-256（实际 ${actual}）；去掉 --verify-only 运行可自动登记`);
      } else {
        await registerSha256(entry, actual);
      }
      return 'skipped';
    }
    console.log(`  [INFO] ${entry.family}：跳过（已存在且校验通过：${targetPath}）`);
    return 'skipped';
  }
  if (context.verifyOnly) {
    console.log(`  [FAIL] ${entry.family}：失败（词表缺失：${targetPath}）`);
    return 'failed';
  }
  const tempPath = `${targetPath}.${process.pid}.tmp`;
  try {
    await mkdir(context.tableDir, { recursive: true });
    if (context.sourceDir) {
      await copyFromSource(context.sourceDir, entry.fileName, tempPath);
      console.log(`  [INFO] ${entry.family}：从本地源目录取词表（${context.sourceDir}）`);
    } else if (context.offline) {
      throw new Error('离线模式且未提供本地源目录（请设置 YUAN_TOKENIZER_TABLE_SOURCE）');
    } else {
      await downloadToTempFile(entry.url, tempPath);
      console.log(`  [INFO] ${entry.family}：下载完成（${entry.url}）`);
    }
    const actual = computeFileSha256(tempPath);
    if (entry.sha256 && actual !== entry.sha256) {
      throw new Error(
        `SHA-256 校验不通过，期望 ${entry.sha256}，实际 ${actual}；` +
          '请确认上游词表是否变更，并在 tokenizerTableCore.ts 中更新登记值',
      );
    }
    await rename(tempPath, targetPath);
    // info 未登记摘要的族：就位后自动登记实际摘要（结构上解除 table-unverified 降级）
    if (!entry.sha256) {
      await registerSha256(entry, actual);
    }
    console.log(`  [OK] ${entry.family}：成功（SHA-256 校验通过：${targetPath}）`);
    return 'success';
  } catch (error) {
    console.log(`  [FAIL] ${entry.family}：失败（${describeError(error)}）`);
    return 'failed';
  } finally {
    await rm(tempPath, { force: true }).catch(() => undefined);
  }
}

/** 主流程 */
async function main() {
  const options = parseArgs(process.argv.slice(2));
  const tableEntries = parseTokenizerTableEntriesFromSource(readFileSync(CORE_SOURCE_PATH, 'utf8'));
  const knownFamilies = tableEntries.map((entry) => entry.family);
  if (options.family && !knownFamilies.includes(options.family)) {
    console.error(`[词表构建] 未知族：${options.family}（可选：${knownFamilies.join(' / ')}）`);
    process.exit(1);
  }
  // verify-only 不联网，无需代理；其余模式先配置代理再下载
  if (!options.verifyOnly) {
    await setupProxy();
  }
  const context = {
    tableDir: resolveTableDir(),
    sourceDir: resolveSourceDir(),
    verifyOnly: options.verifyOnly,
    offline: options.offline,
  };
  const entries = options.family
    ? tableEntries.filter((entry) => entry.family === options.family)
    : tableEntries;
  console.log(`[词表构建] 缓存目录：${context.tableDir}`);
  console.log(`[词表构建] 本地源目录：${context.sourceDir || '（未设置）'}`);
  console.log(`[词表构建] 处理族：${entries.map((entry) => entry.family).join(' / ')}`);
  console.log(`[词表构建] 模式：${context.verifyOnly ? '仅校验' : context.offline ? '离线' : '在线下载'}`);
  const counters = { success: 0, failed: 0, skipped: 0 };
  for (const entry of entries) {
    counters[await processFamily(entry, context)] += 1;
  }
  console.log(`[词表构建] 汇总：成功 ${counters.success} / 失败 ${counters.failed} / 跳过 ${counters.skipped}`);
  if (counters.failed > 0) {
    console.error('[词表构建] 存在失败族，请按上方提示修复后重试；');
    console.error('[词表构建] 缺表时计量层会降级到近似计数，执行 node scripts/build-tokenizer-tables.mjs 可重新安装。');
    process.exit(1);
  }
}

await main();
