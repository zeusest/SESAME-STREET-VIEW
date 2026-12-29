import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Loader2,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { createAssetKey, saveAssetBlob } from '../lib/db';
import {
  createThumbnailBlob,
  inspectImageBlob,
  SUPPORTED_IMAGE_TYPES,
  validateEnhancedSlice,
} from '../lib/imagePipeline';
import { useBlobUrl } from '../lib/useBlobUrl';
import type { ImageAssetMeta, PanoramaProject, PanoramaSliceRecord } from '../types/studio';
import { SliceCompareModal } from './SliceCompareModal';

interface StageEnhanceProps {
  project: PanoramaProject;
  onUpdate: (patch: Partial<PanoramaProject>, recordUndo?: boolean) => void;
  onNotify: (text: string, tone?: 'ok' | 'error' | 'info') => void;
  onGoSlice: () => void;
  onNextStage: () => void;
}

function EnhanceSlot({
  slice,
  onUploadFile,
  onCompare,
  onKeepOriginal,
  onRevert,
}: {
  slice: PanoramaSliceRecord;
  onUploadFile: (sliceIndex: number, file: File) => Promise<void>;
  onCompare: (slice: PanoramaSliceRecord) => void;
  onKeepOriginal: (sliceIndex: number) => void;
  onRevert: (sliceIndex: number) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const { url: origUrl } = useBlobUrl(slice.original.thumbBlobKey || slice.original.blobKey);
  const { url: enhUrl } = useBlobUrl(slice.enhanced?.thumbBlobKey || slice.enhanced?.blobKey);

  const hasEnhanced = Boolean(slice.enhanced && !slice.usingOriginalAsEnhanced);
  const usingOriginal = Boolean(slice.usingOriginalAsEnhanced);
  const ready = hasEnhanced || usingOriginal;
  const compat = slice.compatibility;
  const hasWarn =
    hasEnhanced &&
    compat &&
    (compat.status === 'ratio-mismatch' || compat.status === 'lower-res' || compat.status === 'size-mismatch');

  const handlePicked = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await onUploadFile(slice.index, file);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`flex flex-col rounded-2xl border bg-[#FBF8EE] p-4 sm:p-5 transition-colors ${
        hasWarn
          ? 'border-[#B88B28]'
          : ready
          ? 'border-[#3A7A3A]'
          : 'border-[#2A2722]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-semibold text-[#141311]">
            Slice {slice.index}
          </h3>
          <p className="mt-0.5 text-xs text-[#4D4739]">
            {hasEnhanced
              ? hasWarn
                ? compat?.headline
                : compat?.headline || 'Enhanced ready'
              : usingOriginal
              ? 'Keeping original slice'
              : 'Waiting for enhanced upload'}
          </p>
        </div>
        {ready ? (
          hasWarn ? (
            <AlertTriangle className="h-5 w-5 shrink-0 text-[#8C5D0E]" />
          ) : (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-[#3A7A3A]" />
          )
        ) : null}
      </div>

      {/* Side-by-side Original vs Enhanced */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <p className="mb-1.5 text-[11px] font-medium text-[#4D4739]">Original</p>
          <div className="aspect-[1/2] max-h-[210px] w-full overflow-hidden rounded-xl border border-[#2A2722] bg-[#141311]">
            {origUrl && (
              <img
                src={origUrl}
                alt={`Original slice ${slice.index}`}
                className="h-full w-full object-cover"
              />
            )}
          </div>
          <p className="mt-1.5 font-mono text-[11px] tabular-nums text-[#4D4739]">
            {slice.original.width} × {slice.original.height}
          </p>
        </div>

        <div>
          <p className="mb-1.5 text-[11px] font-medium text-[#4D4739]">
            {usingOriginal ? 'Keeping original' : 'Enhanced'}
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={`group flex aspect-[1/2] max-h-[210px] w-full flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed text-center transition-colors ${
              hasEnhanced
                ? 'border-transparent bg-[#141311]'
                : usingOriginal
                ? 'border-[#3A7A3A] bg-[#E3EFE0]/50'
                : 'border-[#756C56] bg-[#F5EFE0] hover:border-[#B82924] hover:bg-[#E2ECEE]/60'
            }`}
          >
            {busy ? (
              <Loader2 className="h-5 w-5 animate-spin text-[#B82924]" />
            ) : hasEnhanced && enhUrl ? (
              <img
                src={enhUrl}
                alt={`Enhanced slice ${slice.index}`}
                className="h-full w-full object-cover"
              />
            ) : usingOriginal && origUrl ? (
              <img
                src={origUrl}
                alt={`Kept original slice ${slice.index}`}
                className="h-full w-full object-cover opacity-90"
              />
            ) : (
              <div className="px-2">
                <Upload className="mx-auto h-5 w-5 text-[#B82924]" />
                <span className="mt-2 block text-xs font-semibold text-[#B82924]">
                  Tap to upload
                </span>
              </div>
            )}
          </button>
          <p className="mt-1.5 font-mono text-[11px] tabular-nums text-[#4D4739]">
            {hasEnhanced && slice.enhanced
              ? `${slice.enhanced.width} × ${slice.enhanced.height}`
              : usingOriginal
              ? `${slice.original.width} × ${slice.original.height}`
              : '—'}
          </p>
        </div>
      </div>

      {/* Compatibility explanation */}
      {hasEnhanced && compat && (
        <p
          className={`mt-3 rounded-xl px-3 py-2 text-xs leading-relaxed ${
            hasWarn
              ? 'bg-[#FDF3D0] text-[#734D0D]'
              : 'bg-[#E3EFE0] text-[#154A33]'
          }`}
        >
          {compat.explanation}
        </p>
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void handlePicked(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Slot Controls */}
      <div className="mt-4 flex flex-wrap gap-2 pt-3 border-t border-[#E5DBC0]">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#B82924] px-3 text-xs font-semibold text-white hover:bg-[#8E1F1B] whitespace-nowrap"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{hasEnhanced ? 'Replace' : 'Upload enhanced'}</span>
        </button>

        {hasEnhanced && (
          <button
            type="button"
            onClick={() => onCompare(slice)}
            className="flex min-h-[40px] items-center gap-1 rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-3 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0] whitespace-nowrap"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Compare</span>
          </button>
        )}

        {!hasEnhanced && !usingOriginal && (
          <button
            type="button"
            onClick={() => onKeepOriginal(slice.index)}
            className="min-h-[40px] rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-3 text-xs font-medium text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311] whitespace-nowrap"
          >
            Keep original
          </button>
        )}

        {(hasEnhanced || usingOriginal) && (
          <button
            type="button"
            onClick={() => onRevert(slice.index)}
            className="flex min-h-[40px] items-center gap-1 rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-3 text-xs font-medium text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311] whitespace-nowrap"
            title="Clear this slot and revert to waiting/original"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Revert</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function StageEnhance({
  project,
  onUpdate,
  onNotify,
  onGoSlice,
  onNextStage,
}: StageEnhanceProps) {
  const [compareSlice, setCompareSlice] = useState<PanoramaSliceRecord | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const enhancementPrompt = project.sceneContext?.analysis?.enhancementPrompt || '';

  const handleCopyPrompt = async () => {
    if (!enhancementPrompt) return;
    try {
      await navigator.clipboard.writeText(enhancementPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1600);
      onNotify('Copied enhancement prompt.', 'ok');
    } catch {
      onNotify('Could not access clipboard.', 'error');
    }
  };

  if (project.slices.length === 0) {
    return (
      <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-8 text-center">
        <Upload className="mx-auto h-8 w-8 text-[#4D4739]" />
        <h2 className="mt-3 font-display text-2xl font-semibold text-[#141311]">
          Slice your panorama first
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4D4739]">
          Head back one step to divide your image into numbered PNG slices before uploading
          your enhanced versions.
        </p>
        <button
          type="button"
          onClick={onGoSlice}
          className="mt-5 min-h-[48px] rounded-xl bg-[#B82924] px-6 text-sm font-semibold text-white hover:bg-[#8E1F1B]"
        >
          Go to Slice Workshop
        </button>
      </section>
    );
  }

  const handleUploadFile = async (sliceIndex: number, file: File) => {
    if (!SUPPORTED_IMAGE_TYPES.includes(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      onNotify('Please upload a PNG, JPEG, or WebP file.', 'error');
      return;
    }

    const targetSlice = project.slices.find((s) => s.index === sliceIndex);
    if (!targetSlice) return;

    try {
      const inspection = await inspectImageBlob(file, file.name);
      const thumbBlob = await createThumbnailBlob(file, 420);
      const blobKey = createAssetKey(project.id, `slice_${sliceIndex}_enh`);
      const thumbBlobKey = createAssetKey(project.id, `slice_${sliceIndex}_enh_thumb`);

      await saveAssetBlob(blobKey, file);
      await saveAssetBlob(thumbBlobKey, thumbBlob);

      const enhancedMeta: ImageAssetMeta = {
        blobKey,
        thumbBlobKey,
        originalName: file.name,
        width: inspection.width,
        height: inspection.height,
        aspectRatio: inspection.aspectRatio,
        fileSize: inspection.fileSize,
        format: inspection.format,
        importedAt: Date.now(),
      };

      const compat = validateEnhancedSlice(targetSlice.original, enhancedMeta);

      const nextSlices = project.slices.map((s) =>
        s.index === sliceIndex
          ? {
              ...s,
              enhanced: enhancedMeta,
              compatibility: compat,
              usingOriginalAsEnhanced: false,
            }
          : s
      );

      onUpdate({ slices: nextSlices, status: 'enhancing' }, true);
      onNotify(
        compat.status === 'ratio-mismatch'
          ? `Slice ${sliceIndex} uploaded — check the shape notice before stitching.`
          : `Slice ${sliceIndex} enhanced replacement saved!`,
        compat.status === 'ratio-mismatch' ? 'info' : 'ok'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load that replacement.', 'error');
    }
  };

  const handleKeepOriginal = (sliceIndex: number) => {
    const nextSlices = project.slices.map((s) =>
      s.index === sliceIndex ? { ...s, usingOriginalAsEnhanced: true } : s
    );
    onUpdate({ slices: nextSlices, status: 'enhancing' }, true);
    onNotify(`Slice ${sliceIndex} will use its original PNG when stitching.`, 'info');
  };

  const handleKeepAllOriginals = () => {
    const nextSlices = project.slices.map((s) =>
      s.enhanced ? s : { ...s, usingOriginalAsEnhanced: true }
    );
    onUpdate({ slices: nextSlices, status: 'enhancing' }, true);
    onNotify('Any empty slots will use their original slices for now.', 'info');
  };

  const handleRevert = (sliceIndex: number) => {
    const nextSlices = project.slices.map((s) =>
      s.index === sliceIndex
        ? {
            ...s,
            enhanced: undefined,
            compatibility: undefined,
            usingOriginalAsEnhanced: false,
          }
        : s
    );
    onUpdate({ slices: nextSlices }, true);
    onNotify(`Reverted Slice ${sliceIndex}. Original slice is still safely stored.`, 'info');
  };

  const readyCount = project.slices.filter(
    (s) => (s.enhanced && !s.usingOriginalAsEnhanced) || s.usingOriginalAsEnhanced
  ).length;
  const allReady = readyCount === project.slices.length;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#141311]">
              Upload enhanced slices
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4D4739]">
              Replace any or all {project.slices.length} slices with your enhanced versions.
              Original slices stay safely saved so you can always compare or revert.
            </p>
          </div>
          <div className="text-left sm:text-right shrink-0">
            <p className="font-mono text-lg font-medium tabular-nums text-[#141311]">
              {readyCount} / {project.slices.length}
            </p>
            <p className="text-xs text-[#4D4739]">slots ready</p>
          </div>
        </div>

        {/* Simple visual progress bar */}
        <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#E5DBC0]">
          <div
            className="h-full rounded-full bg-[#B82924] transition-transform duration-300 origin-left"
            style={{ transform: `scaleX(${readyCount / project.slices.length})` }}
          />
        </div>

        {!allReady && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4D4739]">
            <span>Just want to test stitching right away?</span>
            <button
              type="button"
              onClick={handleKeepAllOriginals}
              className="font-semibold text-[#B82924] underline underline-offset-2 hover:text-[#8E1F1B]"
            >
              Use originals for empty slots
            </button>
          </div>
        )}
        {enhancementPrompt && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#3A7A3A] bg-[#F3F8F1] px-3 py-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2D622D]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>Need to paste your Master Enhancement Prompt again?</span>
            </span>
            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              className="flex min-h-[30px] items-center gap-1 rounded-lg bg-[#B82924] px-2.5 text-[11px] font-semibold text-white hover:bg-[#8E1F1B]"
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-3 w-3" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy Prompt</span>
                </>
              )}
            </button>
          </div>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        {project.slices.map((s) => (
          <EnhanceSlot
            key={s.index}
            slice={s}
            onUploadFile={handleUploadFile}
            onCompare={setCompareSlice}
            onKeepOriginal={handleKeepOriginal}
            onRevert={handleRevert}
          />
        ))}
      </section>

      <section className="flex flex-col gap-3 rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-[#4D4739]">
          {allReady
            ? `All ${project.slices.length} slots are ready! Let’s stitch them together and inspect every seam.`
            : `Upload your enhanced images (or keep originals) for the remaining ${
                project.slices.length - readyCount
              } slot${project.slices.length - readyCount === 1 ? '' : 's'}.`}
        </p>
        <button
          type="button"
          onClick={onNextStage}
          disabled={!allReady}
          className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#8E1F1B] disabled:opacity-45 whitespace-nowrap"
        >
          <span>Next: Reassemble panorama</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      {compareSlice && (
        <SliceCompareModal
          slice={compareSlice}
          onClose={() => setCompareSlice(null)}
        />
      )}
    </div>
  );
}
