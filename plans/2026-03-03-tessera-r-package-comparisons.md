---
date: 2026-03-03
status: draft
description: "Phase 5B: R package (tessera) — launch(seurat_obj), DE endpoint, Comparisons page"
---

# Phase 5B: R Package + Comparisons

## Context

Phase 5A (buckets) gives users saved cell selections. Now we need:
1. **R package**: Turn `api/` into a proper R package so users can run `tessera::launch(seurat_obj)` — export parquet, start server, open browser in one call.
2. **DE endpoint**: Add `POST /api/de` to the R server. The Seurat object stays in R memory so `FindMarkers()` (Wilcoxon rank-sum, p-values) can be called via HTTP.
3. **Comparisons page**: UI for selecting two buckets and running DE. Sortable table + volcano plot.

### Current state of `api/`

The `api/` directory is a *partial* R package:
- Has `DESCRIPTION` (name: `tessera-r-server`, deps: httpuv, duckdb, jsonlite, digest, cachem)
- Has `R/` with 4 files: `server.R`, `query.R`, `utils.R`, `run.R`
- **Missing**: NAMESPACE, no `@export` roxygen tags, `run.R` uses `source()` instead of package imports
- `create_server()` signature: `(con, cache, run_ui)` — no Seurat object param
- `run.R` is a CLI script (`run()` → `commandArgs()` → `dbConnect()` → `create_server()`)
- Existing helpers: `read_post_body()` in utils.R, `handle_query()` in server.R, `load_test()` in utils.R
- UI assets served from `../ui/dist/` via httpuv `staticPaths`

### Current state of `db/generate_tutorial.R`

Hard-coded PBMC workflow: Read10X → Seurat pipeline → export. Key patterns to generalize:
- `cell_id` = `1:nrow(export)` (integer, not rownames)
- `cluster` from `Idents(pbmc)` after manual rename
- `var_features` = top 100 + MT genes
- Gene columns prefixed `gene_` via `clean_sql_names()`
- Two parquets: wide (metadata + gene cols) and long (gene_name, cell_id, expr)
- Silhouette scores computed from PCA embeddings

---

## Steps

### 1. Create `export.R` — Seurat → parquet

**New file: `api/R/export.R`**

```r
#' @export
export_seurat <- function(obj, output_dir, n_features = 100, table_name = "data") {
```

