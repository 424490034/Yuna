// 渲染层 nodeServer 常驻长连接禁用校验：扫描 src/renderer 运行时源码，
// 禁止对 nodeServer 建立按窗口常驻的 HTTP 长连接（EventSource / SSE 路径 / 长轮询流）。
// 配套规则见 AGENTS.md「进程通信」长连接与连接池条目；
// 背景：Chromium 对同一源（协议+主机+端口）HTTP/1.1 并发连接上限为 6 条且全窗口共享，
// 每窗口常驻 2 条流时打开第 3 个窗口即占满连接池，此后所有 POST /api/** 排队 30s 后超时中断，
// DevTools 表现为整片接口 canceled，服务端访问日志完全没有这些请求记录。
// 流式/推送数据应改走 IPC（webContents.send 推送 + invoke 声明订阅/退订）。
// 命中即输出明细并退出码 1。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// 扫描根目录（渲染进程源码）
const SCAN_ROOT = resolve(process.cwd(), 'src', 'renderer');

// 允许的文件扩展名
const ALLOWED_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

// 跳过的目录名（构建产物与依赖）
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'out', '.git', '__tests__', '__mocks__']);

// 禁用模式：渲染层直接创建 EventSource（浏览器原生 SSE，天然是常驻长连接）
const BANNED_PATTERNS = [
  { re: /new\s+EventSource\s*\(/, label: 'EventSource 常驻 SSE 连接（占满 Chromium 同源连接池）' },
];

// 路径豁免名单（相对仓库根的 POSIX 子串匹配；每条必须写明理由）
const PATH_EXEMPTS = [
  // 类型声明与能力探测本身不建立连接
  { path: 'polyfills/', reason: '运行时能力探测' },
  // 语音讨论 SSE：仅在用户开启讨论期间连接、结束即 disconnect，属会话期连接而非按窗口常驻
  { path: 'voice-discussion/utils/sseClient.ts', reason: '会话期 SSE，开启时连接/结束时断开' },
  // openclaw 宿主服务事件流：目标是外部 host 服务（3210），不是本应用 nodeServer
  { path: 'features/openclaw/lib/host-api.ts', reason: '外部宿主服务事件流，非 nodeServer' },
];

// 递归收集文件
function collectFiles(dir, out = []) {
  if (!statExists(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      if (!SKIP_DIRS.has(name)) collectFiles(full, out);
      continue;
    }
    const dot = name.lastIndexOf('.');
    if (dot >= 0 && ALLOWED_EXT.has(name.slice(dot))) {
      out.push(full);
    }
  }
  return out;
}

// 判断路径是否为目录
function statExists(target) {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

// 判断文件是否命中豁免名单
function isExempt(relPath) {
  return PATH_EXEMPTS.some((item) => relPath.includes(item.path));
}

// 扫描单个文件
function scanFile(file) {
  // 归一分隔符：Windows 下 relative 返回反斜杠，豁免名单按 POSIX 书写
  const relPath = relative(process.cwd(), file).split('\\').join('/');
  if (isExempt(relPath)) return [];
  const violations = [];
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    // 跳过注释行：注释里的示例说明不应判为违规
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
    for (const pattern of BANNED_PATTERNS) {
      const match = pattern.re.exec(line);
      if (!match) continue;
      violations.push({
        file: relPath,
        line: index + 1,
        column: match.index + 1,
        label: pattern.label,
        text: trimmed.slice(0, 180),
      });
    }
  }
  return violations;
}

const files = collectFiles(SCAN_ROOT);
const violations = files.flatMap(scanFile);

if (violations.length > 0) {
  console.error(`[check-renderer-sse-banned] FAIL：发现 ${violations.length} 处渲染层常驻 SSE 连接`);
  for (const item of violations) {
    console.error(`  ${item.file}:${item.line}:${item.column} [${item.label}] ${item.text}`);
  }
  console.error('修复：流式/推送数据改走 IPC（主进程 webContents.send 推送，渲染层 invoke 声明订阅/退订）；');
  console.error('      确属会话级单例连接时，在脚本豁免名单登记理由。');
  process.exit(1);
}

console.log(`[check-renderer-sse-banned] PASS：已检查 ${files.length} 个渲染层文件，无按窗口常驻 SSE 连接`);
