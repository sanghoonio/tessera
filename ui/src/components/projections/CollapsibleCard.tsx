import type { ReactNode } from 'react';

interface CollapsibleCardProps {
  title: string;
  id: string;
  show: boolean;
  onToggle: () => void;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function CollapsibleCard({
  title,
  id,
  show,
  onToggle,
  defaultOpen = false,
  children,
}: CollapsibleCardProps) {
  return (
    <div className='card mb-3 shadow-sm overflow-hidden'>
      <div className='card-header text-ss d-flex justify-content-between align-items-end position-relative'>
        <span className='fw-bold'>{title}</span>
        <a
          className='text-black fs-5 ms-auto cursor-pointer stretched-link'
          onClick={onToggle}
          type='button'
          data-bs-toggle='collapse'
          data-bs-target={`#collapse${id}`}
          aria-expanded={show}
          aria-controls={`collapse${id}`}
        >
          {show ? (
            <i className='bi bi-chevron-compact-up' />
          ) : (
            <i className='bi bi-chevron-compact-down' />
          )}
        </a>
      </div>
      <div id={`collapse${id}`} className={`collapse${defaultOpen ? ' show' : ''}`}>
        {children}
      </div>
    </div>
  );
}
