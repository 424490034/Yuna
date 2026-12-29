// info 单一蓝本验收：结果整形契约、批量读取指引、子代理协作收敛与能力门控生效
import * as fs from 'node:fs';
import * as path from 'node:path';
import { scanBuiltinPromptCatalogFromDir, getBuiltinPrompt } from '../builtinPromptCatalog';
import { renderPromptTemplate } from '../promptTemplateCore';

/** 仓库内真实资源根（测试运行时定位 repo/resources/builtin-prompts） */
function repoPromptsRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    const candidate = path.join(dir, 'resources', 'builtin-prompts');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    dir = path.dirname(dir);
  }
  throw new Error('builtin-prompts 资源根未定位到');
}

/** 读取指定内置提示词正文（缺失时抛错，避免空断言静默通过） */
function promptText(key: string): string {
  const text = getBuiltinPrompt(key)?.defaultText ?? '';
  if (!text) {
    throw new Error(`内置提示词缺失: ${key}`);
  }
  return text;
}

/** 以指定工具集渲染单一蓝本 */
function renderCore(tools: string[], delegationBias = 'eager'): string {
  return renderPromptTemplate(promptText('agent.system.core'), {
    tools,
    hasSkillUriAccess: tools.includes('read'),
    delegationBias,
    cuaEnabled: tools.includes('cua_run_code') || tools.includes('cua'),
    browserEnabled: tools.includes('browser'),
    browserPriority: tools.includes('browser'),
    xdevEnabled: false,
    dynamicUiEnabled: true,
    beginOutcomeEnabled: tools.includes('begin_outcome'),
    askEnabled: tools.includes('ask'),
    renderMermaid: false,
  });
}

