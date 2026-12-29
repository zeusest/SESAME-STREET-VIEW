import JSZip from 'jszip';
import type {
  ImageAssetMeta,
  OutputScaleMode,
  PanoramaSliceRecord,
  SliceCompatibilityReport,
  SliceConfig,
  StitchSettings,
} from '../types/studio';

export const SUPPORTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatAspectRatio(width: number, height: number): string {
  if (height === 0) return '—';
  const ratio = width / height;
  if (Math.abs(ratio - 2.0) <= 0.01) return '2.00 : 1';
  return `${ratio.toFixed(2)} : 1`;
}

export function getFriendlyFormat(mimeType: string, filename = ''): string {
  if (mimeType === 'image/png' || filename.toLowerCase().endsWith('.png')) return 'PNG';
  if (mimeType === 'image/jpeg' || /\.jpe?g$/i.test(filename)) return 'JPEG';
  if (mimeType === 'image/webp' || filename.toLowerCase().endsWith('.webp')) return 'WebP';
  return mimeType || 'Unknown';
}

export function sanitizeFileSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return slug || 'panorama';
}

export function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image could not be decoded. Please try a PNG, JPEG, or WebP file.'));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not export image data from canvas.'));
      },
      mimeType,
      quality
    );
  });
}

export interface ImageInspectionResult {
  width: number;
  height: number;
  aspectRatio: number;
  fileSize: number;
  format: string;
  isEquirectangular: boolean;
  isLowResolution: boolean;
  warningMessage?: string;
}

export async function inspectImageBlob(
  blob: Blob,
  filename: string
): Promise<ImageInspectionResult> {
  const img = await loadImageElement(blob);
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  const aspectRatio = height > 0 ? width / height : 0;
  const format = getFriendlyFormat(blob.type, filename);
  const ratioDiff = Math.abs(aspectRatio - 2.0);
  const isEquirectangular = ratioDiff <= 0.08;
  const isLowResolution = width < 1024;

  let warningMessage: string | undefined;
  if (!isEquirectangular) {
    warningMessage =
      `This image is ${formatAspectRatio(width, height)}, not the standard 2:1 equirectangular shape. ` +
      `When wrapped around a 360° sphere, it may pinch at the top/bottom or stretch sideways. ` +
      `We never silently stretch your image — you can keep going if you want to inspect or slice it anyway.`;
  } else if (isLowResolution) {
    warningMessage =
      `This image is ${width} × ${height} pixels, which is fairly small for a 360° scene. ` +
      `You can still slice and enhance each quarter to boost detail.`;
  }

  return {
    width,
    height,
    aspectRatio,
    fileSize: blob.size,
    format,
    isEquirectangular,
    isLowResolution,
    warningMessage,
  };
}

export async function createThumbnailBlob(blob: Blob, maxWidth = 640): Promise<Blob> {
  const img = await loadImageElement(blob);
  const scale = Math.min(1, maxWidth / img.naturalWidth);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.drawImage(img, 0, 0, w, h);
  return canvasToBlob(canvas, 'image/webp', 0.84);
}

/**
 * Generates a compact base64 JPEG preview strictly for Gemini visual analysis.
 * Keeps original lossless images completely untouched in local storage.
 */
export async function createAnalysisPreviewBase64(
  blob: Blob,
  maxWidth = 1024
): Promise<{ data: string; mimeType: 'image/jpeg'; width: number; height: number }> {
  const img = await loadImageElement(blob);
  const scale = Math.min(1, maxWidth / img.naturalWidth);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable while preparing preview.');
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  const commaIdx = dataUrl.indexOf(',');
  return {
    data: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
    mimeType: 'image/jpeg',
    width: img.naturalWidth,
    height: img.naturalHeight,
  };
}

/**
 * Modular column calculation ensuring EVERY pixel column is represented
 * exactly once across `count` vertical slices (zero gaps, zero duplicates).
 */
export function computeSliceBoundaries(
  totalWidth: number,
  count: number
): Array<{ index: number; zeroIndex: number; startX: number; endX: number; width: number }> {
  const result = [];
  for (let i = 0; i < count; i++) {
    const startX = Math.round((i * totalWidth) / count);
    const endX = Math.round(((i + 1) * totalWidth) / count);
    result.push({
      index: i + 1,
      zeroIndex: i,
      startX,
      endX,
      width: endX - startX,
    });
  }
  return result;
}

export interface GeneratedSliceOutput {
  index: number;
  zeroIndex: number;
  startX: number;
  endX: number;
  width: number;
  height: number;
  blob: Blob;
  thumbBlob: Blob;
}

/**
 * Slices a panorama into exact vertical lossless PNG strips.
 * Designed modularly around SliceConfig (v1 uses 4 slices).
 */
export async function slicePanorama(
  sourceBlob: Blob,
  config: SliceConfig,
  onProgress?: (current: number, total: number) => void
): Promise<GeneratedSliceOutput[]> {
  const img = await loadImageElement(sourceBlob);
  const totalWidth = img.naturalWidth;
  const totalHeight = img.naturalHeight;
  const bounds = computeSliceBoundaries(totalWidth, config.sliceCount);

  const outputs: GeneratedSliceOutput[] = [];
  for (let i = 0; i < bounds.length; i++) {
    const b = bounds[i];
    const canvas = document.createElement('canvas');
    canvas.width = b.width;
    canvas.height = totalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable while slicing.');

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, b.startX, 0, b.width, totalHeight, 0, 0, b.width, totalHeight);

    const pngBlob = await canvasToBlob(canvas, config.exportFormat);
    const thumbBlob = await createThumbnailBlob(pngBlob, 420);

    outputs.push({
      index: b.index,
      zeroIndex: b.zeroIndex,
      startX: b.startX,
      endX: b.endX,
      width: b.width,
      height: totalHeight,
      blob: pngBlob,
      thumbBlob,
    });
    onProgress?.(i + 1, bounds.length);
  }
  return outputs;
}

