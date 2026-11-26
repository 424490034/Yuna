/** W11 独立验证：会话正文去重（直接调用真实去重核心，覆盖重复判定与状态隔离） */
import {
  checkSkillBodyInjection,
  forgetThreadSkillBodyInjections,
} from '../../src/main/utils/aiRuntime/ide/chat/skillDedupCore';

/** 断言辅助 */
function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

/**
 * 验证去重核心：首注入不判重、同版本判重、文件变更重注入、跨线程隔离、会话清理后重注入。
 * @returns 断言通过的证据行
 */
export function verifyDedup(): string[] {
  const results: string[] = [];
  const thread = 'thread-e2e-dedup';
  const file = 'E:/ws/.yuna/skills/e2e-report-writer/SKILL.md';
  const fp = { mtimeMs: 1000, size: 200 };

  forgetThreadSkillBodyInjections(thread);

  // 首次注入：不重复
  assert(!checkSkillBodyInjection(thread, file, fp, 1).duplicate, '首轮不应判定重复');
  results.push('首轮不判重');

  // 同线程同版本再次注入：判重且回执首注轮次
  const second = checkSkillBodyInjection(thread, file, fp, 2);
  assert(second.duplicate, '同线程同版本应判定重复');
  assert(second.injectedTurn === 1, `首注轮次应为 1，实际 ${second.injectedTurn}`);
  results.push('二次判重(首注轮次=1)');

  // 文件变更（mtime/size 变化）：不判重，重新注入
  assert(!checkSkillBodyInjection(thread, file, { mtimeMs: 2000, size: 260 }, 3).duplicate, '文件变更后应重新注入');
  results.push('文件变更后重注入');

  // 不同线程：不判重
  assert(!checkSkillBodyInjection('thread-e2e-other', file, fp, 1).duplicate, '不同线程不应判重');
  results.push('跨线程隔离');

  // 会话结束后清理：再判不重复
  forgetThreadSkillBodyInjections(thread);
  assert(!checkSkillBodyInjection(thread, file, fp, 9).duplicate, '会话清理后应重新注入');
  results.push('会话清理后重注入');

  forgetThreadSkillBodyInjections('thread-e2e-other');
  return results;
}

function main(): void {
  console.log('W11_RESULT=' + verifyDedup().join(' | '));
}

// info 仅作为入口直接执行时跑自检；被 import 时不自动运行
if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify-dedup.mts')) {
  main();
}
