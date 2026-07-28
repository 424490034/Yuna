// info ChatShell 布局常量测试
import {
  SIDEBAR_PANE_MIN_WIDTH,
  SIDEBAR_PANE_MAX_WIDTH,
  SIDEBAR_PANE_DEFAULT_WIDTH,
  RIGHT_PANE_MIN_WIDTH,
  RIGHT_PANE_MAX_WIDTH,
  RIGHT_PANE_DEFAULT_WIDTH,
  CENTER_MIN_WIDTH,
  SIDEBAR_PANE_COLLAPSE_DRAG_THRESHOLD,
  RIGHT_PANE_CLOSE_DRAG_OVERSHOOT,
  CHAT_SHELL_STORAGE_KEYS,
} from '../paneLayout';

describe('paneLayout 常量', () => {
  describe('左侧面板宽度约束', () => {
    it('最小宽度应小于默认宽度', () => {
      expect(SIDEBAR_PANE_MIN_WIDTH).toBeLessThan(SIDEBAR_PANE_DEFAULT_WIDTH);
    });

    it('最大宽度应大于默认宽度', () => {
      expect(SIDEBAR_PANE_MAX_WIDTH).toBeGreaterThan(SIDEBAR_PANE_DEFAULT_WIDTH);
    });

    it('最小宽度应不小于 200', () => {
      expect(SIDEBAR_PANE_MIN_WIDTH).toBeGreaterThanOrEqual(200);
    });

    it('最大宽度应不超过 400', () => {
      expect(SIDEBAR_PANE_MAX_WIDTH).toBeLessThanOrEqual(400);
    });

    it('折叠阈值应为正数', () => {
      expect(SIDEBAR_PANE_COLLAPSE_DRAG_THRESHOLD).toBeGreaterThan(0);
    });
  });

  describe('右侧面板宽度约束', () => {
    it('最小宽度应小于默认宽度', () => {
      expect(RIGHT_PANE_MIN_WIDTH).toBeLessThan(RIGHT_PANE_DEFAULT_WIDTH);
    });

    it('最大宽度应大于默认宽度', () => {
      expect(RIGHT_PANE_MAX_WIDTH).toBeGreaterThan(RIGHT_PANE_DEFAULT_WIDTH);
    });

    it('最小宽度应不小于 255', () => {
      expect(RIGHT_PANE_MIN_WIDTH).toBeGreaterThanOrEqual(255);
    });

    it('关闭阈值应为正数', () => {
      expect(RIGHT_PANE_CLOSE_DRAG_OVERSHOOT).toBeGreaterThan(0);
    });
  });

  describe('中心区域', () => {
    it('最小宽度应不小于 360', () => {
      expect(CENTER_MIN_WIDTH).toBeGreaterThanOrEqual(360);
    });
  });

  describe('存储键', () => {
    it('应包含 sidebarWidth 键', () => {
      expect(CHAT_SHELL_STORAGE_KEYS.sidebarWidth).toBeTruthy();
    });

    it('应包含 sidebarOpen 键', () => {
      expect(CHAT_SHELL_STORAGE_KEYS.sidebarOpen).toBeTruthy();
    });

    it('应包含 rightPaneWidth 键', () => {
      expect(CHAT_SHELL_STORAGE_KEYS.rightPaneWidth).toBeTruthy();
    });

    it('应包含 rightPaneOpen 键', () => {
      expect(CHAT_SHELL_STORAGE_KEYS.rightPaneOpen).toBeTruthy();
    });
  });
});
