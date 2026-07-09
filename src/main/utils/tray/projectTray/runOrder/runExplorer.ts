import { openFileInFolder } from '../../../../ipcRenderer';
import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import { RunBasicsOrder } from './runCmd';

export async function runExplorer({ projectLocalPath, projectId }: RunBasicsOrder) {
  // info 进行数据埋点
  await ProjectEventTrack.add({
    projectId: projectId,
    actionType: EventTrackActionTypes.Explorer,
  });

  openFileInFolder(projectLocalPath.replaceAll('/', '\\'));
}
