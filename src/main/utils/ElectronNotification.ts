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

type WinNotification = {
  title: string;
  body: string;
  autoClose?: boolean;
  icon?: string;
};

export function winNotification({
  title,
  body,
  autoClose = true,
  icon,
}: WinNotification) {
  notifier.notify({
    title,
    body,
    autoClose,
    icon: icon || RESOURCES_PATH_ICON,
  });
}
