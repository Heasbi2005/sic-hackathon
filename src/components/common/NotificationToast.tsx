/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { useToast } from '../../context/ToastContext';
import { useLocale } from '../../context/LocaleContext';
import { Toast } from '../ui/Toast';

export const NotificationToast: React.FC = () => {
  const { toasts, removeToast } = useToast();
  const { dir } = useLocale();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-5 inset-x-4 sm:inset-x-auto sm:end-5 z-[60] flex flex-col gap-2 sm:w-96 pointer-events-none"
      dir={dir}
    >
      {toasts.map(toast => (
        <div key={toast.id} className="pointer-events-auto">
          <Toast
            tone={toast.type === 'error' ? 'error' : toast.type === 'info' ? 'info' : 'success'}
            message={toast.message}
            action={toast.action}
            onClose={() => removeToast(toast.id)}
          />
        </div>
      ))}
    </div>
  );
};
