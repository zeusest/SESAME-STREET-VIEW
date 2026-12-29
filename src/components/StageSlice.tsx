import { useState } from 'react';
import {
  ArrowRight,
  Download,
  Eye,
  FolderArchive,
  Loader2,
  Scissors,
  X,
  AlertCircle,
} from 'lucide-react';
import { createAssetKey, getAssetBlob, saveAssetBlob } from '../lib/db';
import {
  computeSliceBoundaries,
  exportSlicesAsZip,
  formatBytes,
  sanitizeFileSlug,
  slicePanorama,
  triggerBlobDownload,
} from '../lib/imagePipeline';
import { useBlobUrl } from '../lib/useBlobUrl';
import type { PanoramaProject, PanoramaSliceRecord, SupportedSliceCount } from '../types/studio';
import { SceneAnalysisCard } from './SceneAnalysisCard';

interface StageSliceProps {
  project: PanoramaProject;
  busyAnalyze: boolean;
  onUpdate: (patch: Partial<PanoramaProject>, recordUndo?: boolean) => void;
  onNotify: (text: string, tone?: 'ok' | 'error' | 'info') => void;
  onGoImport: () => void;
  onOpenScene: () => void;
  onAnalyze: () => void;
  onNextStage: () => void;
}

function SliceCard({
  slice,
  total,
  projectName,
  onPreview,
  onDownload,
}: {
  slice: PanoramaSliceRecord;
  total: number;
  projectName: string;
  onPreview: () => void;
  onDownload: () => void;
}) {
  const { url } = useBlobUrl(slice.original.thumbBlobKey || slice.original.blobKey);

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-[#2A2722] bg-[#FBF8EE]">
      <button
        type="button"
        onClick={onPreview}
        className="group relative aspect-[1/2] max-h-[300px] w-full overflow-hidden bg-[#141311]"
      >
        {url ? (
          <img
            src={url}
            alt={`${projectName} slice ${slice.index} of ${total}`}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-white/60">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        )}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/65 to-transparent px-3 py-2.5 text-white">
          <span className="font-display text-sm font-semibold">Slice {slice.index}</span>
          <Eye className="h-4 w-4 opacity-90" />
        </div>
      </button>

      <div className="flex flex-1 flex-col p-3.5">
        <p className="font-mono text-xs font-medium tabular-nums text-[#141311]">
          {slice.original.width} × {slice.original.height} px
        </p>
        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#4D4739]">
          Cols {slice.startX}–{slice.endX} · {formatBytes(slice.original.fileSize)}
        </p>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={onPreview}
            className="flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl border border-[#2A2722] bg-[#EAE1C8] px-2.5 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0]"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>View</span>
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-xl bg-[#B82924] px-2.5 text-xs font-semibold text-white hover:bg-[#8E1F1B]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function SlicePreviewModal({
  slice,
  total,
  onClose,
  onDownload,
}: {
  slice: PanoramaSliceRecord;
  total: number;
  onClose: () => void;
  onDownload: () => void;
}) {
  const { url, loading } = useBlobUrl(slice.original.blobKey);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#141311]/95 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex items-center justify-between gap-4 pb-3 text-white">
        <div>
          <h3 className="font-display text-lg font-semibold">
            Slice {slice.index} of {total}
          </h3>
          <p className="font-mono text-xs tabular-nums text-[#EFE7D0]">
            {slice.original.width} × {slice.original.height} px · Lossless PNG ·{' '}
            {formatBytes(slice.original.fileSize)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onDownload}
            className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B82924] px-4 text-xs font-semibold text-white hover:bg-[#8E1F1B]"
          >
            <Download className="h-4 w-4" />
            <span>Download PNG</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
            aria-label="Close slice preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center overflow-auto">
        {loading || !url ? (
          <Loader2 className="h-7 w-7 animate-spin text-white/70" />
        ) : (
          <img
            src={url}
            alt={`Slice ${slice.index} full resolution`}
            className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          />
        )}
      </div>
    </div>
  );
}

export function StageSlice({
  project,
  busyAnalyze,
  onUpdate,
  onNotify,
  onGoImport,
  onOpenScene,
  onAnalyze,
  onNextStage,
}: StageSliceProps) {
  const [busySlice, setBusySlice] = useState(false);
  const [sliceProgress, setSliceProgress] = useState({ current: 0, total: 4 });
  const [busyZip, setBusyZip] = useState(false);
  const [previewSlice, setPreviewSlice] = useState<PanoramaSliceRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const orig = project.originalPanorama;
  const { url: origThumbUrl } = useBlobUrl(orig?.thumbBlobKey || orig?.blobKey);

  if (!orig) {
    return (
      <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-8 text-center">
        <Scissors className="mx-auto h-8 w-8 text-[#4D4739]" />
        <h2 className="mt-3 font-display text-2xl font-semibold text-[#141311]">
          Import a panorama first
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4D4739]">
          Once you bring in a 360° image, we’ll divide it into exact vertical PNG sections ready
          for enhancement.
        </p>
        <button
          type="button"
          onClick={onGoImport}
          className="mt-5 min-h-[48px] rounded-xl bg-[#B82924] px-6 text-sm font-semibold text-white hover:bg-[#8E1F1B]"
        >
          Go to Import
        </button>
      </section>
    );
  }

  const targetCount = project.sliceConfig.sliceCount;
  const activeCount = project.slices.length > 0 ? project.slices.length : targetCount;
  const plannedBounds = computeSliceBoundaries(orig.width, targetCount);

  const handleRunSlice = async (overrideCount?: SupportedSliceCount) => {
    const countToUse = overrideCount ?? targetCount;
    setErrorMsg(null);
    setBusySlice(true);
    setSliceProgress({ current: 0, total: countToUse });
    try {
      const sourceBlob = await getAssetBlob(orig.blobKey);
      if (!sourceBlob) {
        throw new Error('Could not find the original panorama in local storage.');
      }

      const nextSliceConfig = { ...project.sliceConfig, sliceCount: countToUse };
      const generated = await slicePanorama(sourceBlob, nextSliceConfig, (c, t) => {
        setSliceProgress({ current: c, total: t });
      });

      const records: PanoramaSliceRecord[] = [];
      for (const out of generated) {
        const blobKey = createAssetKey(project.id, `slice_${out.index}_orig`);
        const thumbBlobKey = createAssetKey(project.id, `slice_${out.index}_orig_thumb`);
        await saveAssetBlob(blobKey, out.blob);
        await saveAssetBlob(thumbBlobKey, out.thumbBlob);

        records.push({
          index: out.index,
          zeroIndex: out.zeroIndex,
          startX: out.startX,
          endX: out.endX,
          offsetY: 0,
          original: {
            blobKey,
            thumbBlobKey,
            originalName: `${sanitizeFileSlug(project.name)}_slice_${out.index}.png`,
            width: out.width,
            height: out.height,
            aspectRatio: out.width / out.height,
            fileSize: out.blob.size,
            format: 'PNG',
            importedAt: Date.now(),
          },
        });
      }

      const countChanged = project.slices.length > 0 && project.slices.length !== countToUse;
      onUpdate(
        {
          sliceConfig: nextSliceConfig,
          slices: records,
          status: 'sliced',
          ...(countChanged
            ? {
                stitchSettings: {
                  ...project.stitchSettings,
                  seamOffsetsY: {},
                  edgeTrims: {},
                },
                finalPanorama: undefined,
                stitchReport: undefined,
              }
            : {}),
        },
        true
      );
      onNotify(`Sliced cleanly into ${records.length} lossless PNG sections!`, 'ok');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Slicing failed. Please try again.');
    } finally {
      setBusySlice(false);
    }
  };

  const handleSelectCount = (cnt: SupportedSliceCount) => {
    if (cnt === targetCount && project.slices.length === cnt) return;
    if (project.slices.length === 0) {
      onUpdate({ sliceConfig: { ...project.sliceConfig, sliceCount: cnt } }, false);
      return;
    }
    void handleRunSlice(cnt);
  };

  const handleDownloadOne = async (slice: PanoramaSliceRecord) => {
    try {
      const blob = await getAssetBlob(slice.original.blobKey);
      if (!blob) throw new Error(`Could not read Slice ${slice.index}.`);
      const slug = sanitizeFileSlug(project.name);
      triggerBlobDownload(
        blob,
        `${String(slice.index).padStart(2, '0')}_${slug}_slice_${slice.index}_of_${project.slices.length}.png`
      );
      onNotify(`Downloaded Slice ${slice.index} (lossless PNG).`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  };

  const handleDownloadZip = async () => {
    setBusyZip(true);
    try {
      const { blob, filename } = await exportSlicesAsZip(
        project.name,
        project.slices,
        getAssetBlob
      );
      triggerBlobDownload(blob, filename);
      onNotify(`All ${project.slices.length} PNG slices downloaded as a ZIP!`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ZIP export failed.', 'error');
    } finally {
      setBusyZip(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#141311]">
              Slice Workshop ({activeCount} sections)
            </h2>
            <p className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#2A2722]/30 bg-[#EAE1C8] px-2.5 py-1 text-xs font-semibold text-[#141311]">
              <span className="text-[#4D4739]">Slicing image:</span>
              <span className="truncate">{orig.originalName}</span>
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4D4739]">
              Your panorama is split into {targetCount} exact vertical sections so external tools
              can add richer detail while keeping full original height and crisp edges.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div
              className="flex items-center rounded-xl border border-[#2A2722] bg-[#EAE1C8] p-0.5"
              role="group"
              aria-label="Slice count"
            >
              {([4, 8] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  disabled={busySlice}
                  onClick={() => handleSelectCount(cnt)}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                    targetCount === cnt
                      ? 'bg-[#B82924] text-white'
                      : 'text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311]'
                  }`}
                >
                  {cnt} slices
                </button>
              ))}
            </div>
            <span className="font-mono text-xs tabular-nums text-[#4D4739] whitespace-nowrap">
              {orig.width} × {orig.height} px
            </span>
          </div>
        </div>

        {/* Visual Cut Map Overlay */}
        <div className="mt-5">
          <div className="relative overflow-hidden rounded-2xl border border-[#2A2722] bg-[#141311]">
            {origThumbUrl && (
              <img
                src={origThumbUrl}
                alt="Panorama slice cut map"
                className="w-full max-h-[260px] object-cover opacity-95"
              />
            )}
            <div
              className={`absolute inset-0 grid ${
                targetCount === 8 ? 'grid-cols-8' : 'grid-cols-4'
              }`}
            >
              {plannedBounds.map((b, idx) => (
                <div
                  key={b.index}
                  className={`flex flex-col justify-between p-1.5 sm:p-2.5 ${
                    idx > 0 ? 'border-l border-dashed border-white/85' : ''
                  }`}
                >
                  <span className="w-fit rounded-md bg-[#141311]/80 px-1.5 py-0.5 font-display text-[11px] font-semibold text-white sm:px-2 sm:text-xs">
                    {b.index}
                  </span>
                  <span className="hidden md:inline w-fit rounded-md bg-[#141311]/75 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#EFE7D0]">
                    {b.width} px
                  </span>
                </div>
              ))}
            </div>
          </div>
          <p className="mt-2 text-xs text-[#4D4739]">
            Every pixel column is counted exactly once (zero gaps, zero duplicates). The right
            edge of Slice {targetCount} wraps directly back into the left edge of Slice 1.
          </p>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#EAC2C1] bg-[#FBECEC] px-4 py-3 text-sm text-[#7D1E1D]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Slice Action / Progress */}
        {project.slices.length === 0 ? (
          <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-[#E5DBC0] pt-5">
            <p className="text-sm text-[#4D4739]">
              Ready to create {targetCount} lossless PNG sections at full height ({orig.height} px).
            </p>
            <button
              type="button"
              onClick={() => void handleRunSlice()}
              disabled={busySlice}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#8E1F1B] disabled:opacity-60 whitespace-nowrap"
            >
              {busySlice ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    Slicing {sliceProgress.current}/{sliceProgress.total}…
                  </span>
                </>
              ) : (
                <>
                  <Scissors className="h-4 w-4" />
                  <span>Slice into {targetCount} lossless PNGs</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5DBC0] pt-5">
            <button
              type="button"
              onClick={handleDownloadZip}
              disabled={busyZip}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#8E1F1B] disabled:opacity-60 whitespace-nowrap"
            >
              {busyZip ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FolderArchive className="h-4 w-4" />
              )}
              <span>{busyZip ? 'Packing ZIP…' : `Download all ${project.slices.length} as ZIP`}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRunSlice()}
              disabled={busySlice}
              className="min-h-[44px] rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-4 text-xs font-semibold text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311]"
            >
              Re-slice original ({targetCount})
            </button>
          </div>
        )}
      </section>

      {/* Slice Cards */}
      {project.slices.length > 0 && (
        <>
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {project.slices.map((s) => (
              <SliceCard
                key={s.index}
                slice={s}
                total={project.slices.length}
                projectName={project.name}
                onPreview={() => setPreviewSlice(s)}
                onDownload={() => void handleDownloadOne(s)}
              />
            ))}
          </section>

          <section className="rounded-2xl border border-[#2A2722] bg-[#E2ECEE] p-5 sm:p-6">
            <h3 className="font-display text-lg font-semibold text-[#8E1F1B]">
              What to do next with these {project.slices.length} images
            </h3>
            <ol className="mt-2.5 grid gap-2 text-sm text-[#141311] sm:grid-cols-2">
              <li>1. Download the {project.slices.length} PNGs individually or together as a ZIP.</li>
              <li>2. Enhance each slice in your favorite image-enhancement tool.</li>
              <li>3. Keep the same tall shape — don’t crop, rotate, or add frames.</li>
              <li>4. Return here and upload each finished piece in the Enhance step.</li>
            </ol>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={onNextStage}
                className="flex min-h-[48px] items-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white hover:bg-[#8E1F1B] whitespace-nowrap"
              >
                <span>Next: Upload enhanced slices</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </section>
        </>
      )}

      {/* Copyable Master Enhancement Prompt right where you grab your slices */}
      <SceneAnalysisCard
        project={project}
        busyAnalyze={busyAnalyze}
        onOpenScene={onOpenScene}
        onAnalyze={onAnalyze}
        onApplySuggestedSliceCount={(count) => handleSelectCount(count)}
        onNotify={onNotify}
      />

      {previewSlice && (
        <SlicePreviewModal
          slice={previewSlice}
          total={project.slices.length}
          onClose={() => setPreviewSlice(null)}
          onDownload={() => void handleDownloadOne(previewSlice)}
        />
      )}
    </div>
  );
}
