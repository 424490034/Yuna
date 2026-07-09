import { EventEmitter } from 'node:events';
import { app } from 'electron';
import is from 'electron-is';
import { aria2Logger } from '../../logger';

import protocolMap from '../configs/protocol';
// import { ADD_TASK_TYPE } from '../shared/constants';

/**
 * 协议管理器
 * 负责处理自定义协议的注册和URL处理，支持magnet、thunder、mo等协议
 * 继承EventEmitter以支持事件通信
 */
export default class ProtocolManager extends EventEmitter {
  /** 管理器配置选项 */
  options: Record<string, unknown>;
  /** 支持的协议配置 */
  protocols: Record<string, boolean>;

  /**
   * 构造函数
   * @param options 配置选项，包含协议启用状态
   */
  constructor(options: { protocols?: Record<string, boolean> } = {}) {
    super();
    this.options = options;

    // package.json:build.protocols[].schemes[]
    // options.protocols: { 'magnet': true, 'thunder': false }
    this.protocols = {
      mo: true, // mo协议默认启用
      motrix: true, // motrix协议默认启用
      ...options.protocols, // 合并用户配置的协议
    };

    this.init();
  }

  /**
   * 初始化协议管理器
   * 设置协议处理程序
   */
  init() {
    const { protocols } = this;
    this.setup(protocols);
  }

  /**
   * 设置协议处理程序
   * 在生产环境中注册或移除协议处理程序
   * @param protocols 协议配置对象
   */
  setup(protocols: Record<string, boolean> = {}) {
    // 开发环境或Mac App Store版本跳过协议注册
    if (is.dev() || is.mas()) {
      return;
    }

    // 遍历协议配置，注册或移除协议处理程序
    Object.keys(protocols).forEach((protocol) => {
      const enabled = protocols[protocol];
      if (enabled) {
        // 如果协议启用且未注册，则注册为默认协议客户端
        if (!app.isDefaultProtocolClient(protocol)) {
          app.setAsDefaultProtocolClient(protocol);
        }
      } else {
        // 如果协议禁用，则移除协议客户端注册
        app.removeAsDefaultProtocolClient(protocol);
      }
    });
  }

  /**
   * 处理协议URL
   * 根据URL协议类型分发到对应的处理方法
   * @param url 要处理的URL字符串
   */
  handle(url: string) {
    aria2Logger.info(`[Yuan-Aria2] protocol url: ${url}`);

    // 处理资源协议（下载链接）
    if (
      url.toLowerCase().startsWith('ftp:') ||
      url.toLowerCase().startsWith('http:') ||
      url.toLowerCase().startsWith('https:') ||
      url.toLowerCase().startsWith('magnet:') ||
      url.toLowerCase().startsWith('thunder:')
    ) {
      return this.handleResourceProtocol(url);
    }

    // 处理应用内协议
    if (
      url.toLowerCase().startsWith('mo:') ||
      url.toLowerCase().startsWith('motrix:')
    ) {
      return this.handleMoProtocol(url);
    }
  }

  /**
   * 处理资源协议
   * 处理下载链接协议，如http、https、ftp、magnet、thunder等
   * @param url 资源URL
   */
  handleResourceProtocol(url: string) {
    if (!url) {
      return;
    }

    // 发送新建任务命令到所有窗口
    // global.application.sendCommandToAll('application:new-task', {
    //   type: ADD_TASK_TYPE.URI,
    //   uri: url,
    // });
  }

  /**
   * 处理Mo协议
   * 处理应用内自定义协议，如mo://、motrix://
   * @param url Mo协议URL
   */
  handleMoProtocol(url: string) {
    const parsed = new URL(url);
    const { host } = parsed;
    aria2Logger.info('[Yuan-Aria2] protocol parsed:', parsed, host);

    // 从协议映射中获取对应的命令
    const command = (protocolMap as Record<string, string | undefined>)[host];
    if (!command) {
      return;
    }

    // 发送命令到所有窗口
    // global.application.sendCommandToAll(command);
  }
}
