import { spawn } from 'child_process';

export function openAndroid(
  androidStudioPath: string,
  projectLocalPath: string
) {
  spawn(androidStudioPath, projectLocalPath.split(' '));
}
