/**
 * 主持人角色名录单测：逐角色格式化 / 超长按 roleType 聚合截断
 *
 * @jest-environment node
 */
import { buildModeratorRosterText } from '../moderatorRoster';
import type { BuiltinTeamExpertSummary } from '../../../../../aiRuntime/ide/team/builtinTeamCatalog';

/** 构造专家条目（测试工具） */
function makeExpert(i: number, roleType: BuiltinTeamExpertSummary['roleType'], summaryLen = 20): BuiltinTeamExpertSummary {
  return {
    id: `e${i}`,
    name: `专家${i}`,
    roleType,
    assignmentKey: `key-${i}`,
    summary: '摘'.repeat(summaryLen),
    category: 'cat',
    sourceRelPath: `cat/e${i}.md`,
  };
}

/** 正常名录逐角色输出 name/assignmentKey/summary */
test('正常名录逐角色输出', () => {
  const text = buildModeratorRosterText({
    experts: [makeExpert(1, 'frontend'), makeExpert(2, 'qa')],
  });
  expect(text).toContain('专家1');
  expect(text).toContain('key-1');
  expect(text).toContain('摘'.repeat(20));
  expect(text).toContain('frontend');
  expect(text).toContain('专家2');
});

/** 超长名录按 roleType 聚合：不再罗列每个 summary，总长受控 */
test('超长名录按 roleType 聚合截断', () => {
  const many = Array.from({ length: 40 }, (_, i) => makeExpert(i, 'custom', 80));
  const text = buildModeratorRosterText({ experts: many, maxChars: 1200 });
  expect(text.length).toBeLessThanOrEqual(1400);
  expect(text).toContain('custom');
  // 聚合模式不再出现单条完整摘要
  expect(text).not.toContain('摘'.repeat(80));
});

/** 聚合后仍超预算时硬截断保底 */
test('聚合后仍超预算硬截断', () => {
  const many = Array.from({ length: 120 }, (_, i) => makeExpert(i, 'custom', 120));
  const text = buildModeratorRosterText({ experts: many, maxChars: 600 });
  expect(text.length).toBeLessThanOrEqual(700);
});

/** 空名录返回占位说明 */
test('空名录返回占位', () => {
  expect(buildModeratorRosterText({ experts: [] })).toContain('无可用角色');
});
