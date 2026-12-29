import { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  Wand2,
  X,
  AlertCircle,
} from 'lucide-react';
import { requestBrainstorm, requestPanoramaPrompt } from '../lib/geminiClient';
import type { CreativeSuggestion, PanoramaProject, SuggestionCategory } from '../types/studio';

interface StageBrainstormProps {
  project: PanoramaProject;
  onUpdate: (patch: Partial<PanoramaProject>, recordUndo?: boolean) => void;
  onNotify: (text: string, tone?: 'ok' | 'error' | 'info') => void;
  onNextStage: () => void;
}

const EXAMPLE_IDEAS = [
  'A mysterious Santa Cruz boardwalk alley at dusk',
  'An old seaside arcade glowing with warm bulbs',
  'A quiet redwood forest clearing in morning mist',
  'A quirky coastal antique shop packed with curiosities',
  'A mysterious character’s weathered cliffside shack',
];

const MOOD_OPTIONS = [
  'Golden Twilight (Painterly)',
  'Foggy Moonlight Harbor',
  'Sunlit Coastal Morning',
  'Warm Lantern Interior',
  'Stormy Vintage Mystery',
];

const ALL_CATEGORIES: SuggestionCategory[] = [
  'Architecture',
  'Geography',
  'Environmental Details',
  'Lighting',
  'Weather',
  'Foreground Objects',
  'Background Scenery',
  'Atmosphere',
  'Visual Discoveries',
  'Interactive Locations',
];

