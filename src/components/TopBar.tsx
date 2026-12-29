import { Clapperboard, RotateCcw } from 'lucide-react';
import type { StudioTab } from '../types/studio';

interface TopBarProps {
  activeTab: StudioTab;
  sceneFingerprint?: string;
  onSelectTab: (tab: StudioTab) => void;
  onOpenScene: () => void;
  onClear: () => void;
}

const NAV_TABS: Array<{ id: StudioTab; label: string }> = [
  { id: 'upload', label: '1. Upload' },
  { id: 'slices', label: '2. Slices' },
  { id: 'enhance', label: '3. Enhance' },
  { id: 'stitch', label: '4. Stitch' },
  { id: 'viewer', label: '360°' },
];

export function TopBar({
  activeTab,
  sceneFingerprint,
  onSelectTab,
  onOpenScene,
  onClear,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-[54px] border-b-2 border-[#141311] bg-[#141311] text-[#FBF8EE]">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-5 lg:gap-4">
        {/* Left: Wordmark + Sesame Scene */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <button
            type="button"
            onClick={() => onSelectTab('upload')}
            className="flex items-center gap-2 font-display text-base font-bold tracking-tight text-[#FBF8EE] whitespace-nowrap hover:text-[#F2C94C] sm:text-lg"
          >
            <span className="truncate max-w-[165px] sm:max-w-none">Sesame Street View</span>
            <span className="hidden rounded border border-[#F2C94C]/60 bg-[#23211C] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-widest text-[#F2C94C] lg:inline">
              Noir
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenScene}
            title={
              sceneFingerprint
                ? `Sesame Scene: ${sceneFingerprint}`
                : 'Open Sesame Scene context'
            }
            aria-label="Open Sesame Scene"
            className={`flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2 text-xs font-bold transition-colors whitespace-nowrap sm:px-2.5 ${
              sceneFingerprint
                ? 'border-[#5CA35C] bg-[#213621] text-[#D8EED5] hover:bg-[#2A452A]'
                : 'border-[#3E3A32] bg-[#23211C] text-[#F2C94C] hover:border-[#F2C94C]'
            }`}
          >
            <Clapperboard className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline">
              {sceneFingerprint ? 'Scene' : 'Sesame Scene'}
            </span>
          </button>
        </div>

        {/* Center: Straight-line numbered workflow tabs */}
        <nav
          aria-label="Workflow steps"
          className="hidden md:flex items-center gap-1 rounded-xl border border-[#3A362E] bg-[#23211C] p-1"
        >
          {NAV_TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTab(t.id)}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#FBF8EE] text-[#141311] shadow-[1px_1px_0px_#F2C94C]'
                    : 'text-[#DDD4BC] hover:bg-[#322E27] hover:text-[#FBF8EE]'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </nav>

        {/* Right: Clear / Start Fresh */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear workspace and start fresh"
            title="Clear workspace and start fresh"
            className="flex min-h-[36px] items-center gap-1 rounded-xl border border-[#3E3A32] bg-[#23211C] px-2.5 py-1.5 text-xs font-bold text-[#DDD4BC] transition-colors hover:border-[#B82924] hover:bg-[#3A1C1A] hover:text-[#FBF8EE] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>
      </div>
    </header>
  );
}
