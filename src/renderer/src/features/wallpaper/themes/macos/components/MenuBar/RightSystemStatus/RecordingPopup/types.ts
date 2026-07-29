import type {
  RecordingConfigModel,
  RecordingHistoryModel,
} from '../../../../../../../../apis/wallpaper/recording';

export type RecordingToggleModel = {
  checked: boolean;
  loading: boolean;
  onChange: (checked: boolean) => void;
};

export type RecordingConfigPanelModel = {
  microphone: RecordingToggleModel;
  systemAudio: RecordingToggleModel;
  saving: boolean;
};

export type RecordingHistoryItemModel = RecordingHistoryModel;

export type RecordingHistoryPanelModel = {
  items: RecordingHistoryItemModel[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  refreshing: boolean;
  onPageChange: (page: number, pageSize: number) => void;
  onDelete: (id: number) => void;
  onPlay: (item: RecordingHistoryItemModel) => void;
};

export type RecordingStatusModel = {
  isRecording: boolean;
  isPaused: boolean;
  isConverting: boolean;
  elapsedText: string;
  loading: boolean;
  onStartRecording: () => void;
  onTogglePauseResume: () => void;
  onStop: () => void;
};

export type RecordingPopupModel = {
  isOpen: boolean;
  open: () => void;
  toggle: () => void;
  close: () => void;
  popupRef: React.RefObject<HTMLDivElement | null>;
  config: RecordingConfigPanelModel;
  history: RecordingHistoryPanelModel;
  status: RecordingStatusModel;
};

export type RecordingHistoryRowProps = {
  item: RecordingHistoryItemModel;
  onPlay: (item: RecordingHistoryItemModel) => void;
  onDelete: (id: number) => void;
};

export type RecordingConfigValue = Pick<
  RecordingConfigModel,
  'microphoneEnabled' | 'systemAudioEnabled'
>;
