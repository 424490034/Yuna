// info dotenv 完整解析/渲染测试

import { parseDotenv, renderDotenvFile } from '../dotenv';

describe('parseDotenv', () => {
  it('解析基础键值对并保持顺序', () => {
    const map = parseDotenv('A=1\nB=2\n');
    expect([...map.keys()]).toEqual(['A', 'B']);
    expect(map.get('B')).toBe('2');
  });

  it('支持 export 前缀与行内注释（与 CLI 读回语义一致）', () => {
    const map = parseDotenv('export GEMINI_API_KEY=sk-123 # 注释\n');
    expect(map.has('GEMINI_API_KEY')).toBe(true);
    expect(map.get('GEMINI_API_KEY')).toBe('sk-123');
    expect(map.has('export')).toBe(false);
  });

  it('支持引号包裹值（含双引号值内转义换行）', () => {
    const map = parseDotenv("A='quoted'\nB=\"line\\nbreak\"\n");
    expect(map.get('A')).toBe('quoted');
    expect(map.get('B')).toBe('line\nbreak');
  });
});

describe('renderDotenvFile', () => {
  it('未提供原文时按 Map 顺序渲染', () => {
    const map = new Map([['A', '1'], ['B', '2']]);
    expect(renderDotenvFile(map)).toBe('A=1\nB=2\n');
  });

  it('保留注释/空行与未改动条目字节级原样', () => {
    const original = '# 顶部注释\n\nA=1\nB=2\n';
    const map = parseDotenv(original);
    map.set('B', '3');
    expect(renderDotenvFile(map, original)).toBe('# 顶部注释\n\nA=1\nB=3\n');
  });

  it('删除的键丢弃所有出现（含被遮蔽的重复项）', () => {
    const original = 'A=1\nA=2\nB=3\n';
    const map = new Map([['B', '3']]);
    expect(renderDotenvFile(map, original)).toBe('B=3\n');
  });

  it('新增键追加到末尾', () => {
    const original = 'A=1\n';
    const map = parseDotenv(original);
    map.set('C', '3');
    expect(renderDotenvFile(map, original)).toBe('A=1\nC=3\n');
  });

  it('多行引号值条目整体保留', () => {
    const original = "A=1\nMULTI=\"line1\nline2\"\nB=2\n";
    const map = parseDotenv(original);
    map.set('MULTI', 'changed');
    expect(renderDotenvFile(map, original)).toBe('A=1\nMULTI=changed\nB=2\n');
  });

  it('需要引号的值渲染时自动加引号，避免 CLI 读回损坏', () => {
    const map = new Map([['K', 'a b#c']]);
    expect(renderDotenvFile(map)).toBe("K='a b#c'\n");
  });
});
