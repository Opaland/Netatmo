// #1118: what is tried on the demo stays apart from the real home's stopped rooms.
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ source: 'demo' }));
vi.mock('./app', () => {
  const data = () => ({ source: h.source, meta: {} });
  return {
    get ds() {
      return data();
    },
    rawDataset: data,
    activeRooms: () => [],
    onDatasetLoaded: () => {},
    onLock: () => {},
    rerender: () => {},
  };
});
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});
const { setStoppedDraft, stoppedDraft } = await import('./views/offline-rooms');

describe('the draft of the rooms stopped on purpose', () => {
  it('a demo entry is not read on the real home', () => {
    h.source = 'demo';
    setStoppedDraft([{ room: 'r-salon', from: '2026-10-01', reason: 'retires', label: '' }]);
    expect(stoppedDraft()).toHaveLength(1);
    h.source = 'site';
    expect(stoppedDraft()).toBeNull();
  });
});
