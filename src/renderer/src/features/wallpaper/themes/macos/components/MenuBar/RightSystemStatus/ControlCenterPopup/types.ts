import type { WheelEvent } from 'react';

export type ControlCenterToggleModel = {
  enabled: boolean;
  text: string;
  loading: boolean;
  onToggle: () => Promise<void>;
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

export type AIKKControlTileModel = {
  enabled: boolean;
  loading: boolean;
  disabled: boolean;
  gatewayLabel: string;
  agentLabel: string;
  desktopLabel: string;
  hintText: string | null;
  onToggle: () => Promise<void>;
  onShow: () => Promise<void>;
};

export type ControlCenterPopupPanelModel = {
  wlan: ControlCenterToggleModel;
  bluetooth: ControlCenterToggleModel;
  brightness: ControlCenterSliderModel;
  volume: ControlCenterVolumeModel;
  microphone: ControlCenterMicModel;
  awake: ControlCenterQuickToggleModel;
  monitor: ControlCenterQuickToggleModel;
  kkOrb: AIKKControlTileModel;
  quickDockSync: ControlCenterQuickToggleModel;
  onOpenSystem: () => void;
};

export type ControlCenterPopupModel = {
  isOpen: boolean;
  toggle: () => void;
  close: () => void;
  panel: ControlCenterPopupPanelModel;
};
