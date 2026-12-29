import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  Layers,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { createAssetKey, getAssetBlob, saveAssetBlob } from '../lib/db';
import {
  createThumbnailBlob,
  detectAutoSeamTrim,
  formatAspectRatio,
  formatBytes,
  getActiveSliceMeta,
  renderSeamPreviewDataUrl,
  sanitizeFileSlug,
  stitchPanorama,
  triggerBlobDownload,
} from '../lib/imagePipeline';
import { useBlobUrl } from '../lib/useBlobUrl';
import type { ImageAssetMeta, OutputScaleMode, PanoramaProject, StitchSettings } from '../types/studio';

interface StageStitchProps {
  project: PanoramaProject;
  onUpdate: (patch: Partial<PanoramaProject>, recordUndo?: boolean) => void;
  onNotify: (text: string, tone?: 'ok' | 'error' | 'info') => void;
  onGoEnhance: () => void;
  onNextStage: () => void;
}

interface SeamOption {
  id: number;
  left: number;
  right: number;
  label: string;
  isWrap: boolean;
}

function buildSeamOptions(sliceCount: number): SeamOption[] {
  const count = Math.max(2, sliceCount);
  const options: SeamOption[] = [];
  for (let i = 1; i < count; i++) {
    options.push({
      id: i - 1,
      left: i,
      right: i + 1,
      label: `Seam ${i} | ${i + 1}`,
      isWrap: false,
    });
  }
  options.push({
    id: count - 1,
    left: count,
    right: 1,
    label: `Wrap ${count} | 1`,
    isWrap: true,
  });
  return options;
}

