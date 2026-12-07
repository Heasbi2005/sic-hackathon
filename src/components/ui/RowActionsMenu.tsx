import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';

export interface RowAction {
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  /** Destructive actions are separated and shown in the danger color. */
  danger?: boolean;
  disabled?: boolean;
  hidden?: boolean;
}

interface RowActionsMenuProps {
  actions: RowAction[];
  label?: string;
}

const MENU_WIDTH = 200;

/**
 * A single "⋮" button per table row. Options open in a floating menu that is
 * portalled to <body>, so scrollable table wrappers never clip it.
 */
export const RowActionsMenu: React.FC<RowActionsMenuProps> = ({ actions, label = 'الإجراءات' }) => {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const visible = actions.filter(a => !a.hidden);
  const regular = visible.filter(a => !a.danger);
  const destructive = visible.filter(a => a.danger);

  // Position the portalled menu next to its button (set directly on the node).
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !buttonRef.current || !menu) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const menuHeight = menu.offsetHeight;
    const fitsBelow = rect.bottom + 4 + menuHeight <= window.innerHeight - 8;
    const top = fitsBelow ? rect.bottom + 4 : Math.max(8, rect.top - 4 - menuHeight);
    // Align the menu's inline-end with the button, kept inside the viewport.
    const left = Math.min(
      Math.max(8, rect.left),
      window.innerWidth - MENU_WIDTH - 8
    );
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    menu.style.visibility = 'visible';
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointer = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  if (visible.length === 0) return null;

  const renderItem = (action: RowAction, index: number) => (
    <button
      key={`${action.label}-${index}`}
      type="button"
      role="menuitem"
      disabled={action.disabled}
      onClick={e => {
        e.stopPropagation();
        setOpen(false);
        action.onSelect();
      }}
      className={`flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-start text-[15px] transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
        action.danger
          ? 'text-danger-text hover:bg-danger-bg'
          : 'text-text-body hover:bg-surface-muted hover:text-text-heading'
      }`}
    >
      {action.icon && <span className="shrink-0 [&>svg]:size-4">{action.icon}</span>}
      <span className="truncate">{action.label}</span>
    </button>
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={e => {
          e.stopPropagation();
          setOpen(v => !v);
        }}
        className={`inline-flex size-11 items-center justify-center rounded-md text-text-muted transition-colors duration-150 cursor-pointer hover:bg-surface-muted hover:text-text-heading ${
          open ? 'bg-surface-muted text-text-heading' : ''
        }`}
      >
        <MoreVertical className="size-4" />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            onClick={e => e.stopPropagation()}
            className="invisible fixed z-50 w-50 overflow-hidden rounded-lg border border-border-default bg-surface-card py-1 shadow-lg"
          >
            {regular.map(renderItem)}
            {regular.length > 0 && destructive.length > 0 && (
              <div className="my-1 border-t border-border-default" aria-hidden="true" />
            )}
            {destructive.map(renderItem)}
          </div>,
          document.body
        )}
    </>
  );
};
