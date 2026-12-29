import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { useBlobUrl } from '../lib/useBlobUrl';
import type { PanoramaSliceRecord } from '../types/studio';

interface SliceCompareModalProps {
  slice: PanoramaSliceRecord;
  onClose: () => void;
}

export function SliceCompareModal({ slice, onClose }: SliceCompareModalProps) {
  const [split, setSplit] = useState(50);
  const { url: origUrl, loading: origLoading } = useBlobUrl(slice.original.blobKey);
  const { url: enhUrl, loading: enhLoading } = useBlobUrl(slice.enhanced?.blobKey);

  const hasEnh = Boolean(slice.enhanced && !slice.usingOriginalAsEnhanced && enhUrl);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#141311]/95 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Compare slice ${slice.index}`}
    >
      <div className="flex items-center justify-between gap-4 pb-3 text-white">
        <div>
          <h3 className="font-display text-lg font-semibold">
            Slice {slice.index} — {hasEnh ? 'Compare Original vs. Enhanced' : 'Original Preview'}
          </h3>
          <p className="font-mono text-xs tabular-nums text-[#EFE7D0]">
            Original: {slice.original.width} × {slice.original.height} px
            {hasEnh && slice.enhanced
              ? `  ·  Enhanced: ${slice.enhanced.width} × ${slice.enhanced.height} px`
              : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
          aria-label="Close comparison"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        {origLoading || (slice.enhanced && enhLoading) || !origUrl ? (
          <Loader2 className="h-7 w-7 animate-spin text-white/70" />
        ) : hasEnh && enhUrl ? (
          <div className="relative flex h-full max-h-[82vh] items-center justify-center">
            <img
              src={origUrl}
              alt={`Original slice ${slice.index}`}
              className="h-full max-h-[82vh] w-auto select-none object-contain rounded-lg"
            />
            <div
              className="absolute inset-0 overflow-hidden rounded-lg"
              style={{ clipPath: `inset(0 0 0 ${split}%)` }}
            >
              <img
                src={enhUrl}
                alt={`Enhanced slice ${slice.index}`}
                className="h-full max-h-[82vh] w-full object-contain"
              />
            </div>

            {/* Vertical divider line */}
            <div
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#F2C94C] shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
              style={{ left: `${split}%` }}
            />

            <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/75 px-2 py-0.5 text-xs font-medium text-white">
              Original
            </span>
            <span className="pointer-events-none absolute right-3 top-3 rounded-md bg-[#B82924]/90 px-2 py-0.5 text-xs font-medium text-white">
              Enhanced
            </span>
          </div>
        ) : (
          <img
            src={origUrl}
            alt={`Original slice ${slice.index}`}
            className="max-h-full max-w-full rounded-lg object-contain"
          />
        )}
      </div>

      {hasEnh && (
        <div className="mx-auto mt-3 flex w-full max-w-md items-center gap-3 text-xs text-[#EFE7D0]">
          <span>Original</span>
          <input
            type="range"
            min={0}
            max={100}
            value={split}
            onChange={(e) => setSplit(Number(e.target.value))}
            aria-label="Comparison split slider"
            className="flex-1 accent-[#F2C94C]"
          />
          <span>Enhanced</span>
        </div>
      )}
    </div>
  );
}
