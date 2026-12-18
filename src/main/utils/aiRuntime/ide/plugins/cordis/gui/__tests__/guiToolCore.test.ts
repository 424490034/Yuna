/**
 * @jest-environment node
 */
/**
 * guiToolCore 单元测试：无障碍树解析、查询、坐标换算与快照 TTL 存储语义。
 */
import {
  clampCropRegion,
  DEFAULT_GUI_SNAPSHOT_TTL_MS,
  GuiSnapshotStore,
  GuiToolError,
  mapWindowBoundsToScreenshot,
  mapZoomPointToScreenshot,
  matchesElementQuery,
  parseAccessibilityTree,
  resolveGuiSnapshotTtlMs,
  splitQueryTerms,
  type GuiBounds,
  type GuiZoomRecord,
} from '../guiToolCore';

/** 按原生格式构造一行无障碍树文本 */
function treeLine(id: string, controlType: string, tail = ''): string {
  return `- [${id}] ${controlType}${tail ? ` ${tail}` : ''}`;
}

describe('resolveGuiSnapshotTtlMs', () => {
  const originalTtl = process.env.YUNA_GUI_SNAPSHOT_TTL_MS;

  afterEach(() => {
    if (originalTtl === undefined) {
      delete process.env.YUNA_GUI_SNAPSHOT_TTL_MS;
    } else {
      process.env.YUNA_GUI_SNAPSHOT_TTL_MS = originalTtl;
    }
  });

  it('默认返回 300 秒', () => {
    delete process.env.YUNA_GUI_SNAPSHOT_TTL_MS;
    expect(resolveGuiSnapshotTtlMs()).toBe(DEFAULT_GUI_SNAPSHOT_TTL_MS);
    expect(DEFAULT_GUI_SNAPSHOT_TTL_MS).toBe(300_000);
  });

  it('显式配置优先于环境变量', () => {
    process.env.YUNA_GUI_SNAPSHOT_TTL_MS = '120000';
    expect(resolveGuiSnapshotTtlMs(45_000)).toBe(45_000);
  });

  it('配置非法时回退环境变量，环境变量非法时回退默认值', () => {
    process.env.YUNA_GUI_SNAPSHOT_TTL_MS = '180000';
    expect(resolveGuiSnapshotTtlMs(0)).toBe(180_000);
    expect(resolveGuiSnapshotTtlMs(-10)).toBe(180_000);
    process.env.YUNA_GUI_SNAPSHOT_TTL_MS = 'not-a-number';
    expect(resolveGuiSnapshotTtlMs(Number.NaN)).toBe(DEFAULT_GUI_SNAPSHOT_TTL_MS);
  });
});

describe('parseAccessibilityTree', () => {
  it('解析名称、状态标记、值与 bounds', () => {
    const tree = [
      treeLine('native-1', 'Window', 'focused "永中演示文稿 - 演示1" automationId="win1" bounds=[10,20,1280,720]'),
      treeLine(
        'native-2',
        'Edit',
        'valueWritable=full "标题" = "英伦古典花园" placeholder="请输入标题" helpText="标题框" bounds=[100.5,-3,400.25,50]',
      ),
      treeLine('native-3', 'Button', 'disabled selected=false "保存 \\"副本\\"" bounds=[0,0,80,24]'),
      treeLine('native-4', 'Text', '= "未命名值"'),
      treeLine('native-5', 'Slider', 'valueWritable=range = unavailable'),
    ].join('\n');
    let count = 0;
    const elements = parseAccessibilityTree(tree, 's1', () => {
      count += 1;
      return `e${count}`;
    });
    expect(elements).toHaveLength(5);
    expect(elements[0]).toEqual({
      token: 'e1',
      providerElementId: 'native-1',
      snapshotKey: 's1',
      controlType: 'Window',
      name: '永中演示文稿 - 演示1',
      bounds: { x: 10, y: 20, width: 1280, height: 720 },
      searchText: 'window 永中演示文稿 - 演示1 ',
    });
    expect(elements[1].name).toBe('标题');
    expect(elements[1].bounds).toEqual({ x: 100.5, y: -3, width: 400.25, height: 50 });
    expect(elements[1].searchText).toContain('英伦古典花园');
    expect(elements[2].name).toBe('保存 "副本"');
    // 无名称时不应把值误当成名称
    expect(elements[3].name).toBe('');
    expect(elements[3].searchText).toContain('未命名值');
    expect(elements[4].name).toBe('');
    expect(elements[4].bounds).toBeUndefined();
    expect(elements[4].searchText).toBe('slider  ');
  });

  it('跳过无法解析的占位行与空输入', () => {
    expect(parseAccessibilityTree('', 's1', () => 'e1')).toEqual([]);
    const tree = [
      '  [One child could not be read.]',
      '- [Child list incomplete.]',
      treeLine('native-9', 'Button', 'disabled "确定"'),
    ].join('\r\n');
    const elements = parseAccessibilityTree(tree, 's2', () => 'e9');
    expect(elements).toHaveLength(1);
    expect(elements[0].providerElementId).toBe('native-9');
    expect(elements[0].name).toBe('确定');
  });
});

