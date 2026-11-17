/**
 * @jest-environment node
 */
// info terminal 审批门调用级 cwd 接线契约：受限目录升级需按真实执行目录判定
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 截取源码中 start 与 end 锚点之间的片段（缺失时抛错便于定位） */
function sliceBetween(start: string, end: string): string {
  const startIdx = chatServiceSource.indexOf(start);
  expect(startIdx).toBeGreaterThanOrEqual(0);
  const endIdx = chatServiceSource.indexOf(end, startIdx);
  expect(endIdx).toBeGreaterThan(startIdx);
  return chatServiceSource.slice(startIdx, endIdx);
}

describe('terminal 审批门调用级 cwd 透传', () => {
  it('gateTerminal 接收调用级 cwd 并透传 terminal 判定参数', () => {
    const block = sliceBetween('const gateTerminal = async (', 'try {');
    // info 审批门入参声明调用级 cwd
    expect(block).toContain('cwd?: string');
    // info cwd 进入 resolveToolGateDecision 的 terminal 调用参数
    expect(block).toContain("'terminal'");
    expect(block).toContain('{ cwd }');
  });

  it('run 分支以 runBaseCwd 作为调用级 cwd 传入审批门', () => {
    const block = sliceBetween("case 'run': {", 'const runRunaway = detectRunawayScanCommand');
    // info 既有会话取会话 cwd，否则取入参 cwd：真实执行目录必须参与受限目录判定
    expect(block).toContain('const runBaseCwd');
    expect(block).toContain('cwd: runBaseCwd');
  });

  it('exec 分支以 input.cwd 作为调用级 cwd 传入审批门', () => {
    const block = sliceBetween(
      'const execGateError = await gateTerminal(',
      'if (execGateError)',
    );
    expect(block).toContain('cwd: input.cwd');
  });
});
