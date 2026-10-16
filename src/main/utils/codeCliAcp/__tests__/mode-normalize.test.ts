// info mode-normalize 测试：别名映射（数据驱动）/ codex 全访问归一 / 空值透传 / meta resume

import {
  normalizeRequestedMode,
  normalizeRequestedModeForAvailable,
  agentUsesMetaResume,
  CODEX_CANONICAL_FULL_ACCESS_MODE,
} from '../mode-normalize';
import { CodeCli } from '../../../../shared/types/codeCli';

describe('normalizeRequestedMode', () => {
  it('yolo 别名映射为 preset yoloId', () => {
    expect(normalizeRequestedMode({ cliId: CodeCli.CLAUDE_CODE, yoloId: 'bypassPermissions' }, 'yolo')).toBe(
      'bypassPermissions',
    );
    expect(normalizeRequestedMode({ cliId: CodeCli.OPEN_CODE, yoloId: 'build' }, 'yoloNoSandbox')).toBe('build');
  });

  it('无 yoloId 时别名原样透传', () => {
    expect(normalizeRequestedMode({ cliId: CodeCli.KIMI_CODE }, 'yolo')).toBe('yolo');
    expect(normalizeRequestedMode({ cliId: CodeCli.HERMES }, 'yoloNoSandbox')).toBe('yoloNoSandbox');
  });

  it('codex 全访问别名对齐到 yoloId 或规范 id', () => {
    expect(normalizeRequestedMode({ cliId: CodeCli.OPENAI_CODEX, yoloId: 'agent-full-access' }, 'full-access')).toBe(
      'agent-full-access',
    );
    // info yoloId 缺省时回退规范 id
    expect(normalizeRequestedMode({ cliId: CodeCli.OPENAI_CODEX }, 'yolo')).toBe(CODEX_CANONICAL_FULL_ACCESS_MODE);
  });

  it('codex default/autoEdit 映射为 auto，其他 backend 不动', () => {
    expect(normalizeRequestedMode({ cliId: CodeCli.OPENAI_CODEX }, 'default')).toBe('auto');
    expect(normalizeRequestedMode({ cliId: CodeCli.OPENAI_CODEX }, 'autoEdit')).toBe('auto');
    expect(normalizeRequestedMode({ cliId: CodeCli.KIMI_CODE }, 'default')).toBe('default');
  });

  it('普通模式与空值', () => {
    expect(normalizeRequestedMode({ cliId: CodeCli.KIMI_CODE, yoloId: 'yolo' }, 'plan')).toBe('plan');
    expect(normalizeRequestedMode({ cliId: CodeCli.KIMI_CODE, yoloId: 'yolo' }, '   ')).toBe('');
  });
});

describe('normalizeRequestedModeForAvailable', () => {
  it('codex 全访问在可用值中择优（规范优先，回退兼容）', () => {
    expect(
      normalizeRequestedModeForAvailable({ cliId: CodeCli.OPENAI_CODEX, yoloId: 'agent-full-access' }, 'full-access', [
        'full-access',
        'agent-full-access',
      ]),
    ).toBe('agent-full-access');
    expect(
      normalizeRequestedModeForAvailable({ cliId: CodeCli.OPENAI_CODEX, yoloId: 'agent-full-access' }, 'agent-full-access', [
        'full-access',
      ]),
    ).toBe('full-access');
  });
});

describe('agentUsesMetaResume', () => {
  it('读行为策略标志', () => {
    expect(agentUsesMetaResume({ sessionLoadViaMetaField: true })).toBe(true);
    expect(agentUsesMetaResume({ sessionLoadViaMetaField: false })).toBe(false);
    expect(agentUsesMetaResume(undefined)).toBe(false);
  });
});
