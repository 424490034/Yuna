import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopAppShortcutList } from '../../../store/desktopLnk/shortcut';
import { fieldVerify } from '../../../utils/fieldVerify';
import { EditShortcutSqlData } from '../../../types/desktopLnk/ShortcutSql';
import { removeShortcut } from '../../../../mainGlobalShortcut/removeShortcut';
import {
  registerAssignShortcut,
  registerCallback,
} from '../../../../mainGlobalShortcut';
import WindowClass from '../../../mainWindow';
import { BrowserWindow } from 'electron';
import { registerTest } from '../../../../mainGlobalShortcut/registerTest';

export type DesktopAppShortcutEditRequest = EditShortcutSqlData;

type DesktopAppShortcutEditProps = LogicFuncProps<
  void,
  DesktopAppShortcutEditRequest
>;

const filedEditShortcut = z.object({
  id: z.number(),
  type: z.string().optional(),
  global: z.number().optional(),
  open: z.number().optional(),
  name: z.string().optional(),
  shortcut: z.string().optional(),
  autoStart: z.number().optional(),
  autoStartCount: z.number().optional(),
});

// info 查询
export default async (requestData: DesktopAppShortcutEditProps) => {
  const {
    requestBody: { body },
  } = requestData;

  const info = await DesktopAppShortcutList.detail({ id: body.id });

  const verifyData = fieldVerify<DesktopAppShortcutEditRequest>(
    filedEditShortcut,
    body,
  );

  const newData = {
    ...info,
    ...verifyData,
  };

  const props = {
    shortcut: newData.shortcut,
    registerCallback,
    name: newData.name,
    id: newData.id,
    mainWindow: WindowClass.mainWindow as BrowserWindow,
  };

  // info 编辑前 判断原快捷方式和新快捷方式一样 且新快捷方式并未被注册
  // info 原快捷方式为全局注册且注册成功
  if (
    info.registerStatus === 1 &&
    info.shortcut &&
    info.global === 1 &&
    info.open === 1
  ) {
    if (verifyData.shortcut && verifyData.shortcut !== info.shortcut) {
      // info 全局快捷键 进行试注册
      const testRegister = registerTest(verifyData.shortcut);

      if (!testRegister) {
        throw '快捷键已被其他应用注册';
      }
    }

    // info 禁用或删除快捷键 默认移除快捷方式
    if (newData.open === 0) {
      removeShortcut(info.shortcut);
    }

    const isGlobal = newData.global === 1 && newData.open === 1;

    // info 进行重新注册
    if (isGlobal && newData.shortcut) {
      // info 重新注册前 移除原有注册
      removeShortcut(info.shortcut);

      // info 进行对应快捷键注册
      registerAssignShortcut(newData.name, props);
    }
  } else if (
    info.open === 0 &&
    newData.shortcut &&
    newData.open === 1 &&
    newData.global === 1
  ) {
    // info 进行对应快捷键注册
    registerAssignShortcut(newData.name, props);
  }

  await DesktopAppShortcutList.editShortcut(verifyData);

  return 'success';
};
