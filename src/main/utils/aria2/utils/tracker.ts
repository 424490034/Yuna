/* eslint-disable @typescript-eslint/no-explicit-any */
import { isEmpty } from 'lodash';
import axios from 'axios';
import {
  MAX_BT_TRACKER_LENGTH,
  ONE_SECOND,
  PROXY_SCOPES,
} from '../shared/constants';

/**
 * 将代理服务器字符串转换为Axios代理配置对象
 * @param proxyServer 代理服务器地址，格式如: http://username:password@host:port
 * @returns Axios代理配置对象或undefined
 */
export const convertToAxiosProxy = (proxyServer = '') => {
  if (!proxyServer) {
    return;
  }

  // 解析代理服务器URL
  const url = new URL(proxyServer);
  const { username, password, protocol = 'http:', hostname, port } = url;

  // 构建基础代理配置
  let result: any = {
    protocol: protocol.replace(':', ''), // 移除协议名中的冒号
    host: hostname, // 代理服务器主机名
    port, // 代理服务器端口
  };

  // 处理代理认证信息
  const auth =
    username || password
      ? {
          username,
          password,
        }
      : undefined;

  // 如果有认证信息，添加到配置中
  if (auth) {
    result = {
      ...result,
      auth,
    };
  }

  return result;
};

/**
 * 从指定源获取BT Tracker列表
 * @param source Tracker源URL数组
 * @param proxyConfig 代理配置对象
 * @returns Promise<string[]> 去重后的Tracker列表
 */
export const fetchBtTrackerFromSource = async (
  source: string[] = [],
  proxyConfig: { enable?: boolean; server?: string; scope?: string[] } = {},
) => {
  if (isEmpty(source)) {
    return [];
  }

  // 添加时间戳避免缓存
  const now = Date.now();
  const { enable, server, scope = [] } = proxyConfig;

  // 根据配置决定是否使用代理
  const proxy =
    enable && server && scope.includes(PROXY_SCOPES.UPDATE_TRACKERS)
      ? convertToAxiosProxy(server)
      : undefined;

  // Axios的proxy配置仅在Node.js环境下有效
  const promises = source.map(async (url: string) => {
    return axios
      .get(`${url}?t=${now}`, {
        timeout: 30 * ONE_SECOND, // 30秒超时
        proxy,
      })
      .then((value) => value.data);
  });

  // 并发请求所有源，使用allSettled确保部分失败不影响其他请求
  const results = await Promise.allSettled(promises);
  const values = results.flatMap((item) =>
    item.status === 'fulfilled' ? [item.value] : [],
  );

  // 去重并返回结果
  const result = [...new Set(values)];
  return result;
};

/**
 * 将Tracker数组转换为换行符分隔的字符串
 * @param arr Tracker数组
 * @returns 换行符分隔的Tracker字符串
 */
export const convertTrackerDataToLine = (arr: string[] = []) => {
  const result = arr
    .join('\r\n') // 使用CRLF换行符连接
    .replace(/^\s*[\r\n]/gm, '') // 移除空行
    .trim(); // 去除首尾空白
  return result;
};

/**
 * 将Tracker数组转换为逗号分隔的字符串
 * @param arr Tracker数组
 * @returns 逗号分隔的Tracker字符串
 */
export const convertTrackerDataToComma = (arr: string[] = []) => {
  const result = convertTrackerDataToLine(arr)
    .replace(/(?:\r\n|\r|\n)/g, ',') // 将所有换行符替换为逗号
    .trim(); // 去除首尾空白
  return result;
};

/**
 * 截断Tracker字符串到指定最大长度
 * @param str Tracker字符串
 * @returns 截断后的Tracker字符串
 */
export const reduceTrackerString = (str = '') => {
  // 如果字符串长度未超过限制，直接返回
  if (str.length <= MAX_BT_TRACKER_LENGTH) {
    return str;
  }

  // 截取到最大长度
  const subStr = str.substring(0, MAX_BT_TRACKER_LENGTH);

  // 找到最后一个逗号的位置，避免截断单个Tracker
  const index = subStr.lastIndexOf(',');
  if (index === -1) {
    return subStr;
  }

  // 在最后一个逗号处截断
  const result = subStr.substring(0, index);
  return result;
};
