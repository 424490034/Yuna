// info Super-agent 人设段单测：Harness 范围门控、人设解析透传与读取失败兜底

jest.mock('../ide/persona/personaService', () => ({
  getPersonaApplyScopes: jest.fn(),
  resolveEffectivePersonaState: jest.fn(),
}));

jest.mock('../ide/persona/personaPrompt', () => ({
  buildPersonaPromptSection: jest.fn(),
}));

import { getPersonaApplyScopes, resolveEffectivePersonaState } from '../ide/persona/personaService';
import type { EffectivePersona } from '../ide/persona/personaTypes';
import { buildPersonaPromptSection } from '../ide/persona/personaPrompt';
import { buildHarnessPersonaSection } from './personaSection';

/** 取 jest 桩（类型安全引用） */
const scopesStub = getPersonaApplyScopes as jest.MockedFunction<typeof getPersonaApplyScopes>;
const stateStub = resolveEffectivePersonaState as jest.MockedFunction<
  typeof resolveEffectivePersonaState
>;
const sectionStub = buildPersonaPromptSection as jest.MockedFunction<
  typeof buildPersonaPromptSection
>;

/** 组装默认范围 */
function scopesOf(overrides: Partial<{ ide: boolean; harness: boolean; runtimes: boolean }> = {}) {
  return { ide: true, harness: true, runtimes: false, ...overrides };
}

describe('buildHarnessPersonaSection', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('未勾选 Harness 范围时返回空串且不解析人设', async () => {
    scopesStub.mockResolvedValue(scopesOf({ harness: false }));
    await expect(buildHarnessPersonaSection('D:/work')).resolves.toBe('');
    expect(stateStub).not.toHaveBeenCalled();
    expect(sectionStub).not.toHaveBeenCalled();
  });

  it('勾选 Harness 时透传工作区键解析并返回人设段', async () => {
    scopesStub.mockResolvedValue(scopesOf());
    stateStub.mockResolvedValue({
      personaId: 'p1',
      config: { version: 1 },
      files: [],
    } as unknown as EffectivePersona);
    sectionStub.mockReturnValue('【人设段】工作助手');
    await expect(buildHarnessPersonaSection('D:/work')).resolves.toBe('【人设段】工作助手');
    expect(stateStub).toHaveBeenCalledWith('D:/work');
    expect(sectionStub).toHaveBeenCalledWith({
      config: { version: 1 },
      files: [],
    });
  });

  it('范围解析抛错时返回空串', async () => {
    scopesStub.mockRejectedValue(new Error('registry not ready'));
    await expect(buildHarnessPersonaSection(undefined)).resolves.toBe('');
  });

  it('人设解析抛错时返回空串', async () => {
    scopesStub.mockResolvedValue(scopesOf());
    stateStub.mockRejectedValue(new Error('persona broken'));
    await expect(buildHarnessPersonaSection('D:/work')).resolves.toBe('');
  });
});
