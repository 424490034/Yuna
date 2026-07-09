import { spawn } from 'child_process';

export function openIdeaOrder(ideaPath: string, projectLocalPath: string) {
  spawn(ideaPath, projectLocalPath.split(' '));
}
