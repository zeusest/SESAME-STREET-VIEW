import { useEffect, useState } from 'react';
import {
  Check,
  Clapperboard,
  Copy,
  Fingerprint,
  Sparkles,
  X,
} from 'lucide-react';
import type { SesameSceneContext } from '../types/studio';

const WORLD_ERA_STORAGE_KEY = 'ssv_default_world_era';
const DEFAULT_WORLD_ERA = 'Duck Duck Goose — adventure game set in 1996';

export const TIME_OF_DAY_PRESETS = [
  'Nighttime',
  'Late Night (2–4 AM)',
  'Golden Hour / Dusk',
  'Blue Hour / Twilight',
  'Dawn',
  'Morning',
  'Midday',
  'Afternoon',
];

export const ATMOSPHERE_PRESETS = [
  'Clear',
  'Light Fog',
  'Heavy Fog',
  'Rainy / Wet Streets',
  'Hazy / Humid',
  'Dusty / Smoky',
  'Overcast',
  'Indoor Fluorescent',
  'Snowy',
];

export function loadDefaultWorldEra(): string {
  try {
    const saved = window.localStorage.getItem(WORLD_ERA_STORAGE_KEY);
    return saved && saved.trim() ? saved.trim() : DEFAULT_WORLD_ERA;
  } catch {
    return DEFAULT_WORLD_ERA;
  }
}

export function saveDefaultWorldEra(value: string): void {
  try {
    const trimmed = value.trim();
    if (trimmed) {
      window.localStorage.setItem(WORLD_ERA_STORAGE_KEY, trimmed);
    }
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Generates a short, readable scene fingerprint (e.g. "DDG96-VHS-RENTAL")
 * so both the user and Gemini instantly recognize the scene and its world/era.
 */
export function generateSceneFingerprint(location: string, worldEra: string): string {
  const stopWords = new Set(['THE', 'AND', 'OF', 'AT', 'IN', 'ON', 'A', 'AN', 'TO', 'FOR', 'SET']);

  // Extract a short world/year prefix (e.g. "DDG96" from "Duck Duck Goose — adventure game set in 1996")
  const yearMatch = worldEra.match(/\b(19|20)\d{2}\b/);
  const shortYear = yearMatch ? yearMatch[0].slice(2) : '';
  const worldBeforeDash = worldEra.split(/[—\-|]/)[0]?.trim() || worldEra;
  const worldInitials = worldBeforeDash
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !stopWords.has(w))
    .slice(0, 3)
    .map((w) => w[0])
    .join('');

  const prefix = `${worldInitials || 'SSV'}${shortYear}`;

  // Condense location into 2–3 crisp uppercase words
  const locWords = location
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !stopWords.has(w))
    .slice(0, 3)
    .map((w) => w.slice(0, 8));

  const locSlug = locWords.length > 0 ? locWords.join('-') : 'SCENE';
  return `${prefix}-${locSlug}`;
}

interface SesameSceneModalProps {
  open: boolean;
  initialScene?: SesameSceneContext;
  hasPanorama: boolean;
  onSave: (scene: SesameSceneContext, runAnalyzeAfter: boolean) => void;
  onClose: () => void;
}

