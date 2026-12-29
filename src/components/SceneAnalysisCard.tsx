import { useState } from 'react';
import {
  Check,
  Clapperboard,
  Copy,
  Fingerprint,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { PanoramaProject, SupportedSliceCount } from '../types/studio';

interface SceneAnalysisCardProps {
  project: PanoramaProject;
  busyAnalyze: boolean;
  onOpenScene: () => void;
  onAnalyze: () => void;
  onApplySuggestedSliceCount: (count: SupportedSliceCount) => void;
  onNotify: (text: string, tone?: 'ok' | 'error' | 'info') => void;
}

export function SceneAnalysisCard({
  project,
  busyAnalyze,
  onOpenScene,
  onAnalyze,
  onApplySuggestedSliceCount,
  onNotify,
}: SceneAnalysisCardProps) {
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedAvoid, setCopiedAvoid] = useState(false);

  const scene = project.sceneContext;
  const analysis = scene?.analysis;
  const hasOrig = Boolean(project.originalPanorama);

  const copyText = async (text: string, kind: 'prompt' | 'avoid') => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'prompt') {
        setCopiedPrompt(true);
        setTimeout(() => setCopiedPrompt(false), 1600);
        onNotify('Copied enhancement prompt.', 'ok');
      } else {
        setCopiedAvoid(true);
        setTimeout(() => setCopiedAvoid(false), 1600);
        onNotify('Copied Avoid list.', 'ok');
      }
    } catch {
      onNotify('Could not access clipboard.', 'error');
    }
  };

  const sceneParts = [
    scene?.location,
    scene?.timeOfDay,
    scene?.atmosphere,
  ].filter(Boolean);

  const currentSliceCount =
    project.slices.length > 0 ? project.slices.length : project.sliceConfig.sliceCount;

  return (
    <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Clapperboard className="h-4 w-4 shrink-0 text-[#B82924]" />
            <h2 className="font-display text-base font-semibold text-[#141311]">
              Sesame Scene & Enhancement Prompt
            </h2>
            {scene?.fingerprint && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#3A7A3A] bg-[#E3EFE0] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#3A7A3A]">
                <Fingerprint className="h-3 w-3" />
                {scene.fingerprint}
              </span>
            )}
          </div>

          <p className="mt-1 text-xs text-[#4D4739]">
            {sceneParts.length > 0 ? (
              <>
                <span className="font-medium text-[#141311]">{sceneParts.join(' · ')}</span>
                {scene?.worldEra ? ` — ${scene.worldEra}` : ''}
              </>
            ) : (
              'Add location, time of day, and era context so Gemini sharpens period details accurately.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenScene}
            className="min-h-[36px] rounded-xl border border-[#2A2722] bg-[#EAE1C8] px-3 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0] whitespace-nowrap"
          >
            {scene?.location ? 'Edit Scene' : 'Sesame Scene'}
          </button>

          {hasOrig && (
            <button
              type="button"
              disabled={busyAnalyze}
              onClick={onAnalyze}
              className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#B82924] px-3.5 text-xs font-semibold text-white hover:bg-[#8E1F1B] disabled:opacity-60 whitespace-nowrap"
            >
              {busyAnalyze ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Analyzing…</span>
                </>
              ) : analysis ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Re-analyze</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Analyze with Gemini</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Analysis Result */}
      {analysis && (
        <div className="mt-3.5 space-y-3 border-t border-[#E5DBC0] pt-3.5">
          <div className="grid gap-3 md:grid-cols-[1.3fr_1fr]">
            <div className="space-y-2">
              <p className="text-xs leading-relaxed text-[#141311]">{analysis.summary}</p>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-[#F5EFE0] border border-[#E5DBC0] px-2.5 py-1.5">
                  <span className="block text-[#6B6452]">Style</span>
                  <span className="font-medium text-[#141311]">{analysis.artStyle}</span>
                </div>
                <div className="rounded-lg bg-[#F5EFE0] border border-[#E5DBC0] px-2.5 py-1.5">
                  <span className="block text-[#6B6452]">Lighting lock</span>
                  <span className="font-medium text-[#141311]">{analysis.lightingMood}</span>
                </div>
              </div>
            </div>

            <div className="space-y-2 text-[11px]">
              {analysis.detectedDetails.length > 0 && (
                <div>
                  <span className="font-semibold text-[#141311]">Key details to keep sharp: </span>
                  <span className="text-[#4D4739]">{analysis.detectedDetails.join(' · ')}</span>
                </div>
              )}
              {analysis.weakSpots.length > 0 && (
                <div>
                  <span className="font-semibold text-[#734D0D]">Watch out for: </span>
                  <span className="text-[#4D4739]">{analysis.weakSpots.join(' · ')}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-[#4D4739]">
                  Suggested: <strong className="text-[#141311]">{analysis.suggestedSliceCount} slices</strong> — {analysis.sliceReason}
                </span>
                {analysis.suggestedSliceCount !== currentSliceCount && (
                  <button
                    type="button"
                    onClick={() => onApplySuggestedSliceCount(analysis.suggestedSliceCount)}
                    className="rounded-lg border border-[#B82924]/40 bg-[#E2ECEE] px-2 py-0.5 text-[11px] font-semibold text-[#B82924] hover:bg-[#CEDFE4]"
                  >
                    Switch to {analysis.suggestedSliceCount}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* One Master Enhancement Prompt */}
          <div className="rounded-xl border border-[#3A7A3A] bg-[#F4EFE1] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5">
              <span className="text-xs font-semibold text-[#3A7A3A]">
                Master Enhancement Prompt (paste on every slice)
              </span>
              <button
                type="button"
                onClick={() => void copyText(analysis.enhancementPrompt, 'prompt')}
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
            <p className="text-xs leading-relaxed text-[#141311] select-text">
              {analysis.enhancementPrompt}
            </p>
          </div>

          {/* Avoid / Negative Block */}
          {analysis.avoidList && (
            <div className="rounded-xl border border-[#B88B28] bg-[#FDF3D0] px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <span className="text-[11px] font-semibold text-[#734D0D]">
                  Avoid / Negative list
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(analysis.avoidList, 'avoid')}
                  className="flex min-h-[26px] items-center gap-1 rounded-md border border-[#B88B28] bg-[#FBF8EE] px-2 text-[11px] font-medium text-[#734D0D] hover:bg-[#F6E3A6]"
                >
                  {copiedAvoid ? (
                    <>
                      <Check className="h-3 w-3" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy Avoid</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-[#573D0B] select-text">
                {analysis.avoidList}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
