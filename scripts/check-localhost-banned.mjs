// localhost 域名禁用校验：扫描 src/** 运行时源码，禁止以 http(s)://localhost 形式使用本机服务地址
// 配套规则见 AGENTS.md「Never 规则」localhost 条目与 docs/rules/development.md；
// 背景：部分环境（DoH + IPv6 优先解析）下 Chromium/Node 对 localhost 主机名解析会挂起，
// 导致本应用所有 HTTP RPC 空等超时（界面可点但数据全空）。本机服务地址统一写 127.0.0.1。
// 命中即输出明细并退出码 1。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// 扫描根目录（仓库 src/）
const SCAN_ROOT = resolve(process.cwd(), 'src');

// 允许的文件扩展名（源码 + 样式 + 页面模板）
const ALLOWED_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.html', '.css']);

// 跳过的目录名（构建产物与依赖）
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'out', '.git']);

// 禁用模式：仅命中带 scheme 的 localhost 地址（裸词 localhost 在代理旁路、探测逻辑、文案中合法）
const BANNED_PATTERNS = [
  { re: /https?:\/\/localhost(?=[:/])/i, label: 'localhost 域名地址' },
];

// 路径豁免名单（相对仓库根的 POSIX 子串匹配；每条必须写明理由）
const PATH_EXEMPTS = [
  // 测试夹具：第三方地址解析/探测用例，与被测运行时行为无关
  { path: '__tests__/', reason: '测试夹具地址' },
  { path: '.test.ts', reason: '测试夹具地址' },
  { path: '.test.tsx', reason: '测试夹具地址' },
  // 第三方本地服务默认地址（Ollama / OVMS / SearXNG）：非本应用服务端，改动会影响用户既有配置
  { path: 'features/openclaw/lib/providers.ts', reason: '第三方 Ollama 默认地址' },
  { path: 'aiHelper/ai/provider/custom/ovms.ts', reason: '第三方 OVMS 默认地址' },
  { path: 'aiHelper/ai/provider/omp/definitions.ts', reason: '第三方 OVMS 默认地址' },
  { path: 'aiRuntime/core/modelFactory.ts', reason: '第三方 Ollama 默认地址' },
  { path: 'openclaw/shared/providers/registry.ts', reason: '第三方 Ollama 默认地址' },
  { path: 'openclaw/providers/vendors.ts', reason: '第三方 Ollama 默认地址' },
  { path: 'ai/tools/websearch/providers/instanceSources.ts', reason: '第三方 Ollama 默认地址' },
  { path: 'shared/websearch/providerPresets.ts', reason: '第三方搜索服务预设地址' },
  { path: 'ai/tools/openclaw/web/utils/config.ts', reason: 'WEB 工具示例配置' },
  // MCP 服务器配置示例占位（用户自行填写的外部地址）
  { path: 'components/settings/SettingsMcpPanel.tsx', reason: 'MCP 配置示例占位' },
  // 开发服务器来源白名单（Vite 开发态页面 origin）
  { path: 'mediaPermissionPolicy.ts', reason: '开发服务器 origin 白名单' },
  // 第三方 OAuth 回调地址：服务方注册要求 localhost 回调
  { path: 'openai-codex-oauth.ts', reason: '第三方 OAuth 回调地址' },
  { path: 'feishuOauthCore.ts', reason: '第三方 OAuth 回调地址' },
  { path: 'claudeOauth.ts', reason: '第三方 OAuth 回调地址' },
  { path: 'antigravityOauth.ts', reason: '第三方 OAuth 回调地址' },
  { path: 'feishuRpc.ts', reason: '第三方 OAuth 回调地址' },
  // 控制台 UI 来源白名单（同时包含 127.0.0.1，保留 localhost 仅作兼容）
  { path: 'utils/openclaw-auth.ts', reason: '控制台来源白名单' },
  // URL 基址解析（仅用于相对路径拼接，不发起网络请求）
  { path: 'mcp/oauth/callback.ts', reason: 'URL 基址解析' },
  // 用户可见提示文案（静态资源访问地址展示）
  { path: 'staticResourceHost/index.ts', reason: '用户提示文案' },
  { path: 'staticResourceHost/createUploadRouter.ts', reason: '用户提示文案' },
  // 页面 CSP 指令：声明允许加载的来源，不发起请求
  { path: 'packages/ide/ide.html', reason: 'CSP 指令声明' },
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
    if (line.includes('data:image') || line.includes('base64,')) continue;
    for (const pattern of BANNED_PATTERNS) {
      const match = pattern.re.exec(line);
      if (!match) continue;
      violations.push({
        file: relPath,
        line: index + 1,
        column: match.index + 1,
        label: pattern.label,
        text: line.trim().slice(0, 180),
      });
    }
  }
  return violations;
}

const files = collectFiles(SCAN_ROOT);
const violations = files.flatMap(scanFile);

if (violations.length > 0) {
  console.error(`[check-localhost-banned] FAIL：发现 ${violations.length} 处 localhost 服务地址`);
  for (const item of violations) {
    console.error(`  ${item.file}:${item.line}:${item.column} [${item.label}] ${item.text}`);
  }
  console.error('修复：本机服务地址统一使用 127.0.0.1；确属第三方约束时在脚本豁免名单登记理由。');
  process.exit(1);
}

console.log(`[check-localhost-banned] PASS：已检查 ${files.length} 个源码文件，无 localhost 服务地址`);
