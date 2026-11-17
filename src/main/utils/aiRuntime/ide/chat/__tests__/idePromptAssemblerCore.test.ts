// info idePromptAssemblerCore 单测：能力描述符构建 + 节门控 + Specialized Tools 逐项门控 + 与 base 去重
import {
  assembleAdaptiveIdeCore,
  assembleAdaptivePromptSections,
  buildIdePromptDescriptor,
  type IdePromptCapabilityDescriptor,
} from '../idePromptAssemblerCore';

/** 测试用最小 ide-core 源文本（含恒保留节与门控节） */
const IDE_CORE = [
  'RFC preamble line.',
  '',
  '# Engineering',
  '- keep eng',
  '',
  '# Tool Policy',
  '## Specialized Tools',
  '- File reads: `read`.',
  '- Shell: `bash`.',
  '- LSP: `lsp`.',
  '',
  '# Exploration',
  '- locate first',
  '',
  '# Delegation',
  '- fan out via TaskCreate',
  '',
  '# Command Channels',
  '- one-shot: `run_command`',
  '',
  '# AST',
  '- structural: `ast_grep`',
  '',
  '# Delivery',
  '- contract',
].join('\n');

/** 构造指定工具集的能力描述符 */
function descriptorWith(toolNames: string[]): IdePromptCapabilityDescriptor {
  return {
    hasWorkspace: true,
    nativeToolMode: true,
    mode: 'default',
    toolNames: new Set(toolNames),
  };
}

const FULL_TOOLS = ['read', 'write', 'edit', 'grep', 'glob', 'lsp', 'lsp_diagnostics', 'bash', 'run_command', 'TaskCreate'];

describe('buildIdePromptDescriptor', () => {
  it('native + 工作区：含 bash/ast_grep 与文件类工具', () => {
    const d = buildIdePromptDescriptor({ nativeToolMode: true, hasWorkspace: true, mode: 'default' });
    expect(d.toolNames.has('bash')).toBe(true);
    expect(d.toolNames.has('ast_grep')).toBe(true);
    expect(d.toolNames.has('read')).toBe(true);
  });

  it('无工作区：文件类工具缺失', () => {
    const d = buildIdePromptDescriptor({ nativeToolMode: true, hasWorkspace: false, mode: 'default' });
    expect(d.toolNames.has('read')).toBe(false);
    expect(d.toolNames.has('bash')).toBe(false);
  });

  it('提供真实工具名时按实际集合门控并归一别名', () => {
    const d = buildIdePromptDescriptor({
      nativeToolMode: true,
      hasWorkspace: true,
      mode: 'default',
      toolNames: ['read_file', 'edit_file', 'grep', 'run_command'],
    });
    expect(d.toolNames.has('read')).toBe(true);
    expect(d.toolNames.has('edit')).toBe(true);
    expect(d.toolNames.has('run_command')).toBe(true);
    expect(d.toolNames.has('write')).toBe(false);
    expect(d.toolNames.has('bash')).toBe(false);
    expect(d.toolNames.has('ast_grep')).toBe(false);
  });
});

describe('assembleAdaptiveIdeCore 节门控', () => {
  it('能力齐备：保留门控节与工具 bullet', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(FULL_TOOLS), IDE_CORE);
    expect(out).toContain('# Exploration');
    expect(out).toContain('# Delegation');
    expect(out).toContain('`bash`');
    expect(out).toContain('`lsp`');
  });

  it('无 bash：裁剪 bash bullet，保留 read/lsp', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(FULL_TOOLS.filter((t) => t !== 'bash')), IDE_CORE);
    expect(out).not.toContain('`bash`');
    expect(out).toContain('`read`');
    expect(out).toContain('`lsp`');
  });

  it('无 lsp：裁剪 lsp bullet', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(FULL_TOOLS.filter((t) => t !== 'lsp')), IDE_CORE);
    expect(out).not.toContain('`lsp`');
  });

  it('缺 grep/glob/read：裁剪 Exploration 节', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(['TaskCreate']), IDE_CORE);
    expect(out).not.toContain('# Exploration');
    expect(out).toContain('# Delegation');
  });

  it('只有 read（无 grep/glob）：保留 Exploration 整读纪律', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(['read', 'edit']), IDE_CORE);
    expect(out).toContain('# Exploration');
    expect(out).toContain('- locate first');
  });

  it('缺 TaskCreate：裁剪 Delegation 节', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(['read', 'grep', 'glob']), IDE_CORE);
    expect(out).not.toContain('# Delegation');
  });

  it('恒保留节（Engineering/Delivery/前言）不受门控', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(['TaskCreate']), IDE_CORE);
    expect(out).toContain('RFC preamble line.');
    expect(out).toContain('# Engineering');
    expect(out).toContain('# Delivery');
  });

  it('无命令执行工具：裁剪 Command Channels 节', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(['read', 'grep', 'glob']), IDE_CORE);
    expect(out).not.toContain('# Command Channels');
  });

  it('有命令执行工具：保留 Command Channels 节', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(['read', 'grep', 'run_command']), IDE_CORE);
    expect(out).toContain('# Command Channels');
  });

  it('无 AST 工具：裁剪 AST 节', () => {
    const out = assembleAdaptiveIdeCore(descriptorWith(['read', 'grep', 'glob']), IDE_CORE);
    expect(out).not.toContain('# AST');
    expect(out).not.toContain('ast_grep');
  });
});

describe('assembleAdaptivePromptSections 与 base 去重协同', () => {
  it('base 恒首段，ide-core 门控后拼接', () => {
    const sections = assembleAdaptivePromptSections(descriptorWith(FULL_TOOLS), 'BASE', IDE_CORE);
    expect(sections[0]).toBe('BASE');
    expect(sections.length).toBe(2);
    expect(sections[1]).toContain('# Exploration');
  });

  it('ide-core 与 base 重复段被剔除', () => {
    // info base 段落 '# Delivery\n- contract' 与 ide-core 的 Delivery 节完全一致 → 去重后不再出现
    const sections = assembleAdaptivePromptSections(
      descriptorWith(FULL_TOOLS),
      '# Delivery\n- contract',
      IDE_CORE,
    );
    expect(sections[1]).not.toContain('# Delivery');
    expect(sections[1]).toContain('# Engineering');
  });
});

describe('assembleAdaptivePromptSections 稳定知识冻结块追加', () => {
  it('缺省不追加，段落序列与既有行为一致', () => {
    const sections = assembleAdaptivePromptSections(descriptorWith(FULL_TOOLS), 'BASE', IDE_CORE);
    expect(sections.length).toBe(2);
    expect(sections[0]).toBe('BASE');
  });

  it('提供冻结块时作为末段追加且前段不变', () => {
    const without = assembleAdaptivePromptSections(descriptorWith(FULL_TOOLS), 'BASE', IDE_CORE);
    const withBlock = assembleAdaptivePromptSections(descriptorWith(FULL_TOOLS), 'BASE', IDE_CORE, {
      stableKnowledgeBlock: '<stable_knowledge>\n# 项目概览\n概览正文\n</stable_knowledge>',
    });
    expect(withBlock.length).toBe(without.length + 1);
    expect(withBlock[0]).toBe(without[0]);
    expect(withBlock[1]).toBe(without[1]);
    expect(withBlock[2]).toContain('<stable_knowledge>');
  });

  it('空白冻结块不追加', () => {
    const sections = assembleAdaptivePromptSections(descriptorWith(FULL_TOOLS), 'BASE', IDE_CORE, {
      stableKnowledgeBlock: '   ',
    });
    expect(sections.length).toBe(2);
  });
});
