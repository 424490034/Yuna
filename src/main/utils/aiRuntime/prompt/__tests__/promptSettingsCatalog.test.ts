// info prompt 设置目录单测：上下文文件/额外目录校验归一 + 定义元数据
import {
  CONTEXT_FILES_EXTRA_ID,
  WORKSPACE_ADDITIONAL_DIRECTORIES_ID,
  normalizeContextFilesExtra,
  normalizeWorkspaceAdditionalDirectories,
  promptSettingDefinitions,
  validateContextFilesExtra,
  validatePromptSettingsPatch,
  validateWorkspaceAdditionalDirectories,
} from '../promptSettingsCatalog';

describe('contextFiles.extra 校验与归一', () => {
  it('拒绝非数组与空条目', () => {
    expect(() => validateContextFilesExtra('x')).toThrow();
    expect(() => validateContextFilesExtra([''])).toThrow();
    expect(() => validateContextFilesExtra([123])).toThrow();
  });

  it('拒绝绝对路径、上级跳转与内建文件名', () => {
    expect(() => validateContextFilesExtra(['/abs.md'])).toThrow();
    expect(() => validateContextFilesExtra(['../x.md'])).toThrow();
    expect(() => validateContextFilesExtra(['docs/AGENTS.md'])).toThrow();
  });

  it('归一态丢弃非法条目并去重', () => {
    expect(normalizeContextFilesExtra(['docs/a.md', 'docs/a.md', '', '/abs.md', 'x/../y.md'])).toEqual([
      'docs/a.md',
    ]);
  });

  it('合法相对路径通过', () => {
    expect(() => validateContextFilesExtra(['docs/a.md', 'guide/b.mdc'])).not.toThrow();
  });
});

describe('workspace.additionalDirectories 校验与归一', () => {
  it('拒绝非数组与空值', () => {
    expect(() => validateWorkspaceAdditionalDirectories({})).toThrow();
    expect(() => validateWorkspaceAdditionalDirectories(['  '])).toThrow();
  });

  it('归一态去空白与去重', () => {
    expect(normalizeWorkspaceAdditionalDirectories(['  D:/a  ', 'D:/a', '', 'D:/b'])).toEqual([
      'D:/a',
      'D:/b',
    ]);
  });
});

describe('validatePromptSettingsPatch', () => {
  it('校验嵌套的 prompt 键', () => {
    expect(() => validatePromptSettingsPatch({ contextFiles: { extra: ['/abs.md'] } })).toThrow();
    expect(() =>
      validatePromptSettingsPatch({ workspace: { additionalDirectories: [''] } }),
    ).toThrow();
  });

  it('无相关键时放行', () => {
    expect(() => validatePromptSettingsPatch({ agent: { maxToolRounds: 10 } })).not.toThrow();
  });
});

describe('promptSettingDefinitions', () => {
  it('返回两个设置项且带 UI 元数据与合并语义', () => {
    const defs = promptSettingDefinitions();
    expect(defs.map((def) => def.id)).toEqual([
      CONTEXT_FILES_EXTRA_ID,
      WORKSPACE_ADDITIONAL_DIRECTORIES_ID,
    ]);
    const contextFiles = defs[0];
    const directories = defs[1];
    expect(contextFiles?.merge).toBe('replace');
    expect(contextFiles?.ui?.tab).toBe('prompt');
    expect(directories?.merge).toBe('append');
    expect(directories?.ui?.editor).toBe('directory-list');
  });
});
