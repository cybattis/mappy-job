import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { FranceTravailIndex } from './france-travail-index.js';

const directories = () => new Set(readdirSync(tmpdir()).filter(name => name.startsWith('mappy-ft-')));
describe('private France Travail proof index', () => {
  it('stores only identity and hash proof and cleans up', () => {
    const before = directories();
    const index = new FranceTravailIndex();
    try {
      const node = index.node();
      index.add(1,node,'A','hash');
      index.prove(1,node,1,new Map([['A',{hash:'hash'}]]));
      const created = [...directories()].filter(name => !before.has(name));
      expect(created).toHaveLength(1);
      expect(readFileSync(join(tmpdir(),created[0],'proof.sqlite')).includes(Buffer.from('RAW_PRIVATE_MARKER'))).toBe(false);
    } finally { index.close(); }
    expect(directories()).toEqual(before);
  });
  it('removes private directory when SQLite open fails', async () => {
    const before = directories();
    vi.resetModules();
    vi.doMock('node:sqlite', async importOriginal => ({
      ...await importOriginal<typeof import('node:sqlite')>(),
      DatabaseSync: class { constructor() { throw new Error('OPEN_FAILED'); } },
    }));
    try {
      const { FranceTravailIndex: FailingIndex } = await import('./france-travail-index.js');
      expect(() => new FailingIndex()).toThrow('OPEN_FAILED');
      expect(directories()).toEqual(before);
    } finally { vi.doUnmock('node:sqlite'); vi.resetModules(); }
  });
  it('fails proof for missing identities and conflicting raw hashes', () => {
    const index = new FranceTravailIndex();
    try {
      const node = index.node();
      index.add(1,node,'A','hash');
      expect(() => index.prove(1,node,2,new Map())).toThrow('FRANCE_TRAVAIL_INCOMPLETE_COLLECTION');
      expect(() => index.add(1,node,'A','changed')).toThrow('FRANCE_TRAVAIL_INCOMPLETE_COLLECTION');
    } finally { index.close(); }
  });
  it('enforces disk budget before accepting further proof', () => {
    const index = new FranceTravailIndex();
    const spy = vi.spyOn(Buffer,'byteLength').mockReturnValue(8 * 1024 ** 3);
    try {
      expect(() => index.add(1,index.node(),'A','hash'))
        .toThrow('FRANCE_TRAVAIL_INCOMPLETE_COLLECTION');
    } finally { spy.mockRestore(); index.close(); }
  });
});
