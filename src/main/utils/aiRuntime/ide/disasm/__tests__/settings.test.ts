/** @jest-environment node */

import {
  DEFAULT_DISASSEMBLER_SETTINGS,
  normalizeDisassemblerSettings,
} from '../settings';

describe('normalizeDisassemblerSettings', () => {
  it('无输入时返回安全默认值', () => {
    expect(normalizeDisassemblerSettings(undefined)).toEqual(DEFAULT_DISASSEMBLER_SETTINGS);
    expect(DEFAULT_DISASSEMBLER_SETTINGS.backend).toBe('auto');
    expect(DEFAULT_DISASSEMBLER_SETTINGS.maxOpen).toBe(4);
    expect(DEFAULT_DISASSEMBLER_SETTINGS.idleCloseSec).toBe(900);
  });

  it('支持扁平键并解析合法枚举', () => {
    const settings = normalizeDisassemblerSettings({
      'disassembler.backend': 'binja',
      'disassembler.maxOpen': 8,
      'disassembler.idleCloseSec': 300,
      'disassembler.python': ' python3 ',
    });
    expect(settings.backend).toBe('binja');
    expect(settings.maxOpen).toBe(8);
    expect(settings.idleCloseSec).toBe(300);
    expect(settings.pythonPath).toBe('python3');
  });

  it('支持嵌套 disassembler 对象', () => {
    const settings = normalizeDisassemblerSettings({
      disassembler: { backend: 'ghidra', maxOpen: 2, idleCloseSec: 0 },
    });
    expect(settings).toMatchObject({ backend: 'ghidra', maxOpen: 2, idleCloseSec: 0 });
  });

  it('非法后端回落 auto', () => {
    expect(normalizeDisassemblerSettings({ 'disassembler.backend': 'nope' }).backend).toBe('auto');
    expect(normalizeDisassemblerSettings({ 'disassembler.backend': 7 }).backend).toBe('auto');
  });

  it('数值越界钳制，非法值回落默认', () => {
    expect(normalizeDisassemblerSettings({ 'disassembler.maxOpen': 0 }).maxOpen).toBe(1);
    expect(normalizeDisassemblerSettings({ 'disassembler.maxOpen': 999 }).maxOpen).toBe(64);
    expect(normalizeDisassemblerSettings({ 'disassembler.idleCloseSec': -10 }).idleCloseSec).toBe(0);
    expect(normalizeDisassemblerSettings({ 'disassembler.idleCloseSec': 999_999 }).idleCloseSec).toBe(
      86_400,
    );
    expect(normalizeDisassemblerSettings({ 'disassembler.maxOpen': '8' }).maxOpen).toBe(4);
  });

  it('none 表示关闭分析', () => {
    expect(normalizeDisassemblerSettings({ 'disassembler.backend': 'none' }).backend).toBe('none');
  });
});
