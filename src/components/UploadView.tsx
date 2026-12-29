import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Compass,
  Fingerprint,
  FolderOpen,
  Loader2,
  Scissors,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { formatAspectRatio, formatBytes } from '../lib/imagePipeline';
import { useBlobUrl } from '../lib/useBlobUrl';
import type { PanoramaProject } from '../types/studio';

interface UploadViewProps {
  project: PanoramaProject;
  projectCount: number;
  loadingSample: boolean;
  busyImport: boolean;
  busyAnalyze: boolean;
  onImportFile: (file: File | undefined) => void;
  onLoadSample: () => void;
  onOpenScene: () => void;
  onAnalyze: () => void;
  onGoSlices: () => void;
  onGoViewer: () => void;
  onOpenProjects: () => void;
  onOpenIdeas: () => void;
}

export function UploadView({
  project,
  projectCount,
  loadingSample,
  busyImport,
  busyAnalyze,
  onImportFile,
  onLoadSample,
  onOpenScene,
  onAnalyze,
  onGoSlices,
  onGoViewer,
  onOpenProjects,
  onOpenIdeas,
}: UploadViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const orig = project.originalPanorama;
  const { url: origThumbUrl } = useBlobUrl(orig?.thumbBlobKey || orig?.blobKey);

  const scene = project.sceneContext;
  const sceneParts = [scene?.location, scene?.timeOfDay, scene?.atmosphere].filter(Boolean);
  const hasAnalysis = Boolean(scene?.analysis);
  const sliceCount = project.slices.length;

  const pickFile = () => inputRef.current?.click();

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <input
        ref={inputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          onImportFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Main Step 1 Card */}
      {!orig ? (
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            onImportFile(e.dataTransfer.files?.[0]);
          }}
          className={`noir-panel rounded-2xl p-6 text-center transition-colors sm:p-10 ${
            dragging ? 'border-[#B82924] bg-[#FDF3D0]' : 'bg-[#FBF8EE]'
          }`}
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-[#141311] bg-[#B82924] text-[#FBF8EE] shadow-[3px_3px_0px_#141311]">
            {busyImport ? (
              <Loader2 className="h-8 w-8 animate-spin" />
            ) : (
              <Upload className="h-8 w-8" />
            )}
          </div>

          <h1 className="mt-4 font-display text-2xl font-bold text-[#141311] sm:text-3xl">
            Step 1: Upload your 360° image
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#4D4739]">
            Pick or drop a 2:1 panorama (PNG, JPEG, or WebP). Next, you can slice it into 4 or 8
            pieces and grab your copy-ready enhancement prompt.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={pickFile}
              disabled={busyImport}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#141311] bg-[#B82924] px-6 text-sm font-bold text-[#FBF8EE] shadow-[3px_3px_0px_#141311] transition-colors hover:bg-[#951F1B] disabled:opacity-60"
            >
              <Upload className="h-4 w-4" />
              <span>{busyImport ? 'Loading…' : 'Choose 360° Image'}</span>
            </button>

            <button
              type="button"
              onClick={onLoadSample}
              disabled={loadingSample || busyImport}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#141311] bg-[#F2C94C] px-5 text-sm font-bold text-[#141311] shadow-[3px_3px_0px_#141311] transition-colors hover:bg-[#E7BA35] disabled:opacity-60"
            >
              {loadingSample ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>{loadingSample ? 'Loading sample…' : 'Try Sample Image'}</span>
            </button>
          </div>
        </section>
      ) : (
        <section
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            onImportFile(e.dataTransfer.files?.[0]);
          }}
          className={`noir-panel rounded-2xl p-4 sm:p-5 ${
            dragging ? 'border-[#B82924] bg-[#FDF3D0]' : 'bg-[#FBF8EE]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#3A7A3A]" />
              <h1 className="font-display text-lg font-bold text-[#141311] sm:text-xl">
                Ready to slice
              </h1>
            </div>
            <button
              type="button"
              onClick={pickFile}
              disabled={busyImport}
              className="min-h-[34px] rounded-lg border-2 border-[#141311] bg-[#EAE1C8] px-3 text-xs font-bold text-[#141311] hover:bg-[#E2D6B8] disabled:opacity-60"
            >
              {busyImport ? 'Loading…' : 'Replace image'}
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border-2 border-[#141311] bg-[#141311]">
            {origThumbUrl && (
              <img
                src={origThumbUrl}
                alt={orig.originalName}
                className="max-h-[260px] w-full object-cover"
              />
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
            <p className="truncate font-display text-base font-bold text-[#141311]">
              {orig.originalName}
            </p>
            <p className="font-mono text-xs tabular-nums text-[#4D4739]">
              {orig.width} × {orig.height} px · {formatAspectRatio(orig.width, orig.height)} ·{' '}
              {formatBytes(orig.fileSize)}
            </p>
          </div>

          {orig.isEquirectangularWarning && orig.warningMessage && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#B88B28] bg-[#FDF3D0] px-3 py-2 text-xs text-[#734D0D]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{orig.warningMessage}</span>
            </div>
          )}

          {/* Clear Next Actions */}
          <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[#E5DBC0] pt-4">
            <button
              type="button"
              onClick={onGoSlices}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl border-2 border-[#141311] bg-[#B82924] px-5 text-sm font-bold text-[#FBF8EE] shadow-[2px_2px_0px_#141311] transition-colors hover:bg-[#951F1B] sm:flex-none"
            >
              <Scissors className="h-4 w-4" />
              <span>{sliceCount > 0 ? 'Go to Slices' : 'Next: Slice & Prompt'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onAnalyze}
              disabled={busyAnalyze}
              className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border-2 border-[#141311] bg-[#F2C94C] px-4 text-xs font-bold text-[#141311] shadow-[2px_2px_0px_#141311] transition-colors hover:bg-[#E7BA35] disabled:opacity-60 sm:text-sm"
            >
              {busyAnalyze ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analyzing…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>{hasAnalysis ? 'Re-analyze' : 'Analyze Photo'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onGoViewer}
              className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border-2 border-[#141311] bg-[#FBF8EE] px-4 text-xs font-bold text-[#141311] shadow-[2px_2px_0px_#141311] transition-colors hover:bg-[#EAE1C8] sm:text-sm"
            >
              <Compass className="h-4 w-4" />
              <span>View 360°</span>
            </button>
          </div>
        </section>
      )}

      {/* Optional Sesame Scene Context Card */}
      <section className="noir-panel rounded-2xl bg-[#FBF8EE] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Clapperboard className="h-4 w-4 shrink-0 text-[#B82924]" />
              <h2 className="font-display text-sm font-bold text-[#141311] sm:text-base">
                Sesame Scene <span className="font-normal text-[#6B6452]">(optional)</span>
              </h2>
              {scene?.fingerprint && (
                <span className="inline-flex items-center gap-1 rounded-md border border-[#3A7A3A] bg-[#E3EFE0] px-2 py-0.5 font-mono text-[11px] font-bold text-[#2D622D]">
                  <Fingerprint className="h-3 w-3" />
                  {scene.fingerprint}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#4D4739]">
              {sceneParts.length > 0 ? (
                <>
                  <span className="font-semibold text-[#141311]">{sceneParts.join(' · ')}</span>
                  {scene?.worldEra ? ` — ${scene.worldEra}` : ''}
                </>
              ) : (
                'Tell Gemini what place, time of day, and era this is (like 1996 VHS Rental Store) so Analyze writes a sharper prompt.'
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenScene}
            className="min-h-[38px] shrink-0 rounded-xl border-2 border-[#141311] bg-[#EAE1C8] px-3.5 text-xs font-bold text-[#141311] hover:bg-[#E2D6B8]"
          >
            {scene?.location ? 'Edit Scene' : 'Set Scene'}
          </button>
        </div>
      </section>

      {/* Quiet Secondary Shortcuts */}
      <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
        <button
          type="button"
          onClick={onGoViewer}
          className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#2A2722]/40 bg-[#FBF8EE]/80 px-3 text-xs font-semibold text-[#4D4739] hover:border-[#141311] hover:bg-[#FBF8EE] hover:text-[#141311]"
        >
          <Compass className="h-3.5 w-3.5" />
          <span>Already-made 360°</span>
        </button>

        <button
          type="button"
          onClick={onOpenProjects}
          className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#2A2722]/40 bg-[#FBF8EE]/80 px-3 text-xs font-semibold text-[#4D4739] hover:border-[#141311] hover:bg-[#FBF8EE] hover:text-[#141311]"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          <span>Saved Projects ({projectCount})</span>
        </button>

        <button
          type="button"
          onClick={onOpenIdeas}
          className="flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#2A2722]/40 bg-[#FBF8EE]/80 px-3 text-xs font-semibold text-[#4D4739] hover:border-[#141311] hover:bg-[#FBF8EE] hover:text-[#141311]"
        >
          <Wand2 className="h-3.5 w-3.5" />
          <span>Idea Lab</span>
        </button>
      </div>
    </div>
  );
}
