import React from 'react';
import { Search, X } from 'lucide-react';

/**
 * Clean, responsive search bar where the input and search icon are separate flex elements
 * so the icon never overlaps placeholder text or input content.
 */
export default function SearchBar({
  value,
  onChange,
  onSubmit,
  placeholder = 'Search customer, mobile, room, booking ID...',
  autoFocus = false,
  className = '',
  compact = false,
}) {
  return (
    <div
      className={`flex items-center w-full rounded-lg border border-slate-300 bg-white focus-within:border-royal-700 focus-within:ring-2 focus-within:ring-royal-700/20 overflow-hidden transition-all ${className}`}
    >
      <input
        type="text"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
        placeholder={placeholder}
        className={`flex-1 min-w-0 bg-transparent text-slate-900 placeholder:text-slate-400 focus:outline-none ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2.5 text-sm'
        }`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="px-2 text-slate-400 hover:text-slate-600 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      )}
      <button
        type="button"
        onClick={() => onSubmit && onSubmit()}
        aria-label="Search"
        className={`flex items-center justify-center bg-royal-800 text-gold-400 hover:bg-royal-700 transition-colors shrink-0 ${
          compact ? 'px-3 py-2' : 'px-4 py-2.5'
        }`}
      >
        <Search className="w-4 h-4" />
      </button>
    </div>
  );
}
