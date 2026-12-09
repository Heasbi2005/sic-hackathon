/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, Check, Building2, Plus, X } from 'lucide-react';
import { CompanyRecord } from '../../types/inventory';
import { useLocale } from '../../context/LocaleContext';
import { companyComponentsCopy } from '../../i18n/companyComponentsCopy';

interface SearchableCompanySelectProps {
  companies: CompanyRecord[];
  selectedCompanyId?: string;
  onSelectCompany: (company: CompanyRecord) => void;
  onAddNewCompany?: (initialName?: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  required?: boolean;
}

export const SearchableCompanySelect: React.FC<SearchableCompanySelectProps> = ({
  companies,
  selectedCompanyId,
  onSelectCompany,
  onAddNewCompany,
  placeholder,
  disabled = false,
  className = '',
  required = false,
}) => {
  const { locale } = useLocale();
  const cc = companyComponentsCopy(locale);
  const resolvedPlaceholder = placeholder ?? cc.selectPlaceholder;
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Find currently selected company
  const selectedCompany = useMemo(() => {
    if (!selectedCompanyId) return null;
    return (companies ?? []).find(c => c.id === selectedCompanyId) || null;
  }, [companies, selectedCompanyId]);

  // Filter companies based on search query
  const filteredCompanies = useMemo(() => {
    if (!searchQuery.trim()) {
      return companies ?? [];
    }
    const q = searchQuery.trim().toLowerCase();
    return (companies ?? []).filter(c => {
      const nameMatch = c.name?.toLowerCase().includes(q);
      const catMatch = c.category?.toLowerCase().includes(q);
      const codeMatch = c.code?.toLowerCase().includes(q);
      return nameMatch || catMatch || codeMatch;
    });
  }, [companies, searchQuery]);

  // Click outside listener to close dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Reset active index when filtered list changes
  useEffect(() => {
    setActiveIndex(0);
  }, [filteredCompanies.length]);

  // Scroll active item into view
  useEffect(() => {
    if (isOpen && listRef.current) {
      const activeEl = listRef.current.children[activeIndex] as HTMLElement;
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [activeIndex, isOpen]);

  const handleSelect = (company: CompanyRecord) => {
    onSelectCompany(company);
    setSearchQuery('');
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter') {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActiveIndex(prev => (prev < filteredCompanies.length - 1 ? prev + 1 : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActiveIndex(prev => (prev > 0 ? prev - 1 : filteredCompanies.length - 1));
        break;
      case 'Enter':
        e.preventDefault();
        if (filteredCompanies[activeIndex]) {
          handleSelect(filteredCompanies[activeIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        setIsOpen(false);
        setSearchQuery('');
        break;
      case 'Tab':
        setIsOpen(false);
        setSearchQuery('');
        break;
    }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSearchQuery('');
    if (inputRef.current) {
      inputRef.current.focus();
    }
    setIsOpen(true);
  };

  // Determine display value for the input
  const displayValue = isOpen
    ? searchQuery
    : selectedCompany
      ? selectedCompany.name
      : '';

  return (
    <div ref={containerRef} className={`relative w-full ${className}`} dir="rtl">
      {/* Hidden input for form validation if required */}
      {required && (
        <input
          type="text"
          value={selectedCompanyId || ''}
          required={required}
          onChange={() => {}}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />
      )}

      {/* Main Combobox Input: Fixed 48px (h-12) */}
      <div
        className={`relative flex items-center w-full h-12 bg-slate-50/60 border rounded-xl transition-all duration-200 ${
          disabled
            ? 'opacity-60 cursor-not-allowed bg-slate-100 border-slate-200'
            : isOpen
              ? 'bg-white border-indigo-500 ring-4 ring-indigo-500/15 shadow-2xs'
              : 'border-slate-200 hover:border-indigo-400'
        }`}
      >
        <div className="absolute inset-y-0 start-3.5 flex items-center text-text-muted pointer-events-none">
          {isOpen ? (
            <Search className="size-4 text-brand-600" />
          ) : (
            <Building2 className="size-4 text-text-muted" />
          )}
        </div>

        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          value={displayValue}
          placeholder={selectedCompany ? selectedCompany.name : resolvedPlaceholder}
          onFocus={() => {
            setIsOpen(true);
            setSearchQuery('');
          }}
          onChange={e => {
            setSearchQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full h-full ps-10 pe-16 text-xs font-bold text-text-heading placeholder:text-text-subtle placeholder:font-normal bg-transparent focus:outline-hidden text-start"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          autoComplete="off"
        />

        <div className="absolute inset-y-0 end-3.5 flex items-center gap-1">
          {isOpen && searchQuery && (
            <button
              type="button"
              onClick={handleClear}
              className="p-1 text-slate-400 hover:text-slate-600 rounded-md cursor-pointer transition-colors"
              title={cc.clearSearchTitle}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => {
              if (isOpen) {
                setIsOpen(false);
                setSearchQuery('');
              } else {
                setIsOpen(true);
                inputRef.current?.focus();
              }
            }}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer transition-transform"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180 text-indigo-600' : ''}`}
            />
          </button>
        </div>
      </div>

      {/* Floating Dropdown Menu: Absolute, z-50, mt-2, max-h-64, overscroll-contain, solid white background with deep shadow */}
      {isOpen && !disabled && (
        <div className="absolute z-50 w-full mt-2 bg-white border border-slate-200 rounded-xl shadow-2xl ring-1 ring-black/5 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
          {/* Header indicator */}
          <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span className="font-bold">
              {searchQuery.trim()
                ? cc.searchResults(filteredCompanies.length)
                : cc.allCompanies(companies.length)}
            </span>
            {onAddNewCompany && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onAddNewCompany(searchQuery.trim());
                }}
                className="text-indigo-600 hover:text-indigo-700 font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{cc.addNewCompany}</span>
              </button>
            )}
          </div>

          {/* Companies List */}
          <ul
            ref={listRef}
            className="max-h-64 overflow-y-auto overscroll-contain divide-y divide-slate-100 focus:outline-hidden"
            role="listbox"
          >
            {filteredCompanies.length > 0 ? (
              filteredCompanies.map((company, index) => {
                const isSelected = company.id === selectedCompanyId;
                const isHighlighted = index === activeIndex;

                return (
                  <li
                    key={company.id}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => handleSelect(company)}
                    className={`px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isHighlighted
                        ? 'bg-brand-50'
                        : isSelected
                          ? 'bg-surface-muted'
                          : 'hover:bg-surface-muted/60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`size-7 rounded-md flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-brand-600 text-text-on-brand font-bold'
                            : 'bg-surface-muted text-text-body'
                        }`}
                      >
                        <Building2 className="size-3.5" />
                      </div>
                      <div className="min-w-0 text-start">
                        <div className="text-xs font-bold text-text-heading truncate">
                          {company.name}
                        </div>
                        {company.category && (
                          <div className="text-[10px] text-text-muted truncate">
                            {company.category}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isSelected && (
                        <span className="size-5 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center">
                          <Check className="size-3.5" />
                        </span>
                      )}
                    </div>
                  </li>
                );
              })
            ) : (
              <li className="px-4 py-6 text-center text-xs text-text-muted space-y-2">
                <p>{cc.noMatch(searchQuery)}</p>
                {onAddNewCompany && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onAddNewCompany(searchQuery.trim());
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-text-on-brand text-xs font-bold rounded-md cursor-pointer transition-colors shadow-xs"
                  >
                    <Plus className="size-3.5" />
                    <span>{cc.addAsNew(searchQuery)}</span>
                  </button>
                )}
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
};
