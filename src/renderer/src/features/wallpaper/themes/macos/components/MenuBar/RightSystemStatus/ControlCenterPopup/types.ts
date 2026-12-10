import type { WheelEvent } from 'react';
import type { PetControlTileModel } from './hooks/usePetControlTile';

export type ControlCenterToggleModel = {
  enabled: boolean;
  text: string;
  loading: boolean;
  onToggle: () => Promise<void>;
  /** info CC 详情面板设备行（central.rs:2571-2582）；无详情面板时省略 */
  devices?: { name: string; connected: boolean }[];
};

export type ControlCenterSliderModel = {
  value: number;
  onChangeUI: (value: number) => void;
  onCommit: (value: number) => void;
  onWheel: (e: WheelEvent<HTMLDivElement>) => void;
};

export type ControlCenterVolumeModel = ControlCenterSliderModel & {
  isMute: boolean;
  loading: boolean;
  onToggleMute: () => Promise<void>;
};

export type ControlCenterMicModel = ControlCenterSliderModel & {
  isMute: boolean;
  loading: boolean;
  onToggleMute: () => Promise<void>;
};

export type ControlCenterQuickToggleModel = {
  enabled: boolean;
  loading: boolean;
  onToggle: () => Promise<void>;
};

export type ControlCenterPopupPanelModel = {
  wlan: ControlCenterToggleModel;
  bluetooth: ControlCenterToggleModel;
  brightness: ControlCenterSliderModel;
  volume: ControlCenterVolumeModel;
  microphone: ControlCenterMicModel;
  awake: ControlCenterQuickToggleModel;
  monitor: ControlCenterQuickToggleModel;
  pet: PetControlTileModel;
  quickDockSync: ControlCenterQuickToggleModel;
  onOpenSystem: () => void;
};

export type ControlCenterPopupModel = {
  isOpen: boolean;
  toggle: () => void;
  close: () => void;
  panel: ControlCenterPopupPanelModel;
};
