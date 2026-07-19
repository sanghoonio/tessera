---
date: 2026-07-18
status: draft
model: Claude Opus 4.8 (1M context)
description: Frontend-only tessera — schema v2 for selective materialization (resident metadata + lazy expression) at ~1M cells, plus a standalone demo harness to validate it
---

# Tessera Frontend-Only Schema Redesign (v2)

## Context

tessera is being retargeted as a **frontend-only, in-browser** single-cell viewer — a "local iterator"
that replaces the pre-rendering of thousands of static QC / projection / clustering diagnostic plots
with live, interactive exploration. Deployment is a single public static site (Cloudflare Pages, like
its sibling `drumbeat-viewer`); **all data operations run in the browser via DuckDB-WASM**. Data enters
two ways, same engine either way:

- **Local file-drop** — a researcher's own mid-pipeline output, read via a lazy DuckDB-WASM *file
  handle* (`registerFileHandle`, browser FileReader protocol) so the file is **seeked on disk, never
  fully loaded into the WASM heap**. Nothing uploads; data stays on the machine.
- **Remote link** — a published dataset on R2/S3, queried lazily via `httpfs` **HTTP range requests**.

The **R httpuv server (`tesseraR/`) is deleted — and R is repurposed, not removed.** The server's only unique
value was 64-bit DuckDB (no 4 GB heap cap) + result caching; both are obviated by lazy parquet scanning,
and it was a hand-rolled reimplementation of Mosaic's official socket protocol anyway. Instead, `tesseraR/`
becomes an **installable R export package** (Part 4): R changes from a *runtime* dependency (a server that
must stay up, speaking a custom protocol) to a *build-time* tool (a library you call once to write a
bundle). Nothing R runs while the app is used — the deployed app is pure frontend.

**Design parameters (confirmed with user, 2026-07-18):**
- **Scale ceiling:** ~1M cells per dataset.
- **Live DE:** **nothing is precomputed.** *All* DE is computed live at query time by scanning the
  selected cells' expression — a cluster is just another selection, not a special baked-in answer. The
  spatial-locality cell ordering (D3) + cheap ranking metrics keep *modest* selections responsive; very
  large selections are *allowed to lag* (optionally cell-sampled to stay interactive). DE is therefore
  fast heuristic ranking (mean / fold-enrichment / % expressing), **not** an offline statistical marker
  test with p-values — a deliberate iterator-not-publication trade.
- **Input:** both local file-drop and remote links.
- **Pipeline integration:** bundles are exported from a standard Seurat pipeline (e.g. `seurat-pipeline`)
  at *any* checkpoint. Early stages (QC / filter) have **no embedding**; later stages (clustered /
  annotated) do. The schema and UI are therefore **embedding-optional** (manifest `embedding` flag), and
  the expression `value_type` varies by stage (raw counts pre-normalization, log-norm / SCT after). See
  Part 1b.

The core technique is **selective materialization**, exploiting single-cell's size asymmetry:

| Data | Size @1M cells | Strategy |
|---|---|---|
| Cell metadata (coords, cluster, QC) | ~150–300 MB | **Materialize** into an in-memory DuckDB table — the hot interactive path (QC brushing, projection, selection). |
| Expression matrix (sparse) | multi-GB on disk | **Never materialize** — lazy-scan the parquet (file-handle or httpfs). Only the bytes a query touches are read. |
| Gene dimension | small | Materialize (tiny). |

This plan covers (1) the **schema v2** redesign and (2) a **standalone demo harness** to validate the
schema and prove selective materialization holds memory bounded, *before* committing the main tessera
app to it.

---

## Part 1 — Schema v2

### Physical-layout problem statement

Two expression access patterns want **opposite physical orderings**:

