/* eslint-disable @typescript-eslint/no-explicit-any */
import { Bin } from '../utils/bin';
import fdata from './dir.json';

export type FilesDefState = {
  cdir: string;
  hist: string[];
  data: Bin;
  hid: number;
  view: number;
  cpath?: string;
};

const defState: FilesDefState = {
  cdir: '%user%',
  hist: [],
  hid: 0,
  view: 1,
  data: {} as Bin, // info new join
};

defState.hist.push(defState.cdir);
defState.data = new Bin();
defState.data.parse(fdata);

const fileReducer = (state = defState, action: any) => {
  const tmp: any = { ...state };
  let navHist = false;

  if (action.type === 'FILEDIR') {
    tmp.cdir = action.payload;
  } else if (action.type === 'FILEPATH') {
    const pathid = tmp.data.parsePath(action.payload);
    if (pathid) tmp.cdir = pathid;
  } else if (action.type === 'FILEBACK') {
    const item = tmp.data.getId(tmp.cdir);
    if (item.host) {
      tmp.cdir = item.host.id;
    }
  } else if (action.type === 'FILEVIEW') {
    tmp.view = action.payload;
  } else if (action.type === 'FILEPREV') {
    tmp.hid--;
    if (tmp.hid < 0) tmp.hid = 0;
    navHist = true;
  } else if (action.type === 'FILENEXT') {
    tmp.hid++;
    if (tmp.hid > tmp.hist.length - 1) tmp.hid = tmp.hist.length - 1;
    navHist = true;
  }

  if (!navHist && tmp.cdir != tmp.hist[tmp.hid]) {
    tmp.hist.splice(tmp.hid + 1);
    tmp.hist.push(tmp.cdir);
    tmp.hid = tmp.hist.length - 1;
  }

  tmp.cdir = tmp.hist[tmp.hid];
  if (tmp.cdir.includes('%')) {
    if (tmp.data.special[tmp.cdir] != null) {
      tmp.cdir = tmp.data.special[tmp.cdir];
      tmp[tmp.hid] = tmp.cdir;
    }
  }

  tmp.cpath = tmp.data.getPath(tmp.cdir);
  return tmp as FilesDefState;
};

export default fileReducer;
