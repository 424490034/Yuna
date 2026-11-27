/** 审计：导出本次运行 W2 轮次的助手输出全文（验证是否按技能约定输出） */
const fs = require('node:fs');
const path = require('node:path');

const base = 'node_modules/.cache/yuna-debug-userdata-ide/yuna-sessions';
const threadId = process.argv[2];
if (!threadId) {
  console.error('usage: node audit-w2.cjs <threadId>');
  process.exit(1);
}

/** 递归查找线程文件 */
function findFile(dir) {
  let items = [];
  try {
    items = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const item of items) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      const found = findFile(full);
      if (found) return found;
    } else if (item.name === `${threadId}.jsonl`) {
      return full;
    }
  }
  return null;
}

const file = findFile(base);
if (!file) {
  console.error('thread file not found');
  process.exit(1);
}

const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
console.log('FILE=' + file);
console.log('ENTRIES=' + lines.length);
for (const raw of lines.slice(1)) {
  let e;
  try {
    e = JSON.parse(raw);
  } catch {
    continue;
  }
  if (e.kind !== 'message') continue;
  const content = typeof e.content === 'string' ? e.content : JSON.stringify(e.content);
  if (e.role === 'user') {
    console.log('\n--- USER ---\n' + content.slice(0, 260));
  } else if (e.role === 'assistant') {
    // info 提取文本段与工具调用
    let texts = [];
    let tools = [];
    try {
      const p = JSON.parse(content);
      for (const part of p.parts ?? []) {
        if (part.type === 'text') texts.push(part.text);
        if (part.type === 'tool') tools.push(`${part.name}(${JSON.stringify(part.args).slice(0, 80)})`);
      }
    } catch {
      texts.push(content);
    }
    console.log('\n--- ASSISTANT tools=[' + tools.join(', ') + '] ---');
    console.log(texts.join('\n').slice(0, 1200));
  }
}
