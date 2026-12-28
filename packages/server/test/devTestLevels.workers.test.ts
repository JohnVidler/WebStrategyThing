// devTestLevels.test.ts again, with its matches in worker threads.
process.env.WST_WORKERS = '2';
await import('./devTestLevels.test');
