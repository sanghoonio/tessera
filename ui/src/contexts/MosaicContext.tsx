import { createContext, useContext, useRef, useState, useEffect, type ReactNode } from 'react';
import * as vg from '@uwdata/vgplot';
import { useConfigStore } from '../stores/config';
import { orbit } from 'ldrs';

interface MosaicContextValue {
  coordinator: InstanceType<typeof vg.Coordinator>;
  isReady: boolean;
  error: Error | null;
}

const MosaicContext = createContext<MosaicContextValue | null>(null);

export function useCoordinator() {
  const context = useContext(MosaicContext);
  if (!context) {
    throw new Error('useCoordinator must be used within MosaicProvider');
  }
  return context;
}

orbit.register();

export function MosaicProvider({ children }: { children: ReactNode }) {
  const { table, connectionType, connectionURL } = useConfigStore();
  const coordinatorRef = useRef<InstanceType<typeof vg.Coordinator> | null>(null);
  const connectorRef = useRef<any>(null);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // Build or rebuild coordinator when connection config changes
  useEffect(() => {
    let cancelled = false;
    setIsReady(false);
    setError(null);

    // Clean up previous coordinator's clients
    if (coordinatorRef.current) {
      coordinatorRef.current.clear({ clients: true, cache: true });
    }

    const connector =
      connectionType === 'wasm'
        ? vg.wasmConnector()
        : vg.socketConnector(connectionURL as any);

    const coord = new vg.Coordinator(connector);
    coord.databaseConnector(connector);

    coordinatorRef.current = coord;
    connectorRef.current = connector;

    if (connectionType === 'wasm') {
      const baseURL =
        window.location.origin +
        location.pathname.split('/').slice(0, 2).join('/');

      Promise.all([
        coord.exec(vg.loadParquet(table, `${baseURL}/${table}.parquet`)),
        coord.exec(vg.loadParquet(`${table}_expr`, `${baseURL}/${table}_expr.parquet`)),
      ])
        .then(() => {
          if (!cancelled) setIsReady(true);
        })
        .catch((err) => {
          console.error('Data load error:', err);
          if (!cancelled) setError(err);
        });
    } else {
      // WebSocket — ready once connector is set
      if (!cancelled) setIsReady(true);
    }

    return () => {
      cancelled = true;
    };
  }, [table, connectionType, connectionURL]);

  // Don't render children until coordinator exists
  if (!coordinatorRef.current) {
    return (
      <div className='d-flex justify-content-center align-items-center min-vh-100'>
        <l-orbit size='28' speed='1.5' color='#6c757d'></l-orbit>
      </div>
    );
  }

  return (
    <MosaicContext.Provider
      value={{
        coordinator: coordinatorRef.current,
        isReady,
        error,
      }}
    >
      {children}
    </MosaicContext.Provider>
  );
}
