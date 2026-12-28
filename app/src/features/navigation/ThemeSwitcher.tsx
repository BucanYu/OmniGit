import React, { useState, useRef, useEffect } from 'react';
import { useAppStore, type AppTheme } from '../../store/useAppStore';
import { Sun, Moon, Terminal, Compass, Check } from 'lucide-react';
import { useTranslation } from '../../locales';

interface ThemeOption {
  id: AppTheme;
  name: string;
  descKey: 'darculaDesc' | 'lightDesc' | 'slateDesc' | 'arcticDesc';
  icon: React.ComponentType<{ className?: string }>;
  colors: string[];
}

const THEMES: ThemeOption[] = [
  {
    id: 'darcula',
    name: 'IDEA Darcula',
    descKey: 'darculaDesc',
    icon: Moon,
    colors: ['#17181c', '#24272e', '#4b83e8'],
  },
  {
    id: 'idea-light',
    name: 'IDEA Light',
    descKey: 'lightDesc',
    icon: Sun,
    colors: ['#f6f7f9', '#ffffff', '#2563eb'],
  },
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    descKey: 'slateDesc',
    icon: Terminal,
    colors: ['#0c1016', '#181f29', '#2f81f7'],
  },
  {
    id: 'nord-frost',
    name: 'Nord Frost',
    descKey: 'arcticDesc',
    icon: Compass,
    colors: ['#222731', '#303846', '#88c0d0'],
  },
];

export function ThemeSwitcher() {
  const { t } = useTranslation();
  const { theme, setTheme } = useAppStore();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeThemeObj = THEMES.find((t) => t.id === theme) || THEMES[0];
  const ActiveIcon = activeThemeObj.icon;

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative" ref={containerRef}>
      {/* Persistent High-Contrast Theme Trigger Button with Per-Theme Accent Signature */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={`theme-topbar-pill flex items-center gap-1.5 px-2.5 py-1 cursor-pointer text-xs ${
          isOpen ? 'theme-topbar-pill-active' : ''
        }`}
        title={t.themes.currentThemeTooltip(activeThemeObj.name)}
      >
        <span
          className="w-2 h-2 rounded-full shrink-0 ring-1 ring-black/15 dark:ring-white/25"
          style={{ backgroundColor: activeThemeObj.colors[2] }}
        />
        <ActiveIcon className="w-3.5 h-3.5 text-theme-muted shrink-0" />
        <span className="text-[11px] font-semibold text-theme-main hidden sm:inline">
          {activeThemeObj.name}
        </span>
      </button>

      {/* Dropdown Panel */}
      {isOpen && (
        <div className="absolute right-0 top-full mt-1.5 w-64 theme-dropdown-panel rounded-lg py-1.5 z-50 text-xs text-theme-main font-sans">
          <div className="px-3 py-1 text-[10px] font-semibold text-theme-dim uppercase tracking-wider border-b border-theme-border-subtle flex items-center justify-between">
            <span>{t.themes.switchThemeHeader}</span>
            <span className="text-theme-muted">{t.themes.optionsCount(THEMES.length)}</span>
          </div>

          <div className="py-1 space-y-0.5">
            {THEMES.map((item) => {
              const isSelected = item.id === theme;
              const ItemIcon = item.icon;

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    setTheme(item.id);
                    setIsOpen(false);
                  }}
                  className={`px-3 py-2 flex items-center justify-between cursor-pointer transition ${
                    isSelected
                      ? 'bg-theme-active/80 text-theme-main font-semibold'
                      : 'hover:bg-theme-hover text-theme-muted hover:text-theme-main'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ItemIcon
                      className={`w-4 h-4 shrink-0 ${
                        isSelected ? 'text-sky-400' : 'text-theme-dim'
                      }`}
                    />
                    <div className="flex flex-col min-w-0">
                      <span className="truncate text-xs">{item.name}</span>
                      <span className="text-[10px] text-theme-dim truncate">{t.themes[item.descKey]}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {/* Color Swatch Dots */}
                    <div className="flex items-center gap-1">
                      {item.colors.map((c, i) => (
                        <span
                          key={i}
                          className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>

                    {/* Active Check */}
                    {isSelected ? (
                      <Check className="w-3.5 h-3.5 text-sky-400 shrink-0 ml-1" />
                    ) : (
                      <span className="w-3.5 h-3.5 shrink-0 ml-1" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