export function StageStitch({
  project,
  onUpdate,
  onNotify,
  onGoEnhance,
  onNextStage,
}: StageStitchProps) {
  const sliceCount = project.slices.length;
  const seamOptions = buildSeamOptions(sliceCount);
  const wrapSeamId = seamOptions.length - 1;

  const [selectedSeamIdx, setSelectedSeamIdx] = useState<number>(wrapSeamId);
  const [seamZoom, setSeamZoom] = useState<number>(1.25);
  const [showSeamLine, setShowSeamLine] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [seamPreviewUrl, setSeamPreviewUrl] = useState<string | null>(null);
  const [loadingSeam, setLoadingSeam] = useState(false);
  const [busyAuto, setBusyAuto] = useState(false);
  const [busyStitch, setBusyStitch] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Keep selected seam valid (and re-focus wrap seam) if slice count changes (e.g. 4 <-> 8)
  useEffect(() => {
    setSelectedSeamIdx(Math.max(0, sliceCount - 1));
  }, [sliceCount]);

  const settings = project.stitchSettings;
  const finalMeta = project.finalPanorama;
  const { url: finalPreviewUrl } = useBlobUrl(finalMeta?.thumbBlobKey || finalMeta?.blobKey);

  const activeSeam = seamOptions[selectedSeamIdx] || seamOptions[wrapSeamId] || seamOptions[0];
  const leftSlice = project.slices.find((s) => s.index === activeSeam.left);
  const rightSlice = project.slices.find((s) => s.index === activeSeam.right);

  const updateSettings = (patch: Partial<StitchSettings>, recordUndo = false) => {
    onUpdate(
      {
        stitchSettings: {
          ...settings,
          ...patch,
        },
      },
      recordUndo
    );
  };

  // Live seam preview whenever active seam, offsets, or blend options change
  useEffect(() => {
    let active = true;
    if (!leftSlice || !rightSlice) {
      setSeamPreviewUrl(null);
      return;
    }

    const run = async () => {
      setLoadingSeam(true);
      try {
        const leftMeta = getActiveSliceMeta(leftSlice);
        const rightMeta = getActiveSliceMeta(rightSlice);
        const [leftBlob, rightBlob] = await Promise.all([
          getAssetBlob(leftMeta.blobKey),
          getAssetBlob(rightMeta.blobKey),
        ]);
        if (!active || !leftBlob || !rightBlob) return;

        const leftOffset = settings.seamOffsetsY[leftSlice.index] ?? 0;
        const rightOffset = settings.seamOffsetsY[rightSlice.index] ?? 0;
        const leftTrimRightPx = settings.edgeTrims?.[leftSlice.index]?.rightPx ?? 0;
        const rightTrimLeftPx = settings.edgeTrims?.[rightSlice.index]?.leftPx ?? 0;
        const applyBlendHere =
          settings.applyFeatherBlend && (!activeSeam.isWrap || settings.wrapBlendEnabled);

        const rendered = await renderSeamPreviewDataUrl({
          leftBlob,
          rightBlob,
          leftOffsetY: leftOffset,
          rightOffsetY: rightOffset,
          leftTrimRightPx,
          rightTrimLeftPx,
          stripWidthPx: 260,
          blendWidthPx: settings.blendWidthPx,
          applyFeather: applyBlendHere,
        });
        if (!active) return;
        setSeamPreviewUrl(rendered.dataUrl);
      } catch {
        if (!active) return;
        setSeamPreviewUrl(null);
      } finally {
        if (active) setLoadingSeam(false);
      }
    };

    void run();
    return () => {
      active = false;
    };
  }, [
    leftSlice,
    rightSlice,
    activeSeam.isWrap,
    settings.applyFeatherBlend,
    settings.blendWidthPx,
    settings.wrapBlendEnabled,
    settings.seamOffsetsY,
    settings.edgeTrims,
  ]);

  if (project.slices.length === 0) {
    return (
      <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-8 text-center">
        <Layers className="mx-auto h-8 w-8 text-[#4D4739]" />
        <h2 className="mt-3 font-display text-2xl font-semibold text-[#141311]">
          Prepare your slices first
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4D4739]">
          Upload your enhanced slices (or choose to keep originals) in the Enhance step before
          stitching the final panorama.
        </p>
        <button
          type="button"
          onClick={onGoEnhance}
          className="mt-5 min-h-[48px] rounded-xl bg-[#B82924] px-6 text-sm font-semibold text-white hover:bg-[#8E1F1B]"
        >
          Go to Enhance Step
        </button>
      </section>
    );
  }

  const handleStitch = async () => {
    setErrorMsg(null);
    setBusyStitch(true);
    try {
      const result = await stitchPanorama(project.slices, settings, getAssetBlob);
      const thumbBlob = await createThumbnailBlob(result.blob, 1024);

      const blobKey = createAssetKey(project.id, 'final_panorama');
      const thumbBlobKey = createAssetKey(project.id, 'final_panorama_thumb');

      await saveAssetBlob(blobKey, result.blob);
      await saveAssetBlob(thumbBlobKey, thumbBlob);

      const meta: ImageAssetMeta = {
        blobKey,
        thumbBlobKey,
        originalName: `${sanitizeFileSlug(project.name)}_360_reassembled.png`,
        width: result.width,
        height: result.height,
        aspectRatio: result.width / result.height,
        fileSize: result.fileSize,
        format: 'PNG',
        importedAt: Date.now(),
      };

      onUpdate(
        {
          finalPanorama: meta,
          stitchReport: {
            stitchedAt: Date.now(),
            width: result.width,
            height: result.height,
            fileSize: result.fileSize,
            blendedSeams: settings.applyFeatherBlend,
            blendWidthPx: settings.blendWidthPx,
            sourceLabel: result.sourceLabel,
          },
          status: 'reassembled',
        },
        true
      );
      onNotify(`Reassembled lossless PNG (${result.width} × ${result.height} px)!`, 'ok');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Stitching failed. Please try again.');
    } finally {
      setBusyStitch(false);
    }
  };

  const handleDownloadFinal = async () => {
    if (!finalMeta) return;
    try {
      const blob = await getAssetBlob(finalMeta.blobKey);
      if (!blob) throw new Error('Could not read final panorama from local storage.');
      triggerBlobDownload(blob, finalMeta.originalName);
      onNotify('Downloaded your lossless 360° PNG!', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  };

  const resetAlignments = () => {
    updateSettings(
      {
        applyFeatherBlend: false,
        blendWidthPx: 20,
        wrapBlendEnabled: true,
        seamOffsetsY: {},
        edgeTrims: {},
      },
      true
    );
    onNotify('Reset all seam trims and adjustments to untouched defaults.', 'info');
  };

  const setSliceTrim = (sliceIndex: number, side: 'leftPx' | 'rightPx', value: number, maxAllowed: number) => {
    const clamped = Math.max(0, Math.min(Math.round(value), maxAllowed));
    const current = settings.edgeTrims?.[sliceIndex] || { leftPx: 0, rightPx: 0 };
    updateSettings({
      edgeTrims: {
        ...(settings.edgeTrims || {}),
        [sliceIndex]: {
          ...current,
          [side]: clamped,
        },
      },
    });
  };

  const handleAutoTrimThisSeam = async () => {
    if (!leftSlice || !rightSlice) return;
    setBusyAuto(true);
    try {
      const lMeta = getActiveSliceMeta(leftSlice);
      const rMeta = getActiveSliceMeta(rightSlice);
      const [leftBlob, rightBlob] = await Promise.all([
        getAssetBlob(lMeta.blobKey),
        getAssetBlob(rMeta.blobKey),
      ]);
      if (!leftBlob || !rightBlob) {
        throw new Error('Could not read slice images from local storage.');
      }
      const res = await detectAutoSeamTrim(leftBlob, rightBlob, 0.42);
      const nextRight = Math.max(0, Math.min(maxLeftTrim, res.trimRightPx));
      const nextLeft = Math.max(0, Math.min(maxRightTrim, res.trimLeftPx));

      updateSettings(
        {
          edgeTrims: {
            ...(settings.edgeTrims || {}),
            [leftSlice.index]: {
              ...(settings.edgeTrims?.[leftSlice.index] || { leftPx: 0, rightPx: 0 }),
              rightPx: nextRight,
            },
            [rightSlice.index]: {
              ...(settings.edgeTrims?.[rightSlice.index] || { leftPx: 0, rightPx: 0 }),
              leftPx: nextLeft,
            },
          },
        },
        true
      );
      onNotify(res.message, res.confidence === 'weak' ? 'info' : 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Auto-match failed.', 'error');
    } finally {
      setBusyAuto(false);
    }
  };

  const leftOffset = leftSlice ? settings.seamOffsetsY[leftSlice.index] ?? 0 : 0;
  const rightOffset = rightSlice ? settings.seamOffsetsY[rightSlice.index] ?? 0 : 0;

  const leftMeta = leftSlice ? getActiveSliceMeta(leftSlice) : null;
  const rightMeta = rightSlice ? getActiveSliceMeta(rightSlice) : null;
  const leftTrimRight = leftSlice ? settings.edgeTrims?.[leftSlice.index]?.rightPx ?? 0 : 0;
  const rightTrimLeft = rightSlice ? settings.edgeTrims?.[rightSlice.index]?.leftPx ?? 0 : 0;
  const maxLeftTrim = leftMeta
    ? Math.max(40, Math.min(480, Math.round(leftMeta.width * 0.45)))
    : 200;
  const maxRightTrim = rightMeta
    ? Math.max(40, Math.min(480, Math.round(rightMeta.width * 0.45)))
    : 200;

  const totalTrimmedAllSeams = Object.values(settings.edgeTrims || {}).reduce(
    (sum, t) => sum + (t?.leftPx || 0) + (t?.rightPx || 0),
    0
  );

  return (
    <div className="space-y-6">
      {/* Seam Inspector */}
      <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#141311]">
              Inspect every seam before stitching
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[#4D4739]">
              Check where each slice meets its neighbor. Pay extra attention to{' '}
              <strong className="text-[#141311]">Wrap {sliceCount} | 1</strong> — that’s where the
              left and right edges connect around the back of your 360° scene.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-[#2A2722] bg-[#EAE1C8] px-3.5 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0] whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{showAdvanced ? 'Hide seam tools' : 'Edge & blend tools'}</span>
          </button>
        </div>

        {/* Seam Tabs */}
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {seamOptions.map((opt) => {
            const active = selectedSeamIdx === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedSeamIdx(opt.id)}
                className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#B82924] bg-[#B82924] text-white'
                    : opt.isWrap
                    ? 'border-[#B88B28] bg-[#FDF3D0] text-[#734D0D] hover:bg-[#F6E3A6]'
                    : 'border-[#2A2722] bg-[#FBF8EE] text-[#141311] hover:bg-[#E5DBC0]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Zoom Controls */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSeamZoom((z) => Math.max(1, +(z - 0.5).toFixed(2)))}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#2A2722] bg-[#FBF8EE] text-[#141311] hover:bg-[#E5DBC0]"
              aria-label="Zoom out seam"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="min-w-[54px] text-center font-mono text-xs font-medium tabular-nums text-[#141311]">
              {Math.round(seamZoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setSeamZoom((z) => Math.min(4, +(z + 0.5).toFixed(2)))}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#2A2722] bg-[#FBF8EE] text-[#141311] hover:bg-[#E5DBC0]"
              aria-label="Zoom in seam"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#4D4739]">
            <input
              type="checkbox"
              checked={showSeamLine}
              onChange={(e) => setShowSeamLine(e.target.checked)}
              className="h-4 w-4 rounded accent-[#B82924]"
            />
            <span>Show joining line</span>
          </label>
        </div>

        {/* Seam Viewport */}
        <div className="relative mt-3 h-[280px] overflow-auto rounded-2xl border border-[#2A2722] bg-[#141311] sm:h-[360px]">
          {loadingSeam && !seamPreviewUrl ? (
            <div className="flex h-full items-center justify-center text-white/70">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : seamPreviewUrl ? (
            <div
              className="relative flex min-h-full min-w-full items-center justify-center"
              style={{ width: `${seamZoom * 100}%` }}
            >
              <img
                src={seamPreviewUrl}
                alt={`Seam between slice ${activeSeam.left} and slice ${activeSeam.right}`}
                className="w-full select-none object-contain"
              />
              {showSeamLine && (
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#F2C94C] shadow-[0_0_0_1px_rgba(27,38,44,0.65)]" />
              )}
              <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-[#141311]/80 px-2 py-0.5 font-display text-xs font-semibold text-white">
                Slice {activeSeam.left} right edge
              </span>
              <span className="pointer-events-none absolute right-3 top-3 rounded-md bg-[#141311]/80 px-2 py-0.5 font-display text-xs font-semibold text-white">
                Slice {activeSeam.right} left edge
              </span>
            </div>
          ) : null}
        </div>

        {/* Non-Destructive Edge Trim Panel */}
        {leftSlice && rightSlice && (
          <div className="mt-4 rounded-xl border border-[#2A2722] bg-[#F5EFE0] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#141311]">
                  Trim extra or duplicated edge pixels
                </h3>
                <p className="mt-0.5 text-xs text-[#4D4739]">
                  Slide in until repeated objects or extra space disappear at the joining line.
                  Original slice files stay untouched.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAuto || loadingSeam}
                  onClick={() => void handleAutoTrimThisSeam()}
                  className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#B82924]/40 bg-[#E7F2F1] px-3 text-xs font-semibold text-[#B82924] hover:bg-[#CEDFE4] disabled:opacity-50 whitespace-nowrap"
                >
                  {busyAuto ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Matching…</span>
                    </>
                  ) : (
                    <>
                      <Wand2 className="h-3.5 w-3.5" />
                      <span>Auto-match seam</span>
                    </>
                  )}
                </button>
                {(leftTrimRight > 0 || rightTrimLeft > 0) && (
                  <button
                    type="button"
                    disabled={busyAuto}
                    onClick={() => {
                      const nextTrims = { ...(settings.edgeTrims || {}) };
                      nextTrims[leftSlice.index] = {
                        ...(nextTrims[leftSlice.index] || { leftPx: 0, rightPx: 0 }),
                        rightPx: 0,
                      };
                      nextTrims[rightSlice.index] = {
                        ...(nextTrims[rightSlice.index] || { leftPx: 0, rightPx: 0 }),
                        leftPx: 0,
                      };
                      updateSettings({ edgeTrims: nextTrims }, true);
                    }}
                    className="flex min-h-[34px] items-center gap-1 rounded-lg border border-[#2A2722] bg-[#FBF8EE] px-2.5 text-xs font-medium text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311] disabled:opacity-50 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset this seam</span>
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {/* Trim right edge of left slice */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#141311]">
                    Trim Slice {activeSeam.left} right edge
                  </span>
                  <span className="font-mono font-medium tabular-nums text-[#B82924]">
                    {leftTrimRight} px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={maxLeftTrim}
                  step={1}
                  value={leftTrimRight}
                  onChange={(e) =>
                    setSliceTrim(leftSlice.index, 'rightPx', Number(e.target.value), maxLeftTrim)
                  }
                  aria-label={`Trim slice ${activeSeam.left} right edge`}
                  className="w-full accent-[#B82924]"
                />
                <div className="flex items-center gap-1.5">
                  {[-10, -1, 1, 10].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() =>
                        setSliceTrim(leftSlice.index, 'rightPx', leftTrimRight + delta, maxLeftTrim)
                      }
                      className="min-h-[34px] flex-1 rounded-lg border border-[#2A2722] bg-[#FBF8EE] font-mono text-xs font-medium tabular-nums text-[#141311] hover:bg-[#E5DBC0]"
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </button>
                  ))}
                </div>
              </div>

              {/* Trim left edge of right slice */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#141311]">
                    Trim Slice {activeSeam.right} left edge
                  </span>
                  <span className="font-mono font-medium tabular-nums text-[#B82924]">
                    {rightTrimLeft} px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={maxRightTrim}
                  step={1}
                  value={rightTrimLeft}
                  onChange={(e) =>
                    setSliceTrim(rightSlice.index, 'leftPx', Number(e.target.value), maxRightTrim)
                  }
                  aria-label={`Trim slice ${activeSeam.right} left edge`}
                  className="w-full accent-[#B82924]"
                />
                <div className="flex items-center gap-1.5">
                  {[-10, -1, 1, 10].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() =>
                        setSliceTrim(rightSlice.index, 'leftPx', rightTrimLeft + delta, maxRightTrim)
                      }
                      className="min-h-[34px] flex-1 rounded-lg border border-[#2A2722] bg-[#FBF8EE] font-mono text-xs font-medium tabular-nums text-[#141311] hover:bg-[#E5DBC0]"
                    >
                      {delta > 0 ? `+${delta}` : delta}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Optional Progressive-Disclosure Edge Alignment & Blending Controls */}
        {showAdvanced && (
          <div className="mt-5 space-y-4 rounded-xl border border-[#2A2722] bg-[#F5EFE0] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs leading-relaxed text-[#4D4739]">
                These optional adjustments only apply when reassembling — your original and
                enhanced slice files are never modified.
              </p>
              <button
                type="button"
                onClick={resetAlignments}
                className="flex items-center gap-1 text-xs font-semibold text-[#B82924] hover:underline"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset all</span>
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-[#141311]">
                  <input
                    type="checkbox"
                    checked={settings.applyFeatherBlend}
                    onChange={(e) =>
                      updateSettings({ applyFeatherBlend: e.target.checked }, true)
                    }
                    className="h-4 w-4 rounded accent-[#B82924]"
                  />
                  <span>Gentle edge blending across seams</span>
                </label>
                <p className="mt-1 text-xs text-[#4D4739]">
                  Softens slight brightness or color shifts between neighboring slices.
                </p>

                {settings.applyFeatherBlend && (
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#4D4739]">
                      <span>Blend width</span>
                      <span className="font-mono tabular-nums text-[#141311]">
                        {settings.blendWidthPx} px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={64}
                      step={2}
                      value={settings.blendWidthPx}
                      onChange={(e) =>
                        updateSettings({ blendWidthPx: Number(e.target.value) })
                      }
                      className="w-full accent-[#B82924]"
                    />
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#141311]">
                      <input
                        type="checkbox"
                        checked={settings.wrapBlendEnabled}
                        onChange={(e) =>
                          updateSettings({ wrapBlendEnabled: e.target.checked }, true)
                        }
                        className="h-4 w-4 rounded accent-[#B82924]"
                      />
                      <span>Also blend wraparound seam ({sliceCount} | 1)</span>
                    </label>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <p className="text-sm font-medium text-[#141311]">
                  Vertical nudge for this seam
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-xs text-[#4D4739]">
                      <span>Slice {activeSeam.left}</span>
                      <span className="font-mono tabular-nums">{leftOffset} px</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={leftOffset}
                      onChange={(e) =>
                        updateSettings({
                          seamOffsetsY: {
                            ...settings.seamOffsetsY,
                            [activeSeam.left]: Number(e.target.value),
                          },
                        })
                      }
                      className="mt-1 w-full accent-[#B82924]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs text-[#4D4739]">
                      <span>Slice {activeSeam.right}</span>
                      <span className="font-mono tabular-nums">{rightOffset} px</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={rightOffset}
                      onChange={(e) =>
                        updateSettings({
                          seamOffsetsY: {
                            ...settings.seamOffsetsY,
                            [activeSeam.right]: Number(e.target.value),
                          },
                        })
                      }
                      className="mt-1 w-full accent-[#B82924]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#4D4739]">
                    Output height mode
                  </label>
                  <select
                    value={settings.outputScaleMode}
                    onChange={(e) =>
                      updateSettings({ outputScaleMode: e.target.value as OutputScaleMode }, true)
                    }
                    className="mt-1 w-full rounded-lg border border-[#8C826A] bg-[#FBF8EE] px-3 py-2 text-xs text-[#141311]"
                  >
                    <option value="max-uniform">Keep highest available resolution (recommended)</option>
                    <option value="original-height">Match original panorama height</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#EAC2C1] bg-[#FBECEC] px-4 py-3 text-sm text-[#7D1E1D]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-3 border-t border-[#E5DBC0] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-[#4D4739]">
            {totalTrimmedAllSeams > 0 ? (
              <>
                Trimming <span className="font-mono tabular-nums font-medium text-[#141311]">{totalTrimmedAllSeams} px</span> total across seams
                {settings.applyFeatherBlend ? ` · ${settings.blendWidthPx} px gentle blend.` : ' · crisp hard cut.'}
              </>
            ) : settings.applyFeatherBlend ? (
              `Will stitch slices 1 → ${sliceCount} with ${settings.blendWidthPx} px gentle edge blending.`
            ) : (
              `Will stitch slices 1 → ${sliceCount} edge-to-edge with zero blending.`
            )}
          </p>
          <button
            type="button"
            onClick={handleStitch}
            disabled={busyStitch}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#8E1F1B] disabled:opacity-60 whitespace-nowrap"
          >
            {busyStitch ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Stitching PNG…</span>
              </>
            ) : (
              <>
                <Layers className="h-4 w-4" />
                <span>{finalMeta ? 'Re-stitch panorama' : 'Stitch into lossless PNG'}</span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Reassembled Result */}
      {finalMeta && (
        <section className="rounded-2xl border border-[#3A7A3A] bg-[#FBF8EE] p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#3A7A3A]" />
              <div>
                <h3 className="font-display text-xl font-semibold text-[#141311]">
                  Your panorama is reassembled
                </h3>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-[#4D4739]">
                  {finalMeta.width} × {finalMeta.height} px ({formatAspectRatio(finalMeta.width, finalMeta.height)}) · Lossless PNG ·{' '}
                  {formatBytes(finalMeta.fileSize)}
                  {project.stitchReport ? ` · ${project.stitchReport.sourceLabel}` : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 overflow-hidden rounded-2xl border border-[#2A2722] bg-[#141311]">
            {finalPreviewUrl ? (
              <img
                src={finalPreviewUrl}
                alt="Reassembled 360 degree panorama"
                className="max-h-[340px] w-full object-contain mx-auto"
              />
            ) : (
              <div className="flex h-44 items-center justify-center text-white/70">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={handleDownloadFinal}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-5 py-3 text-sm font-semibold text-[#141311] hover:bg-[#E5DBC0] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Download lossless PNG</span>
            </button>
            <button
              type="button"
              onClick={onNextStage}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white hover:bg-[#8E1F1B] whitespace-nowrap"
            >
              <Eye className="h-4 w-4" />
              <span>Preview in 360°</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
