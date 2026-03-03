---
date: 2026-03-03
status: in-progress
description: Master plan for Tessera refactoring — Mosaic architecture, component decomposition, embedding-atlas, typed data layer, new features
---

# Tessera Master Refactoring Plan

## Context

Tessera is a single-cell RNA-seq visualization tool built on Mosaic/vgplot + DuckDB. It was written before Claude Code and has accumulated significant architectural debt. The core problem: `Plots.tsx` (1,404 lines) creates **9 separate Mosaic coordinators on every render**, all visualization logic lives in one component with ~30 useState hooks, the data layer is untyped, and the UMAP is an SVG scatter that won't scale past ~5k cells.

The reference architecture comes from **bedbase-ui**, which uses the same Mosaic stack with a proper coordinator context, decomposed components, and Apple's embedding-atlas for WebGL scatter rendering. The goal is to bring Tessera to that level of quality, then build features on top.

The R server (`api/`) stays as-is.

---

## Phase 1: Mosaic Architecture Foundation

**Goal:** Eliminate the 9-coordinator antipattern. Create a single shared coordinator in a React context. Upgrade Mosaic to >=0.19.0 (required for embedding-atlas in Phase 3).

### 1.1 Upgrade Mosaic packages

Bump versions in `ui/package.json`:
- `@uwdata/mosaic-core`: `^0.18.0` → `^0.21.0`
- `@uwdata/mosaic-sql`: `^0.18.0` → `^0.21.0`
- `@uwdata/vgplot`: `^0.18.0` → `^0.21.0`

Check for breaking API changes between 0.18 and 0.21 (Selection API, Coordinator constructor, createAPIContext).

### 1.2 Create MosaicContext

**New file: `ui/src/contexts/MosaicContext.tsx`**

Pattern from `mosaic_guide_react.md` (lines 112-143) and bedbase-ui's `mosaic-coordinator-context.tsx`:

```typescript
// Singleton coordinator via useRef (survives re-renders)
// Lazy-initialized with WASM or WebSocket connector based on config store
// Exposes: coordinator, isReady, error, initializeData()
```

