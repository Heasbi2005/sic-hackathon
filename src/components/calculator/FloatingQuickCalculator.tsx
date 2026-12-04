/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Calculator } from 'lucide-react';
import { QuickCalculatorModal } from './QuickCalculatorModal';

/**
 * Global floating trigger for the general-purpose quick calculator.
 * Positioned at bottom inline-end outside the mobile bottom navigation thumb path.
 */
export const FloatingQuickCalculator: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="group fixed bottom-20 end-3 z-40 flex size-13 items-center justify-center rounded-full bg-brand-600 text-text-on-brand shadow-lg transition-all hover:scale-105 hover:bg-brand-700 active:scale-95 sm:bottom-5 sm:end-5 cursor-pointer"
        title="حاسبة سريعة"
        aria-label="فتح الحاسبة السريعة"
      >
        <Calculator
          className="size-5.5 transition-transform group-hover:rotate-6"
          aria-hidden="true"
        />
      </button>

      <QuickCalculatorModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
};
