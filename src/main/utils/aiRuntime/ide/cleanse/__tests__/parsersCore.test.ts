/**
 * 诊断解析单测（AG2）
 * 每格式族至少一条真实样例断言 file/line/rule/severity；损坏输出降级不炸
 */
import { parseCleanseDiagnostics } from '../parsersCore';
import type { CleanseParserInput, CleanseParserKind } from '../cleanseTypes';

/** 构造解析输入（工作目录与项目根同置，便于路径断言） */
function makeInput(stdout: string, stderr = ''): CleanseParserInput {
  return {
    checker: 'fake-checker',
    projectCwd: 'D:/work/demo',
    checkerCwd: 'D:/work/demo',
    stdout,
    stderr,
  };
}

/** 单格式解析快捷入口 */
function parse(kind: CleanseParserKind, stdout: string, stderr = '') {
  return parseCleanseDiagnostics(kind, makeInput(stdout, stderr));
}

describe('parseCleanseDiagnostics — JSON 结构族', () => {
  it('rust：clippy JSON 消息体解析出 file/line/rule/severity', () => {
    const payload = {
      reason: 'compiler-message',
      message: {
        level: 'warning',
        message: 'unused variable: `x`',
        code: { code: 'unused_variables' },
        spans: [
          {
            is_primary: true,
            file_name: 'src/main.rs',
            line_start: 12,
            column_start: 9,
            line_end: 12,
            column_end: 10,
          },
        ],
      },
    };
    const result = parse('rust', `${JSON.stringify(payload)}\n`);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('src/main.rs');
    expect(result[0].line).toBe(12);
    expect(result[0].rule).toBe('unused_variables');
    expect(result[0].severity).toBe('warning');
    expect(result[0].message).toBe('unused variable: `x`');
  });

  it('rust-test：panic 行解析为 error 诊断', () => {
    const output = "thread 'tests::it_works' panicked at src/lib.rs:88:5:\nassertion failed";
    const result = parse('rust-test', output);
    const panic = result.find(item => item.rule === 'test-failure');
    expect(panic).toBeDefined();
    expect(panic?.file).toBe('src/lib.rs');
    expect(panic?.line).toBe(88);
    expect(panic?.severity).toBe('error');
  });

  it('go：go vet JSON 嵌套 posn/message 解析', () => {
    const body = JSON.stringify({
      helpers: {
        'pkg/helper.go': {
          unreachable: {
            position: 'pkg/helper.go:42:3',
            message: 'unreachable code',
          },
        },
      },
    });
    const result = parse('go', body);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('pkg/helper.go');
    expect(result[0].line).toBe(42);
    expect(result[0].column).toBe(3);
    expect(result[0].rule).toBe('unreachable');
    expect(result[0].severity).toBe('warning');
  });

  it('golangci：行格式 file:line:col: message (rule) 解析', () => {
    const output = 'main.go:10:2: fmt.Sprintf can be replaced with string concatenation (perfsprint)\n';
    const result = parse('golangci', output);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('main.go');
    expect(result[0].line).toBe(10);
    expect(result[0].column).toBe(2);
    expect(result[0].rule).toBe('perfsprint');
    expect(result[0].severity).toBe('warning');
  });

  it('ruff：JSON 数组 location.row 解析', () => {
    const payload = [
      {
        code: 'F401',
        message: '`os` imported but unused',
        filename: 'app.py',
        location: { row: 3, column: 8 },
        end_location: { row: 3, column: 10 },
      },
    ];
    const result = parse('ruff', JSON.stringify(payload));
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('app.py');
    expect(result[0].line).toBe(3);
    expect(result[0].column).toBe(8);
    expect(result[0].rule).toBe('F401');
    expect(result[0].severity).toBe('warning');
  });

  it('eslint：JSON 数组 messages.ruleId 与数字 severity 档位', () => {
    const payload = [
      {
        filePath: 'D:/work/demo/src/a.ts',
        messages: [
          {
            ruleId: 'no-unused-vars',
            severity: 2,
            message: "'x' is defined but never used.",
            line: 4,
            column: 7,
          },
        ],
      },
    ];
    const result = parse('eslint', JSON.stringify(payload));
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('src/a.ts');
    expect(result[0].line).toBe(4);
    expect(result[0].rule).toBe('no-unused-vars');
    expect(result[0].severity).toBe('error');
  });

  it('stylelint：warnings 三元组解析', () => {
    const payload = [
      {
        source: 'D:/work/demo/src/app.css',
        warnings: [
          {
            rule: 'color-no-hex',
            severity: 'error',
            text: 'Unexpected hex color',
            line: 5,
            column: 3,
          },
        ],
      },
    ];
    const result = parse('stylelint', JSON.stringify(payload));
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('src/app.css');
    expect(result[0].line).toBe(5);
    expect(result[0].rule).toBe('color-no-hex');
    expect(result[0].severity).toBe('error');
    expect(result[0].message).toBe('Unexpected hex color');
  });
});

