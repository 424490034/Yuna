/* eslint-disable @typescript-eslint/no-explicit-any */
// React Hook - B站视频解析器
// 该Hook提供B站视频URL解析功能，支持BV号、番剧、分集等多种格式

import { useState, useCallback } from 'react';

// ======================== 类型定义区域 ========================

// UP主信息接口 - 存储视频作者信息
export interface UP {
  name: string; // UP主昵称
  mid: number; // UP主用户ID
}

// 清晰度选项接口 - 用于显示可选的视频质量
export interface QualityItem {
  label: string; // 显示名称（如：1080P 高清）
  value: number; // 对应的数值ID
}

// 分P视频信息接口 - 处理多P视频的每个分片
export interface Page {
  title: string; // 分P标题
  url: string; // 分P播放地址
  bvid: string; // BV号
  cid: number; // 视频CID（B站内部ID）
  duration: string; // 时长显示
  page: number; // 分P序号
  badge?: string; // 特殊标记（如：预告、正片等）
  epTitle?: string; // 剧集标题（番剧用）
}

// 视频流信息接口 - 存储视频下载地址
export interface Video {
  id: number; // 视频流ID
  cid: number; // 对应CID
  url: string; // 视频下载地址
}

// 音频流信息接口 - 存储音频下载地址
export interface Audio {
  id: number; // 音频流ID
  cid: number; // 对应CID
  url: string; // 音频下载地址
}

// 完整视频数据接口 - 整合所有视频信息
export interface VideoData {
  id: string; // 唯一标识符（内部生成）
  title: string; // 视频标题
  url: string; // 原始URL
  bvid: string; // BV号
  cid: number; // 主CID
  cover: string; // 封面图片URL
  duration: string; // 格式化时长
  up: UP[]; // UP主列表（通常只有一个）
  qualityOptions: QualityItem[]; // 可选清晰度列表
  page: Page[]; // 分P列表
  video: Video[]; // 视频流列表
  audio: Audio[]; // 音频流列表
}

// 解析器状态接口 - Hook内部状态管理
export interface ParserState {
  loading: boolean; // 是否正在解析
  error: string | null; // 错误信息
  data: VideoData | null; // 解析后的数据
  urlType: string | null; // URL类型识别结果
}

// 播放信息接口 - 从页面提取的原始数据结构
// 注意：此接口定义了B站页面中__playinfo__的数据格式
// 实际使用时需要根据页面结构调整
type PayInfo = {
  data: {
    dash: {
      video: never[]; // 视频流数组
      audio: never[]; // 音频流数组
    };
    accept_quality?: never[]; // 支持的清晰度ID列表
  };
};

// ======================== URL类型识别 ========================

/**
 * 识别B站URL类型
 * @param url - 输入的URL字符串
 * @returns URL类型标识符（BV/ss/ep/list）或null
 */
const checkUrlType = (url: string): string | null => {
  if (!/^(https?):\/\//.test(url)) return null; // 基础URL格式验证

  // URL模式匹配规则
  const urlPatterns = [
    { reg: /.*(video\/BV|video\/av)/, type: 'BV' }, // 普通视频
    { reg: /.*play\/ss/, type: 'ss' }, // 番剧系列
    { reg: /.*play\/ep/, type: 'ep' }, // 番剧分集
    { reg: /.*list\/.*/, type: 'list' }, // 视频列表/合集
  ];

  const match = urlPatterns.find((item) => item.reg.test(url));
  return match ? match.type : null; // 返回匹配的类型或null
};

// ======================== 工具函数 ========================

/**
 * 生成随机User-Agent
 * 用于模拟不同浏览器的访问，避免被反爬
 * @returns 随机选择的User-Agent字符串
 */
const getRandomUserAgent = (): string => {
  const userAgents = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  ];
  return userAgents[Math.floor(Math.random() * userAgents.length)];
};

/**
 * 格式化视频时长
 * @param seconds - 秒数
 * @returns 格式化后的时长字符串（如：12:34 或 1:23:45）
 */
const formatDuration = (seconds: number): string => {
  const h = Math.floor(seconds / 3600); // 计算小时
  const m = Math.floor((seconds % 3600) / 60); // 计算分钟
  const s = seconds % 60; // 计算剩余秒数

  if (h > 0) {
    // 超过1小时显示小时
    return `${h}:${m.toString().padStart(2, '0')}:${s
      .toString()
      .padStart(2, '0')}`;
  }
  // 不足1小时只显示分钟和秒
  return `${m}:${s.toString().padStart(2, '0')}`;
};

