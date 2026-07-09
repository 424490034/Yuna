type GlobalMessageProps = {
  title: string;
  body: string;
  icon: string;
  callback?: () => void;
  href?: string;
};

/**
 * @function 全局消息通知
 * @param title 全局消息标题
 * @param body 全局消息内容
 * @param icon 图标
 * @param callback 回调函数
 * @param href 跳转地址
 */
export function globalMessage({
  title,
  body,
  icon,
  callback,
  href,
}: GlobalMessageProps) {
  const option = {
    title, // 通知标题
    body, // 内容
    icon, // 图标
    href, // 地址
  };

  // 创建通知并保存
  const hhwNotication = new window.Notification(option.title, option);

  // 当通知被点击时
  hhwNotication.onclick = function () {
    // TODO something...
    if (callback) {
      callback();
    } else {
      // const win = remote.getCurrentWindow();
      // win?.show();
    }
  };
}
