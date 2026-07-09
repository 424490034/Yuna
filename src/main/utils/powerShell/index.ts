import { execFile } from 'child_process';
import {
  POWER_SHELL_START_PPT_PATH,
  POWER_SHELL_STOP_PPT_PATH,
  POWER_SHELL_GOTO_PPT_PATH,
  POWER_SHELL_NEXT_PPT_PATH,
  POWER_SHELL_PREV_PPT_PATH,
  POWER_SHELL_CURRENT_PPT_PATH,
} from '../../config/powerShell';

// info 开始幻灯片播放
export function startPowerShell() {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [POWER_SHELL_START_PPT_PATH],
      (error, _, stderr) => {
        if (error) {
          reject(`Error: ${error.message}`);
          return;
        }
        if (stderr) {
          reject(`Stderr: ${stderr}`);
          return;
        }
        resolve('success');
      }
    );
  });
}

// info 停止幻灯片播放
export function stopPowerShell() {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [POWER_SHELL_STOP_PPT_PATH],
      (error, _, stderr) => {
        if (error) {
          reject(`Error: ${error.message}`);
          return;
        }
        if (stderr) {
          reject(`Stderr: ${stderr}`);
          return;
        }
        resolve('success');
      }
    );
  });
}

// info 指定页面幻灯片播放
export function gotoPowerShell(current: string) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [POWER_SHELL_GOTO_PPT_PATH, current],
      (error, _, stderr) => {
        if (error) {
          reject(`Error: ${error.message}`);
          return;
        }
        if (stderr) {
          reject(`Stderr: ${stderr}`);
          return;
        }
        resolve('success');
      }
    );
  });
}

// info 幻灯片下一页播放
export function nextPowerShell() {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [POWER_SHELL_NEXT_PPT_PATH],
      (error, _, stderr) => {
        if (error) {
          reject(`Error: ${error.message}`);
          return;
        }
        if (stderr) {
          reject(`Stderr: ${stderr}`);
          return;
        }
        resolve('success');
      }
    );
  });
}

// info 幻灯片上一页播放
export function prevPowerShell() {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [POWER_SHELL_PREV_PPT_PATH],
      (error, _, stderr) => {
        if (error) {
          reject(`Error: ${error.message}`);
          return;
        }
        if (stderr) {
          reject(`Stderr: ${stderr}`);
          return;
        }
        resolve('success');
      }
    );
  });
}

// info 开始幻灯片播放
export function getCurrentPowerShell(callback?: (data: string) => void) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [POWER_SHELL_CURRENT_PPT_PATH],
      (error, stdout, stderr) => {
        if (error) {
          reject(`Error: ${error.message}`);
          return;
        }
        if (stderr) {
          reject(`Stderr: ${stderr}`);
          return;
        }

        if (callback) {
          callback(stdout.trim());
        }

        resolve(stdout.trim());
      }
    );
  });
}