describe('单一蓝本提示词契约', () => {
  beforeAll(() => {
    scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
  });

  it('声明结果整形契约与隐藏行恢复方式（有 read 时）', () => {
    const text = renderCore(['read', 'edit', 'grep', 'glob']);
    expect(text).toContain('Results are shaped before you see them');
    expect(text).toContain('… lines A-B elided');
    expect(text).toContain('Elided lines are hidden, not missing');
    expect(text).toContain('[output truncated: ...]');
    expect(text).toContain('instead of re-running the command');
  });

  it('结果整形契约随 read 能力门控：缺 read 时整段移除', () => {
    const text = renderCore(['grep', 'glob']);
    expect(text).not.toContain('Results are shaped before you see them');
  });

  it('批量读取与按比例验证指引就位（不依赖具体检索工具）', () => {
    const text = renderCore(['grep', 'glob']);
    expect(text).toContain('batch all independent reads/searches/edits into one turn');
    expect(text).toContain('**Direct entry.**');
    expect(text).toContain('**Single-pass edits.**');
    expect(text).toContain('NEVER yield non-trivial work without deliverable proof');
    expect(text).toContain('Edge cases the request names');
    expect(text).toContain('Smoke test: run the thing, not the test file');
  });

  it('整读与不重复读取指引随 read 能力存在', () => {
    const withRead = renderCore(['read', 'edit']);
    expect(withRead).toContain('Read small files whole');
    expect(withRead).toContain('NEVER re-read content you already have');
    const withoutRead = renderCore(['grep', 'glob']);
    expect(withoutRead).not.toContain('Read small files whole');
  });

  it('委派协作收敛：禁止广播与进度公告（有 TaskCreate 时）', () => {
    const text = renderCore(['read', 'TaskCreate'], 'eager');
    expect(text).not.toContain('broadcast: `agent://all`');
    expect(text).toContain('only when blocked');
    expect(text).toContain('NEVER broadcast or send progress notes');
  });

  it('委派段随 delegationBias 切换措辞', () => {
    const gated = renderCore(['read', 'TaskCreate'], 'gated');
    expect(gated).toContain('No subagents unless the user or an applicable AGENTS.md/rule/skill explicitly requests');
    const eager = renderCore(['read', 'TaskCreate'], 'eager');
    expect(eager).toContain('Delegation default.');
    expect(eager).toContain('MUST fan substantial work');
    const balanced = renderCore(['read', 'TaskCreate'], 'balanced');
    expect(balanced).toContain('Delegation preferred.');
  });

  it('工作流确认门例外写入交付契约（防冲过用户确认点）', () => {
    const text = renderCore(['read', 'write', 'edit']);
    expect(text).toContain('workflow confirmation gate SUPERSEDES the no-stop rule');
  });

  it('dynamic-ui 与 begin_outcome 作为 IDE 特性条件段注入', () => {
    expect(renderCore(['read'])).toContain('Dynamic UI (proactive inline visuals)');
    expect(renderCore(['read', 'begin_outcome'])).toContain('call the `begin_outcome` tool exactly once');
    expect(renderCore(['read'])).not.toContain('call the `begin_outcome` tool exactly once');
  });

  it('渲染后无残留模板标记且核心段落齐全', () => {
    const text = renderCore([
      'read',
      'write',
      'edit',
      'grep',
      'glob',
      'TaskCreate',
      'TodoWrite',
      'ask',
      'begin_outcome',
      'bash',
      'run_command',
      'lsp',
      'cua_run_code',
      'browser',
    ]);
    expect(text).not.toContain('{{');
    expect(text).toContain('§ Workflow');
    expect(text).toContain('§ Delivery');
    expect(text).toContain('§ Critical');
  });

  it('不再包含反工作流的收敛令（旧 base 病根已移除）', () => {
    const text = renderCore(['read', 'write', 'edit', 'grep', 'glob', 'TaskCreate', 'TodoWrite']);
    expect(text).not.toContain('连续 6 次');
    expect(text).not.toContain('立即停止扩大范围');
  });

  it('续跑空停/意外停文案与规范一致', () => {
    expect(promptText('runtime.continuation.emptyStop')).toContain(
      'Stopped without actionable output; task incomplete.',
    );
    expect(promptText('runtime.continuation.unexpectedStop')).toContain(
      'You said you would continue with a tool call or action but stopped.',
    );
  });

  it('Desktop UI 验证门控与 computer-use 技能指引随 cuaEnabled 注入，宿主蓝本不再重复 Computer Use 指引', () => {
    const enabled = renderCore(['read', 'cua_run_code']);
    expect(enabled).toContain('Desktop UI change');
    expect(enabled).toContain('skill://computer-use');
    expect(enabled).toContain('Popups, dropdowns, and dialogs are usually separate top-level windows');
    expect(enabled).toContain('useSystemInput: true');
    expect(enabled).toContain('WPS Presentation via UI');
    expect(enabled).toContain('Save progress after each completed page');
    expect(enabled).not.toContain('# Computer Use');
    const disabled = renderCore(['read']);
    expect(disabled).not.toContain('Desktop UI change');
    expect(disabled).not.toContain('skill://computer-use');
    expect(disabled).not.toContain('WPS Presentation via UI');
    expect(enabled).not.toContain('{{');
  });

  it('外置浏览器最高优先段仅随 browser 能力注入', () => {
    const enabled = renderCore(['read', 'browser']);
    expect(enabled).toContain('## Browser Capability Priority (highest)');
    expect(enabled).toContain('HIGHEST-PRIORITY and default route for every web task');
    expect(enabled).toContain('MCP or plugin browser tool');
    expect(enabled).toContain('operation already in progress');
    const builtinOnly = renderCore(['read', 'browser_control']);
    expect(builtinOnly).not.toContain('## Browser Capability Priority (highest)');
  });

  it('子代理协作收敛：禁止广播与改前协调公告', () => {
    const text = promptText('agent.subagent.base');
    expect(text).not.toContain('向全部可见同伴广播');
    expect(text).not.toContain('修改前先向可能拥有该文件的同伴发消息协调');
    expect(text).toContain('禁止广播：不要使用 `agent://all`');
    expect(text).toContain('仅发送会阻塞你的提问或阻塞/决策报告');
    expect(text).toContain('禁止等待同伴或主会话的进度');
  });

  it('技能/MCP/插件安装指引指向内置安装位置技能，且随 read 能力门控', () => {
    const enabled = renderCore(['read', 'edit', 'grep', 'glob']);
    expect(enabled).toContain('MUST read `skill://yuna-extension-install` first');
    expect(enabled).toContain('current workspace vs Yuna global');
    const disabled = renderCore(['grep', 'glob']);
    expect(disabled).not.toContain('skill://yuna-extension-install');
  });
});