export function validateEnhancedSlice(
  original: ImageAssetMeta,
  enhanced: ImageAssetMeta
): SliceCompatibilityReport {
  const scaleX = enhanced.width / original.width;
  const scaleY = enhanced.height / original.height;

  if (enhanced.width === original.width && enhanced.height === original.height) {
    return {
      status: 'exact',
      headline: 'Exact pixel match',
      explanation: `Matches original slice dimensions (${original.width} × ${original.height} px) perfectly.`,
      scaleFactorX: 1,
      scaleFactorY: 1,
    };
  }

  const ratioDiff = Math.abs(enhanced.aspectRatio - original.aspectRatio) / original.aspectRatio;
  if (ratioDiff > 0.025) {
    return {
      status: 'ratio-mismatch',
      headline: 'Shape does not match original slice',
      explanation:
        `Original is ${original.width} × ${original.height} px (${formatAspectRatio(original.width, original.height)}), ` +
        `while this file is ${enhanced.width} × ${enhanced.height} px (${formatAspectRatio(enhanced.width, enhanced.height)}). ` +
        `We won’t stretch or crop it automatically. For cleanest seams, re-export it with the same tall shape.`,
      scaleFactorX: scaleX,
      scaleFactorY: scaleY,
    };
  }

  if (scaleX > 1.02 && Math.abs(scaleX - scaleY) <= 0.025) {
    return {
      status: 'uniform-upscale',
      headline: `Higher resolution (${scaleX.toFixed(1)}× larger)`,
      explanation:
        `Great! This keeps the exact slice proportions while increasing detail from ${original.width} × ${original.height} px to ${enhanced.width} × ${enhanced.height} px.`,
      scaleFactorX: scaleX,
      scaleFactorY: scaleY,
    };
  }

  if (scaleX < 0.98) {
    return {
      status: 'lower-res',
      headline: 'Smaller than original slice',
      explanation:
        `This image (${enhanced.width} × ${enhanced.height} px) is smaller than your original (${original.width} × ${original.height} px). ` +
        `You may lose fine detail unless you use a higher-resolution export.`,
      scaleFactorX: scaleX,
      scaleFactorY: scaleY,
    };
  }

  return {
    status: 'size-mismatch',
    headline: 'Slightly different dimensions',
    explanation:
      `This file is ${enhanced.width} × ${enhanced.height} px compared to original ${original.width} × ${original.height} px. ` +
      `Check the seam inspector after stitching to be sure edges line up smoothly.`,
    scaleFactorX: scaleX,
    scaleFactorY: scaleY,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function exportSlicesAsZip(
  projectName: string,
  slices: PanoramaSliceRecord[],
  getBlob: (key: string) => Promise<Blob | null>,
  onProgress?: (current: number, total: number) => void
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const slug = sanitizeFileSlug(projectName);

  const readmeLines = [
    `Sesame Street View — ${slices.length}-Slice Export`,
    `Project: ${projectName}`,
    `Total slices: ${slices.length}`,
    ``,
    `HOW TO ENHANCE:`,
    `1. Enhance each PNG slice externally (keeping its exact tall proportions).`,
    `2. Do NOT crop, rotate, or add borders.`,
    `3. Save each result as PNG if possible.`,
    `4. Return to Sesame Street View and place each slice into its matching numbered slot (1 through ${slices.length}).`,
    ``,
    `SLICE DIMENSIONS:`,
    ...slices.map(
      (s) =>
        `  Slice ${s.index}: ${s.original.width} x ${s.original.height} px (columns ${s.startX}..${s.endX})`
    ),
    ``,
    `TIP: Slice ${slices.length}'s right edge wraps seamlessly around to Slice 1's left edge!`,
  ];
  zip.file(`${slug}_README.txt`, readmeLines.join('\n'));

  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    const blob = await getBlob(s.original.blobKey);
    if (!blob) {
      throw new Error(`Slice ${s.index} could not be read from local storage.`);
    }
    const padded = String(s.index).padStart(2, '0');
    zip.file(`${padded}_${slug}_slice_${s.index}_of_${slices.length}.png`, blob);
    onProgress?.(i + 1, slices.length);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  return { blob: zipBlob, filename: `${slug}_slices_1-to-${slices.length}.zip` };
}

export interface StitchedResult {
  blob: Blob;
  width: number;
  height: number;
  fileSize: number;
  sourceLabel: string;
}

/**
 * Determine active blob metadata for a slice during reassembly.
 */
export function getActiveSliceMeta(slice: PanoramaSliceRecord): ImageAssetMeta {
  if (slice.enhanced && !slice.usingOriginalAsEnhanced) {
    return slice.enhanced;
  }
  return slice.original;
}

function chooseTargetHeight(
  metas: ImageAssetMeta[],
  originals: ImageAssetMeta[],
  mode: OutputScaleMode
): number {
  const maxActiveH = Math.max(...metas.map((m) => m.height));
  const origH = originals[0]?.height || maxActiveH;
  if (mode === 'original-height') return origH;
  if (mode === 'match-largest') return maxActiveH;
  // 'max-uniform': preserve highest uniform resolution across slices
  return maxActiveH;
}

/**
 * Reassembles slices in exact numbered order into a lossless PNG panorama.
 * Optional non-destructive vertical offsets and cosine-feathered seam blending
 * (including the critical wraparound seam between last slice and slice 1).
 */
export async function stitchPanorama(
  slices: PanoramaSliceRecord[],
  settings: StitchSettings,
  getBlob: (key: string) => Promise<Blob | null>
): Promise<StitchedResult> {
  const ordered = [...slices].sort((a, b) => a.zeroIndex - b.zeroIndex);
  const activeMetas = ordered.map((s) => getActiveSliceMeta(s));

  const images: HTMLImageElement[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const meta = activeMetas[i];
    const blob = await getBlob(meta.blobKey);
    if (!blob) throw new Error(`Missing image data for Slice ${ordered[i].index}.`);
    images.push(await loadImageElement(blob));
  }

  const targetHeight = chooseTargetHeight(
    activeMetas,
    ordered.map((s) => s.original),
    settings.outputScaleMode
  );

  // Compute safe non-destructive source crops (trim duplicate columns without stretching)
  const crops = images.map((img, i) => {
    const sliceIdx = ordered[i].index;
    const rawTrim = settings.edgeTrims?.[sliceIdx] || { leftPx: 0, rightPx: 0 };
    const maxTrimTotal = Math.max(0, img.naturalWidth - 32);
    const leftPx = Math.max(0, Math.min(rawTrim.leftPx || 0, maxTrimTotal));
    const rightPx = Math.max(0, Math.min(rawTrim.rightPx || 0, Math.max(0, maxTrimTotal - leftPx)));
    const srcX = leftPx;
    const srcW = Math.max(1, img.naturalWidth - leftPx - rightPx);
    return { srcX, srcW };
  });

  // Preserve exact aspect ratio of each slice when matching targetHeight
  const placedWidths = images.map((img, i) => {
    const scale = targetHeight / img.naturalHeight;
    return Math.max(1, Math.round(crops[i].srcW * scale));
  });

  const totalWidth = placedWidths.reduce((sum, w) => sum + w, 0);

  const canvas = document.createElement('canvas');
  canvas.width = totalWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable while stitching.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const startXs: number[] = [];
  let cursor = 0;
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const w = placedWidths[i];
    const crop = crops[i];
    const offsetY = settings.seamOffsetsY[ordered[i].index] ?? ordered[i].offsetY ?? 0;
    startXs.push(cursor);

    // Draw trimmed slice cleanly with optional non-destructive vertical offset
    ctx.drawImage(img, crop.srcX, 0, crop.srcW, img.naturalHeight, cursor, offsetY, w, targetHeight);
    cursor += w;
  }

  // Optional non-destructive cosine-feathered seam blending
  if (settings.applyFeatherBlend && settings.blendWidthPx > 0) {
    const imgData = ctx.getImageData(0, 0, totalWidth, targetHeight);
    const data = imgData.data;
    const copy = new Uint8ClampedArray(data);
    const halfBlend = Math.min(
      settings.blendWidthPx,
      Math.floor(Math.min(...placedWidths) / 6)
    );

    const applyVerticalSeamFeather = (seamX: number) => {
      if (halfBlend <= 1) return;
      for (let dx = -halfBlend; dx < halfBlend; dx++) {
        // t goes from 0 (left side) to 1 (right side)
        const t = (dx + halfBlend) / (halfBlend * 2);
        const wSmooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
        const x = ((seamX + dx) % totalWidth + totalWidth) % totalWidth;

        // Sample reflected pair across the seam boundary to smooth tone/color transition
        const leftRefX = ((seamX - 1 - (halfBlend - 1 - Math.abs(dx))) % totalWidth + totalWidth) % totalWidth;
        const rightRefX = ((seamX + (halfBlend - 1 - Math.abs(dx))) % totalWidth + totalWidth) % totalWidth;

        // Compute gentle cross-edge tint match toward the seam average
        for (let y = 0; y < targetHeight; y++) {
          const idx = (y * totalWidth + x) * 4;
          const lIdx = (y * totalWidth + leftRefX) * 4;
          const rIdx = (y * totalWidth + rightRefX) * 4;
          const alphaEnv = Math.sin(Math.PI * t) * 0.5; // strongest right at dx=0, zero at outer edges

          const targetR = copy[lIdx] * (1 - wSmooth) + copy[rIdx] * wSmooth;
          const targetG = copy[lIdx + 1] * (1 - wSmooth) + copy[rIdx + 1] * wSmooth;
          const targetB = copy[lIdx + 2] * (1 - wSmooth) + copy[rIdx + 2] * wSmooth;

          data[idx] = Math.round(copy[idx] * (1 - alphaEnv) + targetR * alphaEnv);
          data[idx + 1] = Math.round(copy[idx + 1] * (1 - alphaEnv) + targetG * alphaEnv);
          data[idx + 2] = Math.round(copy[idx + 2] * (1 - alphaEnv) + targetB * alphaEnv);
        }
      }
    };

    // Internal seams: 1|2, 2|3, 3|4
    for (let i = 1; i < startXs.length; i++) {
      applyVerticalSeamFeather(startXs[i]);
    }
    // Critical wraparound seam: 4|1
    if (settings.wrapBlendEnabled) {
      applyVerticalSeamFeather(0);
    }

    ctx.putImageData(imgData, 0, 0);
  }

  const enhancedCount = ordered.filter((s) => s.enhanced && !s.usingOriginalAsEnhanced).length;
  const sourceLabel =
    enhancedCount === ordered.length
      ? `All ${ordered.length} enhanced slices`
      : enhancedCount === 0
      ? `Original ${ordered.length} slices`
      : `${enhancedCount} enhanced · ${ordered.length - enhancedCount} original`;

  const blob = await canvasToBlob(canvas, 'image/png');
  return {
    blob,
    width: totalWidth,
    height: targetHeight,
    fileSize: blob.size,
    sourceLabel,
  };
}

/**
 * Non-destructively trims duplicate pixels off the left and/or right
 * wraparound edges of an unsliced panorama image (lossless PNG, zero stretching).
 */
export async function trimPanoramaWrapEdges(
  sourceBlob: Blob,
  trimLeftPx: number,
  trimRightPx: number
): Promise<StitchedResult> {
  const img = await loadImageElement(sourceBlob);
  const maxTrimTotal = Math.max(0, img.naturalWidth - 64);
  const left = Math.max(0, Math.min(Math.round(trimLeftPx || 0), maxTrimTotal));
  const right = Math.max(0, Math.min(Math.round(trimRightPx || 0), Math.max(0, maxTrimTotal - left)));
  const outW = Math.max(1, img.naturalWidth - left - right);
  const outH = img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable while trimming.');

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, left, 0, outW, outH, 0, 0, outW, outH);

  const blob = await canvasToBlob(canvas, 'image/png');
  return {
    blob,
    width: outW,
    height: outH,
    fileSize: blob.size,
    sourceLabel: left > 0 || right > 0 ? `Trimmed ${left + right} px wrap edges` : 'Original untrimmed',
  };
}