export function SesameSceneModal({
  open,
  initialScene,
  hasPanorama,
  onSave,
  onClose,
}: SesameSceneModalProps) {
  const [location, setLocation] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [worldEra, setWorldEra] = useState(DEFAULT_WORLD_ERA);
  const [timeChoice, setTimeChoice] = useState('Nighttime');
  const [customTime, setCustomTime] = useState('');
  const [atmoChoice, setAtmoChoice] = useState('Clear');
  const [customAtmo, setCustomAtmo] = useState('');
  const [sceneNote, setSceneNote] = useState('');
  const [copiedFp, setCopiedFp] = useState(false);

  useEffect(() => {
    if (!open) return;
    const savedEra = initialScene?.worldEra || loadDefaultWorldEra();
    setLocation(initialScene?.location || '');
    setFingerprint(initialScene?.fingerprint || '');
    setWorldEra(savedEra);
    setSceneNote(initialScene?.sceneNote || '');
    setCopiedFp(false);

    const initTime = initialScene?.timeOfDay || 'Nighttime';
    if (TIME_OF_DAY_PRESETS.includes(initTime)) {
      setTimeChoice(initTime);
      setCustomTime('');
    } else {
      setTimeChoice('__custom__');
      setCustomTime(initTime);
    }

    const initAtmo = initialScene?.atmosphere || 'Clear';
    if (ATMOSPHERE_PRESETS.includes(initAtmo)) {
      setAtmoChoice(initAtmo);
      setCustomAtmo('');
    } else {
      setAtmoChoice('__custom__');
      setCustomAtmo(initAtmo);
    }
  }, [open, initialScene]);

  if (!open) return null;

  const resolvedTime = timeChoice === '__custom__' ? customTime.trim() : timeChoice;
  const resolvedAtmo = atmoChoice === '__custom__' ? customAtmo.trim() : atmoChoice;

  const handleCreateFingerprint = () => {
    const fp = generateSceneFingerprint(location, worldEra);
    setFingerprint(fp);
  };

  const handleCopyFingerprint = async () => {
    if (!fingerprint) return;
    try {
      await navigator.clipboard.writeText(fingerprint);
      setCopiedFp(true);
      setTimeout(() => setCopiedFp(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const handleSubmit = (runAnalyzeAfter: boolean) => {
    const trimmedLoc = location.trim();
    const finalFp =
      fingerprint.trim() || (trimmedLoc ? generateSceneFingerprint(trimmedLoc, worldEra) : '');
    const finalEra = worldEra.trim() || DEFAULT_WORLD_ERA;
    saveDefaultWorldEra(finalEra);

    onSave(
      {
        location: trimmedLoc,
        fingerprint: finalFp,
        worldEra: finalEra,
        timeOfDay: resolvedTime,
        atmosphere: resolvedAtmo,
        sceneNote: sceneNote.trim(),
        updatedAt: Date.now(),
        analysis: initialScene?.analysis,
      },
      runAnalyzeAfter
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#141311]/65 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sesame-scene-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-t-2xl border border-[#2A2722] bg-[#FBF8EE] shadow-2xl sm:rounded-2xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5DBC0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E2ECEE] text-[#B82924]">
              <Clapperboard className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="sesame-scene-title"
                className="font-display text-lg font-semibold leading-tight text-[#141311]"
              >
                Sesame Scene
              </h2>
              <p className="text-[11px] text-[#4D4739]">
                Lock in scene context so your panorama stays true to its world.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311]"
            aria-label="Close Sesame Scene"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="space-y-4 p-5">
          {/* Location + Fingerprint Generator */}
          <div>
            <label
              htmlFor="ss-location"
              className="block text-xs font-semibold text-[#141311]"
            >
              Location / Scene Name
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="ss-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. VHS RENTAL STORE"
                className="min-h-[42px] flex-1 rounded-xl border border-[#8C826A] bg-[#F5EFE0] px-3 text-sm text-[#141311] placeholder:text-[#857C68] focus:border-[#B82924] focus:bg-[#FBF8EE] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCreateFingerprint}
                disabled={!location.trim()}
                className="flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-[#B82924] px-3.5 text-xs font-semibold text-white hover:bg-[#8E1F1B] disabled:opacity-45 whitespace-nowrap"
              >
                <Fingerprint className="h-3.5 w-3.5" />
                <span>Fingerprint</span>
              </button>
            </div>

            {fingerprint && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-[#3A7A3A] bg-[#E3EFE0]/70 px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Fingerprint className="h-3.5 w-3.5 shrink-0 text-[#3A7A3A]" />
                  <span className="truncate font-mono text-xs font-semibold tracking-wide text-[#3A7A3A]">
                    {fingerprint}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyFingerprint()}
                  className="flex min-h-[28px] shrink-0 items-center gap-1 rounded-lg bg-[#FBF8EE] px-2.5 text-[11px] font-medium text-[#141311] hover:bg-[#EAE1C8] border border-[#2A2722]"
                >
                  {copiedFp ? (
                    <>
                      <Check className="h-3 w-3 text-[#3A7A3A]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Time of Day & Fog/Atmosphere */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="ss-time"
                className="block text-xs font-semibold text-[#141311]"
              >
                Time of Day
              </label>
              <select
                id="ss-time"
                value={timeChoice}
                onChange={(e) => setTimeChoice(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#8C826A] bg-[#F5EFE0] px-3 text-sm text-[#141311] focus:border-[#B82924] focus:bg-[#FBF8EE] focus:outline-none"
              >
                {TIME_OF_DAY_PRESETS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
                <option value="__custom__">Type your own…</option>
              </select>
              {timeChoice === '__custom__' && (
                <input
                  type="text"
                  value={customTime}
                  onChange={(e) => setCustomTime(e.target.value)}
                  placeholder="e.g. Flickering neon midnight"
                  className="mt-2 min-h-[38px] w-full rounded-xl border border-[#8C826A] bg-[#FBF8EE] px-3 text-xs text-[#141311] focus:border-[#B82924] focus:outline-none"
                />
              )}
            </div>

            <div>
              <label
                htmlFor="ss-atmo"
                className="block text-xs font-semibold text-[#141311]"
              >
                Fog / Atmosphere
              </label>
              <select
                id="ss-atmo"
                value={atmoChoice}
                onChange={(e) => setAtmoChoice(e.target.value)}
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#8C826A] bg-[#F5EFE0] px-3 text-sm text-[#141311] focus:border-[#B82924] focus:bg-[#FBF8EE] focus:outline-none"
              >
                {ATMOSPHERE_PRESETS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
                <option value="__custom__">Type your own…</option>
              </select>
              {atmoChoice === '__custom__' && (
                <input
                  type="text"
                  value={customAtmo}
                  onChange={(e) => setCustomAtmo(e.target.value)}
                  placeholder="e.g. Thin street steam & drizzle"
                  className="mt-2 min-h-[38px] w-full rounded-xl border border-[#8C826A] bg-[#FBF8EE] px-3 text-xs text-[#141311] focus:border-[#B82924] focus:outline-none"
                />
              )}
            </div>
          </div>

          {/* World / Era (saved as default for future projects) */}
          <div>
            <label
              htmlFor="ss-era"
              className="block text-xs font-semibold text-[#141311]"
            >
              World / Era <span className="font-normal text-[#6B6452]">(remembered across projects)</span>
            </label>
            <input
              id="ss-era"
              type="text"
              value={worldEra}
              onChange={(e) => setWorldEra(e.target.value)}
              placeholder="e.g. Duck Duck Goose — adventure game set in 1996"
              className="mt-1.5 min-h-[40px] w-full rounded-xl border border-[#8C826A] bg-[#F5EFE0] px-3 text-xs text-[#141311] focus:border-[#B82924] focus:bg-[#FBF8EE] focus:outline-none"
            />
          </div>

          {/* Optional Note */}
          <div>
            <label
              htmlFor="ss-note"
              className="block text-xs font-semibold text-[#141311]"
            >
              Extra Note <span className="font-normal text-[#6B6452]">(optional)</span>
            </label>
            <textarea
              id="ss-note"
              rows={2}
              value={sceneNote}
              onChange={(e) => setSceneNote(e.target.value)}
              placeholder="e.g. Keep the VHS tape cases, wood paneling, and CRT glow sharp — don’t modernize anything."
              className="mt-1.5 w-full rounded-xl border border-[#8C826A] bg-[#F5EFE0] px-3 py-2 text-xs text-[#141311] placeholder:text-[#857C68] focus:border-[#B82924] focus:bg-[#FBF8EE] focus:outline-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5DBC0] bg-[#F5EFE0] px-5 py-3.5 sm:rounded-b-2xl">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-4 text-xs font-semibold text-[#4D4739] hover:bg-[#E5DBC0]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleSubmit(false)}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-semibold transition-colors ${
              hasPanorama
                ? 'border border-[#B82924]/40 bg-[#FBF8EE] text-[#B82924] hover:bg-[#E2ECEE]'
                : 'bg-[#B82924] text-white hover:bg-[#8E1F1B]'
            }`}
          >
            Save Scene
          </button>
          {hasPanorama && (
            <button
              type="button"
              onClick={() => handleSubmit(true)}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B82924] px-4 text-xs font-semibold text-white hover:bg-[#8E1F1B]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Save & Analyze Photo</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
