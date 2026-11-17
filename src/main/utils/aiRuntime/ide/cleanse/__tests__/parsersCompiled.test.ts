/**
 * 编译型语言解析器单测（CL3）
 * 覆盖：Kotlin 编译诊断、Gradle 混合输出、javac 原生与 Maven 前缀形态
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

describe('Kotlin 编译诊断解析', () => {
  it('e/w 前缀 + file:// 路径 + 行:列 解析', () => {
    const output = [
      'e: file:///D:/work/demo/src/Main.kt:12:5 Unresolved reference: foo',
      'w: file:///D:/work/demo/src/Main.kt:3:1 Variable \'x\' is never used',
    ].join('\n');
    const result = parse('kotlin', output);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ file: 'src/Main.kt', line: 12, column: 5, severity: 'error' });
    expect(result[0].message).toContain('Unresolved reference');
    expect(result[1]).toMatchObject({ file: 'src/Main.kt', line: 3, severity: 'warning' });
  });

  it('括号列号形态解析', () => {
    const output = 'e: file:///D:/work/demo/src/Util.kt: (8, 9): Type mismatch\n';
    const result = parse('kotlin', output);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ file: 'src/Util.kt', line: 8, column: 9, severity: 'error' });
  });
});

describe('Gradle 混合输出解析', () => {
  it('同时解析 Kotlin 与 javac 诊断行', () => {
    const output = [
      '> Task :compileKotlin',
      'e: file:///D:/work/demo/src/Main.kt:4:2 Type mismatch',
      '> Task :compileJava',
      'D:/work/demo/src/App.java:9: error: cannot find symbol',
      '> Task :check FAILED',
    ].join('\n');
    const result = parse('gradle', output);
    expect(result.map((item) => item.file)).toEqual(['src/Main.kt', 'src/App.java']);
    expect(result[1]).toMatchObject({ line: 9, severity: 'error' });
  });
});

describe('javac 诊断解析', () => {
  it('原生 file:line: error 形态', () => {
    const output = 'src/main/java/App.java:17: warning: [unchecked] unchecked call\n';
    const result = parse('javac', output);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ file: 'src/main/java/App.java', line: 17, severity: 'warning' });
  });

  it('Maven [ERROR] file:[line,col] 形态', () => {
    const output = '[ERROR] /D:/work/demo/src/main/java/App.java:[21,13] cannot find symbol\n';
    const result = parse('javac', output);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ file: 'src/main/java/App.java', line: 21, column: 13, severity: 'error' });
  });
});