Generalizes `db/generate_tutorial.R`:
- Accepts any Seurat object with UMAP reduction
- `cell_id` = `rownames(obj)` (character, more robust than integer index)
- `cluster` = `Idents(obj)` (whatever the user has set)
- Auto-detects metadata: `nFeature_RNA`, `nCount_RNA`, `percent.mt` (→ `percent_mt`), `orig.ident` (→ `orig_ident`), `sample`, `Phase` (→ `phase`)
- Skip missing columns gracefully (e.g., no `percent.mt` if user didn't compute it)
- `pca_cluster` = `obj$seurat_clusters` if available
- Silhouette scores: compute if PCA reduction exists, skip otherwise
- Variable features: `VariableFeatures(obj)[1:n_features]`, plus MT genes
- Expression matrix: `GetAssayData(obj, layer = "data")` (Seurat v5 API)
- Two outputs: `{table_name}.parquet` (wide) and `{table_name}_expr.parquet` (long)
- Returns invisible list of file paths

### 2. Create `de.R` — FindMarkers wrapper

**New file: `api/R/de.R`**

```r
#' @export
run_de <- function(obj, cells_1, cells_2, test = "wilcox", logfc_threshold = 0.25) {
  markers <- FindMarkers(obj,
    ident.1 = NULL, ident.2 = NULL,
    cells.1 = cells_1, cells.2 = cells_2,
    test.use = test, logfc.threshold = logfc_threshold
  )
  markers$gene <- rownames(markers)
  rownames(markers) <- NULL
  markers[order(markers$p_val_adj), ]
}
```

Note: `ident.1/ident.2` are set to NULL; `cells.1/cells.2` are the explicit cell barcode vectors from the buckets. This bypasses cluster identity and compares arbitrary cell groups.

### 3. Create `launch.R` — entry point

**New file: `api/R/launch.R`**

```r
#' @export
launch <- function(obj, port = 3000, browser = TRUE, n_features = 100) {
  # 1. Export to temp dir
  tmp <- file.path(tempdir(), "tessera")
  dir.create(tmp, showWarnings = FALSE, recursive = TRUE)
  table_name <- "data"
  export_seurat(obj, tmp, n_features, table_name)

  # 2. DuckDB in-memory + load parquet
  con <- duckdb::dbConnect(duckdb::duckdb(), dbdir = ":memory:")
  on.exit(duckdb::dbDisconnect(con, shutdown = TRUE), add = TRUE)
  load_parquet(con, tmp, table_name)

  # 3. Start server (with Seurat obj for DE)
  cache <- cachem::cache_mem()
  create_server(con, cache, seurat_obj = obj, port = port, open_browser = browser)
}
```

### 4. Add `load_parquet` helper to `utils.R`

**Modify: `api/R/utils.R`**

```r
#' @export
load_parquet <- function(con, dir, table_name) {
  duckdb::dbExecute(con, sprintf(
    "CREATE OR REPLACE TABLE %s AS SELECT * FROM read_parquet('%s')",
    table_name, file.path(dir, paste0(table_name, ".parquet"))
  ))
  duckdb::dbExecute(con, sprintf(
    "CREATE OR REPLACE TABLE %s_expr AS SELECT * FROM read_parquet('%s')",
    table_name, file.path(dir, paste0(table_name, "_expr.parquet"))
  ))
}
```

Replace the current `load_test()` (which hard-codes `sample_unfiltered`) with this generic version.

### 5. Modify `server.R` — add DE endpoint + Seurat param

**Modify: `api/R/server.R`**

Changes to `create_server()`:
- New signature: `create_server(con, cache, seurat_obj = NULL, port = 3000, open_browser = TRUE)`
- Add `POST /api/de` handler in the `call` function:
  ```r
  if (path == '/api/de' && method == 'POST') {
    if (is.null(seurat_obj)) {
      return(list(status = 400L, headers = headers,
                  body = toJSON(list(error = "No Seurat object loaded"), auto_unbox = TRUE)))
    }
    body <- read_post_body(req)
    result <- tryCatch({
      de <- run_de(seurat_obj, body$cells_1, body$cells_2,
                   test = body$test %||% "wilcox")
      headers$`Content-Type` <- 'application/json'
      list(status = 200L, headers = headers,
           body = toJSON(de, auto_unbox = TRUE))
    }, error = function(e) {
      list(status = 500L, headers = headers,
           body = toJSON(list(error = e$message), auto_unbox = TRUE))
    })
    return(result)
  }
  ```
- Add `GET /api/capabilities` handler:
  ```r
  if (path == '/api/capabilities') {
    headers$`Content-Type` <- 'application/json'
    return(list(status = 200L, headers = headers,
                body = toJSON(list(de = !is.null(seurat_obj)), auto_unbox = TRUE)))
  }
  ```
- UI assets: serve from `system.file("ui", package = "tessera")` instead of `../ui/dist/`
- Make port configurable (currently hard-coded 3000)

### 6. Update DESCRIPTION + add NAMESPACE

**Modify: `api/DESCRIPTION`**
```
Package: tessera
Title: Interactive Single-Cell RNA-seq Visualization
Version: 0.2.0
Imports:
    httpuv,
    duckdb,
    jsonlite,
    digest,
    cachem,
    arrow,
    data.table,
    cluster
Suggests:
    Seurat
```

Seurat goes in `Suggests` (not `Imports`) — the package works for visualization without Seurat installed. DE endpoint only activates when Seurat is available and an object is passed.

**New file: `api/NAMESPACE`**
```
export(launch)
export(export_seurat)
export(run_de)
```

### 7. Bundle UI assets in `inst/ui/`

**New: `api/inst/ui/`** — built UI assets go here.

Add a build script or Makefile step:
```bash
# From project root:
cd ui && npm run build
cp -r dist/* ../api/inst/ui/
```

The `server.R` staticPaths will reference `system.file("ui", package = "tessera")`.

### 8. Backward-compatible `run.R`

Keep `run.R` working as a standalone CLI script (for users who don't want the R package). But also make it work when `source()`'d from within the package context:

```r
# If run as script: works as before
# If loaded via devtools::load_all(): functions available via namespace
```

Simplest approach: `run.R` stays as the CLI entry point, calls the same exported functions.

---

## Phase 5C: Comparisons Page (UI)

### 9. DE client

**New file: `ui/src/clients/deClient.ts`**

```typescript
export interface DEResult {
  gene: string;
  avg_log2FC: number;
  pct_1: number;    // Seurat returns pct.1 — normalize in parsing
  pct_2: number;
  p_val: number;
  p_val_adj: number;
}

export async function runDE(
  connectionURL: string,  // ws:// URL from config store
  cells1: string[],
  cells2: string[],
  test?: string,
): Promise<DEResult[]> {
  // Convert ws:// → http:// for REST call
  const httpUrl = connectionURL.replace(/^ws/, 'http').replace(/\/$/, '');
  const resp = await fetch(`${httpUrl}/api/de`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cells_1: cells1, cells_2: cells2, test }),
  });
  if (!resp.ok) throw new Error(await resp.text());
  return resp.json();
}

export async function fetchCapabilities(
  connectionURL: string,
): Promise<{ de: boolean }> {
  const httpUrl = connectionURL.replace(/^ws/, 'http').replace(/\/$/, '');
  const resp = await fetch(`${httpUrl}/api/capabilities`);
  if (!resp.ok) return { de: false };
  return resp.json();
}
```

### 10. ComparisonsView

**New file: `ui/src/components/comparisons/ComparisonsView.tsx`**

Layout:
```
┌─────────────────────────────────────────┐
│ Group 1: [dropdown]  Group 2: [dropdown]│
│ Test: [Wilcoxon ▼]  [Run DE]            │
├─────────────────────────────────────────┤
│ Volcano Plot (left)  │ DE Table (right)  │
└─────────────────────────────────────────┘
```

- Dropdowns populated from `useBucketsStore()` (from 5A)
- "All Other Cells" special option: complement of selected bucket
- `isLoading` state during DE computation
- Error state if R server not connected or DE fails

### 11. DEResultsTable

**New file: `ui/src/components/comparisons/DEResultsTable.tsx`**

Sortable Bootstrap table. Columns: Gene, Log2 FC, % Group 1, % Group 2, P-value, Adj. P-value.
- Click column header → sort
- Click gene row → navigate to Projections with gene fill (React Router `navigate('/projections', { state: { gene } })`)
- Color-code logFC: red (up), blue (down)

### 12. VolcanoPlot

**New file: `ui/src/components/comparisons/VolcanoPlot.tsx`**

SVG scatter: x = avg_log2FC, y = -log10(p_val_adj).
- Gray (ns), red (up & significant), blue (down & significant)
- Threshold lines: logFC ±0.25, -log10(0.05)
- Hover tooltip with gene name
- Click gene → highlight in table

### 13. Wire into app

**Modify: `ui/src/components/pages/Comparisons.tsx`**
- Replace stub with `<ComparisonsView />`
- Check capabilities: if WASM mode or no DE capability, show message

**Modify: `ui/src/components/Navbar.tsx`**
- Uncomment Comparisons NavLink (lines 78-83)

---

## Critical Files

| File | Action | Purpose |
|------|--------|---------|
| `api/R/export.R` | new | `export_seurat()` — generalized parquet export |
| `api/R/de.R` | new | `run_de()` — FindMarkers wrapper |
| `api/R/launch.R` | new | `launch()` — entry point |
| `api/R/server.R` | modify | Add DE + capabilities endpoints, Seurat param |
| `api/R/utils.R` | modify | Add `load_parquet()`, generalize `load_test()` |
| `api/DESCRIPTION` | modify | Rename package, add Seurat to Suggests |
| `api/NAMESPACE` | new | Export public functions |
| `api/inst/ui/` | new dir | Bundled UI assets |
| `ui/src/clients/deClient.ts` | new | DE REST client + capabilities check |
| `ui/src/components/comparisons/ComparisonsView.tsx` | new | Comparisons layout |
| `ui/src/components/comparisons/DEResultsTable.tsx` | new | Sortable DE results |
| `ui/src/components/comparisons/VolcanoPlot.tsx` | new | SVG volcano plot |
| `ui/src/components/pages/Comparisons.tsx` | modify | Replace stub |
| `ui/src/components/Navbar.tsx` | modify | Uncomment Comparisons link |

**Existing code to reuse:**
- `read_post_body()` in `api/R/utils.R` — already parses POST JSON bodies
- `clean_sql_names()` in `api/R/utils.R` — gene name sanitization
- `handle_query()` in `api/R/server.R` — existing query dispatch (unchanged)
- `useBucketsStore()` from Phase 5A — provides cell groups for comparison
- Bootstrap table patterns from `GeneStatsPanel.tsx` — sortable table styling

---

## Verification

### R Package
1. `cd api && Rscript -e 'devtools::load_all(); launch(readRDS("path/to/seurat.rds"))'` — server starts, browser opens
2. `curl http://localhost:3000/api/capabilities` → `{"de": true}`
3. `curl -X POST http://localhost:3000/api/de -H 'Content-Type: application/json' -d '{"cells_1": ["cell1", "cell2"], "cells_2": ["cell3", "cell4"]}'` → returns DE table with gene, avg_log2FC, p_val, p_val_adj
4. UI loads via `http://localhost:3000/tessera/` with WebSocket connection

### Comparisons Page
5. Navigate to Comparisons → dropdowns show saved buckets from 5A
6. Select two buckets → Run DE → table populates with genes sorted by p-value
7. Volcano plot renders with threshold lines
8. Click gene in table → navigates to Projections with that gene as fill
9. WASM mode → Comparisons page shows "DE requires R server" message
10. `npm run build` succeeds
