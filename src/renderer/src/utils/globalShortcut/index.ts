import { ShortcutSqlModel } from '../../../../main/utils/nodeServer/types/desktopLnk/ShortcutSql';
import { ShortcutStartMap } from '../../../../main/utils/nodeServer/types/desktopLnk/ShortcutStartMap';
import { throttle } from '../../../../main/utils/utils/throttle';
import { openDeskAppRequest } from '../../apis/contextMenu/desktopApp';
import { globalShortcutQuery } from '../../apis/shortcut';
import { ElectronToWebKeyMap } from '../../consts/keyBoardMap';
import { registerYuanFullScreen } from './shortcutMap';

// 动态存储按键组合及其对应的操作
const keyMapping = new Map<Set<string>, () => void>();

// 内置快捷键值列表
const shortcutStartMapValues = Object.values(ShortcutStartMap);

// 判断是否为软件内置快捷键
const isBuiltinShortcut = (name: string): boolean => {
  return shortcutStartMapValues.includes(name as ShortcutStartMap);
};

// 工具函数：从事件生成按键集合
const getKeySet = (event: KeyboardEvent): Set<string> => {
  const keys = new Set<string>();
  if (event.ctrlKey) keys.add('Ctrl');
  if (event.altKey) keys.add('Alt');
  if (event.shiftKey) keys.add('Shift');
  if (event.code === 'ControlLeft' || event.code === 'ControlRight') {
    return keys;
  }
  if (event.code === 'AltLeft' || event.code === 'AltRight') {
    return keys;
  }
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') {
    return keys;
  }
  keys.add(event.code); // 主键
  return keys;
};

// 检查两个按键集合是否相同
const areKeySetsEqual = (setA: Set<string>, setB: Set<string>): boolean => {
  if (setA.size !== setB.size) return false;

  // 比较时去掉空格
  const cleanSetA = new Set(Array.from(setA).map((key) => key.trim()));
  const cleanSetB = new Set(Array.from(setB).map((key) => key.trim()));

  for (const key of cleanSetA) {
    if (!cleanSetB.has(key)) return false;
  }
  return true;
};
// 注册按键组合
const registerKeyMapping = (combination: string[], action: () => void) => {
  const keySet = new Set(combination.map((key) => key)); // 转为小写，确保一致性
  keyMapping.set(keySet, action);
};

const convertPressedKeys = (
  pressedKeys: Set<string> | string[],
): Set<string> => {
  // 将 pressedKeys 转换为数组（如果它是 Set）
  const keyArray = Array.isArray(pressedKeys)
    ? pressedKeys
    : Array.from(pressedKeys);

  // 使用 electronToWebKeyMap 对每个按键进行映射，并返回 Set
  const mappedKeys = keyArray.map((key) => ElectronToWebKeyMap[key] || key); // 如果没有映射值，保留原始按键

  return new Set(mappedKeys); // 返回 Set
};

export async function globalShortcut() {
  const res = await globalShortcutQuery({
    global: 0,
    open: 1,
  });

  // 后端未就绪或查询失败时无返回数据，跳过快捷键注册
  const list = res?.data?.list ?? [];

  // 定义事件处理函数
  const handleKeyDown = (event: KeyboardEvent) => {
    const pressedKeys = getKeySet(event);

    // 遍历 keyMapping，匹配按键集合
    for (const [keySet, action] of keyMapping.entries()) {
      if (areKeySetsEqual(keySet, convertPressedKeys(pressedKeys))) {
        event.preventDefault(); // 阻止默认行为（可选）
        action(); // 执行对应操作
        break;
      }
    }
  };

  const registerKeyAction = (item: ShortcutSqlModel) => {
    // todo 内部定制快捷键 需要补充为全部内部快捷
    if (item.name === ShortcutStartMap.YuanFullScreen) {
      registerYuanFullScreen();
      return;
    }

    if (isBuiltinShortcut(item.name)) {
      return;
    }

    openDeskAppRequest({
      lnkPath: item.name,
    });
  };

  const throttleAction = throttle(registerKeyAction, 2000, {
    leading: true,
    trailing: true,
  });

  list.map((item) => {
    const registerKeys = item.shortcut.split('+');

    registerKeyMapping(registerKeys, () => {
      throttleAction(item);
    });
  });
  window.addEventListener('keydown', handleKeyDown);

  return () => {
    window.removeEventListener('keydown', handleKeyDown); // 移除键盘事件监听器
  };
}