- **P1 — color UMAP by gene G:** need `value` for gene G across *all* cells. Wants **gene-major** layout
  (gene G's rows contiguous → prune to a few row groups).
- **P2 — top/DE genes in cell selection S:** need per-gene aggregate over the cells in S. Wants
  **cell-major** layout (S's cells contiguous → prune).

A single sort order cannot serve both. This is exactly why tessera v1 already stores expression twice
(wide `gene_*` columns for P1, long `_expr` for P2). v2 keeps two copies **but makes each a
purpose-built sparse index**, and adds the trick that makes P2 pruning actually work at 1M cells.

### Artifacts (a "dataset bundle")

A bundle is a **directory / URL prefix** containing a manifest plus parquet files. Local = directory
drop; remote = manifest URL with sibling parquet paths. Files:

**1. `cell.parquet` — metadata (RESIDENT).** One row per cell, ~1M rows:
- `cell_idx` INT32 — dense surrogate key `0..N-1`, **assigned in locality order** (Hilbert-over-UMAP in
  full mode; sample-major in QC mode — see Part 1b / D3).
- `cell_id` VARCHAR — original barcode (display / export only, never a join key).
- `umap_x`, `umap_y` FLOAT — **present only when the source stage has an embedding** (absent in QC mode).
- categorical: `cluster` (one column per clustering resolution), `sample`, `phase`, `orig_ident`,
  `cell_type` … (dictionary-encoded).
- continuous QC: `n_features`, `n_counts`, `percent_mt`, `percent_ribo`, `complexity`, silhouettes …
- Materialized on load: `CREATE TABLE cell AS SELECT * FROM parquet_scan('cell.parquet')`.

**2. `expr_gene/` — gene-major sparse (LAZY, serves P1).** Long triples, nonzero entries only:
- `gene_idx` INT32, `cell_idx` INT32, `value` FLOAT (log-normalized; see decision D5).
- **Sorted by `(gene_idx, cell_idx)`**; row-groups aligned to gene boundaries. **Hive-partitioned into
  gene-blocks** (~128–256 genes/file) to bound parquet footer size and enable partition pruning at 20k+
  genes. Query: `SELECT cell_idx, value FROM expr_gene WHERE gene_idx = :g` → LEFT JOIN resident `cell`,
  `COALESCE(value, 0)`. Reads only gene G's block + row group (~a gene detected in 10% of 1M cells ≈
  100k rows ≈ sub-MB).

**3. `expr_cell/` — cell-major sparse (LAZY, serves P2).** Same triples, **sorted by `(cell_idx,
gene_idx)`**, row-grouped by `cell_idx`. Query: `SELECT gene_idx, avg(value) … FROM expr_cell WHERE
cell_idx IN (:S) GROUP BY gene_idx ORDER BY … LIMIT N`. Because `cell_idx` is spatial-locality ordered,
a spatial lasso selects a **contiguous-ish** `cell_idx` range → row-group pruning. Modest selection
(~5k cells ≈ 5M triples ≈ ~25 MB scanned) is fast; a 100k-cell selection is the allowed-to-lag case.

**4. `gene.parquet` — gene dimension (RESIDENT, tiny).** `gene_idx`, `gene_name`, optional global stats
(`mean_expr`, `pct_expressing`). ~20k rows. Powers the gene picker, name↔idx mapping, legend labels.
(No `markers.parquet` — nothing is precomputed; all DE is live over `expr_cell`, see D6.)

**5. `manifest.json` — schema descriptor.** `schema_version`, dataset name, source `stage`, `n_cells`,
`n_genes`; **`embedding`** (bool) + embedding column names when present; **`value_type`** ∈ `{counts,
lognorm, sct}`; **generic column classification** (which fields are categorical / continuous / id / QC —
driving a generic UI à la drumbeat-viewer's `fields.ts`, so any conformant bundle "just works");
gene-block size; relative file paths.

### Two design keys

**Integer surrogate keys (`cell_idx`, `gene_idx`) everywhere in expression.** 4 bytes, RLE/dict-compress
hard (cell-major `cell_idx` becomes long runs), and turn selection predicates + joins into fast integer
ops. **This directly kills the v1 `CAST(cell_id AS VARCHAR) IN (SELECT …)` anti-pattern** flagged in the
architecture review — the selection machinery produces a set of `cell_idx` ints; P2 filters on them.

**Spatial-locality cell ordering.** In full mode `cell_idx` is assigned by a **Hilbert (or Morton) curve
over `(umap_x, umap_y)`**. In QC mode (no embedding) it falls back to **sample-major, then QC-metric**
order. Since selections are *spatial* (full mode) or *by-sample / by-QC-range* (QC mode), the matching
ordering makes a selection map to a small contiguous `cell_idx` range → `expr_cell` row-group pruning
works → live-modest DE is feasible at 1M cells. This is the load-bearing optimization; without it P2 is a
near-full scan per selection.

### Sizing sanity (1M cells, ~1000 median genes/cell)

~1e9 nonzero triples/copy → ~3–6 GB parquet each (compressed), ~6–12 GB for both. Fine for lazy scan
(never fully read): P1 fetches one gene (~sub-MB); P2-modest scans ~25 MB. Multi-GB files are fine for
browser file-handle seeks and httpfs range requests. **Bundles ship all genes**, lifting v1's ~100-gene
`var_features` limit.

---

## Part 1b — Pipeline stages & viewer modes

A bundle is exported from a standard Seurat pipeline (`seurat-pipeline`), whose per-step RDS checkpoints
are the natural export points. What a bundle can show depends on how far the pipeline has run:

| Pipeline step | Checkpoint | `--stage` | Embedding? | `value_type` | Viewer mode |
|---|---|---|---|---|---|
| 1–2 load QC / SoupX | `seurat_raw` / `_decontaminated` | `qc` | ❌ | counts | **QC mode** |
| 3 filter | `seurat_filtered` | `filtered` | ❌ | counts | QC mode |
| 4 normalize + cluster | `seurat_clustered` | `clustered` | ✅ UMAP + multi-res clusters | lognorm / sct | **full mode** |
| 5 annotate | `seurat_final` | `final` | ✅ + `cell_type` | lognorm / sct | full mode |

**The "during QC" loop is pre-projection** — the README's headline use — so there is no UMAP to anchor on.
The schema and UI are therefore **embedding-optional**, keyed on `manifest.embedding`:

- **QC mode (no embedding):** no scatter. The anchor is the **QC density panel** — brush
  `nFeature`/`nCount`/`percent_mt`/`percent_ribo`/complexity per sample, watch retention update live, read
  the live top-genes readout for a brushed selection (e.g. confirm a high-MT tail is MT-gene-dominated).
  This is `QCPanel` today minus the UMAP it currently highlights into; it *replaces* the
  violin/scatter-at-every-threshold plot dump. Output of a brush = surviving cells per sample + top genes.
- **Full mode (embedding present):** everything in Part 1 as written.

**Value semantics vary by stage** (`manifest.value_type`, D12): pre-normalization stages carry raw
`counts`; step 4+ carry `lognorm` or `sct`. The UI labels the color scale / DE metric honestly rather
than pretending every bundle is log-normalized.

**Multi-resolution clustering is free** (D-note): step 4 emits several `*_snn_res.*` columns; each is just
another categorical column in `cell.parquet`, surfaced as a color-by via the generic classification.
Switching resolution in the UI = switching the fill column.

You export **the stage you are currently tuning** (D13): a `qc` bundle to set thresholds, a `clustered`
bundle to pick PCs / resolution. The loop is: export → explore in tessera → edit `config.yaml` → re-run
the affected pipeline step → re-export.

---

## Part 2 — Selective-materialization mechanism (frontend)

On bundle load:
1. **Register sources.** Local: each parquet via `registerFileHandle(name, File, BROWSER_FILEREADER,
   /*lazy*/ true)`. Remote: install `httpfs`, reference URLs directly (range requests). Directory drop
   uses `webkitdirectory` / File System Access; remote uses the manifest's relative paths.
2. **Materialize resident tables:** `cell`, `gene` (both small) → real in-memory tables.
3. **Do NOT materialize expression.** Reference `expr_gene` / `expr_cell` as **views over
   `parquet_scan()`** (or inline scans in queries). *Never* `CREATE TABLE AS SELECT *` on them — that
   copies into the heap and defeats the whole design.
4. **Per-gene transient fill (P1 + embedding-atlas).** On gene select, materialize just the current
   gene's column: `CREATE OR REPLACE TABLE cell_fill AS SELECT c.*, COALESCE(e.value,0) AS fill FROM
   cell c LEFT JOIN (SELECT cell_idx, value FROM expr_gene WHERE gene_idx=:g) e USING (cell_idx)` — 1M
   floats ≈ 4 MB, briefly resident. embedding-atlas colors `cell_fill`. This *replaces* v1's full-table
   versioned-VIEW churn and keeps the matrix lazy.

Memory: resident ≈ `cell` + `gene` + one `cell_fill` ≈ a few hundred MB at 1M. Expression never
resident. Bounded regardless of matrix size.

---

## Part 3 — Demo harness (schema validator)

A **separate, deliberately minimal** vite+react app (`demo/` — its own package, not wired into main
tessera) whose job is to *prove the schema and selective materialization work* before the big migration:

- Loads a v2 bundle (local directory drop **or** a hosted demo-bundle URL); branches on
  `manifest.embedding` to pick the mode.
- Materializes `cell` / `gene`; leaves `expr_*` lazy (views).
- Renders, each proving one claim:
  1. **Anchor view** — full mode: UMAP scatter colored by `cluster` (resident-only hot path). QC mode:
     the QC density panel with per-sample brushes (resident-only hot path, no scatter).
  2. **Color-by-gene / expression readout** (gene picker → transient `cell_fill`) — proves **P1 lazy
     scan** (full mode colors the scatter; QC mode just proves the lazy per-gene fetch).
  3. **Selection → live top-genes readout** (live `expr_cell` scan over the selected `cell_idx`, ranked by
     the cheap metric) — proves **P2**; in full mode test a whole-cluster lasso, in QC mode a per-sample /
     QC-range brush (both test that the stage's `cell_idx` ordering prunes a contiguous range).
  4. **Instrumentation overlay** — live heap estimate (`performance.memory` where available) + per-query
     wall-time + bytes-scanned, so we can *watch* memory stay bounded and lazy scans stay cheap.
- Doubles as a **conformance test**: a bundle that loads and drives these queries under a memory ceiling —
  in whichever mode its manifest declares — is a valid v2 bundle. This is where the schema gets iterated.

Ugly is fine — it is a test rig, not product.

---

## Part 4 — R export package (the load-bearing consequence)

Frontend-only **relocates** work to a first-class exporter; it does not remove it. Rather than an ad-hoc
script bound to one pipeline, the exporter is an **installable R package** living in `tesseraR/` (repurposed
from the deleted server), co-located with the frontend so the schema stays in sync (D16). It works on
*any* Seurat object, not just `seurat-pipeline` checkpoints. A Scanpy/AnnData twin follows, emitting the
same spec — the `manifest.json` schema + parquet layout is the language-neutral contract; R is the first
implementation.

**Public API (sketch):**

```r
tesseraR::export_bundle(
  object,                       # a Seurat object (any stage)
  outdir,                       # writes cell.parquet, expr_gene/, expr_cell/, gene.parquet, manifest.json
  stage    = "auto",           # auto-detect from the object; or qc|filtered|clustered|final
  assay    = NULL, value_type = NULL,  # inferred from stage (counts pre-norm; lognorm/sct after)
  genes    = "all"
)
tesseraR::validate_bundle(outdir)  # conformance check, mirrors the demo harness's query set
```

`stage = "auto"` inspects the object — has a UMAP reduction? has cluster idents? has `cell_type`? — and
sets `manifest.embedding` / `value_type` accordingly. Internals:
- Assemble `cell.parquet` from `obj@meta.data` (+ UMAP coords when present); compute `cell_idx` ordering
  (Hilbert-over-UMAP in full mode, sample-major in QC mode). Every clustering resolution → a categorical
  column. Generic column classification (categorical / continuous / id / QC) inferred here.
- Emit sparse `expr_gene/` (gene-major, gene-blocked) + `expr_cell/` (cell-major), nonzero only, all
  genes, from the stage's assay. Heavy step: sparse-matrix → two sort-ordered partitioned parquet
  (`Matrix` + `data.table` + `arrow::write_dataset`).
- Write `gene.parquet` + `manifest.json`. No markers of any kind — all DE is live in the browser (D6);
  for the rigorous Wilcoxon view, the analyst opens the pipeline's `cluster_markers.csv` in R directly.

**The `seurat-pipeline` step becomes a one-line wrapper**, not a bespoke exporter:

```r
# scripts/06_export_tessera.R (thin): read the checkpoint the config points at, call the package
tesseraR::export_bundle(readRDS(rds_for_stage), file.path(outdir, "tessera", stage), stage = stage)
```

`validate_bundle()` mirrors the demo harness conformance queries. **If the export is fiddly, the "just
drop it in" promise breaks** — the package is as much the product as the frontend, which is exactly why it
gets to be a real, tested, installable package rather than a script.

---

## Decisions & ownership

| # | Decision | Tag | Note |
|---|---|---|---|
| D1 | **Store expression twice** — gene-major (`expr_gene`, P1) + cell-major (`expr_cell`, P2) | *user-owned, surfaced* | Two sort orders = two indexes. Cost: ~2× sparse (~6–12 GB/bundle @1M) export size + longer export. Benefit: both hot paths prune. Recommend **accept**; sparse-long is far smaller than dense-wide and neither copy is ever fully read. |
| D2 | **Integer surrogate keys** `cell_idx`/`gene_idx` as the only expression join keys; `cell_id` string is display-only | *AI-owned, defended* | Kills the v1 VARCHAR-cast `IN` anti-pattern; smaller sparse files; fast integer selection predicates. |
| D3 | **Spatial-locality `cell_idx` ordering** — Hilbert-over-UMAP (full mode), sample-major (QC mode) | *AI-owned, defended* | The optimization that makes P2 row-group pruning work. Full mode: spatial lassos hit a contiguous range. QC mode (no UMAP): sample-major matches by-sample/by-range selections. Without it, P2 is a near-full scan. |
| D4 | **Never materialize expression; per-gene transient `cell_fill`** for coloring | *AI-owned, defended* | The core selective-materialization mechanism; also removes v1's full-table VIEW-versioning churn. |
| D5 | **One value column per bundle** (not raw + normalized side by side) | *user-owned, surfaced* | Ranking DE + coloring both fine on a single value. Carrying a second matrix ~doubles expr size. Recommend **one per bundle**; which one is set by the stage, see D12. |
| D6 | **Nothing precomputed — all DE is live** over `expr_cell`; large selections may lag / be cell-sampled | *user-owned, surfaced* | Confirmed 2026-07-18. Consequences: no `markers.parquet`, no marker step in the exporter, one fewer resident table — simpler. But *every* DE (incl. whole-cluster) is a scan; leans hard on D3 (a cluster is a contiguous `cell_idx` range → prunes) and on the cheap ranking metric. DE = mean / fold / % expressing, **not** a p-value marker test. UI must signal the lag/sampling boundary past a threshold, not hide it. |
| D7 | **Gene-block partition size ~128–256 genes/file** | *AI-owned, default* | Balances footer overhead vs file count at 20k genes. Tunable after demo measurements. |
| D8 | **Delete the R server; remote path = httpfs** (no bespoke server) | *user-owned, surfaced* | Already agreed. If a Tier-C backend is ever needed, use Mosaic's official `duckdb-server`, not R. |
| D9 | **Demo is a separate minimal app**, not a route in main tessera | *AI-owned, default* | Per user request; isolates schema iteration from the app migration. |
| D10 | **Bundle = directory/prefix of parquet + manifest** (not a single `.duckdb` or `.zip`) | *AI-owned, defended* | A dropped `.duckdb`/`.zip` would load whole into the heap (defeats lazy). Directory of individually-handle-registered parquet stays lazy. |
| D11 | **Embedding-optional schema** (`manifest.embedding`) → a no-scatter **QC mode** when absent | *user-owned, defended* | The "during QC" loop (steps 1–3) is pre-projection — core to the vision, not an edge case. tessera branches on the flag; QC mode anchors on the density panel. |
| D12 | **`value_type` varies by pipeline stage** (`counts` pre-norm, `lognorm`/`sct` after), manifest-declared | *user-owned, surfaced* | The expression value isn't always log-norm — a QC-stage bundle carries raw counts. UI labels the scale/DE metric per `value_type` instead of assuming. Refines D5. |
| D12a | **QC/counts bundles color & rank on raw counts** (not CPM-for-display) | *user-owned, surfaced* | Confirmed 2026-07-18. Honest to the pre-normalization stage; no implied normalization that hasn't run. Caveat: library-size confounds it (a deeply-sequenced cell reads high everywhere) — accepted; trivially switchable to CPM later since it's a display transform, not stored. |
| D13 | **Export is a per-stage pipeline step** (`06_export_tessera.R --stage …`); export the stage you're tuning | *AI-owned, default* | Matches the iterate-one-stage loop. Multiple bundles can coexist under `outputs/tessera/<stage>/` for comparison. |
| D14 | ~~Optional markers passthrough~~ — **struck 2026-07-18** | *rejected* | Dropped to keep the DE story purely live (D6). No `markers.parquet` in any bundle; the Wilcoxon view lives in the pipeline's `cluster_markers.csv`, opened in R when wanted. |
| D15 | **R becomes a build-time export *package*, not a runtime server** — `tesseraR/` is repurposed into an installable `tesseraR` R package | *AI-owned, defended* | The clean inversion: no server to run/keep-alive, no bespoke protocol to maintain; a library called once. Works on any Seurat object; the pipeline step is a one-line wrapper. A Scanpy/AnnData twin follows the same manifest+layout spec. |
| D16 | **Package lives in the tessera repo (co-located with the frontend)**, not a separate repo | *user-owned, surfaced* | Co-location keeps the exporter and the reader on one schema — directly counters the drumbeat-viewer drift lesson while the schema is still churning. Cost: R + TS in one repo; no independent R release yet. Recommend co-locate now, extract to its own repo / CRAN later once the schema stabilizes. |

## What this changes elsewhere (blast radius)

- **R export package (`tesseraR/` repurposed):** the old httpuv server is replaced by an installable R package
  (Part 4, D15/D16) — the biggest implied consequence. Bundles carry *all* genes, not v1's ~100
  `var_features`. `seurat-pipeline` gains a one-line `06_export_tessera.R` wrapper; a Python twin follows.
- **`MosaicContext`:** WASM path switches from `loadParquet` (materialize-all) to file-handle/httpfs +
  selective materialization; add `httpfs` install. Coordinator identity/ready semantics revisited (the
  ref-identity smell + `connectionType`/`connectionURL` prop threading flagged in the review go away with
  the socket path).
- **Data layer (`clients.ts`, `expressionMetricClient.ts`):** rewritten around `expr_gene`/`expr_cell` +
  int keys; the VARCHAR-cast subquery is deleted; metric queries target the cell-major table.
- **`UmapPlot` / `EmbeddingPlot`:** gene fill becomes a `cell_fill` join, not a wide `gene_*` column;
  the per-fill versioned VIEW is replaced by the transient-fill table.
- **New QC-mode UI branch:** `ProjectionsView` keys on `manifest.embedding` — full mode renders the
  scatter as today; QC mode drops it and makes the QC density panel the anchor (brush → per-sample
  retention + live top genes). The current QC-brush→UMAP-highlight wiring becomes QC-brush→retention/DE.
- **`createUmapCategories` / fill config:** driven by the manifest's generic classification instead of a
  hardcoded switch — folds in the review's "collapse the duplicated fill logic" item.
- **`stores/config.ts`:** loses `connectionType`/`connectionURL` (socket); gains bundle source (local
  handle vs remote manifest URL).
- **`stores/buckets.ts`:** bucket `cellIds` become `cell_idx` ints; needs a persisted-data migration/compat
  note (existing `tessera-buckets` localStorage holds old string ids).
- **R httpuv server + `db/*.R` + `load_duckdb.R`:** deleted; `tesseraR/` reborn as the R export package,
  `db/generate_tutorial.R` reduced to a "make a demo bundle with the package" example.

## Suggested sequencing

1. **R package skeleton + `export_bundle(stage = "qc")` → a QC-mode v2 bundle** from a
   `seurat_raw`/`seurat_filtered` checkpoint (matches the "during QC" priority; no embedding, raw counts —
   the simplest bundle shape). Scaffold `tesseraR/` as an R package (`DESCRIPTION`, `R/`, `tests/`); implement
   just the QC path first. Use a small dataset (PBMC / the pipeline's `pbmc3k-demo`) for a fast loop.
2. **Demo harness** in QC mode against that bundle; instrument memory + query cost; **iterate the schema
   here**. Then add a `--stage clustered` bundle to exercise full mode + Hilbert ordering.
3. Scale-test up (synthetic ~1M) to validate pruning + the lag boundary (D6) and tune D7.
4. Only then migrate main tessera (MosaicContext → data layer → plots → stores → QC-mode branch → delete
   R server).

## Open questions to resolve before/at implementation

- D6: the live-DE lag/sampling threshold (at what selection size do we cell-sample, and how is it shown)?
  — defer; pick empirically from the demo harness timing overlay.
- Local **directory** drop UX: File System Access API vs `webkitdirectory` fallback; Safari support.
- Remote bundle **CORS**: R2 bucket policy must allow the deploy origin for httpfs range GETs.
