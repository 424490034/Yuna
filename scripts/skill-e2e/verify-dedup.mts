/** W11 独立验证：会话正文去重（直接调用真实去重核心，覆盖重复判定与状态隔离） */
import {
  checkSkillBodyInjection,
  forgetThreadSkillBodyInjections,
} from '../../src/main/utils/aiRuntime/ide/chat/skillDedupCore';

/** 断言辅助 */
function assert(cond: boolean, message: string): void {
  if (!cond) throw new Error(message);
}

function main(): void {
  const thread = 'thread-e2e-dedup';
  const file = 'E:/ws/.yuna/skills/e2e-report-writer/SKILL.md';
  const fp = { mtimeMs: 1000, size: 200 };

  forgetThreadSkillBodyInjections(thread);

  // 首次注入：不重复
  const first = checkSkillBodyInjection(thread, file, fp, 1);
  assert(!first.duplicate, '首轮不应判定重复');

  // 同线程同版本再次注入：判重
  const second = checkSkillBodyInjection(thread, file, fp, 2);
  assert(second.duplicate, '同线程同版本应判定重复');
  assert(second.injectedTurn === 1, `首注轮次应为 1，实际 ${second.injectedTurn}`);

  // 文件变更（mtime/size 变化）：不判重，重新注入
  const changed = checkSkillBodyInjection(thread, file, { mtimeMs: 2000, size: 260 }, 3);
  assert(!changed.duplicate, '文件变更后应重新注入');

  // 不同线程：不判重
  const other = checkSkillBodyInjection('thread-e2e-other', file, fp, 1);
  assert(!other.duplicate, '不同线程不应判重');

  // 会话结束后清理：再判不重复
  forgetThreadSkillBodyInjections(thread);
  const afterForget = checkSkillBodyInjection(thread, file, fp, 9);
  assert(!afterForget.duplicate, '会话清理后应重新注入');

  forgetThreadSkillBodyInjections('thread-e2e-other');
  console.log('W11_RESULT=首轮不判重 | 二次判重(首注轮次=1) | 文件变更后重注入 | 跨线程隔离 | 会话清理后重注入');
}

main();
