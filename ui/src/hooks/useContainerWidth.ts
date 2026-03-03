import { useState, useEffect, type RefObject } from 'react';

export function useContainerWidth(ref: RefObject<HTMLDivElement | null>, defaultWidth = 800) {
  const [containerWidth, setContainerWidth] = useState(defaultWidth);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const resizeObserver = new ResizeObserver((entries) => {
      const width = entries[0].contentRect.width;
      setContainerWidth(width || defaultWidth);
    });
    resizeObserver.observe(el);
    return () => resizeObserver.disconnect();
  }, [ref, defaultWidth]);

  return containerWidth;
}
