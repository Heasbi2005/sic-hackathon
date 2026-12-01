import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  icon?: React.ReactNode;
  iconPosition?: 'start' | 'end';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ icon, iconPosition = 'end', className = '', ...props }, ref) => {
    return (
      <div className="relative w-full">
        {icon && iconPosition === 'start' && (
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none flex items-center">
            {icon}
          </div>
        )}
        <input
          ref={ref}
          className={`w-full h-12 bg-slate-50/60 border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 transition-all duration-200 px-3.5 ${
            icon && iconPosition === 'start' ? 'pr-10' : ''
          } ${icon && iconPosition === 'end' ? 'pl-10' : ''} ${className}`}
          {...props}
        />
        {icon && iconPosition === 'end' && (
          <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none flex items-center">
            {icon}
          </div>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';