export interface AutoTrimResult {
  trimLeftPx: number;
  trimRightPx: number;
  totalOverlapPx: number;
  confidence: 'strong' | 'moderate' | 'weak';
  improvementPct: number;
  message: string;
}

/**
 * Automatically detects duplicated overlap (or solid/padded border strips)
 * where the right edge of `leftBlob` meets the left edge of `rightBlob`.
 * Uses fast downscaled multi-band RGB + vertical-gradient matching right in the browser.
 * Pass the same blob for both arguments to detect wraparound overlap on an unsliced panorama.
 */
export async function detectAutoSeamTrim(
  leftBlob: Blob,
  rightBlob: Blob,
  maxTrimFraction = 0.28
): Promise<AutoTrimResult> {
  const [leftImg, rightImg] = await Promise.all([
    loadImageElement(leftBlob),
    loadImageElement(rightBlob),
  ]);

  const origLeftW = leftImg.naturalWidth;
  const origRightW = rightImg.naturalWidth;
  const maxDimH = Math.min(220, Math.max(leftImg.naturalHeight, rightImg.naturalHeight));
  const scale = maxDimH / Math.max(leftImg.naturalHeight, rightImg.naturalHeight);

  const lW = Math.max(32, Math.round(origLeftW * scale));
  const rW = Math.max(32, Math.round(origRightW * scale));
  const lH = Math.max(32, Math.round(leftImg.naturalHeight * scale));
  const rH = Math.max(32, Math.round(rightImg.naturalHeight * scale));
  const H = Math.min(lH, rH);

  const readPixels = (img: HTMLImageElement, w: number, h: number) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(img, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  };

  const lData = readPixels(leftImg, lW, H);
  const rData = readPixels(rightImg, rW, H);

  // Focus on middle 80% vertically (ignore extreme sky/ground polar stretch)
  const yStart = Math.floor(H * 0.1);
  const yEnd = Math.ceil(H * 0.9);
  const yCount = Math.max(1, yEnd - yStart);

  // 1. Detect narrow solid-color padding/borders on either outer edge
  const colVariance = (data: Uint8ClampedArray, w: number, x: number): number => {
    let sumR = 0, sumG = 0, sumB = 0;
    for (let y = yStart; y < yEnd; y++) {
      const i = (y * w + x) * 4;
      sumR += data[i];
      sumG += data[i + 1];
      sumB += data[i + 2];
    }
    const meanR = sumR / yCount;
    const meanG = sumG / yCount;
    const meanB = sumB / yCount;
    let varSum = 0;
    for (let y = yStart; y < yEnd; y++) {
      const i = (y * w + x) * 4;
      varSum +=
        Math.abs(data[i] - meanR) +
        Math.abs(data[i + 1] - meanG) +
        Math.abs(data[i + 2] - meanB);
    }
    return varSum / (yCount * 3);
  };

  const maxBorderCols = Math.min(24, Math.floor(Math.min(lW, rW) * 0.08));
  let borderRight = 0;
  while (borderRight < maxBorderCols && colVariance(lData, lW, lW - 1 - borderRight) < 1.8) {
    borderRight++;
  }
  let borderLeft = 0;
  while (borderLeft < maxBorderCols && colVariance(rData, rW, borderLeft) < 1.8) {
    borderLeft++;
  }

  const effLW = lW - borderRight;
  const effRW = rW - borderLeft;
  const maxOverlap = Math.max(
    4,
    Math.min(Math.floor(effLW * maxTrimFraction), Math.floor(effRW * maxTrimFraction))
  );

  // 2. Compare two vertical columns with RGB + vertical-edge gradient error
  const colDiff = (lx: number, rx: number): number => {
    let err = 0;
    let gradErr = 0;
    for (let y = yStart; y < yEnd; y++) {
      const li = (y * lW + lx) * 4;
      const ri = (y * rW + rx) * 4;
      const dr = lData[li] - rData[ri];
      const dg = lData[li + 1] - rData[ri + 1];
      const db = lData[li + 2] - rData[ri + 2];
      err += Math.abs(dr) + Math.abs(dg) + Math.abs(db);

      if (y > yStart) {
        const liP = ((y - 1) * lW + lx) * 4;
        const riP = ((y - 1) * rW + rx) * 4;
        const lg =
          Math.abs(lData[li] - lData[liP]) +
          Math.abs(lData[li + 1] - lData[liP + 1]) +
          Math.abs(lData[li + 2] - lData[liP + 2]);
        const rg =
          Math.abs(rData[ri] - rData[riP]) +
          Math.abs(rData[ri + 1] - rData[riP + 1]) +
          Math.abs(rData[ri + 2] - rData[riP + 2]);
        gradErr += Math.abs(lg - rg);
      }
    }
    return (err + gradErr * 0.65) / (yCount * 3);
  };

  // Baseline untouched seam continuity (just adjacent edge columns)
  const baselineErr = colDiff(effLW - 1, borderLeft);

  // Evaluate duplicate-overlap hypothesis of width `k`:
  // Left[effLW - k .. effLW - 1] should closely match Right[borderLeft .. borderLeft + k - 1]
  // Sample up to 16 evenly spaced columns across the overlap band for speed & accuracy.
  const overlapScore = (k: number): number => {
    const samples = Math.min(k, 16);
    let total = 0;
    for (let s = 0; s < samples; s++) {
      const offset = samples === 1 ? 0 : Math.round((s * (k - 1)) / (samples - 1));
      total += colDiff(effLW - k + offset, borderLeft + offset);
    }
    return total / samples;
  };

  let bestOverlapK = 0;
  let bestOverlapScore = Infinity;
  const minOverlapK = Math.max(4, Math.round(4 * scale + 2));

  // Coarse search over overlap width
  for (let k = minOverlapK; k <= maxOverlap; k += 2) {
    const sc = overlapScore(k);
    if (sc < bestOverlapScore) {
      bestOverlapScore = sc;
      bestOverlapK = k;
    }
  }

  // Fine search ±3 around coarse best
  if (bestOverlapK > 0) {
    const lo = Math.max(minOverlapK, bestOverlapK - 3);
    const hi = Math.min(maxOverlap, bestOverlapK + 3);
    for (let k = lo; k <= hi; k++) {
      const sc = overlapScore(k);
      if (sc < bestOverlapScore) {
        bestOverlapScore = sc;
        bestOverlapK = k;
      }
    }
  }

  // Check if overlap genuinely matches much better than the untouched seam
  const overlapGain =
    baselineErr > 0.5 ? (baselineErr - bestOverlapScore) / baselineErr : 0;

  let chosenK = 0;
  let chosenMode: 'split' | 'right' | 'left' = 'split';
  let improvementPct = 0;
  let confidence: AutoTrimResult['confidence'] = 'weak';
  let message = '';

  if (bestOverlapK > 0 && bestOverlapScore < 14 && (overlapGain > 0.25 || bestOverlapScore < 6.5)) {
    chosenK = bestOverlapK;
    chosenMode = 'split';
    improvementPct = Math.max(1, Math.min(99, Math.round(overlapGain * 100)));
    confidence = bestOverlapScore < 7.5 && overlapGain > 0.4 ? 'strong' : 'moderate';
    message = `Found ~${Math.round(chosenK / scale)} px of duplicated overlap.`;
  } else {
    // Fallback: best single-cut alignment where extra/shifted filler is trimmed from
    // the right edge, the left edge, or split evenly between both sides.
    let bestJump = baselineErr;
    let bestCut = 0;
    let bestCutMode: 'split' | 'right' | 'left' = 'split';
    const maxCut = Math.min(maxOverlap, Math.floor(Math.min(effLW, effRW) * 0.22));
    for (let cut = 2; cut <= maxCut; cut++) {
      const rightCutErr = colDiff(effLW - 1 - cut, borderLeft);
      if (rightCutErr < bestJump * 0.996) {
        bestJump = rightCutErr;
        bestCut = cut;
        bestCutMode = 'right';
      }
      const leftCutErr = colDiff(effLW - 1, borderLeft + cut);
      if (leftCutErr < bestJump * 0.996) {
        bestJump = leftCutErr;
        bestCut = cut;
        bestCutMode = 'left';
      }
      const splitCutErr = colDiff(effLW - 1 - Math.floor(cut / 2), borderLeft + Math.ceil(cut / 2));
      if (splitCutErr < bestJump * 0.996) {
        bestJump = splitCutErr;
        bestCut = cut;
        bestCutMode = 'split';
      }
    }
    const cutGain = baselineErr > 0.5 ? (baselineErr - bestJump) / baselineErr : 0;

    if (bestCut > 0 && cutGain > 0.22) {
      chosenK = bestCut;
      chosenMode = bestCutMode;
      improvementPct = Math.max(1, Math.min(99, Math.round(cutGain * 100)));
      confidence = cutGain > 0.45 ? 'strong' : 'moderate';
      const pxEst = Math.round(chosenK / scale);
      message =
        chosenMode === 'right'
          ? `Best match trims ~${pxEst} px from the right edge.`
          : chosenMode === 'left'
          ? `Best match trims ~${pxEst} px from the left edge.`
          : `Closest seam match removes ~${pxEst} px.`;
    } else if (borderLeft > 0 || borderRight > 0) {
      confidence = 'strong';
      improvementPct = 90;
      message = 'Trimmed flat border padding from the edge.';
    } else {
      confidence = 'weak';
      improvementPct = 0;
      message = 'Edges already look close — try fine-tuning manually if you still spot a seam.';
    }
  }

  // Convert downscaled column counts back to exact original pixel counts.
  const pxRightBorder = Math.round(borderRight / scale);
  const pxLeftBorder = Math.round(borderLeft / scale);
  const pxOverlapTotal = Math.round(chosenK / scale);

  const trimRightPx =
    pxRightBorder +
    (chosenMode === 'right'
      ? pxOverlapTotal
      : chosenMode === 'left'
      ? 0
      : Math.floor(pxOverlapTotal / 2));
  const trimLeftPx =
    pxLeftBorder +
    (chosenMode === 'left'
      ? pxOverlapTotal
      : chosenMode === 'right'
      ? 0
      : Math.ceil(pxOverlapTotal / 2));

  return {
    trimLeftPx,
    trimRightPx,
    totalOverlapPx: trimLeftPx + trimRightPx,
    confidence,
    improvementPct,
    message,
  };
}

