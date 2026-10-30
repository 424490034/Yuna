import { Notification, NotificationConstructorOptions } from 'electron';
import notifier from 'electron-notifications-win';
import { RESOURCES_PATH_ICON } from '../config/config';

notifier.config({
  spaceHeight: 20,
  icon: RESOURCES_PATH_ICON,
  autoClose: true,
  duration: 5000,
});

export function sendNotification({
  title,
  body,
}: NotificationConstructorOptions) {
  const notification = new Notification({
    title,
    body,
    icon: RESOURCES_PATH_ICON,
  });

  notification.show();
}

/** electron-notifications-win notify 返回的事件发射器（局部收窄，仅声明所需订阅能力） */
interface NotificationEmitter {
  on(event: 'click' | 'close', listener: (id: number) => void): unknown;
}

type WinNotification = {
  title: string;
  body: string;
  autoClose?: boolean;
  icon?: string;
  /** 通知点击回调（携带系统通知 id） */
  onClick?: (id: number) => void;
};

export function winNotification({
  title,
  body,
  autoClose = true,
  icon,
  onClick,
}: WinNotification) {
  // info notify 返回点击/关闭事件发射器，异常环境下可能缺失，安全降级
  const emitter = notifier.notify({
    title,
    body,
    autoClose,
    icon: icon || RESOURCES_PATH_ICON,
  }) as NotificationEmitter | undefined;
  // info 未传点击回调或发射器不可用时无需订阅
  if (!onClick || !emitter?.on) {
    return;
  }
  emitter.on('click', (id: number) => {
    onClick(id);
  });
}
