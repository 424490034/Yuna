import {
  CODE_CLI_LOADING_KEY,
  CODE_CLI_MENU_KEY,
  buildCodeCliMenuItems,
  createCodeCliLoadingItem,
  resolveCodeCliMenuChildren,
  withCodeCliMenuChildren,
} from '../codeCliMenu';
import { MacContextActionKeys } from '../../consts/contextMenu/contextMenuKeys';
import { MacDesktopMenus } from '../../consts/contextMenu/desktop';
import type { MacMenuItem } from '../../providers';

// info 构造已安装/未安装编码 CLI 配置
function makeConfigs(): Parameters<typeof buildCodeCliMenuItems>[0] {
  return {
    'claude-code': { installStatus: 'installed' },
    opencode: { installStatus: 'installed-system' },
    'not-installed': { installStatus: 'not-installed' },
  };
}

// info 构造项目列表
function makeProjects(): Parameters<typeof buildCodeCliMenuItems>[1] {
  return [
    { id: 1, projectName: 'alpha' },
    { id: 2, projectName: 'beta' },
  ];
}

describe('buildCodeCliMenuItems', () => {
  it('只保留已安装工具并生成直接打开与项目子项', () => {
    const items = buildCodeCliMenuItems(makeConfigs(), makeProjects());

    expect(items).toHaveLength(2);
    expect(items[0].key).toBe(`${CODE_CLI_MENU_KEY}-tool-claude-code`);
    expect(items[0].maxHeight).toBe(450);
    expect(items[0].children?.[0]).toMatchObject({
      label: '直接打开',
      action: MacContextActionKeys.OpenCodeCli,
      params: { toolId: 'claude-code' },
    });
    expect(items[0].children?.slice(1).map((item) => item.label)).toEqual([
      'alpha',
      'beta',
    ]);
    expect(items[0].children?.[1].params).toEqual({
      toolId: 'claude-code',
      projectId: 1,
    });
  });

  it('配置为空时返回空菜单', () => {
    expect(buildCodeCliMenuItems({}, [])).toEqual([]);
  });
});

describe('桌面菜单编码 CLI 项', () => {
  it('使用稳定 key 便于异步刷新时同步二级菜单', () => {
    const item = MacDesktopMenus.find(
      (menuItem) => menuItem.key === CODE_CLI_MENU_KEY,
    );

    expect(item?.label).toBe('编码 CLI');
  });
});

describe('resolveCodeCliMenuChildren', () => {
  it('未加载时返回加载占位项', () => {
    const children = resolveCodeCliMenuChildren(null);

    expect(children).toEqual([createCodeCliLoadingItem()]);
    expect(children[0].key).toBe(CODE_CLI_LOADING_KEY);
    expect(children[0].disabled).toBe(true);
  });

  it('已加载空列表时保持为空，不继续显示加载中', () => {
    expect(resolveCodeCliMenuChildren([])).toEqual([]);
  });
});

describe('withCodeCliMenuChildren', () => {
  it('替换编码 CLI 子项并补稳定 key', () => {
    const items: MacMenuItem[] = [{ label: '编码 CLI', children: [] }];
    const children: MacMenuItem[] = [{ label: 'Claude Code' }];

    const result = withCodeCliMenuChildren(items, children);

    expect(result[0].key).toBe(CODE_CLI_MENU_KEY);
    expect(result[0].children).toBe(children);
    expect(items[0].children).toEqual([]);
  });

  it('其他菜单项保持原对象', () => {
    const other: MacMenuItem = { label: '刷新' };
    const result = withCodeCliMenuChildren([other], []);

    expect(result[0]).toBe(other);
  });
});
