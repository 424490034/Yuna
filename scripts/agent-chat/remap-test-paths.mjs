// 阶段 B 补充：把测试里硬编码的旧 yuna 源码路径前缀替换为 agent-chat 包内对应路径（仅当目标存在）
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.env.AGENT_CHAT_ROOT ? path.resolve(process.env.AGENT_CHAT_ROOT) : process.cwd();
const OLD_PREFIX = 'src/renderer/packages/ide/src/features/yuna';
const NEW_PREFIX = 'src/renderer/packages/agent-chat/src';
const YUNA = path.join(ROOT, OLD_PREFIX);
const PKG_SRC = path.join(ROOT, NEW_PREFIX);

// 从包内文件反推：旧相对路径是否存在对应包内文件
function hasPackageCounterpart(rel) {
  return fs.existsSync(path.join(PKG_SRC, rel));
}

// 收集 yuna 下的测试与脚本文件
const targets = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx|mjs|cjs)$/.test(e.name)) targets.push(p);
  }
};
walk(YUNA);

// 匹配旧前缀后的一段相对路径（到引号/反引号/空白/括号/逗号为止）
const pattern = new RegExp(`${OLD_PREFIX.replaceAll('/', '[\\\\/]')}([\\\\/][^'"\`\\s),]+)?`, 'g');

let changed = 0;
for (const file of targets) {
  const code = fs.readFileSync(file, 'utf8');
  if (!code.includes(OLD_PREFIX)) continue;
  const next = code.replace(pattern, (match, suffix) => {
    const rel = (suffix ?? '').replaceAll('\\', '/').replace(/^\//, '');
    if (!rel.length) return NEW_PREFIX;
    if (!hasPackageCounterpart(rel)) return match;
    return NEW_PREFIX + '/' + rel;
  });
  if (next !== code) {
    fs.writeFileSync(file, next, 'utf8');
    changed += 1;
  }
}
console.log('测试/脚本文件数:', targets.length, '更新旧路径前缀:', changed);
