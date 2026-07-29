// info electron-log 的 Jest mock
// info 模拟 electron-log 的 transports 接口，避免在测试中加载原生 Electron 模块
const mockLogFn = jest.fn();

const transports = {
  file: {
    level: 'silly',
    maxSize: 0,
    fileName: '',
    resolvePathFn: null,
    file: null,
  },
  console: {
    level: false,
  },
};

// info create 方法返回一个带 transports 和日志方法的子 logger
function createLogger() {
  return {
    transports: {
      file: {
        level: 'silly',
        maxSize: 0,
        fileName: '',
        resolvePathFn: null,
        file: null,
      },
      console: {
        level: false,
      },
    },
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    verbose: jest.fn(),
    silly: jest.fn(),
    log: jest.fn(),
  };
}

module.exports = {
  transports,
  create: jest.fn(() => createLogger()),
  info: mockLogFn,
  warn: mockLogFn,
  error: mockLogFn,
  debug: mockLogFn,
  verbose: mockLogFn,
  silly: mockLogFn,
  log: mockLogFn,
};