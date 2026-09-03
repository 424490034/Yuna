// info 从零依赖模块导入字符串工具，避免经由桶（utils/index.ts）形成循环依赖
import { count, strip } from './string';

type ItemInfo = {
  icon: string;
  spid?: string;
};

type ItemData =
  | {
      icon: string;
    }
  | Item[];

export type ItemType = {
  type: string;
  name: string;
  info: ItemInfo;
  data?: ItemData;
  host: string | null;
  id?: string;
};

export class Item {
  type: string;
  name: string;
  info: ItemInfo;
  data: ItemData | undefined;
  host: string | null;
  id: string | undefined;

  constructor({ type, name, info, data, host }: ItemType) {
    this.type = type || 'folder';
    this.name = name;
    this.info = info || {};
    this.info.icon = this.info.icon || this.type;
    this.data = data;
    this.host = host;
    this.id = this.gene();
  }

  gene() {
    return Math.random().toString(36).substring(2, 10).toLowerCase();
  }

  getId() {
    return this.id;
  }

  getData() {
    return this.data;
  }

  setData(data: ItemData) {
    this.data = data;
  }
}

type TreeData = {
  name: string;
  type: string;
  data: TreeData[];
  id: string;
};

type Tree = {
  type: string;
  name: string;
  data: TreeData[];
  id: string;
};

type Lookup = Record<string, Item>;

type Special = Record<string, string>;

export class Bin {
  tree: Tree[];
  lookup: Lookup;
  special: Special;

  constructor() {
    this.tree = [];
    this.lookup = {};
    this.special = {};
  }

  setSpecial(spid: string, id: string) {
    this.special[spid] = id;
  }

  setId(id: string, item: Item) {
    this.lookup[id] = item;
  }

  getId(id: string) {
    return this.lookup[id];
  }

  getPath(id: string) {
    let cpath = '';
    let curr: Item | undefined = this.getId(id);

    while (curr) {
      cpath = curr.name + '\\' + cpath;
      curr = curr.host ? this.getId(curr.host) : undefined;
    }

    return count(cpath, '\\') > 1 ? strip(cpath, '\\') : cpath;
  }

  parsePath(cpath: string) {
    if (cpath.includes('%')) {
      return this.special[cpath.trim()];
    }

    const cpathList = cpath
      .split('\\')
      .filter((x) => x !== '')
      .map((x) => x.trim().toLowerCase());
    if (cpathList.length === 0) return null;

    let pid: string | null = null,
      curr: Tree | undefined = undefined;
    for (let i = 0; i < this.tree.length; i++) {
      if (this.tree[i].name.toLowerCase() === cpathList[0]) {
        curr = this.tree[i];
        break;
      }
    }

    if (curr) {
      let i = 1;
      const l = cpathList.length;
      while ((curr as Tree).type === 'folder' && i < l) {
        let res = true;
        for (let j = 0; j < (curr as Tree).data.length; j++) {
          if ((curr as Tree).data[j].name.toLowerCase() === cpathList[i]) {
            i += 1;
            if ((curr as Tree).data[j].type === 'folder') {
              res = false;
              curr = (curr as Tree).data[j];
            }

            break;
          }
        }

        if (res) break;
      }

      if (i === l) pid = curr.id;
    }

    return pid;
  }

  parseFolder(data: Record<string, unknown>, name = '', host: string | null = null): Item {
    const item = new Item({
      type: data.type as string,
      name: (data.name as string) || name,
      info: data.info as ItemInfo,
      host: host,
    });

    this.setId(item.id as string, item);

    if (data.info && (data.info as ItemInfo).spid) {
      this.setSpecial((data.info as ItemInfo).spid as string, item.id as string);
    }

    if (item.type !== 'folder') {
      item.setData(data.data as ItemData);
    } else {
      const fdata: Item[] = [];
      if (data.data) {
        for (const key of Object.keys(data.data as Record<string, unknown>)) {
          fdata.push(this.parseFolder((data.data as Record<string, unknown>)[key] as Record<string, unknown>, key, item.id as string));
        }
      }

      item.setData(fdata);
    }

    return item;
  }

  parse(data: Record<string, unknown>) {
    const drives = Object.keys(data);
    const tree: Tree[] = [];
    for (let i = 0; i < drives.length; i++) {
      tree.push(this.parseFolder(data[drives[i]] as Record<string, unknown>) as unknown as Tree);
    }

    this.tree = tree;
  }
}
