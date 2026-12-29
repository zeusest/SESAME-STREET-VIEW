import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Compass,
  ImageUp,
  Layers,
  Scissors,
  Undo2,
  Upload,
} from 'lucide-react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { PanoramaViewer360 } from './components/PanoramaViewer360';
import { ProjectDrawer } from './components/ProjectDrawer';
import { loadDefaultWorldEra, SesameSceneModal } from './components/SesameSceneModal';
import { StageBrainstorm } from './components/StageBrainstorm';
import { StageEnhance } from './components/StageEnhance';
import { StageSlice } from './components/StageSlice';
import { StageStitch } from './components/StageStitch';
import { ToastBar, type ToastMessage } from './components/ToastBar';
import { TopBar } from './components/TopBar';
import { UploadView } from './components/UploadView';
import {
  createAssetKey,
  createProjectId,
  deleteProjectWithAssets,
  getAssetBlob,
  listProjects,
  saveAssetBlob,
  saveProject,
} from './lib/db';
import { requestSceneAnalysis } from './lib/geminiClient';
import {
  createAnalysisPreviewBase64,
  createDemoPanoramaBlob,
  createThumbnailBlob,
  inspectImageBlob,
  SUPPORTED_IMAGE_TYPES,
  triggerBlobDownload,
} from './lib/imagePipeline';
import type {
  ImageAssetMeta,
  PanoramaProject,
  SesameSceneContext,
  StudioTab,
} from './types/studio';

function createEmptyProject(name = 'Untitled Environment'): PanoramaProject {
  const now = Date.now();
  return {
    id: createProjectId(),
    name,
    createdAt: now,
    updatedAt: now,
    lastStage: 'upload',
    status: 'draft-idea',
    environmentIdea: '',
    styleMood: 'Golden Twilight (Painterly)',
    overview: '',
    suggestions: [],
    generatedPrompt: '',
    promptChecklist: [],
    promptTip: '',
    sliceConfig: {
      sliceCount: 4,
      exportFormat: 'image/png',
      preserveFullHeight: true,
    },
    slices: [],
    stitchSettings: {
      applyFeatherBlend: false,
      blendWidthPx: 20,
      wrapBlendEnabled: true,
      outputScaleMode: 'max-uniform',
      seamOffsetsY: {},
      edgeTrims: {},
    },
    future: {
      worldName: 'Duck Duck Goose',
      sceneLinks: [],
      depthLayers: [],
      hotspots: [],
    },
  };
}

const MOBILE_TABS: Array<{ id: StudioTab; label: string; icon: typeof Upload }> = [
  { id: 'upload', label: 'Upload', icon: Upload },
  { id: 'slices', label: 'Slices', icon: Scissors },
  { id: 'enhance', label: 'Enhance', icon: ImageUp },
  { id: 'stitch', label: 'Stitch', icon: Layers },
  { id: 'viewer', label: '360°', icon: Compass },
];

