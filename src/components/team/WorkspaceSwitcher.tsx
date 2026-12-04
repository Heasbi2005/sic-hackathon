import React, { useEffect, useState } from 'react';
import { Button } from '../ui';
import { useLocale } from '../../context/LocaleContext';
import { apiFetch } from '../../services/api';

interface Workspace {
  id: string;
  name: string;
  role: string;
  current: boolean;
}

export const WorkspaceSwitcher: React.FC = () => {
  const { t } = useLocale();
  const [rows, setRows] = useState<Workspace[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await apiFetch('/api/workspaces');
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      setRows(Array.isArray(data.workspaces) ? data.workspaces : []);
    })();
  }, []);

  if (rows.length < 2) return null;
  const current = rows.find(row => row.current) || rows[0];

  const switchTo = async (tenantId: string) => {
    const res = await apiFetch('/api/workspaces/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId }),
    });
    if (!res.ok) return;
    window.sessionStorage.clear();
    window.localStorage.removeItem('vinventory_locale');
    window.location.assign('/dashboard');
  };

  return (
    <div className="relative">
      <Button variant="ghost" size="sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        {current?.name || t('workspace.switch')}
      </Button>
      {open && (
        <div role="menu" className="absolute end-0 z-50 mt-1 w-56 rounded-lg border border-border-default bg-surface-card p-1 shadow-md">
          {rows.map(row => (
            <Button
              key={row.id}
              variant="ghost"
              size="sm"
              role="menuitem"
              className="w-full justify-between"
              onClick={() => void switchTo(row.id)}
            >
              <span className="truncate">{row.name}</span>
              <span className="text-text-muted">{row.role}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
