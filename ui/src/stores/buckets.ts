import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface Bucket {
  id: string;
  name: string;
  cellIds: string[];
  cellCount: number;
  enabled: boolean;
  createdAt: number;
  order: number;
}

interface BucketsStore {
  buckets: Bucket[];
  addBucket: (name: string, cellIds: string[]) => void;
  removeBucket: (id: string) => void;
  renameBucket: (id: string, name: string) => void;
  toggleBucket: (id: string) => void;
  focusBucket: (id: string) => void;
  disableAll: () => void;
  reorderBuckets: (orderedIds: string[]) => void;
  importBuckets: (json: string) => void;
  exportBuckets: () => string;
}

export const useBucketsStore = create<BucketsStore>()(
  persist(
    (set, get) => ({
      buckets: [],

      addBucket: (name, cellIds) =>
        set((state) => {
          const order = state.buckets.length;
          const bucket: Bucket = {
            id: crypto.randomUUID(),
            name: name || `Selection ${order + 1}`,
            cellIds,
            cellCount: cellIds.length,
            enabled: false,
            createdAt: Date.now(),
            order,
          };
          return { buckets: [...state.buckets, bucket] };
        }),

      removeBucket: (id) =>
        set((state) => ({
          buckets: state.buckets.filter((b) => b.id !== id),
        })),

      renameBucket: (id, name) =>
        set((state) => ({
          buckets: state.buckets.map((b) =>
            b.id === id ? { ...b, name } : b,
          ),
        })),

      toggleBucket: (id) =>
        set((state) => ({
          buckets: state.buckets.map((b) =>
            b.id === id ? { ...b, enabled: !b.enabled } : b,
          ),
        })),

      focusBucket: (id) =>
        set((state) => ({
          buckets: state.buckets.map((b) => ({
            ...b,
            enabled: b.id === id,
          })),
        })),

      disableAll: () =>
        set((state) => ({
          buckets: state.buckets.map((b) => ({ ...b, enabled: false })),
        })),

      reorderBuckets: (orderedIds) =>
        set((state) => {
          const byId = new Map(state.buckets.map((b) => [b.id, b]));
          return {
            buckets: orderedIds
              .map((id, i) => {
                const b = byId.get(id);
                return b ? { ...b, order: i } : undefined;
              })
              .filter(Boolean) as Bucket[],
          };
        }),

      importBuckets: (json) => {
        try {
          const imported = JSON.parse(json) as Bucket[];
          if (!Array.isArray(imported)) return;
          set((state) => {
            const existingIds = new Set(state.buckets.map((b) => b.id));
            const newBuckets = imported.filter((b) => !existingIds.has(b.id));
            return { buckets: [...state.buckets, ...newBuckets] };
          });
        } catch {
          console.error('Failed to import buckets');
        }
      },

      exportBuckets: () => JSON.stringify(get().buckets, null, 2),
    }),
    { name: 'tessera-buckets' },
  ),
);
