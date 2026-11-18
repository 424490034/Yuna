// info DG1 模型可用性与系统技能健康判定单测

import { evaluateModelAvailability } from '../runtimeModelsCore';
import { evaluateSkillHealth } from '../runtimeSkillsCore';

describe('evaluateModelAvailability', () => {
  it('模型可解析时通过并带模型证据', () => {
    const outcome = evaluateModelAvailability({ ok: true, modelId: 'deepseek-v3' });
    expect(outcome.status).toBe('pass');
    expect(outcome.evidence).toEqual([{ key: 'model', value: 'deepseek-v3', dataClass: 'public' }]);
  });

  it('未配置模型时告警 no-model-configured', () => {
    const outcome = evaluateModelAvailability({ ok: false, failureKind: 'no-entry', error: 'none' });
    expect(outcome).toMatchObject({ status: 'warn', detail: { variant: 'no-model-configured' } });
  });

  it('凭据缺失时告警 credentials-missing', () => {
    const outcome = evaluateModelAvailability({ ok: false, failureKind: 'credential-missing' });
    expect(outcome).toMatchObject({ status: 'warn', detail: { variant: 'credentials-missing' } });
  });

  it('其他解析失败判失败 unresolvable', () => {
    const outcome = evaluateModelAvailability({ ok: false, failureKind: 'provider-missing' });
    expect(outcome).toMatchObject({ status: 'fail', detail: { variant: 'unresolvable' } });
  });
});

describe('evaluateSkillHealth', () => {
  it('无待导入技能时通过', () => {
    const outcome = evaluateSkillHealth([
      { directoryPath: '/a', filename: 'a', name: 'A', status: 'registered' },
    ]);
    expect(outcome.status).toBe('pass');
  });

  it('存在可用未导入技能时给出定向导入动作', () => {
    const outcome = evaluateSkillHealth([
      { directoryPath: '/skills/foo', filename: 'foo', name: 'Foo', status: 'available' },
    ]);
    expect(outcome).toMatchObject({
      status: 'warn',
      detail: { variant: 'unimported-system-skills', params: { count: 1 } },
    });
    if (outcome.status === 'warn' || outcome.status === 'fail') {
      expect(outcome.actions).toEqual([
        { kind: 'fix', fixId: 'import-system-skill', target: '/skills/foo' },
      ]);
    }
  });
});
