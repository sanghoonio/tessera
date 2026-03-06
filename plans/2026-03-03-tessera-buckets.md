---
date: 2026-03-03
status: complete
description: Cell buckets (saved selections) — Phase 5A only. R package + Comparisons deferred to separate plan.
---

# Phase 5A: Cell Buckets (Saved Selections)

## Context

Phases 1-4 are complete: single coordinator, decomposed components, embedding-atlas WebGL, typed data layer. Users can brush cells on the UMAP and cross-filter all panels, but selections are ephemeral — they vanish on navigation or page reload. Saved selections ("buckets") are the prerequisite for group-vs-group comparisons and differential expression.

This plan covers **only Phase 5A (buckets)**. The R package (5B) and Comparisons page (5C) will be planned separately after buckets are verified working.

**Reference implementation:** bedbase-ui's `bucket-context.tsx` — React context with localStorage persistence, `enabled` toggle per bucket, `focusBucket()` single-select mode, `isIn()` SQL predicates for UMAP highlighting.

---

## Design Decisions

### React Context vs Zustand store

bedbase-ui uses a React Context for buckets. However, Tessera already uses Zustand for config (`stores/config.ts`). Using `zustand/middleware/persist` gives us localStorage for free with less boilerplate than a manual `useEffect` sync. We'll use Zustand for consistency.

### cell_id lists (not predicates)

Mosaic Selection predicates are opaque SQL tied to coordinator state — can't serialize them. Store concrete `cell_id` string arrays. Simple, portable (JSON export/import), works across sessions.

### `enabled` toggle (not single-select)

Following bedbase-ui: each bucket has an `enabled` boolean. Multiple buckets can be active simultaneously. Also provide `focusBucket()` for single-select mode (disables all others, enables one).

### Highlighting via `$embeddingFilter` (not `$umapBrush`)

Bucket highlighting should filter the embedding-atlas view and downstream panels. Use `$embeddingFilter` (which excludes `$umapBrush` to avoid the UMAP hiding its own brush). Create a dedicated `$bucketSelection` and add it to the composite filters. This way bucket + interactive brush coexist.

---

## Steps

### 1. Add `fetchSelectedCellIds` to clients

**Modify: `ui/src/clients.ts`**

```typescript
export async function fetchSelectedCellIds(
  coordinator: Coordinator,
  table: string,
  selection: Selection,
): Promise<string[]>
```

Approach: create a one-shot `makeClient` that captures the current predicate in its `query` callback, runs `SELECT DISTINCT CAST(cell_id AS VARCHAR) FROM {table} WHERE {predicate}`, and resolves a Promise with the result array.

**Reuse:** `makeClient` from `@uwdata/mosaic-core` (same pattern as `fetchColumnCountsFilter` in `clients.ts:51`). `Query` from `@uwdata/mosaic-sql`.

### 2. Create buckets store

**New file: `ui/src/stores/buckets.ts`**

```typescript
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface Bucket {
  id: string;           // crypto.randomUUID()
  name: string;         // user-provided or auto "Selection N"
  cellIds: string[];    // concrete cell_id list
  cellCount: number;    // cellIds.length (cached for display)
  color: string;        // auto-assigned from palette
  enabled: boolean;     // whether highlighted on UMAP
  createdAt: number;    // Date.now()
  order: number;        // display order
}

interface BucketsStore {
  buckets: Bucket[];
  addBucket: (name: string, cellIds: string[]) => void;
  removeBucket: (id: string) => void;
  renameBucket: (id: string, name: string) => void;
  toggleBucket: (id: string) => void;
  focusBucket: (id: string) => void;       // disable all, enable one
  disableAll: () => void;
  reorderBuckets: (orderedIds: string[]) => void;
  importBuckets: (json: string) => void;
  exportBuckets: () => string;             // returns JSON string
}
```

Color palette: 8 distinct colors cycled by `buckets.length % 8`.

`persist` middleware config: `{ name: 'tessera-buckets' }` for localStorage key.

### 3. Add `$bucketSelection` to useSelections

**Modify: `ui/src/hooks/useSelections.ts`**

Add a new Selection ref:
```typescript
const $bucketSelection = useRef(vg.Selection.intersect()).current;
```

Include `$bucketSelection` in the composite filters (`$allFilter`, `$embeddingFilter`, `$saturationFilter`, `$densityFilter`) so that activating a bucket cross-filters all downstream panels.

Add `$bucketSelection` to the `handleReset()` function.

Return `$bucketSelection` from the hook.

### 4. Create BucketsPanel component

**New file: `ui/src/components/projections/BucketsPanel.tsx`**

Props: `coordinator`, `table`, `$allFilter` (to query selected cells), `$bucketSelection` (to apply bucket highlights).

UI:
- **Save button**: "Save Selection" — calls `fetchSelectedCellIds(coordinator, table, $allFilter)`, then `addBucket(name, cellIds)`. Disabled when no active selection (filteredCells === totalCells).
- **Bucket list**: Each row shows: color swatch, name (editable on double-click), cell count, enabled toggle (checkbox or eye icon), delete button (X).
- **Toggle**: Click row → `toggleBucket(id)` → update `$bucketSelection` predicate.
- **Export**: Download all buckets as JSON file.
- **Import**: File upload → `importBuckets(json)`.

