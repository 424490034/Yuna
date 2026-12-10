/**
 * usePetWeather — 右键「查询天气」的播报与环境行（主进程定位 + Open-Meteo，30 分钟缓存）。
 *
 * 菜单只派发事件，本 hook 定向消费：拉取实况 → 播「看天气」演出 + 定向气泡；
 * 同时把最近一次成功实况缓存成对话背景行（注入提示词，含粗估说明）。
 * 静默模式只在启动时预热环境行，不打扰用户。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { usePetEnvironment } from '../../../../../apis/ai/petDesktop';
import { PET_WEATHER_REFRESH_EVENT, type PetRefreshDetail } from '../petMenuModel';
import {
  buildWeatherBubble,
  buildWeatherEnvLine,
  buildWeatherUnavailableBubble,
  isWeatherAvailable,
  type WeatherSummary,
} from './petWeatherModel';

/** 天气演出素材名（内置 pack 的碎碎念池既有素材） */
const WEATHER_ANIMATION = '看天气';

/** hook 入参 */
export interface UsePetWeatherOptions {
  /** 播报归属实例 id */
  petId: string;
  /** 单次演出动画出口 */
  playSpecial: (name: string) => void;
  /** 定向气泡出口 */
  say: (petId: string, text: string) => void;
  /** 当前阶段引用（sleep 前缀视为睡觉中，跳过播报但仍缓存环境行） */
  phaseRef?: MutableRefObject<string>;
  /** 是否启用启动静默预热（多窗口仅主实例预热，缺省 true；右键查询仍可用） */
  enabled?: boolean;
}

/** hook 控制器 */
export type PetWeatherController = {
  /** 最近一次成功实况（null=尚未查到） */
  latest: WeatherSummary | null;
  /** 对话/碎碎念背景行（空串=尚未查到） */
  envLine: string;
  /** 查询一次（silent 为真时只更新环境行，不播气泡与动画） */
  refresh: (silent?: boolean) => Promise<void>;
};

/** 查询天气并播报（睡觉中或静默模式只缓存环境行） */
export const usePetWeather = (options: UsePetWeatherOptions): PetWeatherController => {
  /** 最新入参引用（事件回调读取免依赖抖动） */
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** 环境天气请求（手动触发） */
  const [, fetchEnvironment] = usePetEnvironment();
  /** 请求函数引用 */
  const fetchRef = useRef(fetchEnvironment);
  fetchRef.current = fetchEnvironment;
  /** 最近一次成功实况 */
  const [latest, setLatest] = useState<WeatherSummary | null>(null);
  /** 查询进行中标记（防连点重复播报） */
  const busyRef = useRef(false);
  /** 挂载标记（卸载后在途结果直接丢弃） */
  const mountedRef = useRef(true);

  /** 挂载态维护 */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** 查询并播报 */
  const refresh = useCallback(async (silent = false): Promise<void> => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    try {
      const response = await fetchRef.current({ data: silent ? {} : { fresh: true } });
      if (!mountedRef.current) {
        return;
      }
      /** 响应实况 */
      const info = response?.data;
      if (!isWeatherAvailable(info)) {
        if (!silent) {
          optionsRef.current.say(optionsRef.current.petId, buildWeatherUnavailableBubble());
        }
        return;
      }
      // info 实况到达即刷新环境行，睡觉中也保留对话背景
      setLatest(info);
      if (silent) {
        return;
      }
      if ((optionsRef.current.phaseRef?.current ?? 'idle').startsWith('sleep')) {
        return;
      }
      optionsRef.current.playSpecial(WEATHER_ANIMATION);
      optionsRef.current.say(optionsRef.current.petId, buildWeatherBubble(info));
    } catch {
      if (!silent && mountedRef.current) {
        optionsRef.current.say(optionsRef.current.petId, buildWeatherUnavailableBubble());
      }
    } finally {
      busyRef.current = false;
    }
  }, []);

  /** 刷新引用（事件监听与启动预热闭包读取最新实现） */
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  /** 启动静默预热环境行（多窗口仅主实例预热；失败不影响主流程，右键查询会再试） */
  useEffect(() => {
    if (options.enabled === false) {
      return;
    }
    void refreshRef.current(true);
  }, [options.enabled]);

  /** 订阅右键「查询天气」事件（定向到本实例，且每次点击强刷缓存） */
  useEffect(() => {
    const handleRefresh = (event: Event): void => {
      const detail = (event as CustomEvent<PetRefreshDetail>).detail;
      // info 多实例路由：负载带 petId 时只响应本实例
      if (detail?.petId && detail.petId !== optionsRef.current.petId) {
        return;
      }
      void refreshRef.current(false);
    };
    window.addEventListener(PET_WEATHER_REFRESH_EVENT, handleRefresh);
    return () => {
      window.removeEventListener(PET_WEATHER_REFRESH_EVENT, handleRefresh);
    };
  }, []);

  return { latest, envLine: latest ? buildWeatherEnvLine(latest) : '', refresh };
};
