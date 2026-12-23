// info 设置来源格式化：归一化非法响应与来源文案映射
import {
  formatSettingsProvenanceLabel,
  normalizeSettingsProvenance,
} from '../../../../../../agent-chat/src/utils/settingsProvenance';

describe('normalizeSettingsProvenance', () => {
  it('丢弃非法条目并将未知来源回落 default', () => {
    expect(normalizeSettingsProvenance(null)).toEqual({});
    const normalized = normalizeSettingsProvenance({
      'agent.flag': { value: true, provenance: 'project' },
      invalid: 'plain',
      unknown: { value: 1, provenance: 'mystery' },
    });
    expect(normalized['agent.flag']).toEqual({ value: true, provenance: 'project' });
    expect(normalized.unknown).toEqual({ value: 1, provenance: 'default' });
    expect(normalized.invalid).toBeUndefined();
  });
});

describe('formatSettingsProvenanceLabel', () => {
  it('来源层映射到 i18n 键', () => {
    const t = (key: string): string => key;
    expect(formatSettingsProvenanceLabel('env', t)).toBe('settingsProvenance.source.env');
    expect(formatSettingsProvenanceLabel('path', t)).toBe('settingsProvenance.source.path');
    expect(formatSettingsProvenanceLabel('project', t)).toBe('settingsProvenance.source.project');
    expect(formatSettingsProvenanceLabel('user', t)).toBe('settingsProvenance.source.user');
    expect(formatSettingsProvenanceLabel('default', t)).toBe('settingsProvenance.source.default');
  });
});