describe('元素查询匹配', () => {
  it('拆分查询文本为小写关键词', () => {
    expect(splitQueryTerms('  花园   Title ')).toEqual(['花园', 'title']);
    expect(splitQueryTerms(undefined)).toEqual([]);
    expect(splitQueryTerms('')).toEqual([]);
  });

  it('全部关键词命中才匹配，空关键词匹配全部', () => {
    const elements = parseAccessibilityTree(treeLine('a', 'Button', '"Insert Slide 插入幻灯片"'), 's1', () => 'e1');
    const element = elements[0];
    expect(matchesElementQuery(element, splitQueryTerms('insert 幻灯片'))).toBe(true);
    expect(matchesElementQuery(element, splitQueryTerms('insert title'))).toBe(false);
    expect(matchesElementQuery(element, [])).toBe(true);
  });
});

describe('坐标换算', () => {
  it('窗口边界按比例映射到截图像素坐标并裁剪负值', () => {
    const windowBounds: GuiBounds = { x: 100, y: 50, width: 1000, height: 500 };
    const mapped = mapWindowBoundsToScreenshot(
      { x: 100, y: 50, width: 500, height: 250 },
      windowBounds,
      2000,
      1000,
    );
    expect(mapped).toEqual({ x: 0, y: 0, width: 1000, height: 500 });
    const partial = mapWindowBoundsToScreenshot(
      { x: 90, y: 40, width: 20, height: 20 },
      windowBounds,
      2000,
      1000,
    );
    expect(partial).toEqual({ x: 0, y: 0, width: 40, height: 40 });
  });

  it('clampCropRegion 限制在原图内，完全越界抛结构化错误', () => {
    expect(clampCropRegion({ x: -20, y: 10, width: 40, height: 30 }, 100, 100)).toEqual({
      x: 0,
      y: 10,
      width: 20,
      height: 30,
    });
    expect(clampCropRegion({ x: 80, y: 80, width: 100, height: 100 }, 100, 100)).toEqual({
      x: 80,
      y: 80,
      width: 20,
      height: 20,
    });
    expect(() => clampCropRegion({ x: 100, y: 0, width: 10, height: 10 }, 100, 100)).toThrow(GuiToolError);
    expect(() => clampCropRegion({ x: 10, y: 10, width: 0, height: 10 }, 100, 100)).toThrow(/INVALID_REGION/u);
  });

  it('zoom 输出坐标换算回原截图像素并给出比例', () => {
    const zoom: GuiZoomRecord = {
      zoomId: 'z1',
      appHandle: 'app',
      windowId: 'w1',
      expiresAt: 1000,
      screenshot: {
        pixelWidth: 2000,
        pixelHeight: 1000,
        bounds: { x: 0, y: 0, width: 1000, height: 500 },
      },
      crop: { x: 500, y: 300, width: 400, height: 200 },
      output: { width: 800, height: 400 },
    };
    expect(mapZoomPointToScreenshot(zoom, 200, 100)).toEqual({
      x: 600,
      y: 350,
      scaleX: 0.5,
      scaleY: 0.5,
    });
  });
});

