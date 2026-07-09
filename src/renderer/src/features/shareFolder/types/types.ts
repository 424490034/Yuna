export interface TaskItemType {
  id: string;
  filename: string;
  progress: number;
  totalSize: string;
  downloadedSize: string;
  speed: string;
  remainingTime: string;
  status: 'downloading' | 'waiting' | 'stopped';
}
