export const galleryClock = new Date('2026-12-09T12:00:00Z');

// Preload only in the disposable server and auth emulator. Their timers keep running.
const preload = `import { mock } from 'node:test';
mock.timers.enable({ apis: ['Date'], now: ${galleryClock.getTime()} });`;

export const galleryClockArgs = ['--import', `data:text/javascript,${encodeURIComponent(preload)}`];