export default function App() {
  const [projects, setProjects] = useState<PanoramaProject[]>([]);
  const [activeProject, setActiveProject] = useState<PanoramaProject | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>('upload');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [sceneOpen, setSceneOpen] = useState(false);
  const [busyImport, setBusyImport] = useState(false);
  const [busyAnalyze, setBusyAnalyze] = useState(false);
  const [undoStack, setUndoStack] = useState<PanoramaProject[]>([]);
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const [loadingSample, setLoadingSample] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'primary';
    onConfirm: () => void;
  } | null>(null);

  const globalImportInputRef = useRef<HTMLInputElement>(null);
  const autosaveTimer = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);

  const cancelPendingAutosave = useCallback(() => {
    if (autosaveTimer.current) {
      window.clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }
  }, []);

  const notify = useCallback((text: string, tone: 'ok' | 'error' | 'info' = 'info') => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const persistProject = useCallback(
    async (proj: PanoramaProject) => {
      setSaveState('saving');
      try {
        await saveProject(proj);
        setProjects((prev) => {
          const rest = prev.filter((item) => item.id !== proj.id);
          return [proj, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
        });
        setSaveState('saved');
      } catch {
        setSaveState('saved');
        notify('Autosave failed on this device.', 'error');
      }
    },
    [notify]
  );

  const scheduleAutosave = useCallback(
    (proj: PanoramaProject) => {
      setSaveState('saving');
      cancelPendingAutosave();
      autosaveTimer.current = window.setTimeout(() => {
        autosaveTimer.current = null;
        void persistProject(proj);
      }, 260);
    },
    [cancelPendingAutosave, persistProject]
  );

  // Boot straight into the last edited workspace (or a fresh empty canvas)
  useEffect(() => {
    let active = true;
    listProjects()
      .then((list) => {
        if (!active) return;
        setProjects(list);
        if (list.length > 0) {
          setActiveProject(list[0]);
        } else {
          const fresh = createEmptyProject();
          setActiveProject(fresh);
          void persistProject(fresh);
        }
      })
      .catch(() => {
        if (!active) return;
        setActiveProject(createEmptyProject());
      });

    return () => {
      active = false;
      cancelPendingAutosave();
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [cancelPendingAutosave, persistProject]);

  const handleUpdateProject = useCallback(
    (patch: Partial<PanoramaProject>, recordUndo = false) => {
      setActiveProject((prev) => {
        if (!prev) return prev;
        if (recordUndo) {
          setUndoStack((stack) => [...stack.slice(-14), prev]);
        }
        const next: PanoramaProject = {
          ...prev,
          ...patch,
          updatedAt: Date.now(),
        };
        scheduleAutosave(next);
        return next;
      });
    },
    [scheduleAutosave]
  );

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    cancelPendingAutosave();
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    const restored: PanoramaProject = { ...previous, updatedAt: Date.now() };
    setActiveProject(restored);
    void persistProject(restored);
    notify('Undid last change.', 'info');
  };

  const requestReplacePanorama = useCallback((action: () => void) => {
    setConfirmState({
      open: true,
      title: 'Replace current image?',
      description:
        'Uploading a new image clears the current slices, stitch, seam trims, and previous photo analysis for this scene. Duplicate it in Projects first if you want to keep both.',
      confirmLabel: 'Replace Image',
      tone: 'primary',
      onConfirm: () => {
        setConfirmState(null);
        action();
      },
    });
  }, []);

  // ONE unified upload handler used across the entire app
  const handleImportFile = useCallback(
    async (file: File | undefined) => {
      if (!file || !activeProject) return;
      if (!SUPPORTED_IMAGE_TYPES.includes(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
        notify('Choose a PNG, JPEG, or WebP file.', 'error');
        return;
      }

      const execute = async () => {
        setBusyImport(true);
        try {
          const inspection = await inspectImageBlob(file, file.name);
          const thumbBlob = await createThumbnailBlob(file, 1024);
          const blobKey = createAssetKey(activeProject.id, 'original_panorama');
          const thumbBlobKey = createAssetKey(activeProject.id, 'original_panorama_thumb');

          await saveAssetBlob(blobKey, file);
          await saveAssetBlob(thumbBlobKey, thumbBlob);

          const meta: ImageAssetMeta = {
            blobKey,
            thumbBlobKey,
            originalName: file.name,
            width: inspection.width,
            height: inspection.height,
            aspectRatio: inspection.aspectRatio,
            fileSize: inspection.fileSize,
            format: inspection.format,
            importedAt: Date.now(),
            isEquirectangularWarning: !inspection.isEquirectangular || inspection.isLowResolution,
            warningMessage: inspection.warningMessage,
          };

          const derivedName =
            file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || activeProject.name;
          const cleanName = activeProject.sceneContext?.location
            ? activeProject.name
            : derivedName;

          // Keep user's scene tag (location/time/fog/fingerprint),
          // but CLEAR stale analysis from the previous photo.
          const clearedSceneContext = activeProject.sceneContext
            ? {
                ...activeProject.sceneContext,
                analysis: undefined,
                updatedAt: Date.now(),
              }
            : undefined;

          handleUpdateProject(
            {
              name: cleanName,
              originalPanorama: meta,
              slices: [],
              finalPanorama: undefined,
              stitchReport: undefined,
              stitchSettings: {
                ...activeProject.stitchSettings,
                seamOffsetsY: {},
                edgeTrims: {},
              },
              sceneContext: clearedSceneContext,
              status: 'imported',
            },
            true
          );

          setActiveTab('upload');
          notify(
            inspection.isEquirectangular
              ? `Uploaded ${file.name} — ready to slice or analyze!`
              : `Uploaded ${file.name} with a shape warning.`,
            inspection.isEquirectangular ? 'ok' : 'info'
          );
        } catch (err) {
          notify(err instanceof Error ? err.message : 'Could not import image.', 'error');
        } finally {
          setBusyImport(false);
        }
      };

      if (activeProject.originalPanorama && activeProject.slices.length > 0) {
        requestReplacePanorama(() => {
          void execute();
        });
      } else {
        await execute();
      }
    },
    [activeProject, handleUpdateProject, notify, requestReplacePanorama]
  );

  const handleNewProject = () => {
    cancelPendingAutosave();
    const fresh = createEmptyProject();
    setUndoStack([]);
    setActiveProject(fresh);
    setActiveTab('upload');
    void persistProject(fresh);
    notify('Cleared — ready for a fresh image!', 'info');
  };

  const requestClearWorkspace = () => {
    const hasWork =
      Boolean(activeProject?.originalPanorama) ||
      Boolean(activeProject?.slices.length) ||
      Boolean(activeProject?.finalPanorama) ||
      Boolean(activeProject?.sceneContext?.location);

    if (!hasWork) {
      setActiveTab('upload');
      notify('Already clean and ready to go!', 'info');
      return;
    }

    setConfirmState({
      open: true,
      title: 'Clear and start fresh?',
      description:
        'Clears the current image, slices, and prompt from your screen so you can start over cleanly. Previous work stays safely saved in Projects.',
      confirmLabel: 'Clear & Start Fresh',
      tone: 'danger',
      onConfirm: () => {
        setConfirmState(null);
        handleNewProject();
      },
    });
  };

  const handleLoadSample = async () => {
    cancelPendingAutosave();
    setLoadingSample(true);
    try {
      const proj = createEmptyProject('Twilight Harbor');
      proj.environmentIdea = 'Coastal twilight boardwalk harbor sample for testing slice pipeline.';

      const demoBlob = await createDemoPanoramaBlob();
      const inspection = await inspectImageBlob(demoBlob, 'twilight_harbor_sample.png');
      const thumbBlob = await createThumbnailBlob(demoBlob, 1024);

      const blobKey = createAssetKey(proj.id, 'original_panorama');
      const thumbBlobKey = createAssetKey(proj.id, 'original_panorama_thumb');
      await saveAssetBlob(blobKey, demoBlob);
      await saveAssetBlob(thumbBlobKey, thumbBlob);

      proj.originalPanorama = {
        blobKey,
        thumbBlobKey,
        originalName: 'twilight_harbor_sample.png',
        width: inspection.width,
        height: inspection.height,
        aspectRatio: inspection.aspectRatio,
        fileSize: inspection.fileSize,
        format: inspection.format,
        importedAt: Date.now(),
        isEquirectangularWarning: false,
      };
      proj.status = 'imported';

      await persistProject(proj);
      setUndoStack([]);
      setActiveProject(proj);
      setActiveTab('upload');
      notify('Loaded sample 2048 × 1024 panorama.', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load sample.', 'error');
    } finally {
      setLoadingSample(false);
    }
  };

  const handleDuplicateProject = async (source: PanoramaProject) => {
    try {
      const newId = createProjectId();
      const cloneAsset = async (meta?: ImageAssetMeta, label = 'asset') => {
        if (!meta) return undefined;
        const blob = await getAssetBlob(meta.blobKey);
        if (!blob) return undefined;
        const newKey = createAssetKey(newId, label);
        await saveAssetBlob(newKey, blob);
        let newThumbKey: string | undefined;
        if (meta.thumbBlobKey) {
          const tBlob = await getAssetBlob(meta.thumbBlobKey);
          if (tBlob) {
            newThumbKey = createAssetKey(newId, `${label}_thumb`);
            await saveAssetBlob(newThumbKey, tBlob);
          }
        }
        return { ...meta, blobKey: newKey, thumbBlobKey: newThumbKey };
      };

      const originalPanorama = await cloneAsset(source.originalPanorama, 'orig_pano');
      const finalPanorama = await cloneAsset(source.finalPanorama, 'final_pano');
      const slices = await Promise.all(
        source.slices.map(async (s) => ({
          ...s,
          original: (await cloneAsset(s.original, `s${s.index}_orig`)) || s.original,
          enhanced: s.enhanced ? await cloneAsset(s.enhanced, `s${s.index}_enh`) : undefined,
        }))
      );

      const copy: PanoramaProject = {
        ...source,
        id: newId,
        name: `${source.name} (Copy)`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        originalPanorama,
        finalPanorama,
        slices,
      };
      await persistProject(copy);
      notify(`Duplicated: ${copy.name}`, 'ok');
    } catch {
      notify('Could not duplicate project.', 'error');
    }
  };

  const requestDeleteProject = (proj: PanoramaProject) => {
    setConfirmState({
      open: true,
      title: `Delete “${proj.name}”?`,
      description:
        'Removes this environment and its saved images from this device. This cannot be undone.',
      confirmLabel: 'Delete',
      tone: 'danger',
      onConfirm: () => {
        setConfirmState(null);
        cancelPendingAutosave();
        void deleteProjectWithAssets(proj)
          .then(() => {
            setProjects((prev) => {
              const remaining = prev.filter((item) => item.id !== proj.id);
              if (activeProject?.id === proj.id) {
                if (remaining.length > 0) {
                  setActiveProject(remaining[0]);
                } else {
                  const fresh = createEmptyProject();
                  setActiveProject(fresh);
                  void saveProject(fresh);
                  return [fresh];
                }
              }
              return remaining;
            });
            notify(`Deleted “${proj.name}”.`, 'info');
          })
          .catch(() => notify('Delete failed.', 'error'));
      },
    });
  };

  const handleExportFinal = async () => {
    if (!activeProject?.finalPanorama) return;
    const blob = await getAssetBlob(activeProject.finalPanorama.blobKey);
    if (!blob) {
      notify('Could not read final panorama.', 'error');
      return;
    }
    triggerBlobDownload(blob, activeProject.finalPanorama.originalName);
    notify(`Exported ${activeProject.finalPanorama.originalName}`, 'ok');
  };

  const handleAnalyzePhoto = useCallback(
    async (sceneOverride?: SesameSceneContext, goToSlicesAfter = true) => {
      if (!activeProject?.originalPanorama) {
        notify('Upload a panorama image first before analyzing.', 'info');
        return;
      }
      const origMeta = activeProject.originalPanorama;
      const baseScene: SesameSceneContext = sceneOverride ??
        activeProject.sceneContext ?? {
          location: '',
          fingerprint: '',
          worldEra: loadDefaultWorldEra(),
          timeOfDay: 'Nighttime',
          atmosphere: 'Clear',
          sceneNote: '',
          updatedAt: Date.now(),
        };

      setBusyAnalyze(true);
      try {
        const origBlob = await getAssetBlob(origMeta.blobKey);
        if (!origBlob) throw new Error('Could not read original panorama from local storage.');

        const preview = await createAnalysisPreviewBase64(origBlob, 1024);
        const analysis = await requestSceneAnalysis({
          imageBase64: preview.data,
          mimeType: preview.mimeType,
          width: preview.width,
          height: preview.height,
          currentSliceCount:
            activeProject.slices.length > 0
              ? activeProject.slices.length
              : activeProject.sliceConfig.sliceCount,
          scene: {
            location: baseScene.location,
            fingerprint: baseScene.fingerprint,
            worldEra: baseScene.worldEra,
            timeOfDay: baseScene.timeOfDay,
            atmosphere: baseScene.atmosphere,
            sceneNote: baseScene.sceneNote,
          },
        });

        handleUpdateProject(
          {
            sceneContext: {
              ...baseScene,
              updatedAt: Date.now(),
              analysis,
            },
          },
          true
        );
        if (goToSlicesAfter) {
          setActiveTab('slices');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        notify('Analysis ready — copy your Master Enhancement Prompt below!', 'ok');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Gemini analysis failed.', 'error');
      } finally {
        setBusyAnalyze(false);
      }
    },
    [activeProject, handleUpdateProject, notify]
  );

  const handleSaveScene = (scene: SesameSceneContext, runAnalyzeAfter: boolean) => {
    handleUpdateProject(
      {
        sceneContext: scene,
        ...(scene.location && activeProject?.name === 'Untitled Environment'
          ? { name: scene.location }
          : {}),
      },
      true
    );
    if (runAnalyzeAfter) {
      void handleAnalyzePhoto(scene, true);
    } else {
      notify(
        scene.fingerprint
          ? `Saved scene ${scene.fingerprint}.`
          : 'Saved Sesame Scene context.',
        'ok'
      );
    }
  };

  const switchTab = (tab: StudioTab) => {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!activeProject) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#EAE1C8] text-sm text-[#4D4739]">
        Loading workspace…
      </div>
    );
  }

  const stepImportDone = Boolean(activeProject.originalPanorama);
  const stepSliceDone = activeProject.slices.length > 0;
  const enhancedReadyCount = activeProject.slices.filter(
    (s) => Boolean(s.enhanced && !s.usingOriginalAsEnhanced) || Boolean(s.usingOriginalAsEnhanced)
  ).length;
  const stepEnhanceDone = stepSliceDone && enhancedReadyCount === activeProject.slices.length;
  const stepStitchDone = Boolean(activeProject.finalPanorama);

  const activeCountLabel =
    activeProject.slices.length > 0
      ? activeProject.slices.length
      : activeProject.sliceConfig.sliceCount;

  const stepsStatus: Array<{ tab: StudioTab; label: string; done: boolean }> = [
    { tab: 'upload', label: 'Upload', done: stepImportDone },
    { tab: 'slices', label: `${activeCountLabel} Slices`, done: stepSliceDone },
    {
      tab: 'enhance',
      label: `Enhance${stepSliceDone ? ` ${enhancedReadyCount}/${activeProject.slices.length}` : ''}`,
      done: stepEnhanceDone,
    },
    { tab: 'stitch', label: 'Stitch', done: stepStitchDone },
  ];

  const statusStrip = (
    <div className="noir-panel mb-4 flex flex-col gap-2 rounded-2xl px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <input
          type="text"
          value={activeProject.name}
          onChange={(e) => handleUpdateProject({ name: e.target.value })}
          aria-label="Environment name"
          className="w-full max-w-xs truncate rounded-lg bg-transparent px-1 font-display text-base font-bold text-[#141311] hover:bg-[#EAE1C8] focus:bg-[#EAE1C8] focus:px-2"
        />
        <span className="hidden text-xs text-[#6B6452] sm:inline whitespace-nowrap">
          {saveState === 'saving' ? 'Saving…' : 'Saved'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
        {stepsStatus.map((st) => (
          <button
            key={st.tab}
            type="button"
            onClick={() => switchTab(st.tab)}
            className={`flex items-center gap-1 whitespace-nowrap hover:underline ${
              st.done ? 'font-bold text-[#3A7A3A]' : 'text-[#6B6452]'
            }`}
          >
            {st.done && <Check className="h-3 w-3 shrink-0" />}
            <span>{st.label}</span>
          </button>
        ))}

        <div className="ml-auto flex items-center gap-1.5 sm:ml-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="flex min-h-[32px] items-center gap-1 rounded-lg border border-[#2A2722] bg-[#EAE1C8] px-2.5 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0] disabled:opacity-40 whitespace-nowrap"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span>Undo</span>
          </button>

          {activeProject.finalPanorama && (
            <button
              type="button"
              onClick={() => void handleExportFinal()}
              className="flex min-h-[32px] items-center gap-1 rounded-lg bg-[#B82924] px-3 text-xs font-semibold text-white hover:bg-[#8E1F1B] whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 rotate-180" />
              <span>Export PNG</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#EAE1C8] text-[#141311]">
      {/* Hidden global file input shared across empty states & shortcuts */}
      <input
        ref={globalImportInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void handleImportFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <TopBar
        activeTab={activeTab}
        sceneFingerprint={activeProject.sceneContext?.fingerprint}
        onSelectTab={switchTab}
        onOpenScene={() => setSceneOpen(true)}
        onClear={requestClearWorkspace}
      />

      <main className="mx-auto max-w-[1440px] px-3 pb-24 pt-4 sm:px-5 md:pb-10 md:pt-5">
        {activeTab !== 'upload' && statusStrip}

        {/* Step 1: Upload (unified calm home screen) */}
        {activeTab === 'upload' && (
          <UploadView
            project={activeProject}
            projectCount={projects.length}
            loadingSample={loadingSample}
            busyImport={busyImport}
            busyAnalyze={busyAnalyze}
            onImportFile={(file) => void handleImportFile(file)}
            onLoadSample={() => void handleLoadSample()}
            onOpenScene={() => setSceneOpen(true)}
            onAnalyze={() => void handleAnalyzePhoto(undefined, true)}
            onGoSlices={() => switchTab('slices')}
            onGoViewer={() => switchTab('viewer')}
            onOpenProjects={() => setLibraryOpen(true)}
            onOpenIdeas={() => switchTab('prompt')}
          />
        )}

        {/* Step 2: Slice & Copyable Enhancement Prompt */}
        {activeTab === 'slices' && (
          <StageSlice
            project={activeProject}
            busyAnalyze={busyAnalyze}
            onUpdate={handleUpdateProject}
            onNotify={notify}
            onGoImport={() => switchTab('upload')}
            onOpenScene={() => setSceneOpen(true)}
            onAnalyze={() => void handleAnalyzePhoto(undefined, true)}
            onNextStage={() => switchTab('enhance')}
          />
        )}

        {/* Step 3: Enhance */}
        {activeTab === 'enhance' && (
          <StageEnhance
            project={activeProject}
            onUpdate={handleUpdateProject}
            onNotify={notify}
            onGoSlice={() => switchTab('slices')}
            onNextStage={() => switchTab('stitch')}
          />
        )}

        {/* Step 4: Stitch */}
        {activeTab === 'stitch' && (
          <StageStitch
            project={activeProject}
            onUpdate={handleUpdateProject}
            onNotify={notify}
            onGoEnhance={() => switchTab('enhance')}
            onNextStage={() => switchTab('viewer')}
          />
        )}

        {/* 360° Viewer (works for finished panoramas OR already-made 360° images) */}
        {activeTab === 'viewer' && (
          <PanoramaViewer360
            project={activeProject}
            onUpdate={handleUpdateProject}
            onOpenStitch={() => switchTab('stitch')}
            onNotify={notify}
            onGoImport={() => globalImportInputRef.current?.click()}
          />
        )}

        {/* Optional Idea Lab */}
        {activeTab === 'prompt' && (
          <div className="mx-auto max-w-4xl">
            <div className="mb-3 rounded-xl border border-[#2A2722] bg-[#F5EFE0] px-4 py-2.5 text-xs text-[#4D4739]">
              Optional helper — brainstorm environment details and draft a 2:1 equirectangular prompt for generating a brand-new panorama.
            </div>
            <StageBrainstorm
              project={activeProject}
              onUpdate={handleUpdateProject}
              onNotify={notify}
              onNextStage={() => switchTab('upload')}
            />
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation: same exact 5-step straight line */}
      <nav
        aria-label="Mobile workflow navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-[#141311] bg-[#141311] pb-safe md:hidden"
      >
        <div className="grid h-[58px] grid-cols-5 items-center">
          {MOBILE_TABS.map((t) => {
            const active = activeTab === t.id;
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`flex h-full flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                  active ? 'text-[#F2C94C]' : 'text-[#DDD4BC]'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <ProjectDrawer
        open={libraryOpen}
        projects={projects}
        activeProjectId={activeProject.id}
        loadingSample={loadingSample}
        onClose={() => setLibraryOpen(false)}
        onSelect={(p) => {
          cancelPendingAutosave();
          setUndoStack([]);
          setActiveProject(p);
          setActiveTab('upload');
        }}
        onNew={handleNewProject}
        onLoadSample={() => void handleLoadSample()}
        onDuplicate={(p) => void handleDuplicateProject(p)}
        onDelete={requestDeleteProject}
      />

      <SesameSceneModal
        open={sceneOpen}
        initialScene={activeProject.sceneContext}
        hasPanorama={Boolean(activeProject.originalPanorama)}
        onSave={handleSaveScene}
        onClose={() => setSceneOpen(false)}
      />

      <ToastBar toast={toast} onDismiss={() => setToast(null)} />

      {confirmState && (
        <ConfirmDialog
          open={confirmState.open}
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel}
          tone={confirmState.tone}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}
