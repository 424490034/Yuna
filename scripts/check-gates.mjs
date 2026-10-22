/**
 * 门禁固化执行器（一条命令输出四项结论）
 *
 * 四项门禁：类型检查 / ESLint（改动文件）/ Jest（指定目录）/ 规则门禁。
 * 输出统一摘要；任一项失败则以退出码 1 结束。
 *
 * 用法：
 *   node scripts/check-gates.mjs                        # 默认跑四项（jest 取改动目录）
 *   node scripts/check-gates.mjs --jest <目录>[,<目录>] # 指定 jest 目录
 *   node scripts/check-gates.mjs --skip-jest            # 跳过 jest（仅静态门禁）
 */

import { spawnSync } from 'node:child_process';

/** 结果行 */
const results = [];

/**
 * 执行一条门禁命令
 * @param {string} name 门禁名
 * @param {string} command 命令
 * @param {string[]} args 参数
 */
function runGate(name, command, args) {
  const startedAt = Date.now();
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  const code = typeof result.status === 'number' ? result.status : 1;
  results.push({ name, code, ms: Date.now() - startedAt });
}

/** 解析命令行参数 */
function parseArgs(argv) {
  const options = { jestDirs: [], skipJest: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--skip-jest') {
      options.skipJest = true;
      continue;
    }
    if (arg === '--jest') {
      const value = argv[index + 1] ?? '';
      index += 1;
      options.jestDirs = value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  return options;
}

/** 主流程 */
function main() {
  const options = parseArgs(process.argv.slice(2));
  runGate('typecheck', 'pnpm', ['run', 'typecheck']);
  runGate('lint:changed', 'pnpm', ['run', 'lint:changed']);
  if (!options.skipJest) {
    const dirs = options.jestDirs.length > 0 ? options.jestDirs : ['src/main/utils/aiRuntime'];
    runGate('jest', 'npx', ['jest', ...dirs]);
  }
  runGate('rules:check', 'pnpm', ['run', 'rules:check']);

  const failed = results.filter((item) => item.code !== 0);
  console.log('\n━━━ 门禁摘要 ━━━');
  for (const item of results) {
    const tag = item.code === 0 ? '[通过]' : '[失败]';
    console.log(`${tag} ${item.name}（${item.ms}ms，退出码 ${item.code}）`);
  }
  console.log(`合计：${results.length - failed.length}/${results.length} 通过`);

  if (failed.length > 0) {
    console.error(`失败项：${failed.map((item) => item.name).join('、')}`);
    process.exit(1);
  }
}

main();
