/**
 * postinstall 脚本：修补 dev 模式下 openclaw 包的 browser 工具提示词
 *
 * 原始提示 "Do NOT retry the browser tool — it will keep failing" 会让模型在
 * 一次瞬时错误（超时/网络抖动）后永久拒绝使用 browser 工具；改为允许重试一次。
 *
 * dev 模式直接运行 node_modules 中的 openclaw，必须靠本脚本修补；
 * 打包模式由 bundle-openclaw.mjs 单独打同样的补丁。
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';

const REPLACEMENTS = [
  [
    'Do NOT retry the browser tool \u2014 it will keep failing. Use an alternative approach or inform the user that the browser is currently unavailable.',
    'If this was a transient error (timeout, network), you may retry once. If the same error persists after retry, try an alternative approach and let the user know.',
  ],
  [
    'Do NOT retry the browser tool.',
    'You may retry once if this was a transient error.',
  ],
];

const distDir = join(import.meta.dirname, '..', 'node_modules', 'openclaw', 'dist');

let patchedCount = 0;
try {
  if (!existsSync(distDir)) {
    console.log('[patch-browser-hint] openclaw 未安装，跳过');
    process.exit(0);
  }
  for (const file of readdirSync(distDir)) {
    if (!file.endsWith('.js')) continue;
    const filePath = join(distDir, file);
    let content = readFileSync(filePath, 'utf-8');
    let changed = false;
    for (const [search, replace] of REPLACEMENTS) {
      if (content.includes(search)) {
        content = content.replaceAll(search, replace);
        changed = true;
      }
    }
    if (changed) {
      writeFileSync(filePath, content, 'utf-8');
      console.log(`[patch-browser-hint] 已修补: ${file}`);
      patchedCount++;
    }
  }
} catch (err) {
  // openclaw 未安装或 dist 缺失时跳过，不阻塞安装流程
  console.log(`[patch-browser-hint] 跳过: ${err.message}`);
}

if (patchedCount > 0) {
  console.log(`[patch-browser-hint] 完成，共修补 ${patchedCount} 个文件`);
}
