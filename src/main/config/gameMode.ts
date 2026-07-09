import { ElectronControlModel } from '../utils/nodeServer/store/electron/control';
import { ElectronControlKey } from '../utils/nodeServer/types/electron/control';
import { isDevelopment } from './config';

export type PerMonitorMode = 'single' | 'all';

export type GameModeConfig = {
  enabled: boolean;
  isLogEnabled: boolean;
  perMonitorMode: PerMonitorMode;
  threshold3D: number;
  stableSamples: number;
  sampleIntervalMs: number;
  fullscreenCoverageRatio: number;
  moduleCheckCooldownMs: number;
  eventHookEnabled: boolean;
  fallbackPollingEnabled: boolean;
  processWhitelist: string[];
  processBlacklist: string[];
};

export const DefaultGameModeConfig: GameModeConfig = {
  enabled: false,
  perMonitorMode: 'single',
  threshold3D: 30,
  stableSamples: 3,
  sampleIntervalMs: 1500,
  fullscreenCoverageRatio: 0.96,
  moduleCheckCooldownMs: 10000,
  eventHookEnabled: true,
  fallbackPollingEnabled: true,
  isLogEnabled: isDevelopment,
  processWhitelist: [
    'cs2.exe',
    'VALORANT.exe',
    'FortniteClient-Win64-Shipping.exe',
    'League of Legends.exe',
    'LeagueClientUx.exe',
    'lol.exe',
    'dota2.exe',
    'r5apex.exe',
    'GTA5.exe',
    'RDR2.exe',
    'Cyberpunk2077.exe',
    'eldenring.exe',
    'TslGame.exe',
    'Overwatch.exe',
    'Overwatch2.exe',
    'GenshinImpact.exe',
    'YuanShen.exe',
    'StarRail.exe',
    'BaldursGate3.exe',
    'witcher3.exe',
    'ForzaHorizon5.exe',
    'NarakaBladepoint.exe',
    'CrossFire.exe',
    'cf.exe',
    'DNF.exe',
    'Snowbreak.exe',
    'CBJQ.exe',
  ],
  processBlacklist: [
    'Code.exe',
    'Trae.exe',
    'devenv.exe',
    'idea64.exe',
    'clion64.exe',
    'pycharm64.exe',
    'studio64.exe',
    'atom.exe',
    'sublime_text.exe',
    'chrome.exe',
    'msedge.exe',
    'firefox.exe',
    'opera.exe',
    'brave.exe',
    'vivaldi.exe',
    'chromium.exe',
    'vlc.exe',
    'potplayer.exe',
    'potplayer64.exe',
    'mpc-hc.exe',
    'mpc-be.exe',
    'mpv.exe',
    'wmplayer.exe',
    'kmplayer.exe',
    'kodi.exe',
    'plex.exe',
    'plexmediaplayer.exe',
    'obs64.exe',
    'obs32.exe',
    'Streamlabs Desktop.exe',
    'Streamlabs OBS.exe',
    'discord.exe',
    'WeChat.exe',
    'QQ.exe',
    'TIM.exe',
    'DingTalk.exe',
    'zoom.exe',
    'Teams.exe',
    'ms-teams.exe',
    'ApplicationFrameHost.exe',
  ],
};

export function getGameModeConfig(): GameModeConfig {
  const enabled = ElectronControlModel.query(ElectronControlKey.IsOpenGameMode);
  return {
    ...DefaultGameModeConfig,
    enabled: !!enabled,
  };
}
