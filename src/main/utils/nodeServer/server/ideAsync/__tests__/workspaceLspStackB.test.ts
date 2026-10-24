// info workspaceRpc LSP 遗留路由（栈 B 接管）契约换算测试：诊断/定义/悬停响应形状与 1 起始口径保持

import {
  toLegacyDiagnostics,
  toLegacyHover,
  toLegacyLocations,
} from '../workspaceLspStackB';
import type { Diagnostic, Hover, Location } from 'vscode-languageserver-protocol';

describe('toLegacyDiagnostics', () => {
  it('0 起始 vscode 诊断转 1 起始遗留形状', () => {
    const input = [
      {
        range: { start: { line: 0, character: 4 }, end: { line: 0, character: 9 } },
        message: '找不到模块',
        severity: 1,
        code: 2307,
      } as unknown as Diagnostic,
    ];
    const out = toLegacyDiagnostics(input);
    expect(out).toEqual([
      { line: 1, character: 5, message: '找不到模块', severity: 'error', code: 2307 },
    ]);
  });

  it('severity 2/3/4 映射 warning/information/information', () => {
    const input = [
      { range: { start: { line: 1, character: 0 }, end: { line: 1, character: 1 } }, message: 'a', severity: 2 },
      { range: { start: { line: 2, character: 0 }, end: { line: 2, character: 1 } }, message: 'b', severity: 3 },
      { range: { start: { line: 3, character: 0 }, end: { line: 3, character: 1 } }, message: 'c', severity: 4 },
    ] as unknown as Diagnostic[];
    const out = toLegacyDiagnostics(input);
    expect(out.map((d) => d.severity)).toEqual(['warning', 'information', 'information']);
    expect(out[0].line).toBe(2);
  });

  it('无 severity 缺省 information', () => {
    const input = [
      { range: { start: { line: 5, character: 2 }, end: { line: 5, character: 3 } }, message: 'x' },
    ] as unknown as Diagnostic[];
    expect(toLegacyDiagnostics(input)[0].severity).toBe('information');
  });
});

describe('toLegacyLocations', () => {
  it('Monaco 位置（1 起始）转遗留位置（相对路径 + 1 起始行列）', () => {
    const locations: Location[] = [
      {
        uri: 'file:///D:/work/src/a.ts',
        range: { start: { line: 9, character: 6 }, end: { line: 9, character: 12 } },
      },
    ];
    const out = toLegacyLocations(locations, 'D:/work', 'D:/work/src/a.ts');
    expect(out).toEqual([{ path: 'src/a.ts', line: 10, character: 7 }]);
  });

  it('根外路径保留绝对路径（跨根跳转不强行相对化）', () => {
    const locations: Location[] = [
      { uri: 'file:///D:/other/b.ts', range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } },
    ];
    const out = toLegacyLocations(locations, 'D:/work', 'D:/work/src/a.ts');
    expect(out[0].path).toBe('D:/other/b.ts');
  });

  it('空结果返回空数组', () => {
    expect(toLegacyLocations(null, 'D:/work', 'D:/work/a.ts')).toEqual([]);
  });
});

describe('toLegacyHover', () => {
  it('markdown contents 转 display（documentation 置空）', () => {
    const hover = {
      contents: { kind: 'markdown', value: '```ts\nconst x: number\n```' },
    } as unknown as Hover;
    expect(toLegacyHover(hover)).toEqual({
      display: '```ts\nconst x: number\n```',
      documentation: '',
    });
  });

  it('空 hover 返回 null', () => {
    expect(toLegacyHover(null)).toBeNull();
  });
});
