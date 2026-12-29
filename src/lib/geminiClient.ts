import type {
  CreativeSuggestion,
  SceneAnalysisResult,
  SesameSceneContext,
  SuggestionCategory,
} from '../types/studio';

export interface BrainstormResponse {
  projectName: string;
  overview: string;
  suggestions: Array<{
    category: SuggestionCategory;
    title: string;
    description: string;
  }>;
}

export interface PromptResponse {
  prompt: string;
  checklist: string[];
  tip: string;
}

export async function requestBrainstorm(
  idea: string,
  styleMood: string
): Promise<BrainstormResponse> {
  const res = await fetch('/api/gemini/brainstorm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idea, styleMood }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not reach the creative assistant. Please try again.');
  }
  return data as BrainstormResponse;
}

export async function requestPanoramaPrompt(params: {
  idea: string;
  styleMood: string;
  suggestions: CreativeSuggestion[];
  revisionNote?: string;
}): Promise<PromptResponse> {
  const res = await fetch('/api/gemini/prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not generate your prompt right now. Please try again.');
  }
  return data as PromptResponse;
}

export async function requestSceneAnalysis(params: {
  imageBase64: string;
  mimeType: string;
  width: number;
  height: number;
  currentSliceCount: number;
  scene: Pick<
    SesameSceneContext,
    'location' | 'fingerprint' | 'worldEra' | 'timeOfDay' | 'atmosphere' | 'sceneNote'
  >;
}): Promise<SceneAnalysisResult> {
  const res = await fetch('/api/gemini/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Could not analyze this panorama right now. Please try again.');
  }
  return {
    ...(data as Omit<SceneAnalysisResult, 'analyzedAt'>),
    analyzedAt: Date.now(),
  };
}
