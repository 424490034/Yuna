import { Settings2 } from 'lucide-react';
import type { SettingCardDef } from '../constants';
import { assessSettingsRisk, parseConfigNumber } from '../utils';

/** 风险测试卡片 */
const riskCard: SettingCardDef = {
  id: 'general',
  title: '',
  desc: '',
  icon: Settings2,
  groups: [
    {
      title: '',
      fields: [
        {
          key: 'file-deletion-mode',
          readKey: 'file-deletion-mode',
          label: '',
          type: 'select',
          source: 'user',
        },
        {
          key: 'bt-remove-unselected-file',
          readKey: 'btRemoveUnselectedFile',
          label: '',
          type: 'switch',
          source: 'system',
        },
        {
          key: 'allow-overwrite',
          readKey: 'allowOverwrite',
          label: '',
          type: 'switch',
          source: 'system',
        },
        {
          key: 'rpc-listen-port',
          readKey: 'rpcListenPort',
          label: '',
          type: 'number',
          source: 'system',
        },
      ],
    },
  ],
};

describe('parseConfigNumber', () => {
  it('解析 aria2 容量单位', () => {
    expect(parseConfigNumber('64M')).toBe(64 * 1024 ** 2);
    expect(parseConfigNumber('1K')).toBe(1024);
    expect(parseConfigNumber('2G')).toBe(2 * 1024 ** 3);
  });

  it('解析普通数字与零', () => {
    expect(parseConfigNumber('0')).toBe(0);
    expect(parseConfigNumber(10)).toBe(10);
    expect(parseConfigNumber(' 128 ')).toBe(128);
  });

  it('无法解析时返回空字符串', () => {
    expect(parseConfigNumber('')).toBe('');
    expect(parseConfigNumber('abc')).toBe('');
    expect(parseConfigNumber(undefined)).toBe('');
  });
});

describe('assessSettingsRisk', () => {
  it('无危险变更时不需要确认', () => {
    expect(
      assessSettingsRisk(
        riskCard,
        { 'file-deletion-mode': 'trash', 'allow-overwrite': false },
        { 'file-deletion-mode': 'trash', 'allow-overwrite': false },
      ).requiresConfirmation,
    ).toBe(false);
  });

  it('切换永久删除需要确认', () => {
    const flags = assessSettingsRisk(
      riskCard,
      { 'file-deletion-mode': 'permanent' },
      { 'file-deletion-mode': 'trash' },
    );
    expect(flags.permanentDeletion).toBe(true);
    expect(flags.requiresConfirmation).toBe(true);
  });

  it('开启未选中文件删除或覆盖需要确认', () => {
    const flags = assessSettingsRisk(
      riskCard,
      {
        'bt-remove-unselected-file': true,
        'allow-overwrite': true,
      },
      {
        'bt-remove-unselected-file': false,
        'allow-overwrite': false,
      },
    );
    expect(flags.removeUnselectedFiles).toBe(true);
    expect(flags.overwriteExisting).toBe(true);
  });

  it('修改重启项需要确认', () => {
    const flags = assessSettingsRisk(
      riskCard,
      { 'rpc-listen-port': 6801 },
      { 'rpc-listen-port': 6800 },
    );
    expect(flags.restartEngine).toBe(true);
    expect(flags.requiresConfirmation).toBe(true);
  });
});
