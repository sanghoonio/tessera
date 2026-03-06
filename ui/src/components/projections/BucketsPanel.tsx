import { useState, useEffect, useRef, useMemo } from 'react';
import * as vg from '@uwdata/vgplot';
import { isIn } from '@uwdata/mosaic-sql';
import { fetchSelectedCellIds } from '../../clients';
import { useBucketsStore } from '../../stores/buckets';
import type { Coordinator, Selection } from '../../types';

interface BucketsPanelProps {
  coordinator: Coordinator;
  table: string;
  $allFilter: Selection;
  $bucketSelection: Selection;
}

export function BucketsPanel({
  coordinator,
  table,
  $allFilter,
  $bucketSelection,
}: BucketsPanelProps) {
  const {
    buckets,
    addBucket,
    removeBucket,
    renameBucket,
    toggleBucket,
    disableAll,
    importBuckets,
    exportBuckets,
  } = useBucketsStore();

  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bucketSource = useMemo(() => ({}), []);

  // Sync enabled buckets → $bucketSelection predicate
  useEffect(() => {
    const enabledCellIds = buckets
      .filter((b) => b.enabled)
      .flatMap((b) => b.cellIds);

    if (enabledCellIds.length > 0) {
      const predicate = isIn(
        vg.column('cell_id'),
        enabledCellIds.map((id) => vg.literal(id)),
      );
      $bucketSelection.update({
        source: bucketSource,
        value: enabledCellIds,
        predicate,
      });
    } else {
      $bucketSelection.update({
        source: bucketSource,
        value: null,
        predicate: null,
      });
    }
  }, [buckets, $bucketSelection, bucketSource]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const cellIds = await fetchSelectedCellIds(coordinator, table, $allFilter);
      if (cellIds.length === 0) return;
      addBucket('', cellIds);
    } catch (e) {
      console.error('Failed to save selection:', e);
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const json = exportBuckets();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tessera-buckets.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      importBuckets(reader.result as string);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const startEditing = (id: string) => {
    setEditingId(id);
    setTimeout(() => editInputRef.current?.select(), 0);
  };

  const commitRename = (id: string, value: string) => {
    if (value.trim()) renameBucket(id, value.trim());
    setEditingId(null);
  };

  return (
    <div className='card-body px-2 pt-2 pb-2' style={{ fontSize: '0.75rem' }}>
      {buckets.length > 0 && (
        <div className='mb-2'>
          {buckets.map((b) => (
            <div
              key={b.id}
              className='d-flex align-items-center gap-1 py-1'
              style={{ cursor: 'pointer', lineHeight: 1.2 }}
            >
              {/* Pin toggle */}
              <i
                className={b.enabled ? 'bi bi-pin-fill' : 'bi bi-pin'}
                style={{
                  fontSize: '0.7rem',
                  color: b.enabled ? '#333' : '#aaa',
                  flexShrink: 0,
                }}
                title={b.enabled ? 'Unpin' : 'Pin'}
                onClick={() => toggleBucket(b.id)}
              />

              {/* Name (editable on double-click) */}
              {editingId === b.id ? (
                <input
                  ref={editInputRef}
                  className='form-control form-control-sm py-0 px-1 flex-grow-1'
                  style={{ fontSize: '0.72rem', height: 18 }}
                  defaultValue={b.name}
                  onBlur={(e) => commitRename(b.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter')
                      commitRename(b.id, (e.target as HTMLInputElement).value);
                    if (e.key === 'Escape') setEditingId(null);
                  }}
                />
              ) : (
                <span
                  className='text-truncate flex-grow-1'
                  onDoubleClick={() => startEditing(b.id)}
                  onClick={() => toggleBucket(b.id)}
                  title='Double-click to rename'
                  style={{ opacity: b.enabled ? 1 : 0.55 }}
                >
                  {b.name}
                </span>
              )}

              {/* Cell count badge */}
              <span
                className='text-muted'
                style={{ fontSize: '0.65rem', flexShrink: 0 }}
              >
                {b.cellCount.toLocaleString()}
              </span>

              {/* Delete */}
              <i
                className='bi bi-trash3'
                style={{ fontSize: '0.65rem', opacity: 0.35 }}
                title='Delete'
                onClick={(e) => {
                  e.stopPropagation();
                  removeBucket(b.id);
                }}
              />
            </div>
          ))}
        </div>
      )}

      {/* Action row: save + clear + export/import all inline */}
      <div className='d-flex gap-1 align-items-center'>
        <button
          className='btn btn-secondary btn-sm py-0 px-2 flex-grow-1'
          style={{ fontSize: '0.7rem', lineHeight: '22px' }}
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? '...' : 'Save'}
        </button>

        {buckets.some((b) => b.enabled) && (
          <button
            className='btn btn-secondary btn-sm py-0 px-2'
            style={{ fontSize: '0.7rem', lineHeight: '22px' }}
            onClick={disableAll}
            title='Unpin all'
          >
            Clear
          </button>
        )}

        {buckets.length > 0 && (
          <>
            <button
              className='btn btn-secondary btn-sm py-0 px-1'
              style={{ fontSize: '0.7rem', lineHeight: '22px' }}
              onClick={handleExport}
              title='Export as JSON'
            >
              <i className='bi bi-download' />
            </button>
            <button
              className='btn btn-secondary btn-sm py-0 px-1'
              style={{ fontSize: '0.7rem', lineHeight: '22px' }}
              onClick={() => fileInputRef.current?.click()}
              title='Import JSON'
            >
              <i className='bi bi-upload' />
            </button>
          </>
        )}

        <input
          ref={fileInputRef}
          type='file'
          accept='.json'
          className='d-none'
          onChange={handleImport}
        />
      </div>
    </div>
  );
}
