import React from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  icon?: React.ReactNode;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ icon, children, className = '', ...props }, ref) => {
    return (
      <div className="relative w-full">
        {icon && (
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none flex items-center">
            {icon}
          </div>
        )}
        <select
          ref={ref}
          className={`w-full h-12 appearance-none bg-slate-50/60 border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-slate-900 transition-all duration-200 focus:bg-white focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 py-2 pl-10 pr-3.5 cursor-pointer ${
            icon ? 'pr-10' : 'pr-3.5'
          } ${className}`}
          {...props}
        >
          {children}
        </select>
        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none flex items-center">
          <ChevronDown className="w-4 h-4 stroke-[2]" />
        </div>
      </div>
    );
  }
);

Select.displayName = 'Select';