describe('GuiSnapshotStore', () => {
  it('按会话创建快照并连续分配元素 token', () => {
    const store = new GuiSnapshotStore(1000);
    const agent = {};
    const first = store.createSnapshot(agent, {
      appHandle: 'app-1',
      windowId: 'win-1',
      providerSnapshotId: 'native-s1',
      tree: [treeLine('n1', 'Button', '"保存"'), treeLine('n2', 'Edit', '"标题"')].join('\n'),
      now: 1000,
    });
    expect(first.snapshot.key).toBe('s1');
    expect(first.snapshot.expiresAt).toBe(2000);
    expect(first.elements.map((element) => element.token)).toEqual(['e1', 'e2']);
    const second = store.createSnapshot(agent, {
      appHandle: 'app-1',
      windowId: 'win-1',
      providerSnapshotId: 'native-s2',
      tree: treeLine('n3', 'Button', '"关闭"'),
      now: 1500,
    });
    expect(second.snapshot.key).toBe('s2');
    expect(second.elements[0].token).toBe('e3');
    expect(store.latestSnapshot(agent)?.key).toBe('s2');
    expect(store.resolveElement(agent, 'e1', 1200).element.name).toBe('保存');
  });

  it('跨会话隔离，未知 token 抛 UNKNOWN_ELEMENT', () => {
    const store = new GuiSnapshotStore(1000);
    const agentA = {};
    const agentB = {};
    store.createSnapshot(agentA, {
      appHandle: 'app-1',
      providerSnapshotId: 'native-s1',
      tree: treeLine('n1', 'Button', '"保存"'),
      now: 1000,
    });
    expect(() => store.resolveElement(agentB, 'e1', 1000)).toThrow(/UNKNOWN_ELEMENT/u);
    expect(store.latestSnapshot(agentB)).toBeUndefined();
  });

  it('过期快照抛 STALE_SNAPSHOT 并回收其元素 token', () => {
    const store = new GuiSnapshotStore(500);
    const agent = {};
    store.createSnapshot(agent, {
      appHandle: 'app-1',
      providerSnapshotId: 'native-s1',
      tree: treeLine('n1', 'Button', '"保存"'),
      now: 1000,
    });
    expect(store.resolveElement(agent, 'e1', 1500).element.providerElementId).toBe('n1');
    expect(() => store.resolveElement(agent, 'e1', 1501)).toThrow(/STALE_SNAPSHOT/u);
    expect(() => store.resolveElement(agent, 'e1', 1501)).toThrow(/UNKNOWN_ELEMENT/u);
    expect(store.latestSnapshot(agent)).toBeUndefined();
  });

  it('dropSnapshot 清理指定快照与元素', () => {
    const store = new GuiSnapshotStore(1000);
    const agent = {};
    store.createSnapshot(agent, {
      appHandle: 'app-1',
      providerSnapshotId: 'native-s1',
      tree: [treeLine('n1', 'Button', '"打开"'), treeLine('n2', 'Button', '"关闭"')].join('\n'),
      now: 1000,
    });
    store.dropSnapshot(agent, 's1');
    expect(() => store.resolveElement(agent, 'e1', 1000)).toThrow(/UNKNOWN_ELEMENT/u);
    expect(() => store.resolveElement(agent, 'e2', 1000)).toThrow(/UNKNOWN_ELEMENT/u);
    // 移除不存在的快照应静默忽略
    store.dropSnapshot(agent, 's1');
  });

  it('zoom 记录按 TTL 校验并隔离会话', () => {
    const store = new GuiSnapshotStore(1000);
    const agent = {};
    const other = {};
    const zoom = store.createZoom(agent, {
      appHandle: 'app-1',
      windowId: 'win-1',
      screenshot: {
        pixelWidth: 800,
        pixelHeight: 600,
        bounds: { x: 0, y: 0, width: 800, height: 600 },
      },
      crop: { x: 100, y: 100, width: 200, height: 100 },
      output: { width: 400, height: 200 },
      now: 2000,
    });
    expect(zoom.zoomId).toBe('z1');
    expect(zoom.expiresAt).toBe(3000);
    expect(store.resolveZoom(agent, 'z1', 2500).crop.width).toBe(200);
    expect(() => store.resolveZoom(other, 'z1', 2500)).toThrow(/UNKNOWN_ZOOM/u);
    expect(() => store.resolveZoom(agent, 'z1', 3001)).toThrow(/STALE_SNAPSHOT/u);
    expect(() => store.resolveZoom(agent, 'z1', 3001)).toThrow(/UNKNOWN_ZOOM/u);
  });
});
