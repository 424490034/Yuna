// info editSyntaxGuardCore 单测：扩展名过滤 / JSON 精确 / 编译器诊断 / 括号启发式 / 警告文案
import {
  buildSyntaxGuardNotice,
  guardBracketBalance,
  guardFileSyntax,
  guardJsonSyntax,
  guardScriptSyntax,
  isSyntaxGuardedPath,
  MAX_SYNTAX_ISSUES,
} from '../editSyntaxGuardCore';

describe('isSyntaxGuardedPath', () => {
  it('脚本与 JSON 扩展名受支持（大小写不敏感），其余不支持', () => {
    expect(isSyntaxGuardedPath('src/a.ts')).toBe(true);
    expect(isSyntaxGuardedPath('src/a.tsx')).toBe(true);
    expect(isSyntaxGuardedPath('src/a.js')).toBe(true);
    expect(isSyntaxGuardedPath('src/a.jsx')).toBe(true);
    expect(isSyntaxGuardedPath('src/a.mjs')).toBe(true);
    expect(isSyntaxGuardedPath('src/a.cjs')).toBe(true);
    expect(isSyntaxGuardedPath('src/a.json')).toBe(true);
    expect(isSyntaxGuardedPath('SRC/A.TS')).toBe(true);
    expect(isSyntaxGuardedPath('src/a.py')).toBe(false);
    expect(isSyntaxGuardedPath('src/a.md')).toBe(false);
    expect(isSyntaxGuardedPath('src/a.css')).toBe(false);
    expect(isSyntaxGuardedPath('src/noext')).toBe(false);
  });
});

describe('guardJsonSyntax', () => {
  it('合法 JSON 通过且 source 为 exact', () => {
    const result = guardJsonSyntax('{"a": 1}');
    expect(result.checked).toBe(true);
    expect(result.ok).toBe(true);
    expect(result.source).toBe('exact');
    expect(result.issues).toEqual([]);
  });

  it('非法 JSON 报错且行号来自 position 换算', () => {
    const bad = '{\n  "a": 1,\n  "b": ,\n}';
    const result = guardJsonSyntax(bad);
    expect(result.ok).toBe(false);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].line).toBeGreaterThanOrEqual(1);
    expect(result.issues[0].line).toBeLessThanOrEqual(4);
    expect(result.issues[0].message).toContain('JSON');
  });

  it('position 信息缺失时回退第 1 行（不抛异常）', () => {
    const result = guardJsonSyntax('not json');
    expect(result.ok).toBe(false);
    expect(result.issues[0].line).toBe(1);
  });
});

describe('guardBracketBalance', () => {
  it('平衡代码通过', () => {
    const result = guardBracketBalance('const a = f(x[0], { y: 1 });');
    expect(result.ok).toBe(true);
    expect(result.source).toBe('heuristic');
  });

  it('字符串与注释内的括号不参与统计', () => {
    const code = [
      "const s = '){(';",
      'const d = "[]}{";',
      'const t = `)}]({[`;',
      '// 注释 )](',
      '/* 块注释 }{ */',
      'export {};',
    ].join('\n');
    expect(guardBracketBalance(code).ok).toBe(true);
  });

  it('缺少闭合括号时报差值非零（未闭合开括号行号回退末行）', () => {
    const result = guardBracketBalance('if (a > 0 {\n  run();\n}');
    expect(result.ok).toBe(false);
    expect(result.issues).toHaveLength(1);
    // info 首处异常行仅记录「多余闭合」；未闭合开括号回退扫描末行
    expect(result.issues[0].line).toBe(3);
    expect(result.issues[0].message).toContain('括号');
  });

  it('多余闭合括号同样报差值非零', () => {
    const result = guardBracketBalance('const a = 1; })');
    expect(result.ok).toBe(false);
  });
});

describe('guardScriptSyntax', () => {
  it('合法 TS/JSX 通过且 source 为 compiler', async () => {
    const result = await guardScriptSyntax(
      'const x: number = 1;\nexport const el = <div className="a">{x}</div>;',
      'guard.tsx',
    );
    expect(result.checked).toBe(true);
    expect(result.ok).toBe(true);
    expect(result.source).toBe('compiler');
  });

  it('语法错误经编译器诊断报出（限量前 N 条）', async () => {
    const bad = 'if (true {\n  const a = 1;\n}\nconst b = ;';
    const result = await guardScriptSyntax(bad, 'guard.ts');
    expect(result.ok).toBe(false);
    expect(result.source).toBe('compiler');
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.issues.length).toBeLessThanOrEqual(MAX_SYNTAX_ISSUES);
    expect(result.issues[0].line).toBeGreaterThanOrEqual(1);
  });
});

describe('guardFileSyntax 分派', () => {
  it('.json 走精确解析，脚本扩展走编译器，其余标记未检查', async () => {
    const json = await guardFileSyntax('pkg.json', '{"broken": ,}');
    expect(json.source).toBe('exact');
    expect(json.ok).toBe(false);

    const script = await guardFileSyntax('src/a.ts', 'const x: = 1;');
    expect(script.source).toBe('compiler');
    expect(script.ok).toBe(false);

    const other = await guardFileSyntax('README.md', '((( ');
    expect(other.checked).toBe(false);
    expect(other.ok).toBe(true);
  });
});

describe('buildSyntaxGuardNotice', () => {
  it('未检查或无问题时返回 null', () => {
    expect(
      buildSyntaxGuardNotice('a.ts', {
        checked: false,
        ok: true,
        source: 'heuristic',
        issues: [],
      }),
    ).toBeNull();
    expect(
      buildSyntaxGuardNotice('a.ts', {
        checked: true,
        ok: true,
        source: 'compiler',
        issues: [],
      }),
    ).toBeNull();
  });

  it('有问题时输出警告段（含文件路径/行号/自修复指引）', () => {
    const notice = buildSyntaxGuardNotice('src/a.ts', {
      checked: true,
      ok: false,
      source: 'compiler',
      issues: [{ line: 3, message: "TS1005: ')' expected" }],
    });
    expect(notice).toContain('src/a.ts');
    expect(notice).toContain('[syntax errors detected after edit');
    expect(notice).toContain('line 3');
    expect(notice).toContain('TS1005');
  });

  it('启发式来源标注提示性前缀', () => {
    const notice = buildSyntaxGuardNotice('a.ts', {
      checked: true,
      ok: false,
      source: 'heuristic',
      issues: [{ line: 1, message: '括号平衡异常' }],
    });
    expect(notice).toContain('启发式');
  });
});