Key design decisions:
- `useRef` for the coordinator (not useState — it's mutable, not state)
- Connector type read from Zustand config store
- For WASM: `initializeData()` runs `coordinator.exec(vg.loadParquet(...))` for main + expr tables
- For WebSocket: connector handles server connection; no local data loading needed
- `isReady` flips to true after data is loaded (WASM) or connection is established (WebSocket)

**New file: `ui/src/hooks/useCoordinatorSetup.ts`**

Encapsulates the async data-loading logic currently at Plots.tsx lines 129-142:
- Load `${table}.parquet` and `${table}_expr.parquet` for WASM mode
- Set `isReady` / `error` state
- Re-initialize when `table` or `connectionType` changes in config store

### 1.3 Wire into app

**Modify: `ui/src/main.tsx`**
- Wrap app in `<MosaicProvider>` above the router

**Modify: `ui/src/components/Plots.tsx`**
- Remove lines 119-167 (9 coordinator creations + connector setup)
- Replace with `const coordinator = useCoordinator()` from context
- For plot functions that need `createAPIContext`, use `vg.createAPIContext({ coordinator })` — sharing the coordinator but creating plot-scoped API surfaces
- **Critical:** Replace `coordinator.clear({ clients: true, cache: true })` in cleanup functions with per-client `client.destroy()` calls. Never clear the shared coordinator globally.

**Modify: `ui/src/components/pages/Config.tsx`**
- Remove its ad-hoc coordinator creation; use `useCoordinator()`

### 1.4 Verify

- App loads, all 4 plot panels render correctly
- Cross-filtering works (brush UMAP → QC updates, brush QC → UMAP highlights)
- Gene stats tables update on selection changes
- Browser DevTools → Memory tab: no longer climbs on every state change
- Switch between WASM/WebSocket in Config page works
- `npm run build` succeeds with no type errors

**Complexity:** Medium-Large
**Files:** 2 new, 3 modified

---

## Phase 2: Component Decomposition

**Goal:** Break the 1,404-line `Plots.tsx` into focused components. Extract selection state and shared hooks.

### 2.1 Extract custom hooks

**New file: `ui/src/hooks/useSelections.ts`**

Owns all 8 Selection refs + 3 composite filters + `handleReset()`. Currently scattered across Plots.tsx lines 169-229.

```typescript
export function useSelections() {
  // 8 Selection refs (useRef, created once)
  const $legendBrush = useRef(vg.Selection.crossfilter()).current;
  const $umapBrush = useRef(vg.Selection.intersect()).current;
  // ... $nFeatureBrush, $nCountBrush, $percentMTBrush, $sampleBrush,
  //     $featureCurveBrush, $featureUMICurveBrush

  // 3 composite filters
  const $saturationFilter = useRef(vg.Selection.intersect({
    include: [$legendBrush, $umapBrush, $nFeatureBrush, $nCountBrush, $percentMTBrush, $sampleBrush]
  })).current;
  const $densityFilter = useRef(vg.Selection.intersect({
    include: [$legendBrush, $umapBrush, $featureCurveBrush, $featureUMICurveBrush, $sampleBrush]
  })).current;
  const $allFilter = useRef(vg.Selection.intersect({
    include: [/* all 8 */]
  })).current;

  const handleReset = useCallback(() => { /* reset all 8 */ }, []);
  return { /* all selections + filters + reset */ };
}
```

**New file: `ui/src/hooks/useDatasetMetadata.ts`**

Encapsulates Plots.tsx lines 495-514: fetches cell types, samples, cluster count, gene names from coordinator on mount.

**New file: `ui/src/hooks/useContainerWidth.ts`**

Encapsulates the ResizeObserver at Plots.tsx lines 655-665.

### 2.2 Extract plot components

Each component receives its specific props (coordinator, selections, dimensions, data) and manages its own vgplot rendering + useEffect lifecycle.

**New file: `ui/src/components/projections/CollapsibleCard.tsx`**

Reusable wrapper replacing the ~10 duplicated card/collapse patterns:
```typescript
interface CollapsibleCardProps {
  title: string;
  id: string;
  show: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}
```

**New file: `ui/src/components/projections/UmapPlot.tsx`**

Extracts the `plotUMAP()` function (Plots.tsx lines 252-326) + UMAP-specific state (umapFill, gene, gene2, geneComparisonMode, legendPosition) + the gene selector UI. Receives coordinator, table, $allFilter, $umapBrush, $legendBrush, containerWidth.

**New file: `ui/src/components/projections/QCPanel.tsx`**

Extracts `plotQC()` (lines 328-393) + QC toggle state. Receives coordinator, table, samples, $densityFilter, individual QC brushes, $sampleBrush, containerWidth.

**New file: `ui/src/components/projections/SaturationPanel.tsx`**

Extracts `plotSaturation()` (lines 395-449). Receives coordinator, table, samples, $saturationFilter, curve brushes, $sampleBrush, containerWidth.

**New file: `ui/src/components/projections/ProportionsPanel.tsx`**

Extracts `plotProportions()` (lines 451-493). Receives coordinator, table, samples, $allFilter, containerWidth.

**New file: `ui/src/components/projections/GeneStatsPanel.tsx`**

Consolidates the 4 gene expression tables (rates, means, CVs, folds) + their useEffects (lines 516-578) + count tables (lines 580-606). Each table is a collapsible sub-section. Receives coordinator, table, genes, cellTypes, samples, $allFilter.

**New file: `ui/src/components/projections/ControlsSidebar.tsx`**

Extracts the settings card: plot visibility toggles, reset button. Receives all show/setShow pairs + handleReset.

**New file: `ui/src/components/projections/ProjectionsView.tsx`**

The layout orchestrator. Replaces `Plots.tsx`. Wires together:
- `useCoordinator()` from context
- `useSelections()` for all selection state
- `useDatasetMetadata()` for cell types, samples, genes
- `useContainerWidth()` for responsive sizing
- Local state for visibility toggles
- Renders: ControlsSidebar + UmapPlot + GeneStatsPanel + QCPanel + SaturationPanel + ProportionsPanel

### 2.3 Clean up

**Modify: `ui/src/components/pages/Projections.tsx`** — import ProjectionsView instead of Plots
**Delete: `ui/src/components/Plots.tsx`**

### 2.4 Verify

- Visual regression: every panel looks identical before and after
- All cross-filtering works across components
- Show/hide toggles work for every panel
- Gene selection + UMAP color fill changes work
- Reset button clears all selections
- Responsive layout still works
- `npm run build` succeeds

**Complexity:** Large (most lines changed, but structural — moving code, not rewriting logic)
**Depends on:** Phase 1
**Files:** ~10 new, 2 modified, 1 deleted

---

## Phase 3: Embedding Atlas Integration

**Goal:** Replace the SVG vgplot UMAP with `EmbeddingViewMosaic` from embedding-atlas. Get WebGL rendering, lasso selection, density mode, and legend filtering.

### 3.1 Install embedding-atlas

Add to `ui/package.json`:
```
"embedding-atlas": "^0.15.0"
```

Peer deps already satisfied by Phase 1 upgrade (`@uwdata/mosaic-core >= 0.19.0`, `react >= 17.0.0`).

### 3.2 Create the embedding plot component

**New file: `ui/src/components/projections/EmbeddingPlot.tsx`**

Wraps `EmbeddingViewMosaic` from `embedding-atlas/react`:

```tsx
import { EmbeddingViewMosaic } from 'embedding-atlas/react';

interface EmbeddingPlotProps {
  coordinator: Coordinator;
  table: string;
  categoryColumn: string;       // 'cluster', 'sample', gene column, etc.
  categoryColors: string[];     // tableau20 or gene expression gradient
  filter: Selection;            // for legend pinning
  width: number;
  height: number;
  onPointSelection: (points: DataPoint[]) => void;
  onRangeSelection: (value: Rectangle | Point[] | null) => void;
}

// Renders:
<EmbeddingViewMosaic
  coordinator={coordinator}
  table={table}
  x="UMAP_1"
  y="UMAP_2"
  identifier="cell_id"
  text="cluster"
  category={categoryColumn}
  categoryColors={categoryColors}
  additionalFields={{ Sample: 'sample', nFeature: 'nFeature_RNA', ... }}
  filter={filter}
  width={width}
  height={height}
  selection={selectedPoints}
  onSelection={handlePointSelection}
  rangeSelectionValue={rangeSelectionValue}
  onRangeSelection={handleRangeSelection}
  config={{ autoLabelEnabled: false }}
  customTooltip={{ class: CellTooltip, props: { ... } }}
/>
```

### 3.3 Wire lasso selection

**New file: `ui/src/utils/predicates.ts`**

Port the `pointInPolygonPredicate` from bedbase-ui's `umap-utils.ts` — ray-casting algorithm expressed as DuckDB SQL via mosaic-sql builders. Used when `onRangeSelection` returns polygon vertices (lasso) or rectangle bounds.

When a range selection happens:
1. Build a WHERE predicate (rectangle: BETWEEN, polygon: point-in-polygon)
2. Query coordinator for matching cell_ids
3. Feed result into the selection state to cross-filter other panels

### 3.4 Wire to existing cross-filter system

The key integration point: embedding-atlas selections need to feed into `$umapBrush` (or a new `$embeddingSelection`) so that QC panels, gene stats, and proportions all respond.

Two approaches:
- **Option A:** Use `$umapBrush.update()` directly when embedding-atlas fires selection events. This integrates with the existing composite filters without changes.
- **Option B:** Replace `$umapBrush` with a Mosaic `Selection` passed as `filter` to `EmbeddingViewMosaic`, letting it manage the selection internally.

Prefer **Option A** for minimal disruption — the embedding plot is a selection *source* that updates the shared selection, which downstream vgplot plots already listen to.

### 3.5 Legend pinning

Implement legend pinning using `vg.Selection.intersect()` with `filter.update()`, following the bedbase-ui pattern:

```typescript
const filter = useMemo(() => vg.Selection.intersect(), []);
const legendFilterSource = useMemo(() => ({}), []);

const handleTogglePin = (category: string) => {
  // Build predicate with vg.eq() or isIn()
  filter.update({ source: legendFilterSource, value, predicate });
};
```

Pass `filter` to `EmbeddingViewMosaic` — it re-renders the WebGL canvas to only show pinned categories.

### 3.6 Adapt color/category logic

The current `createUmapCategories()` in `utils.ts` returns vgplot-specific config (fill, colorScale, colorRange, colorDomain). For embedding-atlas, we need:
- A `category` column name (string)
- A `categoryColors` array (palette)

For ordinal categories (cluster, sample): map category names to integer indices, build palette array.
For continuous values (gene expression, QC metrics): this is trickier — embedding-atlas categories are discrete (Uint8). For gene expression overlay, we may need to discretize into bins (e.g., 8-10 expression levels) and map to a sequential color palette. Alternatively, keep the vgplot UMAP for gene-expression coloring and use embedding-atlas only for categorical views. **Decision to make during implementation.**

### 3.7 Modify UmapPlot.tsx

Replace the vgplot `plotUMAP()` call with rendering `<EmbeddingPlot>`. Keep the gene/metadata selector UI, legend position controls, and comparison mode selector. The vgplot scatter code is removed.

### 3.8 Verify

- UMAP renders in WebGL canvas (not SVG circles — check DOM)
- Pan/zoom is smooth
- Rectangle brush selection cross-filters QC and gene stats
- Lasso selection works: draw polygon → cells highlight → gene stats update
- Category coloring works for: cluster, sample, cell cycle phase
- Gene expression coloring works (or falls back to vgplot if discretization isn't feasible)
- Legend clicking pins/unpins categories
- Tooltip on hover shows cell metadata
- Performance: load lung dataset (25k+ cells) and confirm smooth interaction

**Complexity:** Large (riskiest phase — new rendering library, selection wiring)
**Depends on:** Phase 1 + Phase 2
**Files:** 2-3 new, 2-3 modified

---

## Phase 4: Query & Data Layer Cleanup

**Goal:** Type everything. Eliminate duplication in expression metric queries. Can run in parallel with Phase 3.

### 4.1 Define TypeScript interfaces

**New file: `ui/src/types/index.ts`**

```typescript
export interface CellMetadata {
  cell_id: string;
  cluster: string;
  sample: string;
  UMAP_1: number;
  UMAP_2: number;
  nFeature_RNA: number;
  nCount_RNA: number;
  percent_mt: number;
  // ...
}

export interface ExpressionMetric {
  gene: string;
  value: number;
}

export interface SelectionCounts {
  totalCells: number;
  filteredCells: number;
  cellCounts: Record<string, number>;
}
```

### 4.2 Create generic expression metric factory

**New file: `ui/src/clients/expressionMetricClient.ts`**

Replaces the 4 near-identical `fetchExpression*` functions in `clients.ts`:

```typescript
type MetricType = 'rate' | 'mean' | 'cv' | 'fold';

export function createExpressionMetricClient(
  coordinator: Coordinator,
  table: string,
  selection: Selection,
  metricType: MetricType,
  onResult: (results: ExpressionMetric[]) => void,
): MosaicClient
```

Each metric type provides its SQL expression:
- **rate:** `COUNT(CASE WHEN expr > 0 THEN 1 END) / COUNT(*) * 100`
- **mean:** `AVG(expr)`
- **cv:** `STDDEV(expr) / NULLIF(AVG(expr), 0)` with `HAVING AVG(expr) > 1`
- **fold:** selected-vs-background average ratio (structurally different — uses subquery)

The factory handles the shared boilerplate: `makeClient` setup, cell_id subquery pattern, result parsing, error handling.

### 4.3 Type existing query functions

**Modify: `ui/src/clients.ts`**
- Type `coordinator` params as `Coordinator` (not `any`)
- Type `selection` params as `Selection`
- Type return values of `fetchGeneCols`, `fetchColumnValues`, etc.
- Replace individual `fetchExpression*` exports with the factory

### 4.4 Type utils.ts

**Modify: `ui/src/utils.ts`**
- Type the return of `createUmapCategories` as `Record<string, UmapCategoryConfig>`
- Type the `bootstrapSelectStyles` object

### 4.5 Verify

- `npx tsc --noEmit` passes cleanly
- All gene stats tables still work
- All reactive updates on selection changes still fire
- Clicking gene row → UMAP fill update still works

**Complexity:** Medium
**Depends on:** Phase 2 (needs decomposed components to update their types)
**Files:** 2 new, 2-3 modified

---

## Phase 5: New Features

**Goal:** Build features that the clean architecture now makes possible. Each sub-phase is independent.

### 5a: Error Boundaries & Loading States

**New files:**
- `ui/src/components/ErrorBoundary.tsx` — React error boundary wrapping each panel
- `ui/src/components/LoadingSpinner.tsx` — reusable loading indicator

**Modify:** `ProjectionsView.tsx` — wrap each panel in `<ErrorBoundary>`. Each panel component gets proper loading/error states from the coordinator context.

**Verify:** Disconnect WebSocket mid-session → error boundary catches gracefully, other panels stay live.

**Complexity:** Small

### 5b: Saved Selections / Cell Buckets

**New files:**
- `ui/src/stores/selections.ts` — Zustand store with localStorage persistence:
  ```typescript
  interface CellGroup {
    id: string;
    name: string;
    cellIds: string[];
    createdAt: number;
  }
  ```
- `ui/src/components/projections/SavedSelectionsPanel.tsx` — UI for save/load/delete

**Modify:** `ControlsSidebar.tsx` — add "Save Selection" button that captures current selected cell_ids.

**Verify:** Save a selection, reload page, load it back — cells highlight correctly.

**Complexity:** Medium

### 5c: Comparisons Page

**New files:**
- `ui/src/components/comparisons/ComparisonsView.tsx` — layout
- `ui/src/components/comparisons/GroupSelector.tsx` — pick two saved cell groups
- `ui/src/components/comparisons/DifferentialTable.tsx` — DE genes between groups via DuckDB queries (fold change, expression rate difference)

**Modify:**
- `ui/src/components/pages/Comparisons.tsx` — render ComparisonsView
- `ui/src/components/Navbar.tsx` — uncomment Comparisons nav link

**Verify:** Select two saved groups → differential expression table populates with genes ranked by fold change.

**Depends on:** 5b
**Complexity:** Medium-Large

### 5d: URL-Driven Selection State

Encode selection state in URL query params (`?fill=cluster&gene=CD3E&group=saved-group-1`) so views are shareable.

**Modify:** `ProjectionsView.tsx` — read/write URL params via `useSearchParams()`.

**Depends on:** 5b
**Complexity:** Medium

---

## Phase Dependency Graph

```
Phase 1 (Foundation)
  │
  v
Phase 2 (Decomposition)
  │         \
  v          v
Phase 3     Phase 4     (can run in parallel)
  │         /
  v        v
Phase 5 (Features)
  ├── 5a (Error Boundaries) — independent
  ├── 5b (Saved Selections) — needs Phase 2
  ├── 5c (Comparisons) — needs 5b
  └── 5d (URL State) — needs 5b
```

## File Tree After All Phases

```
ui/src/
  main.tsx                                  (mod Phase 1)
  types/
    index.ts                                (new Phase 4)
  contexts/
    MosaicContext.tsx                        (new Phase 1)
  hooks/
    useCoordinatorSetup.ts                  (new Phase 1)
    useSelections.ts                        (new Phase 2)
    useDatasetMetadata.ts                   (new Phase 2)
    useContainerWidth.ts                    (new Phase 2)
  stores/
    config.ts                               (unchanged)
    selections.ts                           (new Phase 5b)
  clients.ts                                (mod Phase 1, 4)
  clients/
    expressionMetricClient.ts               (new Phase 4)
  utils.ts                                  (mod Phase 4)
  utils/
    predicates.ts                           (new Phase 3)
  components/
    Navbar.tsx                              (mod Phase 5c)
    CustomSelect.tsx                        (unchanged)
    ErrorBoundary.tsx                        (new Phase 5a)
    LoadingSpinner.tsx                       (new Phase 5a)
    projections/
      ProjectionsView.tsx                   (new Phase 2)
      UmapPlot.tsx                          (new Phase 2, mod Phase 3)
      EmbeddingPlot.tsx                     (new Phase 3)
      QCPanel.tsx                           (new Phase 2)
      SaturationPanel.tsx                   (new Phase 2)
      ProportionsPanel.tsx                  (new Phase 2)
      GeneStatsPanel.tsx                    (new Phase 2)
      CountsPanel.tsx                       (new Phase 2)
      ControlsSidebar.tsx                   (new Phase 2, mod Phase 5b)
      CollapsibleCard.tsx                   (new Phase 2)
      SavedSelectionsPanel.tsx              (new Phase 5b)
    comparisons/
      ComparisonsView.tsx                   (new Phase 5c)
      GroupSelector.tsx                     (new Phase 5c)
      DifferentialTable.tsx                 (new Phase 5c)
    pages/
      Projections.tsx                       (mod Phase 2)
      Comparisons.tsx                       (mod Phase 5c)
      Config.tsx                            (mod Phase 1)
      Overview.tsx                          (unchanged)
  [DELETED] components/Plots.tsx            (Phase 2)
```

## Key Reference Files

| Reference | Path | Used in |
|-----------|------|---------|
| Mosaic React guide | `tessera/mosaic_guide_react.md` | Phase 1, 2, 3 |
| bedbase-ui coordinator context | `bedbase-ui/src/contexts/mosaic-coordinator-context.tsx` | Phase 1 |
| bedbase-ui embedding plot | `bedbase-ui/src/components/umap/embedding-plot.tsx` | Phase 3 |
| bedbase-ui umap utils | `bedbase-ui/src/lib/umap-utils.ts` | Phase 3 |
| bedbase-ui umap view | `bedbase-ui/src/components/umap/umap-view.tsx` | Phase 2, 3 |
| embedding-atlas React API | `embedding-atlas/packages/embedding-atlas/src/react.ts` | Phase 3 |
| Current Plots.tsx | `tessera/ui/src/components/Plots.tsx` | Phase 1, 2 |
| Current clients.ts | `tessera/ui/src/clients.ts` | Phase 1, 4 |
| Current utils.ts | `tessera/ui/src/utils.ts` | Phase 3, 4 |

---

## Implementation Log

### 2026-03-03 — Phase 1 + Phase 2 completed

**Branch:** `embedding-atlas-refactor`
**Commit:** `665d9a0`

#### Phase 1: Mosaic Architecture Foundation

- Upgraded `@uwdata/mosaic-core`, `@uwdata/mosaic-sql`, `@uwdata/vgplot` from `^0.18.0` to `^0.21.0`
- Created `ui/src/contexts/MosaicContext.tsx`:
  - Singleton coordinator via `useRef` (survives re-renders)
  - Connector type driven by Zustand config store
  - WASM mode: loads both `${table}.parquet` and `${table}_expr.parquet` via `Promise.all`
  - WebSocket mode: marks ready immediately after connector setup
  - Exposes `coordinator`, `isReady`, `error` via `useCoordinator()` hook
- Wrapped app in `<MosaicProvider>` in `main.tsx` (above router)
- Replaced 9 separate `new vg.Coordinator(baseConnector)` calls in `Plots.tsx` with the shared coordinator from context
- Plot functions now use `vg.createAPIContext({ coordinator })` via `useMemo` for scoped API surfaces
- Replaced all `coordinator.clear({ clients: true, cache: true })` cleanup calls with DOM-level cleanup (`ref.current.replaceChildren()`)
- Config page (`Config.tsx`) retains its own ad-hoc coordinator for the WebSocket table-probing query (intentionally separate connection)
- No breaking API changes encountered in Mosaic 0.18 → 0.21 upgrade

#### Phase 2: Component Decomposition

**Extracted hooks:**
- `ui/src/hooks/useSelections.ts` — 8 Selection refs, 3 composite filters (`$saturationFilter`, `$densityFilter`, `$allFilter`), `handleReset()`
- `ui/src/hooks/useDatasetMetadata.ts` — fetches cluster count, cell types, samples, gene names from coordinator on mount
- `ui/src/hooks/useContainerWidth.ts` — ResizeObserver-based responsive width

**Extracted components:**
- `CollapsibleCard.tsx` — reusable card/collapse wrapper (replaces ~10 duplicated patterns)
- `UmapPlot.tsx` — UMAP scatter + legend + gene selector UI + settings controls. Returns `{ umapCategories, render(), settingsUI }` pattern so the parent can place render output and settings in different DOM locations
- `QCPanel.tsx` — 3 density plots (nFeature, nCount, percent_mt) + sample legend + brush value readouts
- `SaturationPanel.tsx` — feature saturation curve + hexbin UMI/feature plot + sample legend
- `ProportionsPanel.tsx` — stacked + faceted cell type proportion bar charts
- `GeneStatsPanel.tsx` — cell type counts, sample counts, and 4 gene expression tables (rates, means, CVs, folds). Includes a generic `GeneTable` sub-component to eliminate the repeated table markup
- `ProjectionsView.tsx` — layout orchestrator wiring all hooks and components together

**Cleanup:**
- Updated `Projections.tsx` to import `ProjectionsView` instead of `Plots`
- Deleted `Plots.tsx` (1,404 lines)

**Additional polish:**
- Added `ldrs` package with orbit spinner for loading states (replaces bare `<p>Loading...</p>`)
- Removed `package-lock.json` from `.gitignore` (was incorrectly ignored)

#### Deviations from Plan

- Plan called for `useCoordinatorSetup.ts` as a separate hook — this logic was folded directly into `MosaicContext.tsx` since the coordinator setup is tightly coupled to the provider lifecycle. No benefit to separating them.
- Plan called for `ControlsSidebar.tsx` as a standalone component — the settings UI is instead returned from `UmapPlot` as `settingsUI` JSX, placed inside a `CollapsibleCard` by `ProjectionsView`. This avoids an extra component that would just be a pass-through for UMAP-specific state.
- Plan called for `CountsPanel.tsx` as a separate component — counts are instead part of `GeneStatsPanel.tsx` since they share the same sidebar column and the same `$allFilter` selection dependency.

#### Status

| Phase | Status |
|-------|--------|
| Phase 1: Mosaic Architecture Foundation | Done |
| Phase 2: Component Decomposition | Done |
| Phase 3: Embedding Atlas Integration | Done |
| Phase 4: Query & Data Layer Cleanup | Pending |
| Phase 5: New Features | Pending |

### 2026-03-03 — Phase 3 completed

**Branch:** `embedding-atlas-refactor`
**Commit:** `d9a2f24`

#### Phase 3: Embedding Atlas Integration

- Installed `embedding-atlas@^0.17.0` (latest, up from plan's `^0.15.0`)
- Created `ui/src/utils/predicates.ts`:
  - Ported `pointInPolygonPredicate` and `boundingRect` from bedbase-ui's `umap-utils.ts`
  - Ray-casting algorithm expressed as DuckDB SQL via mosaic-sql builders for lasso selection
- Created `ui/src/components/projections/EmbeddingPlot.tsx`:
  - Wraps `EmbeddingViewMosaic` from `embedding-atlas/react`
  - Creates DuckDB VIEW with `DENSE_RANK() OVER (ORDER BY column) - 1` for integer category mapping
  - Self-measures container width via ResizeObserver (edge-to-edge canvas, no card-body padding)
  - Range selection (rectangle/lasso) → builds spatial predicates → `$umapBrush.update()` (Plan Option A)
  - Selection circles: queries coordinator for matching DataPoints after range selection, passes to `selection` prop
  - Legend pinning: updates `$legendBrush` with string predicates (simplified from plan — no local filter needed since `$legendBrush` feeds into `$embeddingFilter`)
  - `resetKey` prop watches for external reset signals, clears visual state (range, pins, selection circles)
- Modified `ui/src/components/projections/UmapPlot.tsx`:
  - Conditional rendering: `isEmbeddingFill` true for ordinal fills (cluster, sample) → renders `<EmbeddingPlot>` without card-body wrapper
  - Continuous fills (gene expression, QC metrics) fall back to existing vgplot scatter
  - Clears vgplot DOM elements when switching to embedding mode
- Modified `ui/src/components/projections/CollapsibleCard.tsx`:
  - Added `overflow-hidden` class to `.card` div so canvas clips to rounded corners
- Modified `ui/src/hooks/useSelections.ts`:
  - Added `$embeddingFilter`: `Selection.intersect({ include: [all filters EXCEPT $umapBrush] })`
  - External brushes cross-filter the UMAP, but UMAP's own brush doesn't filter itself
- Modified `ui/src/components/projections/ProjectionsView.tsx`:
  - Added `plotResetKey` state + `handleResetAll` callback
  - Threads `$embeddingFilter` and `plotResetKey` through to EmbeddingPlot

#### Deviations from Plan

- Plan suggested gene expression might use discretized bins for embedding-atlas. Decision: keep vgplot scatter for all continuous fills, embedding-atlas only for categorical (cluster, sample). This is simpler and avoids quantization artifacts.
- Plan proposed `$embeddingFilter` as optional. It became necessary — without it, the UMAP's own brush would filter itself via `$allFilter`, hiding unselected cells entirely.
- Plan showed separate `filter` prop + `legendFilterSource` for legend pinning. Simplified to just updating `$legendBrush` directly, which naturally feeds into `$embeddingFilter` via the `include` chain.

### 2026-03-03 — Phase 4 completed

**Branch:** `embedding-atlas-refactor`

#### Phase 4: Query & Data Layer Cleanup

- Created `ui/src/types/index.ts`:
  - Re-exports `Coordinator`, `Selection`, `MosaicClient` from `@uwdata/mosaic-core`
  - Defines `CellMetadata`, `SelectionCounts`, `UmapCategoryConfig` interfaces
- Created `ui/src/clients/expressionMetricClient.ts`:
  - `createExpressionMetricClient()` factory replaces 4 near-identical `fetchExpression*` functions
  - Unified result type: `{ gene: string; value: number }[]` (no more metric-specific keys like `exprRate`, `exprMean`, `cv`, `foldEnrichment`)
  - Shared helpers: `cellIdSubquery`, `cellIdWhere`, `buildQuery`, `parseResults`
- Modified `ui/src/clients.ts`:
  - Typed `fetchGeneCols`, `fetchColumnValues`, `fetchColumnCounts` with `Coordinator` param and return types
  - Typed `fetchColumnCountsFilter` with `Coordinator`, `Selection`, `MosaicClient`, `SelectionCounts`
  - Removed 4 `fetchExpression*` functions, replaced with re-export of factory
- Modified `ui/src/utils.ts`:
  - Added `UmapCategoryConfig` return type to `createUmapCategories` via `satisfies`
- Modified all component interfaces (`QCPanel`, `SaturationPanel`, `ProportionsPanel`, `UmapPlot`, `EmbeddingPlot`, `GeneStatsPanel`):
  - Replaced `coordinator: any` → `Coordinator`, `$*Brush: any` → `Selection`, `umapCategories: any` → `Record<string, UmapCategoryConfig>`
- Modified `ui/src/components/projections/GeneStatsPanel.tsx`:
  - Uses `createExpressionMetricClient` instead of 4 separate functions
  - Unified `{ gene: string; value: number }[]` state for all expression tables
  - `GeneTable` now uses `item.value` instead of dynamic `item[valueKey]`
  - `SelectionCounts` type for count state (removed unused `totalCells` field)
- Modified `ui/src/hooks/useDatasetMetadata.ts`:
  - Typed coordinator param as `Coordinator`

#### Deviations from Plan

- Plan called for typing `bootstrapSelectStyles` in `utils.ts` — left as-is since react-select's style function params are complex 3rd-party types and `any` is appropriate at that boundary.
- Plan called for `colorScale: 'ordinal' | 'linear'` in `UmapCategoryConfig` — widened to `string` because the `genes` entry computes colorScale via a ternary that TS cannot narrow.

#### Status

| Phase | Status |
|-------|--------|
| Phase 1: Mosaic Architecture Foundation | Done |
| Phase 2: Component Decomposition | Done |
| Phase 3: Embedding Atlas Integration | Done |
| Phase 4: Query & Data Layer Cleanup | Done |
| Phase 5: New Features | Pending |
