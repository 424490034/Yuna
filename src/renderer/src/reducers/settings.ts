export type SettingState = {
  system: {
    power: {
      saver: {
        state: boolean;
      };
      battery: number;
    };
    display: {
      brightness: number;
      nightlight: {
        state: boolean;
      };
      connect: boolean;
    };
  };
  person: {
    icon?: string;
    name: string;
    theme: string;
    color: string;
  };
  devices: {
    bluetooth: boolean;
  };
  network: {
    wifi: {
      state: boolean;
    };
    airplane: boolean;
  };
  privacy: {
    location: {
      state: boolean;
    };
  };
};

const defState: SettingState = {
  system: {
    power: {
      saver: {
        state: false,
      },
      battery: 100,
    },
    display: {
      brightness: 100,
      nightlight: {
        state: false,
      },
      connect: false,
    },
  },
  person: {
    name: '管理员',
    theme: 'light',
    color: 'blue',
  },
  devices: {
    bluetooth: false,
  },
  network: {
    wifi: {
      state: true,
    },
    airplane: false,
  },
  privacy: {
    location: {
      state: false,
    },
  },
};

document.body.dataset.theme = defState.person.theme;

const changeVal = (obj: Record<string, unknown>, path: string, val: unknown = 'togg') => {
  let tmp = obj;
  const pathArr = path.split('.');
  for (let i = 0; i < pathArr.length - 1; i++) {
    tmp = tmp[pathArr[i]] as Record<string, unknown>;
  }

  if (val == 'togg') {
    tmp[pathArr[pathArr.length - 1]] = !tmp[pathArr[pathArr.length - 1]];
  } else {
    tmp[pathArr[pathArr.length - 1]] = val;
  }

  return obj;
};

type SettingAction =
  | { type: 'STNGTHEME'; payload: string }
  | { type: 'STNGTOGG'; payload: string }
  | { type: 'STNGSETV'; payload: { path: string; value: unknown } }
  | { type: 'SETTLOAD'; payload: SettingState };

const settReducer = (state = defState, action: SettingAction) => {
  let tmpState = { ...state },
    changed = false;
  switch (action.type) {
    case 'STNGTHEME':
      changed = true;
      tmpState.person.theme = action.payload;
      break;
    case 'STNGTOGG':
      changed = true;
      tmpState = changeVal(tmpState, action.payload) as SettingState;
      break;
    case 'STNGSETV':
      changed = true;
      tmpState = changeVal(tmpState, action.payload.path, action.payload.value) as SettingState;
      break;
    case 'SETTLOAD':
      tmpState = { ...action.payload };
  }

  if (changed) window.localStorage.setItem('setting', JSON.stringify(tmpState));
  return tmpState;
};

export default settReducer;