/**
 * Generates a side-by-side seam inspection image (data URL) showing
 * the exact pixels on both sides of any seam boundary (including 4 | 1 wrap!).
 */
export async function renderSeamPreviewDataUrl(params: {
  leftBlob: Blob;
  rightBlob: Blob;
  leftOffsetY: number;
  rightOffsetY: number;
  leftTrimRightPx?: number;
  rightTrimLeftPx?: number;
  stripWidthPx?: number;
  blendWidthPx?: number;
  applyFeather?: boolean;
}): Promise<{ dataUrl: string; width: number; height: number }> {
  const {
    leftBlob,
    rightBlob,
    leftOffsetY,
    rightOffsetY,
    leftTrimRightPx = 0,
    rightTrimLeftPx = 0,
    stripWidthPx = 240,
    blendWidthPx = 0,
    applyFeather = false,
  } = params;

  const [leftImg, rightImg] = await Promise.all([
    loadImageElement(leftBlob),
    loadImageElement(rightBlob),
  ]);

  const targetH = Math.min(1024, Math.max(leftImg.naturalHeight, rightImg.naturalHeight));
  const leftScale = targetH / leftImg.naturalHeight;
  const rightScale = targetH / rightImg.naturalHeight;

  const safeLeftTrim = Math.max(0, Math.min(leftTrimRightPx, Math.max(0, leftImg.naturalWidth - 32)));
  const safeRightTrim = Math.max(0, Math.min(rightTrimLeftPx, Math.max(0, rightImg.naturalWidth - 32)));

  const leftUsableW = leftImg.naturalWidth - safeLeftTrim;
  const rightUsableW = rightImg.naturalWidth - safeRightTrim;

  const srcLeftW = Math.min(leftUsableW, Math.round(stripWidthPx / leftScale));
  const srcRightW = Math.min(rightUsableW, Math.round(stripWidthPx / rightScale));
  const halfW = stripWidthPx;

  const canvas = document.createElement('canvas');
  canvas.width = halfW * 2;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  ctx.fillStyle = '#1B262C';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const lOff = Math.round(leftOffsetY * leftScale);
  const rOff = Math.round(rightOffsetY * rightScale);

  const leftDestW = Math.round(srcLeftW * leftScale);
  const rightDestW = Math.round(srcRightW * rightScale);

  ctx.drawImage(
    leftImg,
    Math.max(0, leftUsableW - srcLeftW),
    0,
    srcLeftW,
    leftImg.naturalHeight,
    halfW - leftDestW,
    lOff,
    leftDestW,
    targetH
  );

  ctx.drawImage(
    rightImg,
    safeRightTrim,
    0,
    srcRightW,
    rightImg.naturalHeight,
    halfW,
    rOff,
    rightDestW,
    targetH
  );

  if (applyFeather && blendWidthPx > 0) {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;
    const copy = new Uint8ClampedArray(data);
    const scaledHalf = Math.min(halfW - 2, Math.max(2, Math.round(blendWidthPx * ((leftScale + rightScale) / 2))));
    const wTotal = canvas.width;

    for (let dx = -scaledHalf; dx < scaledHalf; dx++) {
      const t = (dx + scaledHalf) / (scaledHalf * 2);
      const wSmooth = 0.5 - 0.5 * Math.cos(Math.PI * t);
      const x = halfW + dx;
      const leftRefX = halfW - 1 - (scaledHalf - 1 - Math.abs(dx));
      const rightRefX = halfW + (scaledHalf - 1 - Math.abs(dx));
      const alphaEnv = Math.sin(Math.PI * t) * 0.5;

      for (let y = 0; y < targetH; y++) {
        const idx = (y * wTotal + x) * 4;
        const lIdx = (y * wTotal + leftRefX) * 4;
        const rIdx = (y * wTotal + rightRefX) * 4;
        const targetR = copy[lIdx] * (1 - wSmooth) + copy[rIdx] * wSmooth;
        const targetG = copy[lIdx + 1] * (1 - wSmooth) + copy[rIdx + 1] * wSmooth;
        const targetB = copy[lIdx + 2] * (1 - wSmooth) + copy[rIdx + 2] * wSmooth;
        data[idx] = Math.round(copy[idx] * (1 - alphaEnv) + targetR * alphaEnv);
        data[idx + 1] = Math.round(copy[idx + 1] * (1 - alphaEnv) + targetG * alphaEnv);
        data[idx + 2] = Math.round(copy[idx + 2] * (1 - alphaEnv) + targetB * alphaEnv);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Generates a real, lossless, perfectly seamless 2048x1024 (true 2:1!)
 * equirectangular twilight harbor panorama right in the browser so users
 * can test the full workflow immediately without needing an external file.
 */
export async function createDemoPanoramaBlob(): Promise<Blob> {
  const W = 2048;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  // Helper that wraps periodic waves seamlessly from x=0 to x=W
  const wave = (x: number, cycles: number, phase = 0) =>
    Math.sin((x / W) * Math.PI * 2 * cycles + phase);

  // 1. Twilight sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.56);
  sky.addColorStop(0, '#0E2433');
  sky.addColorStop(0.4, '#1C485B');
  sky.addColorStop(0.75, '#4A7A7C');
  sky.addColorStop(0.92, '#D79E68');
  sky.addColorStop(1, '#F2C58A');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H * 0.56);

  // Soft stars near zenith (wrapped cleanly)
  for (let i = 0; i < 180; i++) {
    const sx = (i * 197 + 43) % W;
    const sy = ((i * 89 + 17) % Math.floor(H * 0.32)) + 16;
    const r = (i % 3) * 0.55 + 0.7;
    ctx.fillStyle = `rgba(255, 244, 222, ${0.28 + (i % 5) * 0.13})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Painted moon + soft halo in slice 1/2
  const moonX = W * 0.38;
  const moonY = H * 0.25;
  const halo = ctx.createRadialGradient(moonX, moonY, 12, moonX, moonY, 150);
  halo.addColorStop(0, 'rgba(255, 238, 198, 0.7)');
  halo.addColorStop(0.35, 'rgba(244, 206, 150, 0.22)');
  halo.addColorStop(1, 'rgba(244, 206, 150, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(moonX, moonY, 150, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFF3D1';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 28, 0, Math.PI * 2);
  ctx.fill();

  // Warm drifting sunset glow in opposite sky (near 4->1 seam!)
  const sunGlow = ctx.createRadialGradient(W * 0.02, H * 0.52, 20, W * 0.02, H * 0.52, 340);
  sunGlow.addColorStop(0, 'rgba(255, 198, 118, 0.65)');
  sunGlow.addColorStop(1, 'rgba(255, 198, 118, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, W, H * 0.6);
  const sunGlowWrap = ctx.createRadialGradient(W * 1.02, H * 0.52, 20, W * 1.02, H * 0.52, 340);
  sunGlowWrap.addColorStop(0, 'rgba(255, 198, 118, 0.65)');
  sunGlowWrap.addColorStop(1, 'rgba(255, 198, 118, 0)');
  ctx.fillStyle = sunGlowWrap;
  ctx.fillRect(0, 0, W, H * 0.6);

  // Seamless periodic cloud ribbons
  for (let band = 0; band < 4; band++) {
    ctx.fillStyle = band % 2 === 0 ? 'rgba(245, 206, 160, 0.14)' : 'rgba(25, 62, 78, 0.22)';
    ctx.beginPath();
    const baseY = H * (0.28 + band * 0.055);
    ctx.moveTo(0, baseY);
    for (let x = 0; x <= W; x += 16) {
      const y = baseY + wave(x, 3 + band, band * 1.2) * 14 + wave(x, 7, band * 0.6) * 6;
      ctx.lineTo(x, y);
    }
    for (let x = W; x >= 0; x -= 16) {
      const y = baseY + 26 + wave(x, 2 + band, band * 0.9) * 10;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }

  // 2. Distant coastal headlands (100% seamless periodic curves)
  const drawRidge = (color: string, baseY: number, amp1: number, amp2: number, phase: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H * 0.6);
    for (let x = 0; x <= W; x += 8) {
      const y =
        baseY -
        Math.abs(wave(x, 2, phase)) * amp1 -
        wave(x, 5, phase * 1.7) * amp2 -
        wave(x, 11, phase * 0.4) * (amp2 * 0.35);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H * 0.6);
    ctx.closePath();
    ctx.fill();
  };
  drawRidge('#2C515C', H * 0.515, 58, 22, 0.4);
  drawRidge('#1F3B44', H * 0.525, 42, 16, 1.9);

  // 3. Harbor ocean water
  const sea = ctx.createLinearGradient(0, H * 0.52, 0, H * 0.72);
  sea.addColorStop(0, '#3D6D72');
  sea.addColorStop(0.25, '#1D4652');
  sea.addColorStop(1, '#102A34');
  ctx.fillStyle = sea;
  ctx.fillRect(0, H * 0.52, W, H * 0.22);

  // Subtle shimmering water lines (wrapped)
  for (let i = 0; i < 60; i++) {
    const wy = H * 0.535 + i * 2.9;
    const wx = ((i * 173) % W);
    const len = 36 + (i % 5) * 18;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(247, 211, 152, 0.22)' : 'rgba(130, 185, 188, 0.16)';
    ctx.fillRect(wx, wy, len, 2);
    if (wx + len > W) ctx.fillRect(wx - W, wy, len, 2);
  }

  // 4. Lighthouse silhouette on headland (Slice 2)
  const lhX = W * 0.31;
  const lhBaseY = H * 0.52;
  ctx.fillStyle = '#182A30';
  ctx.beginPath();
  ctx.moveTo(lhX - 18, lhBaseY);
  ctx.lineTo(lhX - 11, lhBaseY - 96);
  ctx.lineTo(lhX + 11, lhBaseY - 96);
  ctx.lineTo(lhX + 18, lhBaseY);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FDE5A2';
  ctx.fillRect(lhX - 8, lhBaseY - 108, 16, 12);
  // Sweeping light beam
  const beam = ctx.createLinearGradient(lhX, lhBaseY - 102, lhX + 280, lhBaseY - 132);
  beam.addColorStop(0, 'rgba(255, 232, 168, 0.42)');
  beam.addColorStop(1, 'rgba(255, 232, 168, 0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(lhX + 8, lhBaseY - 104);
  ctx.lineTo(lhX + 290, lhBaseY - 156);
  ctx.lineTo(lhX + 290, lhBaseY - 82);
  ctx.closePath();
  ctx.fill();

  // 5. Timber coastal boardwalk ground (continuous wraparound!)
  const deckTop = H * 0.69;
  const deckGrad = ctx.createLinearGradient(0, deckTop, 0, H);
  deckGrad.addColorStop(0, '#4F3C2D');
  deckGrad.addColorStop(0.45, '#3A2B20');
  deckGrad.addColorStop(1, '#221811');
  ctx.fillStyle = deckGrad;
  ctx.fillRect(0, deckTop, W, H - deckTop);

  // Seamless plank seams
  ctx.strokeStyle = 'rgba(20, 13, 8, 0.55)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 64; i++) {
    const topX = (i * W) / 64;
    const spread = ((topX - W / 2) / (W / 2)) * 22;
    ctx.beginPath();
    ctx.moveTo(topX, deckTop);
    ctx.lineTo(topX + spread, H);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(235, 195, 140, 0.14)';
  for (let y = deckTop + 18; y < H; y += 26) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // 6. Railing along boardwalk edge
  const railY = deckTop - 42;
  ctx.fillStyle = '#2B211A';
  ctx.fillRect(0, railY, W, 10);
  ctx.fillRect(0, railY + 20, W, 5);
  for (let i = 0; i < 32; i++) {
    const px = Math.round((i * W) / 32);
    ctx.fillRect(px - 4, railY - 4, 8, 52);
  }

  // 7. Painterly crooked harbor shacks / arcade facades (avoiding seam cut!)
  const drawShack = (x: number, w: number, h: number, roofColor: string, wallColor: string) => {
    const baseY = deckTop;
    ctx.fillStyle = wallColor;
    ctx.fillRect(x, baseY - h, w, h);
    ctx.fillStyle = roofColor;
    ctx.beginPath();
    ctx.moveTo(x - 16, baseY - h + 6);
    ctx.lineTo(x + w * 0.48, baseY - h - 68);
    ctx.lineTo(x + w + 16, baseY - h + 4);
    ctx.closePath();
    ctx.fill();
    // Warm lit window panes
    const winW = 34;
    const winH = 44;
    ctx.fillStyle = '#F7BE6D';
    ctx.fillRect(x + w * 0.22, baseY - h * 0.62, winW, winH);
    ctx.fillRect(x + w * 0.58, baseY - h * 0.62, winW, winH);
    ctx.strokeStyle = '#2B211A';
    ctx.lineWidth = 4;
    ctx.strokeRect(x + w * 0.22, baseY - h * 0.62, winW, winH);
    ctx.strokeRect(x + w * 0.58, baseY - h * 0.62, winW, winH);
    // Warm window glow reflection on deck
    const g = ctx.createRadialGradient(x + w * 0.5, baseY + 12, 8, x + w * 0.5, baseY + 12, w * 0.7);
    g.addColorStop(0, 'rgba(247, 190, 109, 0.25)');
    g.addColorStop(1, 'rgba(247, 190, 109, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 40, deckTop, w + 80, 120);
  };

  drawShack(110, 210, 190, '#1B2D33', '#2F464B'); // Slice 1
  drawShack(1140, 260, 230, '#222F33', '#493D34'); // Slice 3
  drawShack(1560, 190, 165, '#192B31', '#354A4A'); // Slice 4

  // 8. Warm brass street lanterns spaced evenly (seamless around wrap!)
  const drawLantern = (lx: number) => {
    const postTop = deckTop - 165;
    ctx.fillStyle = '#182024';
    ctx.fillRect(lx - 4, postTop, 8, 175);
    const glow = ctx.createRadialGradient(lx, postTop, 4, lx, postTop, 82);
    glow.addColorStop(0, 'rgba(255, 224, 150, 0.9)');
    glow.addColorStop(0.25, 'rgba(244, 174, 88, 0.4)');
    glow.addColorStop(1, 'rgba(244, 174, 88, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, postTop, 82, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFF3C4';
    ctx.beginPath();
    ctx.arc(lx, postTop, 10, 0, Math.PI * 2);
    ctx.fill();
  };

  // Place lanterns evenly so wrap boundary has balanced spacing
  for (let i = 0; i < 8; i++) {
    drawLantern(Math.round(((i + 0.5) * W) / 8));
  }

  return canvasToBlob(canvas, 'image/png');
}
