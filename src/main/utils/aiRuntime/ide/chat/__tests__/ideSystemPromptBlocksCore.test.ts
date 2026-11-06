/**
 * ideSystemPromptBlocksCore.test — system 显式分块与预算裁剪测试
 */

import {
  composeIdeSystemPromptBlocks,
  describePromptBlockSizes,
  type IdePromptBlock,
} from '../ideSystemPromptBlocksCore';

describe('composeIdeSystemPromptBlocks', () => {
  it('按 static/project 分组合并并保留块顺序', () => {
    const blocks: IdePromptBlock[] = [
      { bucket: 'static', id: 'base', text: 'BASE' },
      { bucket: 'project', id: 'tree', text: 'TREE' },
      { bucket: 'static', id: 'ideCore', text: 'CORE' },
      { bucket: 'project', id: 'memory', text: 'MEM' },
    ];
    const layout = composeIdeSystemPromptBlocks(blocks);
    expect(layout.staticText).toBe('BASE\n\nCORE');
    expect(layout.projectText).toBe('TREE\n\nMEM');
    expect(layout.blocks).toHaveLength(4);
  });

  it('空白块不进入结果', () => {
    const layout = composeIdeSystemPromptBlocks([
      { bucket: 'static', id: 'base', text: 'BASE' },
      { bucket: 'project', id: 'empty', text: '   ' },
    ]);
    expect(layout.staticText).toBe('BASE');
    expect(layout.projectText).toBe('');
    expect(layout.blocks.map((block) => block.id)).toEqual(['base']);
  });

  it('预算裁剪按块粒度执行并追加省略提示', () => {
    const layout = composeIdeSystemPromptBlocks(
      [
        { bucket: 'static', id: 'base', text: 'A'.repeat(80) },
        { bucket: 'project', id: 'tree', text: 'B'.repeat(80) },
        { bucket: 'project', id: 'memory', text: 'C'.repeat(80) },
      ],
      100,
    );
    expect(layout.blocks.map((block) => block.id)).toEqual(['base']);
    expect(layout.staticText).toContain('省略 2 个上下文段');
    expect(layout.projectText).toBe('');
  });

  it('体积日志按 id 输出字符数', () => {
    expect(
      describePromptBlockSizes([
        { bucket: 'static', id: 'base', text: '1234' },
        { bucket: 'project', id: 'tree', text: '12' },
      ]),
    ).toBe('base=4,tree=2');
  });
});
