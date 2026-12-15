/** edit input 路径提取与重写纯核心测试（覆盖各 edit 正文方言）。 */

import {
  extractEditInputPath,
  extractEditInputPaths,
  rewriteEditInputPath,
} from '../editInputPathCore';

describe('extractEditInputPath', () => {
  it('sloppy 默认方言：从 @@:open 列零行头提取路径', () => {
    const input = '@@:open src/a.ts\n@@:find\nold\n@@:rep\nnew';
    expect(extractEditInputPath(input)).toBe('src/a.ts');
  });

  it('sloppy 引号路径：解析 JSON 字符串路径（含空格）', () => {
    const input = '@@:open "src/my file.ts"\n@@:find\nold\n@@:rep\nnew';
    expect(extractEditInputPath(input)).toBe('src/my file.ts');
  });

  it('sloppy 多文件：取首个文件头', () => {
    const input = '@@:open first.ts\n@@:find\na\n@@:rep\nb\n@@:open second.ts\n@@:find\nc\n@@:rep\nd';
    expect(extractEditInputPath(input)).toBe('first.ts');
  });

  it('apply_patch：Begin Patch 后提取首个 Update/Add/Delete File 路径', () => {
    const update = '*** Begin Patch\n*** Update File: src/x.ts\n@@\n-old\n+new\n*** End Patch';
    expect(extractEditInputPath(update)).toBe('src/x.ts');
    const add = '*** Begin Patch\n*** Add File: notes/new.md\n+hi\n*** End Patch';
    expect(extractEditInputPath(add)).toBe('notes/new.md');
    const del = '*** Begin Patch\n*** Delete File: old.txt\n*** End Patch';
    expect(extractEditInputPath(del)).toBe('old.txt');
  });

  it('旧内联 sloppy：*** Edit File 行头去 all 后缀并支持引号路径', () => {
    expect(extractEditInputPath('*** Edit File: src/legacy.ts all\n*** Find\nx')).toBe('src/legacy.ts');
    expect(extractEditInputPath('*** Edit File: "src/a b.ts"\n*** Find\nx')).toBe('src/a b.ts');
  });

  it('hashline：支持带 tag 与无 tag 文件头、路径内嵌方括号', () => {
    expect(extractEditInputPath('[src/a.ts#A1B2]\nPUT 1.=1:\n+x')).toBe('src/a.ts');
    expect(extractEditInputPath('[src/a.ts]\nPUT 1.=1:\n+x')).toBe('src/a.ts');
    expect(extractEditInputPath('[app/[slug]/page.tsx#ABCD]\nPUT 1.=1:\n+x')).toBe('app/[slug]/page.tsx');
  });

  it('hashline：非法 tag 与孤立右括号不误判为文件头', () => {
    expect(extractEditInputPath('[src/a.ts#1A2G]\nPUT 1.=1:\n+x')).toBe('');
    expect(extractEditInputPath('[Foo] [bar.ts#ABCD]\nPUT 1.=1:\n+x')).toBe('');
  });

  it('magic：提取围栏外 # path，忽略代码围栏内井号行', () => {
    const input = '```txt\n# not-a-file.ts\n```\n# src/magic.ts\n- change it';
    expect(extractEditInputPath(input)).toBe('src/magic.ts');
    expect(extractEditInputPath('```txt\n# only-fenced.ts\n```\n- body')).toBe('');
  });

  it('sloppy 正文含 markdown 井号行时优先按 sloppy 文件头取路径', () => {
    const input = '@@:open src/doc.ts\n@@:find\n# heading\n@@:rep\n## heading';
    expect(extractEditInputPath(input)).toBe('src/doc.ts');
  });

  it('首个文件头决定方言：magic 头之后的正文含其他方言行不覆盖', () => {
    const input = '# src/real.ts\n- note\n@@:open old.ts\n*** Update File: x.ts\n[foo]\n';
    expect(extractEditInputPath(input)).toBe('src/real.ts');
  });

  it('magic 载荷围栏内的 hashline/sloppy/apply_patch 伪头不覆盖真实 magic 头', () => {
    const input = [
      '```md',
      '[foo]',
      '@@:open old.ts',
      '*** Update File: x.ts',
      '```',
      '# src/real.ts',
      '- change',
    ].join('\n');
    expect(extractEditInputPath(input)).toBe('src/real.ts');
  });

  it('apply_patch 引号路径：解析引号并支持空格路径', () => {
    const input = '*** Begin Patch\n*** Update File: "src/my file.ts"\n@@\n-a\n+b\n*** End Patch';
    expect(extractEditInputPath(input)).toBe('src/my file.ts');
  });

  it('extractEditInputPaths：提取同方言全部文件头并去重保序', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: src/a.ts',
      '*** Update File: src/b.ts',
      '*** Update File: src/a.ts',
      '*** End Patch',
    ].join('\n');
    expect(extractEditInputPaths(patch)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(extractEditInputPaths('# src/a.ts\n- x\n# src/b.ts\n- y')).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('extractEditInputPaths：apply_patch 缩进上下文行不误判为文件头', () => {
    const patch = [
      '*** Begin Patch',
      '*** Update File: src/a.ts',
      '@@',
      ' *** Update File: src/fake.ts',
      '*** End Patch',
    ].join('\n');
    expect(extractEditInputPaths(patch)).toEqual(['src/a.ts']);
  });

  it('allowMagic:false 时 magic 载荷整体不识别，且不回退扫描正文', () => {
    const input = '# src/a.ts\n@@:open src/b.ts\n- change';
    expect(extractEditInputPath(input, { allowMagic: false })).toBe('');
    expect(extractEditInputPaths(input, { allowMagic: false })).toEqual([]);
    expect(rewriteEditInputPath(input, 'src/c.ts', { allowMagic: false })).toBe(input);
  });

  it('无任何支持文件头时返回空串', () => {
    expect(extractEditInputPath('plain text')).toBe('');
    expect(extractEditInputPath('')).toBe('');
  });
});

describe('rewriteEditInputPath', () => {
  it('重写 sloppy 文件头并保留其余正文与 CRLF', () => {
    const input = '@@:open src/old.ts\r\n@@:find\r\nold\r\n@@:rep\r\nnew\r\n';
    expect(rewriteEditInputPath(input, 'src/new.ts')).toBe('@@:open src/new.ts\r\n@@:find\r\nold\r\n@@:rep\r\nnew\r\n');
  });

  it('重写 sloppy 引号路径保持 JSON 引号形态', () => {
    const input = '@@:open "src/old file.ts"\n@@:find\nold\n@@:rep\nnew';
    expect(rewriteEditInputPath(input, 'src/new file.ts')).toBe(
      '@@:open "src/new file.ts"\n@@:find\nold\n@@:rep\nnew',
    );
  });

  it('重写 apply_patch 文件头仅替换目标路径', () => {
    const input = '*** Begin Patch\n*** Update File: src/old.ts\n@@\n-a\n+b\n*** End Patch';
    expect(rewriteEditInputPath(input, 'src/new.ts')).toBe(
      '*** Begin Patch\n*** Update File: src/new.ts\n@@\n-a\n+b\n*** End Patch',
    );
  });

  it('重写 hashline 文件头保留快照 tag 与闭合方括号', () => {
    const input = '[src/old.ts#A1B2]\nPUT 1.=1:\n+x';
    expect(rewriteEditInputPath(input, 'src/new.ts')).toBe('[src/new.ts#A1B2]\nPUT 1.=1:\n+x');
  });

  it('重写旧内联 sloppy 引号路径保留 all 后缀', () => {
    const input = '*** Edit File: "src/old.ts" all\n*** Find\nx';
    expect(rewriteEditInputPath(input, 'src/new.ts')).toBe('*** Edit File: "src/new.ts" all\n*** Find\nx');
  });

  it('重写 magic 段落头并保留围栏内容', () => {
    const input = '```txt\n# keep.ts\n```\n# src/old.ts\n- change';
    expect(rewriteEditInputPath(input, 'src/new.ts')).toBe(
      '```txt\n# keep.ts\n```\n# src/new.ts\n- change',
    );
  });

  it('重写 magic 载荷时保留正文中的其他方言行', () => {
    const input = '# src/old.ts\n- note\n@@:open old.ts\n[foo]';
    expect(rewriteEditInputPath(input, 'src/new.ts')).toBe('# src/new.ts\n- note\n@@:open old.ts\n[foo]');
  });

  it('重写 apply_patch 引号路径保留引号形态', () => {
    const input = '*** Begin Patch\n*** Update File: "src/old file.ts"\n@@\n-a\n+b\n*** End Patch';
    expect(rewriteEditInputPath(input, 'src/new file.ts')).toBe(
      '*** Begin Patch\n*** Update File: "src/new file.ts"\n@@\n-a\n+b\n*** End Patch',
    );
  });

  it('重写 apply_patch CRLF 载荷保留行尾', () => {
    const input = '*** Begin Patch\r\n*** Add File: src/old.ts\r\n+x\r\n*** End Patch\r\n';
    expect(rewriteEditInputPath(input, 'src/new.ts')).toBe(
      '*** Begin Patch\r\n*** Add File: src/new.ts\r\n+x\r\n*** End Patch\r\n',
    );
  });

  it('无文件头或新路径为空时返回原串', () => {
    expect(rewriteEditInputPath('plain text', 'src/new.ts')).toBe('plain text');
    expect(rewriteEditInputPath('[src/a.ts#A1B2]\nPUT 1.=1:\n+x', '   ')).toBe('[src/a.ts#A1B2]\nPUT 1.=1:\n+x');
  });
});
