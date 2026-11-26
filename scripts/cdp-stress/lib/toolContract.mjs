/**
 * 工具契约静态校验：wave prompt 中显式引用的工具名必须存在于产品工具表。
 * 同时拦截已重命名的旧工具名（如 request_user_input → ask），避免测试按旧契约编写。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** 仓库根目录 */
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

/** 产品工具分层表（工具名真源） */
const TOOL_TABLE_FILE = path.join(
  REPO_ROOT,
  'src/main/utils/aiRuntime/ide/chat/ideToolLoadModeCore.ts',
);

/** wave 脚本目录 */
const WAVES_DIR = path.join(REPO_ROOT, 'scripts/cdp-stress/waves');

/** 已重命名/废弃的旧工具名（出现即失败，提示改用现行契约） */
const LEGACY_TOOL_NAMES = new Set(['request_user_input', 'request_user_question', 'ask_user_question']);

/** 外部/MCP 工具允许名单：不属于产品内置工具表，但由测试夹具真实提供 */
const EXTERNAL_TOOL_ALLOWLIST = new Set([
  // info W16 故障注入用 MCP 夹具 xdevMcpServer 提供的 echo 工具
  'echo',
]);

/** 显式工具引用句式（中文动作词 + 工具名 + 动作/工具词） */
const CUE_TOOL_RE =
  /(?:使用|调用|改用|用)\s*[`'"']?([A-Za-z_][A-Za-z0-9_]*)[`'"']?\s*(?:工具|把|去|来|完成|添加|执行|读取|查看|列出|写入|修改|创建|检索|定位|报告)/g;

/** 括号内择一引用（如「write 或 write_file」） */
const PAREN_ALTERNATIVE_RE =
  /[（(]\s*([A-Za-z_][A-Za-z0-9_]*)\s*或\s*([A-Za-z_][A-Za-z0-9_]*)\s*[）)]/g;

/** 从产品工具表源码中解析某个常量块的工具名 */
function extractToolBlock(text, constName) {
  const re = new RegExp(`export const ${constName}\\b[^=]*=\\s*\\{([\\s\\S]*?)\\n\\};`);
  const match = text.match(re);
  if (!match) {
    return null;
  }
  const names = [];
  for (const item of match[1].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*true\b/gm)) {
    names.push(item[1]);
  }
  return names;
}

/**
 * 读取产品工具表（essential + discoverable + xdev 顶层豁免）。
 * @returns 工具名集合；解析失败抛错
 */
export function readProductToolNames() {
  const text = fs.readFileSync(TOOL_TABLE_FILE, 'utf8');
  const names = new Set();
  for (const block of ['ESSENTIAL_TOOL_NAMES', 'DISCOVERABLE_TOOL_NAMES', 'XDEV_KEEP_TOP_LEVEL']) {
    const parsed = extractToolBlock(text, block);
    if (!parsed) {
      throw new Error(`产品工具表解析失败：未找到 ${block}（${TOOL_TABLE_FILE}）`);
    }
    for (const name of parsed) {
      names.add(name);
    }
  }
  return names;
}

/** 从单个 wave 源码中收集显式工具引用与旧工具名（导出便于自检） */
export function scanWaveSource(source) {
  // info 显式工具引用
  const referenced = new Set();
  for (const match of source.matchAll(CUE_TOOL_RE)) {
    referenced.add(match[1]);
  }
  for (const match of source.matchAll(PAREN_ALTERNATIVE_RE)) {
    referenced.add(match[1]);
    referenced.add(match[2]);
  }
  // info 旧工具名（不受句式限制，整文件拦截）
  const legacy = new Set();
  for (const name of LEGACY_TOOL_NAMES) {
    const pattern = new RegExp(`\\b${name}\\b`, 'g');
    if (pattern.test(source)) {
      legacy.add(name);
    }
  }
  return { referenced, legacy };
}

/**
 * 校验全部 wave 的工具引用。
 * @returns { ok: boolean, errors: string[], toolCount: number, scanned: number }
 */
export function checkWaveToolReferences() {
  const errors = [];
  // info 产品工具表必须可读且规模合理，防止解析失配导致“空表全过”
  let productTools;
  try {
    productTools = readProductToolNames();
  } catch (e) {
    return {
      ok: false,
      errors: [String(e?.message ?? e)],
      toolCount: 0,
      scanned: 0,
    };
  }
  if (productTools.size < 20) {
    errors.push(`产品工具表解析异常：仅识别到 ${productTools.size} 个工具名`);
  }
  // info 逐 wave 扫描
  const files = fs
    .readdirSync(WAVES_DIR)
    .filter((file) => /^w\d{2}-.*\.mjs$/.test(file))
    .sort();
  for (const file of files) {
    const source = fs.readFileSync(path.join(WAVES_DIR, file), 'utf8');
    const { referenced, legacy } = scanWaveSource(source);
    // info 旧工具名一律失败（测试必须升级到现行契约）
    for (const name of legacy) {
      errors.push(`${file} 引用已废弃工具名 ${name}（不在现行产品工具表中，请改用 ask 等现行工具）`);
    }
    // info 显式引用必须命中产品工具表或外部工具允许名单
    for (const name of [...referenced].sort()) {
      if (productTools.has(name) || EXTERNAL_TOOL_ALLOWLIST.has(name)) {
        continue;
      }
      errors.push(
        `${file} 引用未知工具 ${name}（不在产品工具表；若为 MCP/外部工具请加入 EXTERNAL_TOOL_ALLOWLIST）`,
      );
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    toolCount: productTools.size,
    scanned: files.length,
  };
}
