/**
 * 决策记忆巩固纯核单测（提示词、解析、行预算、单一归属）
 */

import {
  DEFAULT_DECISION_FILE_MAX_LINES,
  applyDecisionLineBudget,
  buildDecisionConsolidateInputPrompt,
  buildDecisionConsolidateSystemPrompt,
  buildDecisionFileMergeInputs,
  detectDecisionSingleHomeConflicts,
  parseDecisionConsolidateOutput,
  type DecisionConsolidateFiles,
} from '../memoryDecisionConsolidateCore';

/** 构造三份决策文件 */
function makeFiles(overrides: Partial<DecisionConsolidateFiles> = {}): DecisionConsolidateFiles {
  return { architecture: '- 使用 pnpm 构建', product: '- 支持中文回复', style: '- 深色主题', ...overrides };
}

describe('buildDecisionConsolidateSystemPrompt', () => {
  it('包含摩擦准入、单一归属、具体化测试与行预算（中文）', () => {
    const prompt = buildDecisionConsolidateSystemPrompt({ maxFileLines: 120 });
    expect(prompt).toContain('准入法则');
    expect(prompt).toContain('回归');
    expect(prompt).toContain('微妙');
    expect(prompt).toContain('重复');
    expect(prompt).toContain('单一归属');
    expect(prompt).toContain('具体化测试');
    expect(prompt).toContain('architecture.md');
    expect(prompt).toContain('最多 120 行');
    expect(prompt).toContain('JSON');
  });

  it('未指定行预算时使用默认值', () => {
    const prompt = buildDecisionConsolidateSystemPrompt();
    expect(prompt).toContain(`最多 ${DEFAULT_DECISION_FILE_MAX_LINES} 行`);
  });
});

describe('buildDecisionConsolidateInputPrompt', () => {
  it('拼接当前文件、文档摘要与队列 delta', () => {
    const prompt = buildDecisionConsolidateInputPrompt({
      currentFiles: makeFiles(),
      projectDocs: '项目文档摘要内容',
      sessions: '会话一：新增决策',
    });
    expect(prompt).toContain('<architecture.md>');
    expect(prompt).toContain('- 使用 pnpm 构建');
    expect(prompt).toContain('<product.md>');
    expect(prompt).toContain('项目文档摘要内容');
    expect(prompt).toContain('会话一：新增决策');
  });
});

describe('applyDecisionLineBudget', () => {
  it('超出行预算时保留前若干行并标记裁剪', () => {
    const result = applyDecisionLineBudget('第一行\n第二行\n第三行', 2);
    expect(result.text).toBe('第一行\n第二行');
    expect(result.lineCount).toBe(2);
    expect(result.trimmed).toBe(true);
  });

  it('未超预算时原样保留并去掉首尾空行', () => {
    const result = applyDecisionLineBudget('\n第一行\n第二行\n\n', 10);
    expect(result.text).toBe('第一行\n第二行');
    expect(result.lineCount).toBe(2);
    expect(result.trimmed).toBe(false);
  });

  it('空正文返回 0 行', () => {
    const result = applyDecisionLineBudget('   \n\n', 10);
    expect(result.text).toBe('');
    expect(result.lineCount).toBe(0);
    expect(result.trimmed).toBe(false);
  });
});

describe('parseDecisionConsolidateOutput', () => {
  it('解析合法 JSON 并统计各文件行数', () => {
    const result = parseDecisionConsolidateOutput(
      JSON.stringify({
        architecture: '# 架构\n- 分层清晰',
        product: '- 支持中文',
        style: '',
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.plan.files.architecture).toBe('# 架构\n- 分层清晰');
    expect(result.plan.lineCounts).toEqual({ architecture: 2, product: 1, style: 0 });
    expect(result.plan.trimmedFiles).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('剥离代码块包裹后仍可解析', () => {
    const result = parseDecisionConsolidateOutput('```json\n{"architecture":"- a"}\n```');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.plan.files.architecture).toBe('- a');
    }
  });

  it('非法 JSON 返回 invalid-json', () => {
    const result = parseDecisionConsolidateOutput('这不是 JSON');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('invalid-json');
    }
  });

  it('非对象（数组）返回 invalid-shape', () => {
    const result = parseDecisionConsolidateOutput('[1,2,3]');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('invalid-shape');
    }
  });

  it('缺少全部决策字段返回 invalid-shape', () => {
    const result = parseDecisionConsolidateOutput('{"other":"x"}');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('invalid-shape');
    }
  });

  it('缺失字段按空文件处理，非字符串字段给出告警', () => {
    const result = parseDecisionConsolidateOutput('{"architecture": 42}');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.plan.files.architecture).toBe('');
    expect(result.plan.lineCounts.product).toBe(0);
    expect(result.warnings.length).toBe(1);
  });

  it('按行预算裁剪并记录触发的文件', () => {
    const result = parseDecisionConsolidateOutput(
      JSON.stringify({ architecture: '一\n二\n三', product: 'p', style: 's' }),
      { maxFileLines: 2 },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.plan.files.architecture).toBe('一\n二');
    expect(result.plan.trimmedFiles).toEqual(['architecture']);
  });
});

describe('detectDecisionSingleHomeConflicts', () => {
  it('同一要点出现在多个文件时报告冲突', () => {
    const conflicts = detectDecisionSingleHomeConflicts(
      makeFiles({ architecture: '- 统一使用 pnpm', product: '- 统一使用 pnpm' }),
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].files).toEqual(['architecture', 'product']);
  });

  it('不同要点不产生冲突', () => {
    const conflicts = detectDecisionSingleHomeConflicts(makeFiles());
    expect(conflicts).toEqual([]);
  });
});

describe('buildDecisionFileMergeInputs', () => {
  it('生成 `<key>.md` 文件名与对应内容', () => {
    const result = parseDecisionConsolidateOutput(JSON.stringify(makeFiles()));
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const inputs = buildDecisionFileMergeInputs(result.plan);
    expect(inputs.map((input) => input.filename)).toEqual([
      'architecture.md',
      'product.md',
      'style.md',
    ]);
    expect(inputs[0].content).toBe('- 使用 pnpm 构建');
  });
});
