export type StudioTab =
  | 'upload'
  | 'slices'
  | 'enhance'
  | 'stitch'
  | 'viewer'
  | 'prompt';

export type StudioStage =
  | StudioTab
  | 'desktop'
  | 'workbench'
  | 'brainstorm'
  | 'import'
  | 'slice'
  | 'preview';

export type DepthLayerKind =
  | 'distant-background'
  | 'middle-ground'
  | 'foreground'
  | 'atmosphere-effects';

/**
 * Future-ready extension slots preserved on project documents for Duck Duck Goose.
 * NOTE: Depth layers are independent parallax layers, completely distinct from the
 * 4 vertical panorama processing slices used for image enhancement.
 */
export interface FutureSceneExtensions {
  worldName?: string;
  sceneLinks?: Array<{
    targetProjectId: string;
    yawDegrees: number;
    label: string;
  }>;
  depthLayers?: Array<{
    id: string;
    kind: DepthLayerKind;
    parallaxFactor: number;
    name: string;
    blobKey?: string;
  }>;
  hotspots?: Array<{
    id: string;
    yawDegrees: number;
    pitchDegrees: number;
    label: string;
  }>;
  atmospherePreset?: string;
}

export type SuggestionCategory =
  | 'Architecture'
  | 'Geography'
  | 'Environmental Details'
  | 'Lighting'
  | 'Weather'
  | 'Foreground Objects'
  | 'Background Scenery'
  | 'Atmosphere'
  | 'Visual Discoveries'
  | 'Interactive Locations';

export interface CreativeSuggestion {
  id: string;
  category: SuggestionCategory;
  title: string;
  description: string;
  status: 'pending' | 'accepted' | 'rejected';
  editedText?: string;
}

export interface ImageAssetMeta {
  blobKey: string;
  thumbBlobKey?: string;
  originalName: string;
  width: number;
  height: number;
  aspectRatio: number;
  fileSize: number;
  format: string;
  importedAt: number;
  isEquirectangularWarning?: boolean;
  warningMessage?: string;
}

/**
 * Modular slicing configuration so future releases can support
 * 8 or 16 vertical slices without restructuring project records.
 * Version 1 uses sliceCount: 4.
 */
export type SupportedSliceCount = 4 | 8 | 16;

export interface SliceConfig {
  sliceCount: SupportedSliceCount;
  exportFormat: 'image/png';
  preserveFullHeight: boolean;
}

export interface SliceCompatibilityReport {
  status: 'exact' | 'uniform-upscale' | 'ratio-mismatch' | 'lower-res' | 'size-mismatch';
  headline: string;
  explanation: string;
  scaleFactorX: number;
  scaleFactorY: number;
}

export interface PanoramaSliceRecord {
  index: number; // 1-based display number (1..4)
  zeroIndex: number; // 0-based order
  startX: number;
  endX: number;
  original: ImageAssetMeta;
  enhanced?: ImageAssetMeta;
  compatibility?: SliceCompatibilityReport;
  usingOriginalAsEnhanced?: boolean;
  /** Optional vertical shift in pixels applied only during non-destructive stitching */
  offsetY: number;
  /** Optional artist note for this slice */
  note?: string;
}

export type OutputScaleMode = 'max-uniform' | 'original-height' | 'match-largest';

export interface StitchSettings {
  applyFeatherBlend: boolean;
  blendWidthPx: number;
  wrapBlendEnabled: boolean;
  outputScaleMode: OutputScaleMode;
  seamOffsetsY: Record<number, number>; // key = 1-based slice index
  /** Optional non-destructive pixel trims applied only during stitching */
  edgeTrims?: Record<number, { leftPx: number; rightPx: number }>;
}

export type ProjectStatus =
  | 'draft-idea'
  | 'prompt-ready'
  | 'imported'
  | 'sliced'
  | 'enhancing'
  | 'reassembled';

export interface SceneAnalysisResult {
  analyzedAt: number;
  summary: string;
  artStyle: string;
  lightingMood: string;
  detectedDetails: string[];
  weakSpots: string[];
  suggestedSliceCount: 4 | 8;
  sliceReason: string;
  enhancementPrompt: string;
  avoidList: string;
}

export interface SesameSceneContext {
  location: string;
  fingerprint: string;
  worldEra: string;
  timeOfDay: string;
  atmosphere: string;
  sceneNote: string;
  updatedAt: number;
  analysis?: SceneAnalysisResult;
}

export interface PanoramaProject {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  lastStage: StudioStage;
  status: ProjectStatus;

  // Creative Assistant (Gemini)
  environmentIdea: string;
  styleMood: string;
  overview: string;
  suggestions: CreativeSuggestion[];
  generatedPrompt: string;
  promptChecklist: string[];
  promptTip: string;

  // Sesame Scene Context & Multimodal Enhancement Analysis
  sceneContext?: SesameSceneContext;

  // Media Assets (metadata pointing to lossless Blobs in IndexedDB)
  originalPanorama?: ImageAssetMeta;
  sliceConfig: SliceConfig;
  slices: PanoramaSliceRecord[];
  stitchSettings: StitchSettings;
  finalPanorama?: ImageAssetMeta;
  stitchReport?: {
    stitchedAt: number;
    width: number;
    height: number;
    fileSize: number;
    blendedSeams: boolean;
    blendWidthPx: number;
    sourceLabel: string;
  };

  // Extensibility for future world-building features
  future?: FutureSceneExtensions;
}