/**
 * 清晰度映射表
 * 将B站的清晰度ID转换为易读的显示名称
 * 注意：实际可用清晰度取决于视频本身和用户权限
 */
const qualityMap: Record<number, string> = {
  127: '8K 超高清', // 8K分辨率
  126: '杜比视界', // 杜比视界HDR
  125: 'HDR 真彩', // HDR高动态范围
  120: '4K 超清', // 4K分辨率
  116: '1080P 60帧', // 1080P高帧率
  112: '1080P 高码率', // 1080P高码率
  80: '1080P 高清', // 标准1080P
  74: '720P 60帧', // 720P高帧率
  64: '720P 高清', // 标准720P
  48: '720P 流畅', // 720P流畅
  32: '480P 清晰', // 480P清晰度
  16: '360P 流畅', // 360P流畅
  6: '240P 极速', // 240P极速
};

// ======================== 页面数据解析器 ========================

/**
 * B站页面数据解析器
 * 负责从B站页面HTML中提取结构化视频信息
 */
class BilibiliParser {
  /**
   * 获取页面HTML内容
   * @param url - 目标页面URL
   * @returns 页面HTML字符串
   */
  private async fetchPage(url: string): Promise<string> {
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': getRandomUserAgent(), // 使用随机UA避免反爬
          Referer: 'https://www.bilibili.com', // 设置来源站点
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.text();
    } catch (error) {
      throw new Error(
        `获取页面失败: ${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  /**
   * 从HTML中提取JSON数据
   * @param html - 页面HTML
   * @param pattern - 正则表达式模式
   * @returns 解析后的JSON对象
   */
  private extractJson(html: string, pattern: RegExp): any {
    const match = html.match(pattern);
    if (!match) throw new Error('无法提取页面数据');

    try {
      return JSON.parse(match[1]); // 提取并解析JSON字符串
    } catch (_error) {
      throw new Error('解析JSON数据失败');
    }
  }

  /**
   * 解析BV号视频（普通视频）
   * @param html - 页面HTML
   * @param url - 原始URL
   * @returns 标准化的视频数据
   */
  private parseBVVideo(html: string, url: string): VideoData {
    try {
      // 提取页面初始状态数据
      const initialState = this.extractJson(
        html,
        /<script>window\.__INITIAL_STATE__=([\s\S]*?);\(function\(\)/,
      );

      const videoData = initialState.videoData;

      // 提取播放信息（包含视频流地址）
      let playInfo: PayInfo | null = null;
      try {
        playInfo = this.extractJson(
          html,
          /<script>window\.__playinfo__=([\s\S]*?)<\/script><script>window\.__INITIAL_STATE__=/,
        );
      } catch {
        // 如果没有playinfo，使用默认值（某些页面可能没有）
        playInfo = { data: { dash: { video: [], audio: [] } } };
      }

      if (!playInfo) {
        return videoData; // 返回基础数据
      }

      // 构建分P信息（BV视频通常只有1P）
      const pages = [
        {
          title: videoData.title,
          url: url,
          bvid: videoData.bvid,
          cid: videoData.cid,
          duration: formatDuration(videoData.duration),
          page: 1,
        },
      ];

      // 构建清晰度选项
      const qualityOptions = playInfo.data.accept_quality?.map((q: number) => ({
        label: qualityMap[q] || `${q}P`, // 映射清晰度名称
        value: q,
      })) || [{ label: '自动', value: 80 }]; // 默认清晰度

      // 构建视频流数据
      const videos =
        playInfo.data.dash?.video?.map((v: any) => ({
          id: v.id,
          cid: videoData.cid,
          url: v.baseUrl || v.backupUrl?.[0], // 主URL或备用URL
        })) || [];

      // 构建音频流数据
      const audios =
        playInfo.data.dash?.audio?.map((a: any) => ({
          id: a.id,
          cid: videoData.cid,
          url: a.baseUrl || a.backupUrl?.[0], // 主URL或备用URL
        })) || [];

      return {
        id: Math.random().toString(36).substr(2, 9), // 生成唯一ID
        title: videoData.title,
        url: url,
        bvid: videoData.bvid,
        cid: videoData.cid,
        cover: videoData.pic,
        duration: formatDuration(videoData.duration),
        up: [
          {
            name: videoData.owner?.name || '未知UP主',
            mid: videoData.owner?.mid || 0,
          },
        ],
        qualityOptions,
        page: pages,
        video: videos,
        audio: audios,
      };
    } catch (error) {
      throw new Error(
        `解析BV视频失败: ${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  /**
   * 解析番剧/电影页面
   * @param html - 页面HTML
   * @param url - 原始URL
   * @returns 标准化的番剧数据
   */
  private parseBangumi(html: string, url: string): VideoData {
    try {
      // 提取番剧初始状态
      const initialState = this.extractJson(
        html,
        /<script>window\.__INITIAL_STATE__=([\s\S]*?);\(function\(\)/,
      );

      const mediaInfo = initialState.mediaInfo; // 番剧信息
      const epInfo = initialState.epInfo; // 分集信息

      return {
        id: Math.random().toString(36).substr(2, 9),
        title: mediaInfo.title, // 番剧标题
        url: url,
        bvid: epInfo.bvid,
        cid: epInfo.cid,
        cover: mediaInfo.cover,
        duration: '未知', // 番剧通常不显示时长
        up: [
          {
            name: mediaInfo.upInfo?.name || '哔哩哔哩番剧',
            mid: mediaInfo.upInfo?.mid || 0,
          },
        ],
        qualityOptions: [{ label: '自动', value: 80 }], // 番剧清晰度较固定
        page: [
          {
            title: epInfo.longTitle || epInfo.title, // 分集标题
            url: url,
            bvid: epInfo.bvid,
            cid: epInfo.cid,
            duration: '未知',
            page: 1,
            epTitle: mediaInfo.title, // 所属番剧
          },
        ],
        video: [], // 番剧流地址需要额外API获取
        audio: [],
      };
    } catch (error) {
      throw new Error(
        `解析番剧失败: ${error instanceof Error ? error.message : '未知错误'}`,
      );
    }
  }

  /**
   * 主解析函数
   * @param url - 要解析的B站URL
   * @returns 标准化的视频数据
   */
  async parse(url: string): Promise<VideoData> {
    const urlType = checkUrlType(url); // 识别URL类型

    if (!urlType) {
      throw new Error('不支持的URL格式');
    }

    const html = await this.fetchPage(url); // 获取页面内容

    // 根据URL类型选择对应的解析方法
    switch (urlType) {
      case 'BV':
        return this.parseBVVideo(html, url); // 解析普通视频
      case 'ss':
      case 'ep':
        return this.parseBangumi(html, url); // 解析番剧/电影
      default:
        throw new Error(`暂不支持 ${urlType} 类型的解析`);
    }
  }
}

// ======================== React Hook ========================

/**
 * B站视频解析React Hook
 * 提供URL解析功能，支持BV号、番剧、分集等多种格式
 *
 * @returns 包含状态和操作函数的Hook对象
 */
export const useBilibiliParser = () => {
  // Hook内部状态管理
  const [state, setState] = useState<ParserState>({
    loading: false, // 是否正在解析
    error: null, // 错误信息
    data: null, // 解析后的视频数据
    urlType: null, // 识别的URL类型
  });

  /**
   * 解析URL函数
   * 异步解析B站视频URL，更新Hook状态
   *
   * @param url - 要解析的B站视频URL
   */
  const parseUrl = useCallback(async (url: string) => {
    // 输入验证
    if (!url.trim()) {
      setState({
        loading: false,
        error: '请输入视频地址', // 空输入提示
        data: null,
        urlType: null,
      });
      return;
    }

    // URL格式验证
    const urlType = checkUrlType(url);
    if (!urlType) {
      setState({
        loading: false,
        error: '请输入正确的B站视频地址', // 格式错误提示
        data: null,
        urlType: null,
      });
      return;
    }

    // 开始解析状态
    setState({
      loading: true,
      error: null,
      data: null,
      urlType, // 保存识别的URL类型
    });

    try {
      const parser = new BilibiliParser();
      const data = await parser.parse(url); // 执行解析

      setState({
        loading: false,
        error: null,
        data,
        urlType,
      });
    } catch (error) {
      setState({
        loading: false,
        error: error instanceof Error ? error.message : '解析失败', // 错误信息
        data: null,
        urlType,
      });
    }
  }, []); // 空依赖数组，函数不会重新创建

  /**
   * 重置状态函数
   * 清除所有状态数据，恢复到初始状态
   */
  const reset = useCallback(() => {
    setState({
      loading: false,
      error: null,
      data: null,
      urlType: null,
    });
  }, []); // 空依赖数组

  // 返回Hook API
  return {
    ...state, // 展开状态对象
    parseUrl, // 解析函数
    reset, // 重置函数
  };
};