describe('parseCleanseDiagnostics — 行正则族', () => {
  it('pytest：FAIL 行与断言定位行解析', () => {
    const output = [
      'FAILED tests/test_a.py::test_case_one - assert 1 == 2',
      'tests/test_a.py:17: AssertionError',
    ].join('\n');
    const result = parse('pytest', output);
    expect(result.length).toBeGreaterThanOrEqual(2);
    const failed = result[0];
    expect(failed.file).toBe('tests/test_a.py');
    expect(failed.severity).toBe('error');
    expect(failed.rule).toBe('test-failure');
    const assertion = result[1];
    expect(assertion.file).toBe('tests/test_a.py');
    expect(assertion.line).toBe(17);
  });

  it('mypy：file:line: severity[code]: message 解析', () => {
    const output = 'src/util.py:23: error[no-untyped-def]: Function is missing a type annotation\n';
    const result = parse('mypy', output);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('src/util.py');
    expect(result[0].line).toBe(23);
    expect(result[0].rule).toBe('no-untyped-def');
    expect(result[0].severity).toBe('error');
  });

  it('tsc：file(line,col): error TSxxxx: message 解析', () => {
    const output = "src/index.ts(5,10): error TS2304: Cannot find name 'foo'.\n";
    const result = parse('tsc', output);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('src/index.ts');
    expect(result[0].line).toBe(5);
    expect(result[0].column).toBe(10);
    expect(result[0].rule).toBe('TS2304');
    expect(result[0].severity).toBe('error');
  });

  it('go 零命中时回退通用行解析（gcc 形态带 severity 词）', () => {
    const gccForm = 'main.go:7:2: warning: some diagnostic\n';
    const result = parse('go', gccForm);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('main.go');
    expect(result[0].line).toBe(7);
    expect(result[0].severity).toBe('warning');
  });
});

describe('parseCleanseDiagnostics — 损坏输出降级', () => {
  it('空串输出→空数组不炸', () => {
    expect(parse('eslint', '')).toEqual([]);
    expect(parse('rust', '')).toEqual([]);
  });
  it('二进制乱码→无定位信息降级为单条 info 兜底诊断', () => {
    const garbage = 'binary garbage without structure';
    for (const kind of ['eslint', 'generic', 'rust', 'tsc'] as const) {
      const result = parse(kind, garbage);
      expect(result).toHaveLength(1);
      expect(result[0].severity).toBe('info');
      expect(result[0].file).toBeUndefined();
    }
  });

  it('半截 JSON→不抛错且降级为兜底诊断', () => {
    const truncated = 
      '[{"filePath": "src/a.ts", "messages": [{"ruleId": "no-un';
    expect(() => parse('eslint', truncated)).not.toThrow();
    const result = parse('eslint', truncated);
    expect(result).toHaveLength(1);
    expect(result[0].severity).toBe('info');
  });

  it('pytest 损坏输出→回退通用行解析产出诊断', () => {
    const output = 'internal error: unexpected failure\n';
    const result = parse('pytest', output);
    expect(result).toHaveLength(1);
    expect(result[0].severity).toBe('info');
    expect(result[0].message).toContain('internal error');
  });

  it('异常注入（stderr 乱码+stdout 非法 UTF 序列）解析不抛错', () => {
    const result = parse('tsc', '\ufffe\uffff invalid', '\u0007\u0008 noise');
    expect(Array.isArray(result)).toBe(true);
  });
});