export function StageBrainstorm({
  project,
  onUpdate,
  onNotify,
  onNextStage,
}: StageBrainstormProps) {
  const [idea, setIdea] = useState(project.environmentIdea);
  const [styleMood, setStyleMood] = useState(project.styleMood || MOOD_OPTIONS[0]);
  const [revisionNote, setRevisionNote] = useState('');
  const [busyBrainstorm, setBusyBrainstorm] = useState(false);
  const [busyPrompt, setBusyPrompt] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingSuggestionId, setEditingSuggestionId] = useState<string | null>(null);
  const [editingSuggestionDraft, setEditingSuggestionDraft] = useState('');
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [promptDraft, setPromptDraft] = useState(project.generatedPrompt);
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customCategory, setCustomCategory] = useState<SuggestionCategory>('Visual Discoveries');
  const [customTitle, setCustomTitle] = useState('');
  const [customDesc, setCustomDesc] = useState('');

  const handleBrainstorm = async () => {
    const trimmed = idea.trim();
    if (trimmed.length < 3) {
      setErrorMsg('Write a short description of your scene first (even a few words works).');
      return;
    }
    setErrorMsg(null);
    setBusyBrainstorm(true);
    try {
      const data = await requestBrainstorm(trimmed, styleMood);
      const mapped: CreativeSuggestion[] = data.suggestions.map((s, idx) => ({
        id: `sug_${Date.now()}_${idx}`,
        category: s.category,
        title: s.title,
        description: s.description,
        status: 'accepted',
      }));
      onUpdate(
        {
          name: project.originalPanorama ? project.name : data.projectName || project.name,
          environmentIdea: trimmed,
          styleMood,
          overview: data.overview,
          suggestions: mapped,
          status: project.originalPanorama ? project.status : 'draft-idea',
        },
        true
      );
      onNotify('Creative suggestions are ready. Keep, tweak, or drop any detail below.', 'ok');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong.';
      setErrorMsg(message);
    } finally {
      setBusyBrainstorm(false);
    }
  };

  const handleGeneratePrompt = async (withRevision = false) => {
    const trimmed = idea.trim();
    if (!trimmed) {
      setErrorMsg('Describe your environment first so we can write a great prompt.');
      return;
    }
    setErrorMsg(null);
    setBusyPrompt(true);
    try {
      const result = await requestPanoramaPrompt({
        idea: trimmed,
        styleMood,
        suggestions: project.suggestions,
        revisionNote: withRevision ? revisionNote : undefined,
      });
      setPromptDraft(result.prompt);
      setEditingPrompt(false);
      onUpdate(
        {
          environmentIdea: trimmed,
          styleMood,
          generatedPrompt: result.prompt,
          promptChecklist: result.checklist,
          promptTip: result.tip,
          status: project.originalPanorama ? project.status : 'prompt-ready',
        },
        true
      );
      setRevisionNote('');
      onNotify('Your 360° panorama prompt is ready to copy!', 'ok');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not build prompt.';
      setErrorMsg(message);
    } finally {
      setBusyPrompt(false);
    }
  };

  const toggleSuggestion = (id: string, nextStatus: 'accepted' | 'rejected') => {
    const updated = project.suggestions.map((s) =>
      s.id === id ? { ...s, status: nextStatus } : s
    );
    onUpdate({ suggestions: updated }, true);
  };

  const startEditSuggestion = (s: CreativeSuggestion) => {
    setEditingSuggestionId(s.id);
    setEditingSuggestionDraft(s.editedText || s.description);
  };

  const saveEditSuggestion = (id: string) => {
    const updated = project.suggestions.map((s) =>
      s.id === id
        ? { ...s, editedText: editingSuggestionDraft.trim() || s.description, status: 'accepted' as const }
        : s
    );
    onUpdate({ suggestions: updated }, true);
    setEditingSuggestionId(null);
  };

  const handleAddCustom = () => {
    if (!customTitle.trim() || !customDesc.trim()) return;
    const item: CreativeSuggestion = {
      id: `sug_custom_${Date.now()}`,
      category: customCategory,
      title: customTitle.trim(),
      description: customDesc.trim(),
      status: 'accepted',
    };
    onUpdate({ suggestions: [...project.suggestions, item] }, true);
    setCustomTitle('');
    setCustomDesc('');
    setShowAddCustom(false);
    onNotify('Added your custom detail.', 'ok');
  };

  const handleCopyPrompt = async () => {
    const text = editingPrompt ? promptDraft : project.generatedPrompt;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      onNotify('Prompt copied! Paste it into your image generator.', 'ok');
    } catch {
      onNotify('Select the prompt text and copy it manually.', 'info');
    }
  };

  const acceptedCount = project.suggestions.filter((s) => s.status !== 'rejected').length;

  return (
    <div className="space-y-6">
      {/* Intro & Idea Input */}
      <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-[#141311]">
          1. Describe your world
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-[#4D4739]">
          Tell us where this scene takes place. Our creative assistant will suggest visual
          storytelling details, then write a polished prompt for a seamless 360° image.
        </p>

        <div className="mt-5">
          <label htmlFor="env-idea-input" className="block text-sm font-medium text-[#141311]">
            Where should we go?
          </label>
          <textarea
            id="env-idea-input"
            rows={3}
            value={idea}
            onChange={(e) => setIdea(e.target.value)}
            onBlur={() => onUpdate({ environmentIdea: idea.trim() })}
            placeholder="Example: A mysterious Santa Cruz boardwalk alley at dusk with crooked shingle shops, fog drifting off the ocean, and warm brass lanterns…"
            className="mt-2 w-full rounded-xl border border-[#8C826A] bg-[#F5EFE0] px-4 py-3 text-sm leading-relaxed text-[#141311] placeholder:text-[#6B6452] focus:border-[#B82924] focus:bg-[#FBF8EE] focus:outline-none"
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#4D4739]">Try an idea:</span>
            {EXAMPLE_IDEAS.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setIdea(ex);
                  onUpdate({ environmentIdea: ex });
                }}
                className="min-h-[34px] rounded-lg border border-[#2A2722] bg-[#EAE1C8] px-3 py-1.5 text-xs font-medium text-[#141311] transition-colors hover:border-[#B82924] hover:bg-[#E2ECEE]"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5">
          <span className="block text-sm font-medium text-[#141311]">Lighting & mood</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {MOOD_OPTIONS.map((mood) => {
              const active = styleMood === mood;
              return (
                <button
                  key={mood}
                  type="button"
                  onClick={() => {
                    setStyleMood(mood);
                    onUpdate({ styleMood: mood });
                  }}
                  className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#B82924] bg-[#B82924] text-white'
                      : 'border-[#2A2722] bg-[#FBF8EE] text-[#141311] hover:bg-[#E5DBC0]'
                  }`}
                >
                  {mood}
                </button>
              );
            })}
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#EAC2C1] bg-[#FBECEC] px-4 py-3 text-sm text-[#7D1E1D]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleBrainstorm}
            disabled={busyBrainstorm}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#8E1F1B] disabled:opacity-60 whitespace-nowrap"
          >
            {busyBrainstorm ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Wand2 className="h-4 w-4" />
            )}
            <span>
              {project.suggestions.length > 0
                ? busyBrainstorm
                  ? 'Brainstorming…'
                  : 'Refresh creative ideas'
                : busyBrainstorm
                ? 'Brainstorming…'
                : 'Get creative suggestions'}
            </span>
          </button>

          {project.suggestions.length === 0 && (
            <button
              type="button"
              onClick={() => handleGeneratePrompt(false)}
              disabled={busyPrompt || !idea.trim()}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-5 py-3 text-sm font-semibold text-[#141311] transition-colors hover:bg-[#E5DBC0] disabled:opacity-50 whitespace-nowrap"
            >
              {busyPrompt && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Skip straight to prompt</span>
            </button>
          )}
        </div>
      </section>

      {/* Suggestions Workshop */}
      {project.suggestions.length > 0 && (
        <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#141311]">
                2. Pick the details you love
              </h2>
              <p className="mt-1 text-sm text-[#4D4739]">
                {project.overview || 'Keep what fits your story, tweak any wording, or drop what you don’t need.'}
              </p>
              <p className="mt-1.5 text-xs font-medium text-[#4D4739]">
                <span className="font-mono tabular-nums">{acceptedCount}</span> of{' '}
                <span className="font-mono tabular-nums">{project.suggestions.length}</span> details included
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddCustom((v) => !v)}
              className="flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#2A2722] bg-[#EAE1C8] px-4 py-2 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0] whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Add your own detail</span>
            </button>
          </div>

          {showAddCustom && (
            <div className="mt-4 rounded-xl border border-[#2A2722] bg-[#F5EFE0] p-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#4D4739]">Category</label>
                  <select
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value as SuggestionCategory)}
                    className="mt-1 w-full rounded-lg border border-[#8C826A] bg-[#FBF8EE] px-3 py-2 text-sm"
                  >
                    {ALL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4D4739]">Short title</label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="e.g., Sleepy harbor pelican"
                    className="mt-1 w-full rounded-lg border border-[#8C826A] bg-[#FBF8EE] px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4D4739]">Visual description</label>
                <textarea
                  rows={2}
                  value={customDesc}
                  onChange={(e) => setCustomDesc(e.target.value)}
                  placeholder="Describe how it looks and where it sits in the 360° circle."
                  className="mt-1 w-full rounded-lg border border-[#8C826A] bg-[#FBF8EE] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCustom(false)}
                  className="min-h-[40px] rounded-lg px-4 text-xs font-medium text-[#4D4739] hover:bg-[#E5DBC0]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleAddCustom}
                  className="min-h-[40px] rounded-lg bg-[#B82924] px-4 text-xs font-semibold text-white hover:bg-[#8E1F1B]"
                >
                  Add detail
                </button>
              </div>
            </div>
          )}

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {project.suggestions.map((s) => {
              const rejected = s.status === 'rejected';
              const isEditing = editingSuggestionId === s.id;
              return (
                <div
                  key={s.id}
                  className={`flex flex-col rounded-xl border p-4 transition-colors ${
                    rejected
                      ? 'border-[#A39982] bg-[#EAE1C8] opacity-65'
                      : 'border-[#2A2722] bg-[#FBF8EE]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#B82924]">{s.category}</p>
                      <h3
                        className={`mt-0.5 text-sm font-semibold text-[#141311] ${
                          rejected ? 'line-through' : ''
                        }`}
                      >
                        {s.title}
                      </h3>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="mt-2 space-y-2">
                      <textarea
                        rows={3}
                        value={editingSuggestionDraft}
                        onChange={(e) => setEditingSuggestionDraft(e.target.value)}
                        className="w-full rounded-lg border border-[#B82924] bg-[#FBF8EE] px-3 py-2 text-xs leading-relaxed"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => saveEditSuggestion(s.id)}
                          className="min-h-[36px] rounded-lg bg-[#B82924] px-3 text-xs font-semibold text-white"
                        >
                          Save change
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingSuggestionId(null)}
                          className="min-h-[36px] rounded-lg border border-[#2A2722] px-3 text-xs font-medium text-[#4D4739]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-1.5 flex-1 text-xs leading-relaxed text-[#4D4739]">
                      {s.editedText || s.description}
                    </p>
                  )}

                  {!isEditing && (
                    <div className="mt-3 flex items-center gap-2 pt-2.5 border-t border-[#E5DBC0]">
                      <button
                        type="button"
                        onClick={() => toggleSuggestion(s.id, rejected ? 'accepted' : 'rejected')}
                        className={`flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          rejected
                            ? 'bg-[#E2ECEE] text-[#8E1F1B] hover:bg-[#D5E8E6]'
                            : 'bg-[#E3EFE0] text-[#3A7A3A]'
                        }`}
                      >
                        {rejected ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>Include</span>
                          </>
                        ) : (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            <span>Included</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => startEditSuggestion(s)}
                        className="flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>

                      {!rejected && (
                        <button
                          type="button"
                          onClick={() => toggleSuggestion(s.id, 'rejected')}
                          className="ml-auto flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#4D4739] hover:bg-[#FBECEC] hover:text-[#A62C2B]"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Drop</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-[#E5DBC0] pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-[#4D4739]">
              Ready? We’ll weave your included details into a seamless 2:1 equirectangular prompt.
            </p>
            <button
              type="button"
              onClick={() => handleGeneratePrompt(false)}
              disabled={busyPrompt}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#8E1F1B] disabled:opacity-60 whitespace-nowrap"
            >
              {busyPrompt ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Wand2 className="h-4 w-4" />
              )}
              <span>{busyPrompt ? 'Writing prompt…' : 'Build my 360° prompt'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Generated Prompt Box */}
      {project.generatedPrompt && (
        <section className="rounded-2xl border border-[#B82924]/35 bg-[#FBF8EE] p-5 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#141311]">
                3. Your copy-ready 360° prompt
              </h2>
              <p className="mt-1 text-sm text-[#4D4739]">
                Paste this into your preferred external image generator, download the full-size
                result, then bring it into the Import step.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#B82924] px-4 py-2 text-xs font-semibold text-white hover:bg-[#8E1F1B] whitespace-nowrap"
              >
                <Copy className="h-4 w-4" />
                <span>Copy Prompt</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPromptDraft(project.generatedPrompt);
                  setEditingPrompt((v) => !v);
                }}
                className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-4 py-2 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0] whitespace-nowrap"
              >
                <Edit3 className="h-4 w-4" />
                <span>{editingPrompt ? 'Done Editing' : 'Edit'}</span>
              </button>
            </div>
          </div>

          {editingPrompt ? (
            <div className="mt-4 space-y-2">
              <textarea
                rows={7}
                value={promptDraft}
                onChange={(e) => setPromptDraft(e.target.value)}
                className="w-full rounded-xl border border-[#B82924] bg-[#F5EFE0] p-4 text-sm leading-relaxed text-[#141311]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPrompt(false)}
                  className="min-h-[40px] rounded-xl border border-[#2A2722] px-4 text-xs font-medium text-[#4D4739]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdate({ generatedPrompt: promptDraft.trim() }, true);
                    setEditingPrompt(false);
                    onNotify('Saved your prompt edits.', 'ok');
                  }}
                  className="min-h-[40px] rounded-xl bg-[#B82924] px-4 text-xs font-semibold text-white"
                >
                  Save prompt
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-[#2A2722] bg-[#EAE1C8] p-4 text-sm leading-relaxed text-[#141311] whitespace-pre-wrap">
              {project.generatedPrompt}
            </div>
          )}

          {project.promptChecklist.length > 0 && (
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {project.promptChecklist.map((item, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-[#3A7A3A]">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="text-[#4D4739]">{item}</span>
                </div>
              ))}
            </div>
          )}

          {project.promptTip && (
            <p className="mt-4 rounded-xl bg-[#E2ECEE] px-4 py-3 text-xs leading-relaxed text-[#8E1F1B]">
              <strong>Workshop tip:</strong> {project.promptTip}
            </p>
          )}

          {/* Optional Regenerate with note */}
          <div className="mt-5 flex flex-col gap-2.5 border-t border-[#E5DBC0] pt-4 sm:flex-row">
            <input
              type="text"
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
              placeholder="Want a tweak? e.g., warmer lantern glow, fewer boats, rainier street…"
              className="min-h-[44px] flex-1 rounded-xl border border-[#8C826A] bg-[#F5EFE0] px-4 text-sm text-[#141311] placeholder:text-[#6B6452] focus:border-[#B82924] focus:bg-[#FBF8EE] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleGeneratePrompt(true)}
              disabled={busyPrompt}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#2A2722] bg-[#FBF8EE] px-4 py-2 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0] disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${busyPrompt ? 'animate-spin' : ''}`} />
              <span>Regenerate</span>
            </button>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={onNextStage}
              className="flex min-h-[48px] items-center gap-2 rounded-xl bg-[#B82924] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#8E1F1B] whitespace-nowrap"
            >
              <span>Next: Import your panorama</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
