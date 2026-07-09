/* eslint-disable @typescript-eslint/no-require-imports */
const path = require('path');

// Determine the path to the native module
// Usually in build/Release or build/Debug depending on how it was built
const nativeModulePath = path.resolve(__dirname, '../../src/build/Release/web-manage-pci.node');

try {
  const native = require(nativeModulePath);

  // console.log('--- System Performance Test ---');

  // // Test Memory Usage
  // console.log('\nTesting Memory Usage:');
  // const memory = native.getMemoryUsage();
  // console.log('Total Memory:', (memory.total / (1024 * 1024 * 1024)).toFixed(2), 'GB');
  // console.log('Available Memory:', (memory.available / (1024 * 1024 * 1024)).toFixed(2), 'GB');
  // console.log('Used Memory:', (memory.used / (1024 * 1024 * 1024)).toFixed(2), 'GB');
  // console.log('Memory Load:', memory.load, '%');

  // Test CPU Usage
  console.log('\nTesting CPU Usage:');
  // First call might be 0 or initialization
  console.log('Initial CPU call:', native.getCpuUsage().usage.toFixed(2), '%');

  console.log('Starting 1s polling loop (Ctrl+C to stop)...');

  setInterval(() => {
    const cpu = native.getCpuUsage();
    console.log(`[${new Date().toLocaleTimeString()}] CPU Usage: ${cpu.usage.toFixed(2)}%, Speed: ${cpu.speed.toFixed(2)} GHz`);
  }, 1000);

} catch (error) {
  console.error('Failed to load or run native module:', error);
  console.log('Ensure you have built the project with "npm run gyp-rebuild"');
}
