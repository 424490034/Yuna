/**
 * awaitingUserAnswerCore 测试 — 末轮正文是否在向用户提问/等待确认。
 *
 * 判定语义（段落 + 收尾句结构化分析，保守取向）：
 * - 收尾提问分级 cue > request > question > none；
 * - 倒数第二段的 cue 不被末段陈述撤回；
 * - 选项 + 推荐属于交回选择权，不算自答；
 * - 末段散文陈述视为模型自答（不阻塞续跑）。
 */
import { isAwaitingUserAnswer } from '../awaitingUserAnswerCore';

describe('awaitingUserAnswerCore 向用户提问判定', () => {
  it('中文问号结尾且指向用户视为等待', () => {
    expect(isAwaitingUserAnswer('已完成第一步，接下来需要我继续吗？')).toBe(true);
  });

  it('英文问号结尾且含第二人称视为等待', () => {
    expect(isAwaitingUserAnswer('I finished the first step, would you like me to continue?')).toBe(true);
  });

  it('纯陈述输出不视为等待', () => {
    expect(isAwaitingUserAnswer('已完成压缩治理改造并通过 42 个单测。')).toBe(false);
  });

  it('空正文不视为等待', () => {
    expect(isAwaitingUserAnswer('')).toBe(false);
  });

  it('仅空白正文不视为等待', () => {
    expect(isAwaitingUserAnswer('   \n\t ')).toBe(false);
  });

  it('自答场景（提问后自行否定）不视为等待', () => {
    expect(isAwaitingUserAnswer('Do you need me to continue?\n\nNo, 不用了。')).toBe(false);
  });

  it('选项 + 推荐视为交回选择权（等待用户）', () => {
    expect(isAwaitingUserAnswer('Do you want A or B?\n- A\n- B\n\nI recommend A.')).toBe(true);
  });

  it('上一段的确认指令不被末段陈述撤回', () => {
    expect(isAwaitingUserAnswer('请确认是否按此方案继续。\n\n已完成第一步。')).toBe(true);
  });

  it('确认类 cue（交回控制权）视为等待', () => {
    expect(isAwaitingUserAnswer('请确认下一步。')).toBe(true);
    expect(isAwaitingUserAnswer('Please confirm the plan.')).toBe(true);
  });

  it('无问号的英文请求句不视为等待（仅疑问形状才计数）', () => {
    expect(isAwaitingUserAnswer('Do you want me to apply the same change here')).toBe(false);
  });

  it('无问号的中文请求句不视为等待', () => {
    expect(isAwaitingUserAnswer('需要我把剩余两个模块一起改掉吗')).toBe(false);
  });

  it('多段落文本以问号结尾视为等待', () => {
    expect(isAwaitingUserAnswer('第一步完成。\n第二步完成。\n是否继续第三步？')).toBe(true);
  });

  it('反问句式（确认已完成）不视为等待', () => {
    expect(isAwaitingUserAnswer('我已完成全部改动并提交，可以开始下一阶段。')).toBe(false);
  });
});
