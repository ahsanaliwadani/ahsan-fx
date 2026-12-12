import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface CustomSelectOption<T extends string> {
  value: T;
  label: string;
  sublabel?: string;
  group?: string;
  icon?: React.ReactNode;
  badge?: string;
  keywords?: string;
}

interface CustomSelectProps<T extends string> {
  value: T;
  options: CustomSelectOption<T>[];
  onChange: (value: T) => void;
  title?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  menuWidthClass?: string;
  ariaLabel?: string;
}

export function CustomSelect<T extends string>({
  value,
  options,
  onChange,
  title = 'Select option',
  searchable = false,
  searchPlaceholder = 'Search...',
  menuWidthClass = 'min-w-[260px]',
  ariaLabel,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const desktopInputRef = useRef<HTMLInputElement | null>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? options[0],
    [options, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q)) ||
        (opt.group && opt.group.toLowerCase().includes(q)) ||
        (opt.keywords && opt.keywords.toLowerCase().includes(q))
    );
  }, [options, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, CustomSelectOption<T>[]>();
    for (const opt of filtered) {
      const g = opt.group ?? '';
      const bucket = map.get(g);
      if (bucket) bucket.push(opt);
      else map.set(g, [opt]);
    }
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);

    // Focus search box on desktop automatically
    if (searchable && window.innerWidth >= 768) {
      window.setTimeout(() => desktopInputRef.current?.focus(), 40);
    }

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open, searchable]);

  const handleSelect = (val: T) => {
    onChange(val);
    setOpen(false);
  };

  const renderOptionsList = (isMobile: boolean) => (
    <div className={isMobile ? 'overflow-y-auto flex-1 px-3 pb-4 space-y-3' : 'max-h-72 overflow-y-auto p-1.5 space-y-1.5'}>
      {filtered.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400">No matching options</div>
      ) : (
        grouped.map(([groupName, groupOpts]) => (
          <div key={groupName || 'default'} className="space-y-0.5">
            {groupName && (
              <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {groupName}
              </div>
            )}
            {groupOpts.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => handleSelect(opt.value)}
                  className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-3 transition-colors cursor-pointer text-left ${
                    isMobile ? 'min-h-[50px] py-2.5 text-sm' : 'min-h-[38px] py-2 text-xs'
                  } ${
                    active
                      ? 'bg-[#22C55E]/15 text-[#F8FAFC] border border-[#22C55E]/35'
                      : 'text-slate-200 hover:bg-slate-800/75 border border-transparent'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {opt.icon}
                    <span className="min-w-0">
                      <span className="font-medium block truncate">{opt.label}</span>
                      {opt.sublabel && (
                        <span className="text-[11px] text-slate-400 block truncate">{opt.sublabel}</span>
                      )}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    {opt.badge && (
                      <span className="text-[11px] font-mono-num text-slate-400">{opt.badge}</span>
                    )}
                    {active && <Check className="w-4 h-4 text-[#22C55E]" />}
                  </span>
                </button>
              );
            })}
          </div>
        ))
      )}
    </div>
  );

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel ?? title}
        onClick={() => setOpen((o) => !o)}
        className={`w-full min-h-[44px] sm:min-h-[40px] bg-[#060B16] hover:bg-[#091022] border rounded-xl px-3 flex items-center justify-between gap-2 text-xs font-medium text-[#F8FAFC] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]/50 ${
          open ? 'border-[#22C55E]/70 ring-1 ring-[#22C55E]/30' : 'border-slate-800 hover:border-slate-700'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selected?.icon}
          <span className="truncate font-semibold">{selected?.label ?? value}</span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#22C55E]' : ''
          }`}
        />
      </button>

      {/* Desktop Floating Dropdown */}
      {open && (
        <div
          role="listbox"
          className={`hidden md:block absolute left-0 mt-1.5 w-full ${menuWidthClass} z-50 bg-[#091121] border border-slate-700/90 rounded-2xl shadow-2xl shadow-black/70 overflow-hidden`}
        >
          {searchable && (
            <div className="p-2 border-b border-slate-800">
              <div className="flex items-center gap-2 bg-[#050A14] border border-slate-800 rounded-lg px-2.5 py-1.5">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  ref={desktopInputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full bg-transparent text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none"
                />
              </div>
            </div>
          )}
          {renderOptionsList(false)}
        </div>
      )}

      {/* Mobile Bottom Sheet Drawer */}
      {open && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col justify-end">
          <button
            type="button"
            aria-label="Close selector"
            onClick={() => setOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
          />
          <div
            role="listbox"
            className="relative z-10 bg-[#091121] border-t border-slate-700/80 rounded-t-3xl max-h-[78vh] flex flex-col shadow-2xl"
          >
            <div className="w-10 h-1 bg-slate-600 rounded-full mx-auto mt-3 mb-1 shrink-0" />
            <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800/80 shrink-0">
              <span className="font-display font-bold text-sm text-[#F8FAFC]">{title}</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {searchable && (
              <div className="px-3 pt-3 pb-2 shrink-0">
                <div className="flex items-center gap-2.5 bg-[#050A14] border border-slate-800 rounded-xl px-3 min-h-[44px]">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full bg-transparent text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
              </div>
            )}
            {renderOptionsList(true)}
          </div>
        </div>
      )}
    </div>
  );
}
