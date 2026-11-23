/**
 * @jest-environment node
 */
import {
  BT_FILE_CAPABILITIES,
  BtFilePriorityUnsupportedError,
  assertBtFilePriority,
  assertFileSelectionWithinRange,
  isBtFileSelectionStatusAllowed,
  isBtFileTask,
  parseFileSelectionExpression,
} from '../btFileOptions';

describe('BT 文件选项', () => {
  it('将 select-file 表达式映射为去重升序序号', () => {
    expect(parseFileSelectionExpression('1-3,5')).toEqual([1, 2, 3, 5]);
    expect(parseFileSelectionExpression('3,1,3')).toEqual([1, 3]);
    expect(parseFileSelectionExpression('2-4')).toEqual([2, 3, 4]);
  });

  it('拒绝非法文件序号与区间', () => {
    const cases = ['', '0', '1,,a', '3-2', '1-', 'x'];
    for (const value of cases) {
      expect(() => parseFileSelectionExpression(value)).toThrow();
    }
  });

  it('校验文件序号不超过任务文件数量', () => {
    expect(() => assertFileSelectionWithinRange([1, 3], 3)).not.toThrow();
    expect(() => assertFileSelectionWithinRange([4], 3)).toThrow(
      '文件序号超出范围',
    );
    expect(() => assertFileSelectionWithinRange([1], 0)).toThrow(
      '任务文件列表尚未就绪',
    );
  });

  it('明确拒绝不支持的逐文件优先级', () => {
    expect(() => assertBtFilePriority(undefined)).not.toThrow();
    expect(() => assertBtFilePriority('normal')).not.toThrow();
    for (const priority of ['high', 'low', 'urgent']) {
      expect(() => assertBtFilePriority(priority)).toThrow(
        BtFilePriorityUnsupportedError,
      );
    }
    expect(BT_FILE_CAPABILITIES.priority).toBe(false);
    expect(BT_FILE_CAPABILITIES.selection).toBe(true);
    expect(BT_FILE_CAPABILITIES.skip).toBe(true);
  });

  it('判断可选状态与 BT 任务', () => {
    expect(isBtFileSelectionStatusAllowed('active')).toBe(true);
    expect(isBtFileSelectionStatusAllowed('waiting')).toBe(true);
    expect(isBtFileSelectionStatusAllowed('paused')).toBe(true);
    expect(isBtFileSelectionStatusAllowed('complete')).toBe(false);
    expect(isBtFileTask({ infoHash: 'abc' })).toBe(true);
    expect(isBtFileTask({ bittorrent: {} })).toBe(true);
    expect(isBtFileTask({})).toBe(false);
  });
});
