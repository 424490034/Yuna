#!/usr/bin/env node
/**
 * 六层升级回归入口。
 * 只编排真实 Jest 用例，不修改业务代码，不访问网络。
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根目录 */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 本地 Jest 可执行文件 */
const jestBin = join(repoRoot, 'node_modules', 'jest', 'bin', 'jest.js');

/** 六层回归清单，tests 为真实 Jest 文件，manual 为需人工执行项 */
const LAYERS = [
  {
    id: 'A',
    title: '基础启动/窗口/设置读写',
    tests: ['src/__tests__/upgrade-regression/aStartupSettings.regression.test.ts'],
    manual: [],
  },
  {
    id: 'B',
    title: '会话/流式/中断/恢复',
    tests: ['src/__tests__/upgrade-regression/bSessionStreamResume.regression.test.ts'],
    manual: ['真实流式回答与长会话压缩需启动应用后人工观察'],
  },
  {
    id: 'C',
    title: '工具/审批/read-grep-glob/edit',
    tests: ['src/__tests__/upgrade-regression/cToolsApproval.regression.test.ts'],
    manual: ['工具卡渲染与真实编辑落盘需在 IDE 页面核对'],
  },
  {
    id: 'D',
    title: 'Provider/压缩/预算',
    tests: ['src/__tests__/upgrade-regression/dProviderCompactionBudget.regression.test.ts'],
    manual: ['真实模型请求与网络凭据相关场景不纳入自动化'],
  },
  {
    id: 'E',
    title: '界面明暗主题/关键面板',
    tests: [
      'src/renderer/packages/ide/src/features/yuna/__tests__/upgradeRegressionTheme.test.ts',
    ],
    manual: ['明暗两套主题的实际视觉与文字间距需人工核对'],
  },
  {
    id: 'F',
    title: '升级面 worker 握手/native/relay',
    tests: ['src/__tests__/upgrade-regression/fWorkerRelay.regression.test.ts'],
    manual: [
      '真实原生插件探测依赖目标平台打包产物，标 skipped 手工项',
      '真实浏览器扩展 relay 连接需安装扩展后人工核对',
    ],
  },
];

/** 输出单层入口与命令 */
function printLayer(layer) {
  console.log(`[${layer.id}] ${layer.title}`);
  for (const test of layer.tests) {
    console.log(`  用例: ${test}`);
  }
  for (const item of layer.manual) {
    console.log(`  [skipped] ${item}`);
  }
  console.log(`  命令: node scripts/regression/run.mjs --layer=${layer.id}`);
}

/** 解析命令行参数 */
function parseArgs(argv) {
  const selected = new Set();
  let listOnly = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--list') {
      listOnly = true;
      continue;
    }
    if (arg === '--all') {
      for (const layer of LAYERS) {
        selected.add(layer.id);
      }
      continue;
    }
    if (arg === '--layer' || arg.startsWith('--layer=')) {
      const value = arg === '--layer' ? argv[index + 1] : arg.slice('--layer='.length);
      if (arg === '--layer') {
        index += 1;
      }
      if (!value) {
        throw new Error('--layer 需要 A-F 之间的层标识');
      }
      for (const id of value.split(',').map((item) => item.trim().toUpperCase())) {
        selected.add(id);
      }
    }
  }
  return { selected, listOnly };
}

/** 运行指定层的 Jest 用例 */
function runLayer(layer) {
  console.log(`\n==> [${layer.id}] ${layer.title}`);
  const result = spawnSync(
    process.execPath,
    [jestBin, '--runInBand', '--colors', ...layer.tests],
    { cwd: repoRoot, stdio: 'inherit' },
  );
  if (result.error) {
    console.error(`[${layer.id}] 启动 Jest 失败: ${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`[${layer.id}] 回归失败，退出码 ${result.status ?? 'unknown'}`);
    return false;
  }
  console.log(`[${layer.id}] 回归通过`);
  return true;
}

/** 入口 */
function main() {
  const { selected, listOnly } = parseArgs(process.argv.slice(2));
  const targets = selected.size > 0 ? LAYERS.filter((layer) => selected.has(layer.id)) : LAYERS;
  if (targets.length === 0) {
    console.error('未匹配到回归层，可用值: A B C D E F');
    process.exit(2);
  }
  if (listOnly) {
    for (const layer of targets) {
      printLayer(layer);
    }
    process.exit(0);
  }
  if (!existsSync(jestBin)) {
    console.error(`未找到本地 Jest: ${jestBin}`);
    console.error('请先在仓库根目录安装依赖后再执行');
    process.exit(2);
  }
  /** 汇集各层结果 */
  const results = targets.map((layer) => ({ id: layer.id, passed: runLayer(layer) }));
  console.log('\n==> 汇总');
  for (const result of results) {
    console.log(`[${result.id}] ${result.passed ? 'pass' : 'fail'}`);
  }
  process.exit(results.every((result) => result.passed) ? 0 : 1);
}

main();
