import {
  PET_BUBBLE_RESERVED_PX,
  PET_WINDOW_MIN_WIDTH_PX,
  PET_WINDOW_H_PADDING_PX,
  PET_BOARD_PANEL,
  PET_TASKS_PANEL,
  petWindowSize,
  clampWindowPoint,
  petPointToWindowPoint,
  windowPointToPetPoint,
  buildPetWindowBounds,
  detectWindowEdge,
  detectOuterWindowEdge,
  planBoardLayout,
  planTasksLayout,
} from '../petWindowGeometry';

/** 固定工作区（1920x1080 @ 0,0） */
const WORK_AREA = { x: 0, y: 0, width: 1920, height: 1080 };

describe('petWindowGeometry', () => {
  describe('petWindowSize', () => {
    it('宠物模式窗口宽含水平余量、高含顶部预留区', () => {
      const { width, height } = petWindowSize(260);
      expect(width).toBe(260 + PET_WINDOW_H_PADDING_PX * 2);
      expect(height).toBe(260 + PET_BUBBLE_RESERVED_PX);
    });

    it('小尺寸宠物窗口不低于最小宽度', () => {
      const { width } = petWindowSize(40);
      expect(width).toBe(PET_WINDOW_MIN_WIDTH_PX);
    });
  });

  describe('clampWindowPoint', () => {
    it('窗口完整落在工作区内', () => {
      const point = clampWindowPoint(100, 100, 300, 400, WORK_AREA);
      expect(point).toEqual({ x: 100, y: 100 });
    });

    it('越界右/下夹取回工作区', () => {
      const point = clampWindowPoint(99999, 99999, 300, 400, WORK_AREA);
      expect(point.x).toBe(1920 - 300);
      expect(point.y).toBe(1080 - 400);
    });

    it('负坐标夹取回工作区原点', () => {
      const point = clampWindowPoint(-500, -500, 300, 400, WORK_AREA);
      expect(point).toEqual({ x: 0, y: 0 });
    });

    it('偏移工作区（非主屏原点）正确换算', () => {
      const area = { x: 100, y: 50, width: 800, height: 600 };
      const point = clampWindowPoint(0, 0, 300, 400, area);
      expect(point).toEqual({ x: 100, y: 50 });
    });
  });

  describe('petPointToWindowPoint / windowPointToPetPoint', () => {
    it('互逆换算', () => {
      const win = petPointToWindowPoint(1200, 800, 260);
      const pet = windowPointToPetPoint(win.x, win.y, 260);
      expect(pet.x).toBeCloseTo(1200);
      expect(pet.y).toBeCloseTo(800);
    });

    it('宠物水平居中于窗口（偏移为余量一半）', () => {
      const { width } = petWindowSize(260);
      const win = petPointToWindowPoint(1000, 800, 260);
      expect(win.x).toBe(1000 - (width - 260) / 2);
      expect(win.y).toBe(800 - PET_BUBBLE_RESERVED_PX);
    });
  });

  describe('buildPetWindowBounds', () => {
    it('构建完整边界并 clamp 出界位置', () => {
      const bounds = buildPetWindowBounds(99999, 99999, 260, WORK_AREA);
      const { width, height } = petWindowSize(260);
      expect(bounds.width).toBe(width);
      expect(bounds.height).toBe(height);
      expect(bounds.x).toBe(1920 - width);
      expect(bounds.y).toBe(1080 - height);
    });
  });

  describe('detectWindowEdge', () => {
    it('窗口贴左缘判定 left', () => {
      expect(detectWindowEdge(0, 400, WORK_AREA)).toBe('left');
    });

    it('窗口贴右缘判定 right', () => {
      expect(detectWindowEdge(1920 - 400, 400, WORK_AREA)).toBe('right');
    });

    it('离缘 1px 内仍判定贴边（容差）', () => {
      expect(detectWindowEdge(1, 400, WORK_AREA)).toBe('left');
      expect(detectWindowEdge(1920 - 400 - 1, 400, WORK_AREA)).toBe('right');
    });

    it('非贴边返回 null', () => {
      expect(detectWindowEdge(500, 400, WORK_AREA)).toBeNull();
    });
  });

  describe('detectOuterWindowEdge', () => {
    /** 主屏（1920x1040 @ 0,0） */
    const primary = { x: 0, y: 0, width: 1920, height: 1040 };
    /** 右侧副屏（1920x1040 @ 1920,0） */
    const right = { x: 1920, y: 0, width: 1920, height: 1040 };

    it('单屏左右外缘判定吸附', () => {
      expect(detectOuterWindowEdge({ x: 0, y: 200, width: 340, height: 540 }, primary, [])).toBe(
        'left',
      );
      expect(
        detectOuterWindowEdge({ x: 1920 - 340, y: 200, width: 340, height: 540 }, primary, []),
      ).toBe('right');
    });

    it('相邻显示器接缝不吸附（主屏右缘 / 副屏左缘）', () => {
      expect(
        detectOuterWindowEdge({ x: 1920 - 340, y: 200, width: 340, height: 540 }, primary, [right]),
      ).toBeNull();
      expect(
        detectOuterWindowEdge({ x: 1920, y: 200, width: 340, height: 540 }, right, [primary]),
      ).toBeNull();
    });

    it('虚拟桌面最外侧外缘仍吸附', () => {
      expect(
        detectOuterWindowEdge({ x: 0, y: 200, width: 340, height: 540 }, primary, [right]),
      ).toBe('left');
      expect(
        detectOuterWindowEdge({ x: 3840 - 340, y: 200, width: 340, height: 540 }, right, [primary]),
      ).toBe('right');
    });

    it('接缝侧垂直不重叠时按外缘吸附', () => {
      /** 主屏下方的副屏（接缝垂直错开） */
      const lower = { x: 1920, y: 1200, width: 1920, height: 1040 };
      expect(
        detectOuterWindowEdge({ x: 1920, y: 1300, width: 340, height: 540 }, lower, [primary]),
      ).toBe('left');
    });

    it('非贴边位置不吸附', () => {
      expect(
        detectOuterWindowEdge({ x: 600, y: 200, width: 340, height: 540 }, primary, [right]),
      ).toBeNull();
    });
  });

  describe('planBoardLayout', () => {
    /** 屏幕中下方的宠物（头顶空间充足且远离左右缘） */
    const petBottomCenter = { x: 830, y: 700, width: 260, height: 260 };
    /** 靠上居中的宠物（头顶放不下，脚下/左右可用） */
    const petTopCenter = { x: 830, y: 8, width: 260, height: 260 };

    it('头顶空间充足时看板在宠物上方且不相交', () => {
      const plan = planBoardLayout(petBottomCenter, WORK_AREA);
      const boardRect = {
        x: plan.window.x + plan.board.x,
        y: plan.window.y + plan.board.y,
        width: PET_BOARD_PANEL.width,
        height: PET_BOARD_PANEL.height,
      };
      const petRect = {
        x: plan.window.x + plan.pet.x,
        y: plan.window.y + plan.pet.y,
        width: 260,
        height: 260,
      };
      expect(boardRect.y + boardRect.height).toBeLessThanOrEqual(petRect.y);
      expect(rectsIntersect(boardRect, petRect)).toBe(false);
    });

    it('头顶放不下时回退左右或脚下且不相交', () => {
      const plan = planBoardLayout(petTopCenter, WORK_AREA);
      const boardRect = {
        x: plan.window.x + plan.board.x,
        y: plan.window.y + plan.board.y,
        width: PET_BOARD_PANEL.width,
        height: PET_BOARD_PANEL.height,
      };
      const petRect = {
        x: plan.window.x + plan.pet.x,
        y: plan.window.y + plan.pet.y,
        width: 260,
        height: 260,
      };
      expect(rectsIntersect(boardRect, petRect)).toBe(false);
    });

    it('窗口完整容纳宠物与看板（两者均不出窗口）', () => {
      const plan = planBoardLayout(petBottomCenter, WORK_AREA);
      expect(plan.pet.x).toBeGreaterThanOrEqual(0);
      expect(plan.pet.y).toBeGreaterThanOrEqual(0);
      expect(plan.pet.x + 260).toBeLessThanOrEqual(plan.window.width);
      expect(plan.pet.y + 260).toBeLessThanOrEqual(plan.window.height);
      expect(plan.board.x).toBeGreaterThanOrEqual(0);
      expect(plan.board.y).toBeGreaterThanOrEqual(0);
      expect(plan.board.x + PET_BOARD_PANEL.width).toBeLessThanOrEqual(plan.window.width);
      expect(plan.board.y + PET_BOARD_PANEL.height).toBeLessThanOrEqual(plan.window.height);
    });

    it('窗口 clamp 到工作区内', () => {
      const plan = planBoardLayout(petBottomCenter, WORK_AREA);
      expect(plan.window.x).toBeGreaterThanOrEqual(WORK_AREA.x);
      expect(plan.window.y).toBeGreaterThanOrEqual(WORK_AREA.y);
      expect(plan.window.x + plan.window.width).toBeLessThanOrEqual(WORK_AREA.x + WORK_AREA.width);
      expect(plan.window.y + plan.window.height).toBeLessThanOrEqual(WORK_AREA.y + WORK_AREA.height);
    });
  });

  describe('planTasksLayout', () => {
    /** 屏幕中下方的宠物（头顶空间充足） */
    const petBottomCenter = { x: 830, y: 700, width: 260, height: 260 };
    /** 靠上居中的宠物（头顶放不下） */
    const petTopCenter = { x: 830, y: 8, width: 260, height: 260 };

    it('任务面板在宠物上方且不相交，窗口完整容纳', () => {
      const plan = planTasksLayout(petBottomCenter, WORK_AREA);
      expect(plan.pet.x).toBeGreaterThanOrEqual(0);
      expect(plan.pet.y).toBeGreaterThanOrEqual(0);
      expect(plan.pet.x + 260).toBeLessThanOrEqual(plan.window.width);
      expect(plan.pet.y + 260).toBeLessThanOrEqual(plan.window.height);
      expect(plan.board.x).toBeGreaterThanOrEqual(0);
      expect(plan.board.y).toBeGreaterThanOrEqual(0);
      expect(plan.board.x + PET_TASKS_PANEL.width).toBeLessThanOrEqual(plan.window.width);
      expect(plan.board.y + PET_TASKS_PANEL.height).toBeLessThanOrEqual(plan.window.height);
      const panelRect = {
        x: plan.window.x + plan.board.x,
        y: plan.window.y + plan.board.y,
        width: PET_TASKS_PANEL.width,
        height: PET_TASKS_PANEL.height,
      };
      const petRect = {
        x: plan.window.x + plan.pet.x,
        y: plan.window.y + plan.pet.y,
        width: 260,
        height: 260,
      };
      expect(rectsIntersect(panelRect, petRect)).toBe(false);
    });

    it('头顶放不下时回退左右或脚下且不相交', () => {
      const plan = planTasksLayout(petTopCenter, WORK_AREA);
      const panelRect = {
        x: plan.window.x + plan.board.x,
        y: plan.window.y + plan.board.y,
        width: PET_TASKS_PANEL.width,
        height: PET_TASKS_PANEL.height,
      };
      const petRect = {
        x: plan.window.x + plan.pet.x,
        y: plan.window.y + plan.pet.y,
        width: 260,
        height: 260,
      };
      expect(rectsIntersect(panelRect, petRect)).toBe(false);
    });

    it('窗口 clamp 到工作区内', () => {
      const plan = planTasksLayout(petBottomCenter, WORK_AREA);
      expect(plan.window.x).toBeGreaterThanOrEqual(WORK_AREA.x);
      expect(plan.window.y).toBeGreaterThanOrEqual(WORK_AREA.y);
      expect(plan.window.x + plan.window.width).toBeLessThanOrEqual(WORK_AREA.x + WORK_AREA.width);
      expect(plan.window.y + plan.window.height).toBeLessThanOrEqual(WORK_AREA.y + WORK_AREA.height);
    });

    it.each([
      {
        name: '1920x1080 默认右下角',
        workArea: { x: 0, y: 0, width: 1920, height: 1080 },
        pet: { x: 1620, y: 772, width: 260, height: 260 },
      },
      {
        name: '1366x728 默认右下角（小屏）',
        workArea: { x: 0, y: 0, width: 1366, height: 728 },
        pet: { x: 1066, y: 460, width: 260, height: 260 },
      },
      {
        name: '左上角宠物',
        workArea: { x: 0, y: 0, width: 1920, height: 1080 },
        pet: { x: 8, y: 8, width: 260, height: 260 },
      },
      {
        name: '左下角宠物',
        workArea: { x: 0, y: 0, width: 1920, height: 1080 },
        pet: { x: 8, y: 772, width: 260, height: 260 },
      },
    ])('$name：面板与宠物均完整落在窗口内且不相交', ({ workArea, pet }) => {
      const plan = planTasksLayout(pet, workArea);
      const panelRect = {
        x: plan.window.x + plan.board.x,
        y: plan.window.y + plan.board.y,
        width: PET_TASKS_PANEL.width,
        height: PET_TASKS_PANEL.height,
      };
      const petRect = {
        x: plan.window.x + plan.pet.x,
        y: plan.window.y + plan.pet.y,
        width: pet.width,
        height: pet.height,
      };
      expect(plan.pet.x).toBeGreaterThanOrEqual(0);
      expect(plan.pet.y).toBeGreaterThanOrEqual(0);
      expect(plan.board.x).toBeGreaterThanOrEqual(0);
      expect(plan.board.y).toBeGreaterThanOrEqual(0);
      expect(plan.board.x + PET_TASKS_PANEL.width).toBeLessThanOrEqual(plan.window.width);
      expect(plan.board.y + PET_TASKS_PANEL.height).toBeLessThanOrEqual(plan.window.height);
      expect(plan.window.x).toBeGreaterThanOrEqual(workArea.x);
      expect(plan.window.y).toBeGreaterThanOrEqual(workArea.y);
      expect(plan.window.x + plan.window.width).toBeLessThanOrEqual(workArea.x + workArea.width);
      expect(plan.window.y + plan.window.height).toBeLessThanOrEqual(workArea.y + workArea.height);
      expect(panelRect.x).toBeGreaterThanOrEqual(workArea.x);
      expect(panelRect.y).toBeGreaterThanOrEqual(workArea.y);
      expect(panelRect.x + panelRect.width).toBeLessThanOrEqual(workArea.x + workArea.width);
      expect(panelRect.y + panelRect.height).toBeLessThanOrEqual(workArea.y + workArea.height);
      expect(rectsIntersect(panelRect, petRect)).toBe(false);
    });
  });
});

/** 判定两矩形相交（测试辅助） */
function rectsIntersect(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
