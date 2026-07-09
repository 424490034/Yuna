/* eslint quote-props: ["error", "always"] */
/**
 * 应用程序协议映射配置
 * 定义了自定义协议与应用内部事件的映射关系
 * 用于处理外部协议调用，如从浏览器或其他应用启动下载任务
 */
export default {
  'task-list': 'application:task-list', // 任务列表协议
  'new-task': 'application:new-task', // 新建任务协议
  'new-bt-task': 'application:new-bt-task', // 新建BT任务协议
  'pause-all-task': 'application:pause-all-task', // 暂停所有任务协议
  'resume-all-task': 'application:resume-all-task', // 恢复所有任务协议
  'reveal-in-folder': 'application:reveal-in-folder', // 在文件夹中显示协议
  'preferences': 'application:preferences', // 偏好设置协议
  'about': 'application:about' // 关于页面协议
}
