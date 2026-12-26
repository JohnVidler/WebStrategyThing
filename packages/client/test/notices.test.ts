import { describe, expect, it } from 'vitest';
import { dependencyDirs, notices, packageDir } from '../notices';

describe('third-party notices', () => {
  const text = notices(dependencyDirs());

  it('has a licence for everything the client depends on', () => {
    for (const name of ['pixi.js', '@codemirror/view', '@lezer/common', 'rete', 'lit', 'vite']) expect(text).toContain(`\n${name} `);
    expect(text).not.toContain('@wst/');
  });

  it('gives a package without a licence file the standard text', () => {
    expect(text).toMatch(/\nrete \S+\nLicence: MIT\n\n[\s\S]*?Permission is hereby granted/);
  });

  it('tells packaged modules from the game’s own code', () => {
    expect(packageDir('/nowhere/packages/client/src/lobby.ts')).toBeUndefined();
    expect(packageDir('\0rolldown/runtime.js')).toBeUndefined();
    expect(packageDir(`${dependencyDirs().find((d) => d.endsWith('lit'))!}/index.js`)).toMatch(/node_modules[\\/]lit$/);
  });
});
