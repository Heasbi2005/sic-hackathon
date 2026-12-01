/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Calculator } from 'lucide-react';
import { QuickCalculatorModal } from './QuickCalculatorModal';

/**
 * Global floating trigger for the general-purpose quick calculator.
 * Positioned bottom-left, outside the mobile bottom navigation thumb path.
 */
export const FloatingQuickCalculator: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="group fixed bottom-20 left-3 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg shadow-indigo-600/25 transition-all hover:scale-105 hover:bg-indigo-700 active:scale-95 sm:bottom-5 sm:left-5 cursor-pointer"
        title="حاسبة سريعة"
        aria-label="فتح الحاسبة السريعة"
      >
        <Calculator className="h-6 w-6 transition-transform group-hover:rotate-6" aria-hidden="true" />
      </button>

      <QuickCalculatorModal isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
};
