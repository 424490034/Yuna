/**
 * 流式诊断解析单测（CL2）
 * 覆盖：行式输出跨块边界、JSON 文档跨块边界、重复诊断只出一次、双流合并
 */
import { createCleanseStreamParser } from '../streamParserCore';

/** 构造流式解析上下文（项目根与检查器目录同置） */
function makeContext(): { checker: string; projectCwd: string; checkerCwd: string } {
  return { checker: 'fake', projectCwd: 'D:/work/demo', checkerCwd: 'D:/work/demo' };
}

describe('createCleanseStreamParser', () => {
  it('行式输出跨块：半截行不产出，行闭合后产出一次', () => {
    const parser = createCleanseStreamParser('tsc', makeContext());
    expect(parser.push('src/a.ts(1,5): error TS23', '')).toEqual([]);
    const diagnostics = parser.push('22: Type mismatch\n', '');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ file: 'src/a.ts', line: 1, rule: 'TS2322', severity: 'error' });
    // info 同一行重复推送不重复产出
    expect(parser.push('src/a.ts(1,5): error TS2322: Type mismatch\n', '')).toEqual([]);
  });

  it('JSON 文档跨块：文档未闭合不产出，闭合后一次产出', () => {
    const parser = createCleanseStreamParser('eslint', makeContext());
    expect(parser.push('[{"filePath":"D:/work/demo/src/a.ts","messages":[', '')).toEqual([]);
    expect(
      parser.push('{"ruleId":"no-unused-vars","severity":2,"message":"unused","line":2,"column":1}]}]', ''),
    ).toEqual([]);
    const diagnostics = parser.push('\n', '');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({ file: 'src/a.ts', line: 2, rule: 'no-unused-vars', severity: 'error' });
  });

  it('JSON 文档之间可分段产出（多文档流）', () => {
    const parser = createCleanseStreamParser('ruff', makeContext());
    const first = parser.push(
      '[{"code":"F401","message":"unused","filename":"app.py","location":{"row":3,"column":1}}]\n',
      '',
    );
    expect(first).toHaveLength(1);
    const second = parser.push(
      '[{"code":"E501","message":"too long","filename":"app.py","location":{"row":9,"column":30}}]\n',
      '',
    );
    expect(second).toHaveLength(1);
    expect(second[0].rule).toBe('E501');
  });

  it('stdout 与 stderr 双流合并解析', () => {
    const parser = createCleanseStreamParser('tsc', makeContext());
    const diagnostics = parser.push('', 'src/b.ts(4,2): error TS1005: expected token\n');
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0].file).toBe('src/b.ts');
  });

  it('空增量不产出（避免空转）', () => {
    const parser = createCleanseStreamParser('generic', makeContext());
    expect(parser.push('', '')).toEqual([]);
  });
});
