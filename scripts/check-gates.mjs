/**
 * 六期门禁矩阵执行器（一条命令输出各项结论与失败文件）
 *
 * 门禁项：类型检查 / ESLint（改动文件）/ Jest（重点回归）/ 性能基线 / 规则门禁 / 文档校验。
 * 输出统一摘要；任一项失败则以退出码 1 结束，并列出失败门禁与可定位文件。
 *
 * 用法：
 *   node scripts/check-gates.mjs                        # 默认跑全部（jest 取 aiRuntime 重点回归）
 *   node scripts/check-gates.mjs --jest <目录>[,<目录>] # 指定 jest 目录
 *   node scripts/check-gates.mjs --skip-jest            # 跳过 jest（仅静态门禁）
 *   node scripts/check-gates.mjs --skip-perf            # 跳过性能基线门禁
 *   node scripts/check-gates.mjs --list                 # 只列出门禁清单，不执行
 */

import { spawnSync } from 'node:child_process';

/** 结果行 */
const results = [];

/** 提取输出中的文件路径（用于失败定位） */
function extractFiles(output) {
  /** 去掉 ANSI 颜色，避免干扰路径匹配 */
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '');
  /** 文件路径匹配：常见源码、脚本与文档后缀 */
  const pattern = /(?:^|[\s('"`])((?:[A-Za-z]:)?[^\s:'"`()]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md))(?::\d+){0,2}/g;
  const files = new Set();
  for (const match of plain.matchAll(pattern)) {
    /** 命中的路径文本 */
    const raw = match[1]?.trim();
    if (!raw || raw.includes('node_modules')) {
      continue;
    }
    files.add(raw.replaceAll('\\', '/'));
  }
  return [...files].slice(0, 8);
}

/**
 * 执行一条门禁命令
 * @param {{name: string, command: string, args: string[]}} gate 门禁定义
 */
function runGate(gate) {
  /** 门禁开始时刻 */
  const startedAt = Date.now();
  console.log(`\n▶ ${gate.name}: ${gate.command} ${gate.args.join(' ')}`);
  /** 子进程执行结果 */
  const result = spawnSync(gate.command, gate.args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 45 * 60 * 1000,
    shell: process.platform === 'win32',
  });
  /** 标准输出 */
  const stdout = result.stdout ?? '';
  /** 标准错误 */
  const stderr = result.stderr ?? '';
  if (stdout) {
    process.stdout.write(stdout.endsWith('\n') ? stdout : `${stdout}\n`);
  }
  if (stderr) {
    process.stderr.write(stderr.endsWith('\n') ? stderr : `${stderr}\n`);
  }
  /** 退出码（异常按失败处理） */
  const code = typeof result.status === 'number' ? result.status : 1;
  results.push({
    name: gate.name,
    command: `${gate.command} ${gate.args.join(' ')}`,
    code,
    ms: Date.now() - startedAt,
    files: code === 0 ? [] : extractFiles(`${stdout}\n${stderr}`),
  });
}

/** 解析命令行参数 */
function parseArgs(argv) {
  const options = { jestDirs: [], skipJest: false, skipPerf: false, list: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--skip-jest') {
      options.skipJest = true;
      continue;
    }
    if (arg === '--skip-perf') {
      options.skipPerf = true;
      continue;
    }
    if (arg === '--list') {
      options.list = true;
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

/** 构建门禁清单（按执行顺序） */
function buildGates(options) {
  /** jest 目标目录 */
  const jestDirs = options.jestDirs.length > 0 ? options.jestDirs : ['src/main/utils/aiRuntime'];
  /** 门禁清单 */
  const gates = [
    { name: 'typecheck', command: 'pnpm', args: ['run', 'typecheck'] },
    { name: 'lint:changed', command: 'pnpm', args: ['run', 'lint:changed'] },
  ];
  if (!options.skipJest) {
    gates.push({
      name: 'jest',
      command: 'npx',
      args: ['jest', ...jestDirs, '--runInBand', '--forceExit'],
    });
  }
  if (!options.skipPerf) {
    gates.push({
      name: 'perf:context-assemble',
      command: 'node',
      args: [
        'node_modules/jest/bin/jest.js',
        'src/main/utils/aiRuntime/ide/chat/contextEntries',
        '--testPathPattern=contextRebuildPerf',
        '--forceExit',
      ],
    });
  }
  gates.push(
    { name: 'rules:check', command: 'pnpm', args: ['run', 'rules:check'] },
    { name: 'docs:lint', command: 'pnpm', args: ['run', 'docs:lint'] },
  );
  return gates;
}

/** 主流程 */
function main() {
  const options = parseArgs(process.argv.slice(2));
  const gates = buildGates(options);
  if (options.list) {
    console.log('门禁清单：');
    for (const gate of gates) {
      console.log(`- ${gate.name}: ${gate.command} ${gate.args.join(' ')}`);
    }
    return;
  }
  for (const gate of gates) {
    runGate(gate);
  }

  /** 失败门禁 */
  const failed = results.filter((item) => item.code !== 0);
  console.log('\n━━━ 门禁摘要 ━━━');
  for (const item of results) {
    const tag = item.code === 0 ? '[通过]' : '[失败]';
    console.log(`${tag} ${item.name}（${item.ms}ms，退出码 ${item.code}）：${item.command}`);
    if (item.files.length > 0) {
      console.log(`  失败文件：${item.files.join(', ')}`);
    }
  }
  console.log(`合计：${results.length - failed.length}/${results.length} 通过`);

  if (failed.length > 0) {
    console.error(`失败项：${failed.map((item) => item.name).join('、')}`);
    process.exit(1);
  }
}

main();
