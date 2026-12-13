/**
 * @jest-environment node
 */
// info workspaceDirsReport 单测：工作目录标注在前、附加目录去重、空清单兜底、路径行内代码防转义
import {
  formatWorkspaceDirectoriesReport,
  workspaceDirectoryLines,
} from '../workspaceDirsReport';

describe('workspaceDirectoryLines', () => {
  it('工作目录在前并带标注，其后为附加目录（路径包裹为行内代码）', () => {
    expect(
      workspaceDirectoryLines({
        workingDirectory: 'D:/work/app',
        additionalDirectories: ['D:/work/lib', 'D:/work/docs'],
      }),
    ).toEqual(['`D:/work/app` (工作目录)', '`D:/work/lib`', '`D:/work/docs`']);
  });

  it('跳过空条目与重复的工作目录', () => {
    expect(
      workspaceDirectoryLines({
        workingDirectory: 'D:/work/app',
        additionalDirectories: ['', 'D:/work/app', 'D:/work/lib'],
      }),
    ).toEqual(['`D:/work/app` (工作目录)', '`D:/work/lib`']);
  });

  it('无工作目录时仅返回附加目录', () => {
    expect(
      workspaceDirectoryLines({ additionalDirectories: ['D:/work/lib'] }),
    ).toEqual(['`D:/work/lib`']);
  });

  it('Windows 反斜杠路径保持字面量（行内代码防 markdown 转义）', () => {
    expect(
      workspaceDirectoryLines({
        workingDirectory: 'D:\\work\\app\\node_modules\\.cache',
        additionalDirectories: [],
      }),
    ).toEqual(['`D:\\work\\app\\node_modules\\.cache` (工作目录)']);
  });
});

describe('formatWorkspaceDirectoriesReport', () => {
  it('生成带标题的分级报告文本', () => {
    expect(
      formatWorkspaceDirectoriesReport({
        workingDirectory: 'D:/work/app',
        additionalDirectories: ['D:/work/lib'],
      }),
    ).toBe(['工作区目录：', '  `D:/work/app` (工作目录)', '  `D:/work/lib`'].join('\n'));
  });

  it('无任何目录时返回提示文本', () => {
    expect(formatWorkspaceDirectoriesReport({ additionalDirectories: [] })).toBe(
      '当前会话没有可报告的工作区目录。',
    );
  });
});