When enabled buckets change, build a combined predicate using `isIn()` from mosaic-sql (same approach as bedbase-ui):
```typescript
const enabledCellIds = buckets
  .filter(b => b.enabled)
  .flatMap(b => b.cellIds);

if (enabledCellIds.length > 0) {
  const predicate = isIn(column('cell_id'), enabledCellIds.map(id => literal(id)));
  $bucketSelection.update({ source: bucketSource, value: enabledCellIds, predicate });
} else {
  $bucketSelection.reset();
}
```

### 5. Wire BucketsPanel into ControlsSidebar

**Modify: `ui/src/components/projections/ControlsSidebar.tsx`**

Add a collapsible "Saved Selections" section containing `<BucketsPanel>`. Pass through required props from ProjectionsView.

**Modify: `ui/src/components/projections/ProjectionsView.tsx`**

Pass `coordinator`, `table`, `$allFilter`, `$bucketSelection` down to ControlsSidebar → BucketsPanel.

---

## Critical Files

| File | Action | Purpose |
|------|--------|---------|
| `ui/src/clients.ts` | modify | Add `fetchSelectedCellIds` |
| `ui/src/stores/buckets.ts` | new | Zustand store with localStorage persist |
| `ui/src/hooks/useSelections.ts` | modify | Add `$bucketSelection` to composite filters |
| `ui/src/components/projections/BucketsPanel.tsx` | new | Bucket management UI |
| `ui/src/components/projections/ControlsSidebar.tsx` | modify | Add BucketsPanel section |
| `ui/src/components/projections/ProjectionsView.tsx` | modify | Pass bucket props down |

**Existing code to reuse:**
- `makeClient` from `@uwdata/mosaic-core` — for `fetchSelectedCellIds`
- `Query`, `isIn`, `column`, `literal` from `@uwdata/mosaic-sql` — for bucket predicates
- `vg.Selection.intersect()` — for `$bucketSelection` (same pattern as other selections in `useSelections.ts`)
- `zustand/middleware/persist` — for localStorage (Zustand already a dependency)

---

## Verification

1. **Build**: `npm run build` succeeds with no type errors
2. **Save flow**: Brush cells on UMAP → click "Save Selection" → enter name → bucket appears in sidebar with correct cell count
3. **Persistence**: Reload page → buckets still listed in sidebar
4. **Toggle**: Click bucket toggle → UMAP dims non-matching cells, gene stats tables update to show stats for bucket cells
5. **Multi-toggle**: Enable two buckets → union of both highlighted
6. **Focus**: Double-click bucket → only that bucket enabled
7. **Delete**: Click X → bucket removed from list and localStorage
8. **Export/Import**: Export JSON → clear all → Import JSON → buckets restored
9. **Cross-filter**: With bucket active, brush additionally on QC panel → intersection of bucket + QC brush reflected in gene stats
10. **Large dataset**: Test with lung dataset (25k+ cells) — save selection of ~10k cells, verify no performance issues

---

## Implementation Log

**Date:** 2026-03-03

### What was implemented

All 5 steps completed. Build passes with no type errors.

### Files created
- `ui/src/stores/buckets.ts` — Zustand store with `persist` middleware (localStorage key `tessera-buckets`). Bucket interface, all CRUD ops, import/export JSON, focusBucket, disableAll.
- `ui/src/components/projections/BucketsPanel.tsx` — Compact sidebar UI. Pin icon toggle (`bi-pin`/`bi-pin-fill`), trash icon delete, inline rename on double-click, cell count badge. Single action row: Save / Clear / download / upload icons. All `btn-secondary` fill buttons.

### Files modified
- `ui/src/clients.ts` — Added `fetchSelectedCellIds()` using one-shot `makeClient` pattern. Queries `DISTINCT CAST(cell_id AS VARCHAR)` with current selection predicate, resolves Promise with string array.
- `ui/src/hooks/useSelections.ts` — Added `$bucketSelection` (intersect Selection). Included in all 4 composite filters (`$allFilter`, `$embeddingFilter`, `$saturationFilter`, `$densityFilter`). Added to `handleReset()`. Returned from hook.
- `ui/src/components/projections/ProjectionsView.tsx` — Added collapsible "Saved Selections" card in right sidebar column between Settings and Gene Stats. Passes `coordinator`, `table`, `$allFilter`, `$bucketSelection` to BucketsPanel.

### Deviations from plan
- **No ControlsSidebar.tsx**: Plan referenced this file but it doesn't exist. BucketsPanel wired directly into ProjectionsView's right column instead.
- **Removed `color` field**: Per-bucket color palette was vestigial — buckets filter cells but don't color them on the UMAP. Removed `color` from Bucket interface and the `BUCKET_COLORS` palette entirely.
- **No primary buttons**: All buttons use `btn-secondary` per project styling convention.
