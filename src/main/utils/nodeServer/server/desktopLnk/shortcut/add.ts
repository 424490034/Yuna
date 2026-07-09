import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopAppShortcutList } from '../../../store/desktopLnk/shortcut';
import { InsertShortcutSqlData } from '../../../types/desktopLnk/ShortcutSql';
import { fieldVerify } from '../../../utils/fieldVerify';
import { registerTest } from '../../../../mainGlobalShortcut/registerTest';
import {
  registerAssignShortcut,
  registerCallback,
} from '../../../../mainGlobalShortcut';
import WindowClass from '../../../mainWindow';
import { BrowserWindow } from 'electron';

export type DesktopAppShortcutAddRequest = InsertShortcutSqlData & {
  // info 全局注册/软件内注册
  global?: number;
  // info 是否禁用
  open?: number;
  // info 联动自启动
  autoStart?: number;
  // info 联动启动次数
  autoStartCount?: number;
};

type DesktopAppShortcutAddProps = LogicFuncProps<
  void,
  DesktopAppShortcutAddRequest
>;

const filedInsertShortcut = z.object({
  type: z.string(),
  global: z.number().optional(),
  open: z.number().optional(),
  name: z.string(),
  shortcut: z.string(),
  autoStart: z.number().optional(),
  autoStartCount: z.number().optional(),
});

// info 查询
export default async (requestData: DesktopAppShortcutAddProps) => {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<DesktopAppShortcutAddRequest>(
    filedInsertShortcut,
    body,
  );

  // info 检查是否在数据库存在快捷键
  const isHaveShortcut = await DesktopAppShortcutList.insertVerifyHaveShortcut(
    body.shortcut,
    body.global,
  );

  if (isHaveShortcut) {
    throw '快捷键已被配置';
  }

  if (body.global === 1) {
    // info 全局快捷键 进行试注册
    const testRegister = registerTest(verifyData.shortcut);

    if (!testRegister) {
      throw '快捷键已被其他应用注册';
    }
  }

  const data = {
    ...verifyData,
    global: verifyData.global !== undefined ? verifyData.global : 1,
    open: verifyData.open !== undefined ? verifyData.open : 0,
    autoStart: verifyData.autoStart !== undefined ? verifyData.autoStart : 0,
    autoStartCount:
      verifyData.autoStartCount !== undefined ? verifyData.autoStartCount : 1,
  };

  const ids = await DesktopAppShortcutList.insertShortcut(data);

  if (ids) {
    const id = Array.isArray(ids) ? ids[0] : ids;
    const props = {
      shortcut: data.shortcut,
      registerCallback,
      name: data.name,
      id: id,
      mainWindow: WindowClass.mainWindow as BrowserWindow,
    };

    if (data.shortcut && data.open === 1 && data.global === 1) {
      // info 进行对应快捷键注册
      registerAssignShortcut(data.name, props);
    }
  }

  return 'success';
};
