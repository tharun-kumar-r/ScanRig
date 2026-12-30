import { useEffect, useMemo, useRef, useState } from 'react';
import { RegisteredCode } from '../types/scanner';

type MenuKey = 'file' | 'run' | 'view' | 'help' | null;

interface MenuItem {
  label?: string;
  shortcut?: string;
  separator?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

interface VsCodeTitleBarProps {
  codes: RegisteredCode[];
  simState: 'IDLE' | 'COUNTDOWN' | 'RUNNING' | 'PAUSED';
  showSidebar: boolean;
  showOutput: boolean;
  activeTab: 'simulator' | 'json';
  onSelectCode: (id: string) => void;
  onStartSim: () => void;
  onStopSim: () => void;
  onTogglePause: () => void;
  onTriggerSelected: () => void;
  onToggleSidebar: () => void;
  onToggleOutput: () => void;
  onSetTab: (tab: 'simulator' | 'json') => void;
  onExportJson: () => void;
  onClearCodes: () => void;
  onClearOutput: () => void;
  onShowShortcuts: () => void;
  onQuit: () => void;
}

export function VsCodeTitleBar({
  codes,
  simState,
  showSidebar,
  showOutput,
  activeTab,
  onSelectCode,
  onStartSim,
  onStopSim,
  onTogglePause,
  onTriggerSelected,
  onToggleSidebar,
  onToggleOutput,
  onSetTab,
  onExportJson,
  onClearCodes,
  onClearOutput,
  onShowShortcuts,
  onQuit,
}: VsCodeTitleBarProps) {
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const barRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const isDesktop = typeof window !== 'undefined' && Boolean(window.scanrigDesktop?.isDesktop);
  const isMacDesktop = isDesktop && window.scanrigDesktop?.platform === 'darwin';

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setSearchFocused(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setSearchFocused(false);
        searchInputRef.current?.blur();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setSearchFocused(true);
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const filteredCodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return codes.slice(0, 8);
    return codes
      .filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.value.toLowerCase().includes(q) ||
          c.kind.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [codes, query]);

  const menus: Record<Exclude<MenuKey, null>, { title: string; items: MenuItem[] }> = {
    file: {
      title: 'File',
      items: [
        { label: 'Bulk Import & codes.json', onClick: () => onSetTab('json') },
        { label: 'Export codes.json', onClick: onExportJson, disabled: codes.length === 0 },
        { separator: true },
        { label: 'Clear All Registered Codes', onClick: onClearCodes, disabled: codes.length === 0 },
        ...(isDesktop
          ? [{ separator: true }, { label: 'Exit', shortcut: 'Alt+F4', onClick: onQuit }]
          : []),
      ],
    },
    run: {
      title: 'Run',
      items: [
        simState === 'IDLE'
          ? { label: 'Start Simulation', shortcut: 'F9', onClick: onStartSim }
          : { label: 'Stop Simulation', shortcut: 'F9', onClick: onStopSim },
        {
          label: simState === 'PAUSED' ? 'Resume' : 'Pause',
          disabled: simState !== 'RUNNING' && simState !== 'PAUSED',
          onClick: onTogglePause,
        },
        { separator: true },
        {
          label: 'Trigger Selected Once',
          disabled: codes.length === 0 || simState !== 'IDLE',
          onClick: onTriggerSelected,
        },
      ],
    },
    view: {
      title: 'View',
      items: [
        {
          label: 'Simulator',
          shortcut: activeTab === 'simulator' ? '●' : undefined,
          onClick: () => onSetTab('simulator'),
        },
        {
          label: 'Bulk Import & JSON',
          shortcut: activeTab === 'json' ? '●' : undefined,
          onClick: () => onSetTab('json'),
        },
        { separator: true },
        { label: showSidebar ? 'Hide Primary Side Bar' : 'Show Primary Side Bar', onClick: onToggleSidebar },
        { label: showOutput ? 'Hide Output Panel' : 'Show Output Panel', onClick: onToggleOutput },
        { label: 'Clear Output Log', onClick: onClearOutput },
      ],
    },
    help: {
      title: 'Help',
      items: [
        { label: 'Keyboard Shortcuts', shortcut: 'Ctrl+P / F9', onClick: onShowShortcuts },
      ],
    },
  };

  const handleMenuClick = (key: Exclude<MenuKey, null>) => {
    setSearchFocused(false);
    setOpenMenu((prev) => (prev === key ? null : key));
  };

  return (
    <header
      ref={barRef}
      className={`app-drag relative z-40 flex h-[35px] shrink-0 items-center justify-between gap-2 border-b border-[#2B2B2B] bg-[#181818] text-[13px] text-[#CCCCCC] ${
        isDesktop
          ? isMacDesktop
            ? 'pl-[76px] pr-2'
            : 'pl-2.5 pr-[138px]'
          : 'px-2.5'
      }`}
    >
      {/* Left: App icon + VS Code native-style menu bar */}
      <div className="flex items-center gap-0.5 min-w-0 shrink-0">
        <img
          src="./icon.png"
          alt="ScanRig"
          className="mr-2 h-4 w-4 shrink-0 select-none"
          draggable={false}
        />

        <nav className="app-no-drag hidden sm:flex items-center" aria-label="Application menu">
          {(Object.keys(menus) as Array<Exclude<MenuKey, null>>).map((key) => {
            const isOpen = openMenu === key;
            return (
              <div key={key} className="relative">
                <button
                  type="button"
                  onClick={() => handleMenuClick(key)}
                  onMouseEnter={() => {
                    if (openMenu) setOpenMenu(key);
                  }}
                  className={`flex h-[22px] items-center rounded-[4px] px-2 text-[13px] font-normal leading-none transition-colors ${
                    isOpen ? 'bg-[#313131] text-white' : 'text-[#CCCCCC] hover:bg-[#2A2D2E]'
                  }`}
                >
                  {menus[key].title}
                </button>

                {isOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-[26px] z-50 min-w-[230px] rounded-[5px] border border-[#454545] bg-[#252526] py-1 shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
                  >
                    {menus[key].items.map((item, idx) =>
                      item.separator ? (
                        <div key={`sep-${idx}`} className="my-1 border-t border-[#3C3C3C]" />
                      ) : (
                        <button
                          key={item.label}
                          type="button"
                          role="menuitem"
                          disabled={item.disabled}
                          onClick={() => {
                            setOpenMenu(null);
                            item.onClick?.();
                          }}
                          className="flex h-[26px] w-full items-center justify-between gap-6 px-3 text-left text-[13px] text-[#CCCCCC] hover:bg-[#04395E] hover:text-white disabled:cursor-default disabled:text-[#6E7681] disabled:hover:bg-transparent"
                        >
                          <span className="truncate">{item.label}</span>
                          {item.shortcut && (
                            <span className="text-[12px] text-[#9D9D9D] shrink-0">
                              {item.shortcut}
                            </span>
                          )}
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Center: VS Code Command / Quick-Open Search Center */}
      <div className="app-no-drag relative mx-2 flex flex-1 max-w-[400px] min-w-[120px] justify-center">
        <div
          className={`flex h-[22px] w-full items-center gap-1.5 rounded-[6px] border px-2.5 transition-colors ${
            searchFocused
              ? 'border-[#0078D4] bg-[#252526]'
              : 'border-[#3D3D3D] bg-[#242424] hover:border-[#505050]'
          }`}
        >
          <i className="codicon codicon-search !text-[12px] text-[#9D9D9D] shrink-0" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onFocus={() => {
              setOpenMenu(null);
              setSearchFocused(true);
            }}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ScanRig"
            aria-label="Search registered codes"
            className="w-full min-w-0 bg-transparent text-[12px] text-[#CCCCCC] placeholder-[#9D9D9D] focus:outline-none"
          />
        </div>

        {searchFocused && (
          <div className="absolute left-0 right-0 top-[28px] z-50 overflow-hidden rounded-[6px] border border-[#454545] bg-[#252526] py-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
            {filteredCodes.length === 0 ? (
              <p className="px-3 py-2 text-[12px] text-[#9D9D9D]">No matching codes.</p>
            ) : (
              filteredCodes.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onSelectCode(item.id);
                    onSetTab('simulator');
                    setQuery('');
                    setSearchFocused(false);
                    searchInputRef.current?.blur();
                  }}
                  className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-[12px] text-[#CCCCCC] hover:bg-[#04395E] hover:text-white"
                >
                  <span className="truncate font-normal">{item.label}</span>
                  <span className="truncate font-mono text-[11.5px] text-[#9D9D9D]">
                    {item.value}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      {/* Right: Official VS Code layout controls + Run/Stop icon */}
      <div className="app-no-drag flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          title={showSidebar ? 'Hide Primary Side Bar' : 'Show Primary Side Bar'}
          className="flex h-[24px] w-[26px] items-center justify-center rounded-[4px] text-[#CCCCCC] hover:bg-[#2A2D2E]"
        >
          <i
            className={`codicon ${
              showSidebar ? 'codicon-layout-sidebar-left' : 'codicon-layout-sidebar-left-off'
            } !text-[15px]`}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={onToggleOutput}
          title={showOutput ? 'Hide Panel' : 'Show Panel'}
          className="flex h-[24px] w-[26px] items-center justify-center rounded-[4px] text-[#CCCCCC] hover:bg-[#2A2D2E]"
        >
          <i
            className={`codicon ${
              showOutput ? 'codicon-layout-panel' : 'codicon-layout-panel-off'
            } !text-[15px]`}
            aria-hidden="true"
          />
        </button>

        <span className="mx-1 h-4 w-[1px] bg-[#2B2B2B]" aria-hidden="true" />

        {simState === 'IDLE' ? (
          <button
            type="button"
            onClick={onStartSim}
            title="Start Simulation (F9)"
            className="flex h-[24px] w-[26px] items-center justify-center rounded-[4px] text-[#89D185] hover:bg-[#2A2D2E]"
          >
            <i className="codicon codicon-play !text-[15px]" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onStopSim}
            title="Stop Simulation (F9)"
            className="flex h-[24px] w-[26px] items-center justify-center rounded-[4px] text-[#F48771] hover:bg-[#2A2D2E]"
          >
            <i className="codicon codicon-debug-stop !text-[15px]" aria-hidden="true" />
          </button>
        )}
      </div>
    </header>
  );
}
