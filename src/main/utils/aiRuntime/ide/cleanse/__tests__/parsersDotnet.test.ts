/**
 * .NET / clang-tidy 解析器单测（CL3）
 * 覆盖：MSBuild 诊断（含工程后缀）、clang-tidy 检查项名提取、备注级别降级
 */
import { parseCleanseDiagnostics } from '../parsersCore';
import type { CleanseParserInput, CleanseParserKind } from '../cleanseTypes';

/** 构造解析输入（项目根与检查器目录同置） */
function makeInput(stdout: string, stderr = ''): CleanseParserInput {
  return { checker: 'fake', projectCwd: 'D:/work/demo', checkerCwd: 'D:/work/demo', stdout, stderr };
}

/** 单格式解析快捷入口 */
function parse(kind: CleanseParserKind, stdout: string, stderr = '') {
  return parseCleanseDiagnostics(kind, makeInput(stdout, stderr));
}

describe('dotnet build 诊断解析', () => {
  it('file(line,col): error CSxxxx 解析并剥离工程后缀', () => {
    const output =
      'D:/work/demo/src/Program.cs(12,9): error CS1002: ; expected [D:/work/demo/App.csproj]\n';
    const result = parse('dotnet', output);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      file: 'src/Program.cs',
      line: 12,
      column: 9,
      rule: 'CS1002',
      severity: 'error',
    });
    expect(result[0].message).toBe('; expected');
  });

  it('warning 级别与多工程输出解析', () => {
    const output = [
      'D:/work/demo/src/A.cs(3,1): warning CS0168: unused variable [D:/work/demo/A/A.csproj]',
      'D:/work/demo/src/B.cs(4,2): error CS0103: name missing [D:/work/demo/B/B.csproj]',
    ].join('\n');
    const result = parse('dotnet', output);
    expect(result).toHaveLength(2);
    expect(result[0].severity).toBe('warning');
    expect(result[1].rule).toBe('CS0103');
  });
});

describe('clang-tidy 诊断解析', () => {
  it('诊断带 [check-name] 时提取为规则名', () => {
    const output =
      'D:/work/demo/src/main.cpp:14:7: warning: variable \'x\' is not initialized [cppcoreguidelines-init-variables]\n';
    const result = parse('clang-tidy', output);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      file: 'src/main.cpp',
      line: 14,
      column: 7,
      rule: 'cppcoreguidelines-init-variables',
      severity: 'warning',
    });
  });

  it('note 级别归一为 info', () => {
    const output = 'D:/work/demo/src/main.cpp:20:3: note: expanded from macro [bugprone-macro-parentheses]\n';
    const result = parse('clang-tidy', output);
    expect(result).toHaveLength(1);
    expect(result[0].severity).toBe('info');
    expect(result[0].rule).toBe('bugprone-macro-parentheses');
  });
});
