import {
  getHiddenByDefault,
  hiddenMyComputer,
  showMyComputer,
} from '../../myComputerIcon';

export async function getComputerTray(): Promise<
  Electron.MenuItemConstructorOptions[]
> {
  const hiddenByDefault = await getHiddenByDefault();

  if (hiddenByDefault === '-1') {
    return [
      {
        type: 'separator',
      },
    ];
  }
  const isOpen = hiddenByDefault === '0x0';

  return [
    {
      type: 'checkbox',
      label: '在我的电脑中展示',
      checked: isOpen,
      click: async function () {
        const hiddenByDefault = await getHiddenByDefault();
        const isOpen = hiddenByDefault === '0x0';
        if (isOpen) {
          hiddenMyComputer();
        } else {
          showMyComputer();
        }
      },
    },
    {
      type: 'separator',
    },
  ];
}
