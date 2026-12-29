'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';

export interface ActionMenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  tone?: 'default' | 'brand' | 'amber' | 'danger';
  hidden?: boolean;
  dividerBefore?: boolean;
}

interface ActionMenuProps {
  items: ActionMenuItem[];
  buttonLabel?: string;
}

export function ActionMenu({ items, buttonLabel = 'Row actions' }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; left: number }>({
    left: 0,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visibleItems = items.filter((item) => !item.hidden);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuWidth = 200;
    const estimatedHeight = Math.min(320, visibleItems.length * 36 + 16);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedHeight && rect.top > spaceBelow;

    setCoords({
      top: openUpward ? undefined : rect.bottom + 4,
      bottom: openUpward ? window.innerHeight - rect.top + 4 : undefined,
      left: Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth)),
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };

    const onWindowChange = () => setOpen(false);

    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onWindowChange);
    window.addEventListener('scroll', onWindowChange, true);

    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onWindowChange);
      window.removeEventListener('scroll', onWindowChange, true);
    };
  }, [open, visibleItems.length]);

  const toneClass = (tone?: ActionMenuItem['tone']) => {
    switch (tone) {
      case 'brand':
        return 'text-[#43682F] hover:bg-[#F4F9F1] font-semibold';
      case 'amber':
        return 'text-amber-800 hover:bg-amber-50 font-semibold';
      case 'danger':
        return 'text-rose-700 hover:bg-rose-50 font-medium';
      default:
        return 'text-slate-700 hover:bg-slate-50';
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={buttonLabel}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`p-1.5 rounded-lg border transition-colors inline-flex items-center justify-center ${
          open
            ? 'bg-slate-100 border-slate-300 text-slate-900'
            : 'bg-white border-transparent hover:border-slate-200 hover:bg-slate-100 text-slate-500 hover:text-slate-900'
        }`}
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              bottom: coords.bottom,
              left: coords.left,
              width: 200,
              zIndex: 9999,
            }}
            className="bg-white rounded-xl border border-slate-200 shadow-xl py-1.5 text-xs"
          >
            {visibleItems.map((item, idx) => (
              <React.Fragment key={item.label}>
                {item.dividerBefore && idx > 0 && (
                  <div className="my-1 border-t border-slate-100" />
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    item.onClick();
                  }}
                  className={`w-full px-3 py-2 text-left flex items-center gap-2 transition-colors ${toneClass(
                    item.tone
                  )}`}
                >
                  {item.icon && <span className="shrink-0 w-3.5 h-3.5 flex items-center justify-center">{item.icon}</span>}
                  <span className="truncate">{item.label}</span>
                </button>
              </React.Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
