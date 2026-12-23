/**
 * 文件预览 diff 行号：旧/新两列必须各自按变更累积，删除与新增数量不等时后续行号仍准确。
 */
import { buildAgentFilePreviewRows } from '../../../../../../agent-chat/src/utils/agentFilePreviewDiff';

/** 构造 8 行新文件内容 */
function buildContent(): string {
  return Array.from({ length: 8 }, (_, index) => `line${index + 1}`).join('\n');
}

describe('buildAgentFilePreviewRows 行号', () => {
  it('删除多于新增时，变更后的未变更行旧行号继续偏移', async () => {
    const diff = [
      '--- a/f.ts',
      '+++ b/f.ts',
      '@@ -3,2 +3,1 @@',
      '-line3',
      '-line4',
      '+line3new',
    ].join('\n');

    const rows = await buildAgentFilePreviewRows(buildContent(), diff);

    // 变更前：旧/新行号重合
    const beforeChange = rows.find((row) => row.kind === 'context' && row.text === 'line1');
    expect(beforeChange).toMatchObject({ oldLineNo: 1, newLineNo: 1 });

    // 新增行：只有新行号
    const added = rows.find((row) => row.kind === 'add');
    expect(added).toMatchObject({ oldLineNo: null, newLineNo: 3 });

    // 变更后：新文件第 4 行对应旧文件第 5 行
    const afterChange = rows.find((row) => row.kind === 'context' && row.newLineNo === 4);
    expect(afterChange).toMatchObject({ oldLineNo: 5, newLineNo: 4 });

    // 末行同样保持偏移
    const lastRow = rows.find((row) => row.kind === 'context' && row.newLineNo === 8);
    expect(lastRow).toMatchObject({ oldLineNo: 9, newLineNo: 8 });
  });

  it('多个 hunk 时旧/新行号各自独立累积', async () => {
    const content = Array.from({ length: 12 }, (_, index) => `line${index + 1}`).join('\n');
    const diff = [
      '--- a/f.ts',
      '+++ b/f.ts',
      '@@ -2,1 +2,1 @@',
      '-line2',
      '+line2new',
      '@@ -8,2 +8,1 @@',
      '-line8',
      '-line9',
      '+line8new',
    ].join('\n');

    const rows = await buildAgentFilePreviewRows(content, diff);

    // 第一个 hunk 后（新第 3 行）旧/新仍重合
    const afterFirst = rows.find((row) => row.kind === 'context' && row.newLineNo === 3);
    expect(afterFirst).toMatchObject({ oldLineNo: 3, newLineNo: 3 });

    // 第二个 hunk 后（新第 9 行）旧行号应比新行号大 1
    const afterSecond = rows.find((row) => row.kind === 'context' && row.newLineNo === 9);
    expect(afterSecond).toMatchObject({ oldLineNo: 10, newLineNo: 9 });
  });
});
