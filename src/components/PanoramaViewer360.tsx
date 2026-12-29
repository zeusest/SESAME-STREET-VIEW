import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { createAssetKey, getAssetBlob, saveAssetBlob } from '../lib/db';
import {
  createThumbnailBlob,
  detectAutoSeamTrim,
  getActiveSliceMeta,
  sanitizeFileSlug,
  stitchPanorama,
  trimPanoramaWrapEdges,
  triggerBlobDownload,
} from '../lib/imagePipeline';
import { useBlobUrl } from '../lib/useBlobUrl';
import type { ImageAssetMeta, PanoramaProject } from '../types/studio';

interface PanoramaViewer360Props {
  project: PanoramaProject;
  compact?: boolean;
  onUpdate?: (patch: Partial<PanoramaProject>, recordUndo?: boolean) => void;
  onOpenStitch?: () => void;
  onNotify: (text: string, tone?: 'ok' | 'error' | 'info') => void;
  onGoImport: () => void;
}

export function PanoramaViewer360({
  project,
  compact = false,
  onUpdate,
  onOpenStitch,
  onNotify,
  onGoImport,
}: PanoramaViewer360Props) {
  const hasFinal = Boolean(project.finalPanorama);
  const hasOrig = Boolean(project.originalPanorama);

  const [sourceMode, setSourceMode] = useState<'final' | 'original'>(
    hasFinal ? 'final' : 'original'
  );
  const [showSeamGuides, setShowSeamGuides] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fovDisplay, setFovDisplay] = useState(72);
  const [headingDeg, setHeadingDeg] = useState(0);
  const [textureReady, setTextureReady] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [showTrimPanel, setShowTrimPanel] = useState(false);
  const [busyApplyTrim, setBusyApplyTrim] = useState(false);
  const [busyAutoTrim, setBusyAutoTrim] = useState(false);

  const hasSlices = project.slices.length >= 2;
  const slice4 = hasSlices ? project.slices.find((s) => s.index === project.slices.length) : undefined;
  const slice1 = hasSlices ? project.slices.find((s) => s.index === 1) : undefined;
  const slice4Meta = slice4 ? getActiveSliceMeta(slice4) : null;
  const slice1Meta = slice1 ? getActiveSliceMeta(slice1) : null;

  // Use edgeTrims[slice4/slice1] when sliced, or edgeTrims[0] when trimming an unsliced panorama directly
  const savedTrim4Right = hasSlices && slice4
    ? project.stitchSettings.edgeTrims?.[slice4.index]?.rightPx ?? 0
    : project.stitchSettings.edgeTrims?.[0]?.rightPx ?? 0;
  const savedTrim1Left = hasSlices && slice1
    ? project.stitchSettings.edgeTrims?.[slice1.index]?.leftPx ?? 0
    : project.stitchSettings.edgeTrims?.[0]?.leftPx ?? 0;

  const [draftTrim4Right, setDraftTrim4Right] = useState(savedTrim4Right);
  const [draftTrim1Left, setDraftTrim1Left] = useState(savedTrim1Left);

  useEffect(() => {
    setDraftTrim4Right(savedTrim4Right);
  }, [savedTrim4Right]);

  useEffect(() => {
    setDraftTrim1Left(savedTrim1Left);
  }, [savedTrim1Left]);

  const viewerRootRef = useRef<HTMLDivElement>(null);
  const canvasMountRef = useRef<HTMLDivElement>(null);

  // Refs holding mutable WebGL state so React updates never tear down the renderer
  const sceneRef = useRef<{
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    sphereMat: THREE.MeshBasicMaterial;
    seamGroup: THREE.Group;
    requestRender: () => void;
    lon: number;
    lat: number;
    fov: number;
    targetLon: number;
    targetLat: number;
    targetFov: number;
    setActiveTexture: (tex: THREE.Texture) => void;
  } | null>(null);

  const activeMeta =
    sourceMode === 'final' && project.finalPanorama
      ? project.finalPanorama
      : project.originalPanorama;

  const { url: imageUrl } = useBlobUrl(activeMeta?.blobKey);

  // Keep sourceMode valid when finalPanorama becomes available
  useEffect(() => {
    if (!hasFinal && sourceMode === 'final') {
      setSourceMode('original');
    }
  }, [hasFinal, sourceMode]);

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('3D preview is unavailable on this browser. You can still download the PNG.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth || 640, mount.clientHeight || 420);
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#141311');

    const camera = new THREE.PerspectiveCamera(
      72,
      (mount.clientWidth || 640) / Math.max(1, mount.clientHeight || 420),
      1,
      1100
    );

    // Inverted sphere for equirectangular projection
    const sphereGeo = new THREE.SphereGeometry(500, isSoftwareGl ? 40 : 64, isSoftwareGl ? 24 : 40);
    sphereGeo.scale(-1, 1, 1);

    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
    scene.add(sphereMesh);

    // Optional vertical meridian seam guides (for inspecting 1|2, 2|3, 3|4, and wrap 4|1)
    const seamGroup = new THREE.Group();
    seamGroup.visible = false;
    const guideAngles = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];
    const lineMats: THREE.LineBasicMaterial[] = [];
    const lineGeos: THREE.BufferGeometry[] = [];
    guideAngles.forEach((angle, idx) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const phi = (i / 48) * Math.PI;
        const r = 492;
        pts.push(
          new THREE.Vector3(
            r * Math.sin(phi) * Math.cos(angle),
            r * Math.cos(phi),
            r * Math.sin(phi) * Math.sin(angle)
          )
        );
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({
        color: idx === 0 ? 0xf7be6d : 0x8be0db,
        transparent: true,
        opacity: idx === 0 ? 0.95 : 0.75,
      });
      lineGeos.push(g);
      lineMats.push(m);
      seamGroup.add(new THREE.Line(g, m));
    });
    scene.add(seamGroup);

    const targetVec = new THREE.Vector3();
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let currentTex: THREE.Texture | null = null;

    const state = {
      lon: 180,
      lat: 0,
      fov: 72,
      targetLon: 180,
      targetLat: 0,
      targetFov: 72,
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const renderFrame = () => {
      if (disposed) return;

      // Smooth exponential damping on GPU; direct snap on software WebGL for crispness
      const alpha = isSoftwareGl ? 1 : 0.22;
      state.lon += (state.targetLon - state.lon) * alpha;
      state.lat += (state.targetLat - state.lat) * alpha;
      state.fov += (state.targetFov - state.fov) * alpha;

      const clampedLat = Math.max(-85, Math.min(85, state.lat));
      const phi = THREE.MathUtils.degToRad(90 - clampedLat);
      const theta = THREE.MathUtils.degToRad(state.lon);

      targetVec.set(
        500 * Math.sin(phi) * Math.cos(theta),
        500 * Math.cos(phi),
        500 * Math.sin(phi) * Math.sin(theta)
      );
      camera.fov = state.fov;
      camera.updateProjectionMatrix();
      camera.lookAt(targetVec);
      renderer.render(scene, camera);

      const needsMore =
        !isSoftwareGl &&
        (Math.abs(state.targetLon - state.lon) > 0.08 ||
          Math.abs(state.targetLat - state.lat) > 0.08 ||
          Math.abs(state.targetFov - state.fov) > 0.08);

      const done = () => {
        renderBusy = false;
        if (renderDirty || needsMore) {
          requestRender();
        }
      };

      if (isSoftwareGl) afterDraw(done);
      else done();
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      renderDirty = false;
      frameId = requestAnimationFrame(renderFrame);
    };

    sceneRef.current = {
      camera,
      renderer,
      sphereMat,
      seamGroup,
      requestRender,
      get lon() {
        return state.lon;
      },
      set lon(v: number) {
        state.lon = v;
      },
      get lat() {
        return state.lat;
      },
      set lat(v: number) {
        state.lat = v;
      },
      get fov() {
        return state.fov;
      },
      set fov(v: number) {
        state.fov = v;
      },
      get targetLon() {
        return state.targetLon;
      },
      set targetLon(v: number) {
        state.targetLon = v;
      },
      get targetLat() {
        return state.targetLat;
      },
      set targetLat(v: number) {
        state.targetLat = v;
      },
      get targetFov() {
        return state.targetFov;
      },
      set targetFov(v: number) {
        state.targetFov = v;
      },
      setActiveTexture: (tex: THREE.Texture) => {
        if (currentTex) currentTex.dispose();
        currentTex = tex;
        sphereMat.map = tex;
        sphereMat.needsUpdate = true;
        requestRender();
      },
    };

    // Pointer drag & multi-touch pinch zoom
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let startLon = 180;
    let startLat = 0;
    const activePointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist: number | null = null;

    const dom = renderer.domElement;
    dom.style.touchAction = 'none';
    dom.style.cursor = 'grab';

    const syncHeading = () => {
      const normalized = ((Math.round(state.targetLon) % 360) + 360) % 360;
      setHeadingDeg(normalized);
    };

    const onPointerDown = (e: PointerEvent) => {
      dom.setPointerCapture(e.pointerId);
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 1) {
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        startLon = state.targetLon;
        startLat = state.targetLat;
        dom.style.cursor = 'grabbing';
      } else if (activePointers.size === 2) {
        isDragging = false;
        const pts = Array.from(activePointers.values());
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2 && lastPinchDist !== null) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const delta = lastPinchDist - dist;
        lastPinchDist = dist;
        state.targetFov = THREE.MathUtils.clamp(state.targetFov + delta * 0.14, 30, 100);
        setFovDisplay(Math.round(state.targetFov));
        requestRender();
        return;
      }

      if (!isDragging) return;
      const sensitivity = state.fov / 480;
      state.targetLon = startLon + (startX - e.clientX) * sensitivity;
      state.targetLat = THREE.MathUtils.clamp(
        startLat + (e.clientY - startY) * sensitivity,
        -85,
        85
      );
      syncHeading();
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) {
        lastPinchDist = null;
      }
      if (activePointers.size === 0) {
        isDragging = false;
        dom.style.cursor = 'grab';
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      state.targetFov = THREE.MathUtils.clamp(state.targetFov + e.deltaY * 0.04, 30, 100);
      setFovDisplay(Math.round(state.targetFov));
      requestRender();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        state.targetLon -= 10;
        syncHeading();
        requestRender();
      } else if (e.key === 'ArrowRight') {
        state.targetLon += 10;
        syncHeading();
        requestRender();
      } else if (e.key === 'ArrowUp') {
        state.targetLat = Math.min(85, state.targetLat + 8);
        requestRender();
      } else if (e.key === 'ArrowDown') {
        state.targetLat = Math.max(-85, state.targetLat - 8);
        requestRender();
      } else if (e.key === '+' || e.key === '=') {
        state.targetFov = Math.max(30, state.targetFov - 6);
        setFovDisplay(Math.round(state.targetFov));
        requestRender();
      } else if (e.key === '-') {
        state.targetFov = Math.min(100, state.targetFov + 6);
        setFovDisplay(Math.round(state.targetFov));
        requestRender();
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown);

    const resizeObserver = new ResizeObserver(() => {
      if (!mount || disposed) return;
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(mount);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      if (currentTex) currentTex.dispose();
      sphereGeo.dispose();
      sphereMat.dispose();
      lineGeos.forEach((g) => g.dispose());
      lineMats.forEach((m) => m.dispose());
      renderer.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Load texture whenever active panorama URL changes
  useEffect(() => {
    if (!imageUrl || !sceneRef.current) return;
    let active = true;
    setTextureReady(false);

    const loader = new THREE.TextureLoader();
    loader.load(
      imageUrl,
      (tex) => {
        if (!active || !sceneRef.current) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = sceneRef.current.renderer.capabilities.getMaxAnisotropy();
        tex.wrapS = THREE.RepeatWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        sceneRef.current.setActiveTexture(tex);
        setTextureReady(true);
      },
      undefined,
      () => {
        if (active) setTextureReady(false);
      }
    );

    return () => {
      active = false;
    };
  }, [imageUrl]);

  // Toggle meridian seam guides & match guide count to active slice count (e.g. 4 or 8)
  const guideCount = hasSlices ? project.slices.length : 4;
  useEffect(() => {
    const sc = sceneRef.current;
    if (!sc) return;

    // Clear previous guide lines cleanly
    while (sc.seamGroup.children.length > 0) {
      const child = sc.seamGroup.children[0] as THREE.Line;
      child.geometry.dispose();
      if (child.material instanceof THREE.Material) child.material.dispose();
      sc.seamGroup.remove(child);
    }

    for (let idx = 0; idx < guideCount; idx++) {
      const angle = (idx / guideCount) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const phi = (i / 48) * Math.PI;
        const r = 492;
        pts.push(
          new THREE.Vector3(
            r * Math.sin(phi) * Math.cos(angle),
            r * Math.cos(phi),
            r * Math.sin(phi) * Math.sin(angle)
          )
        );
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({
        color: idx === 0 ? 0xf7be6d : 0x8be0db,
        transparent: true,
        opacity: idx === 0 ? 0.95 : 0.72,
      });
      sc.seamGroup.add(new THREE.Line(g, m));
    }

    sc.seamGroup.visible = showSeamGuides;
    sc.requestRender();
  }, [showSeamGuides, guideCount]);

  const handleResetView = () => {
    if (!sceneRef.current) return;
    sceneRef.current.targetLon = 180;
    sceneRef.current.targetLat = 0;
    sceneRef.current.targetFov = 72;
    setFovDisplay(72);
    setHeadingDeg(180);
    sceneRef.current.requestRender();
  };

  const handleLookWrapSeam = () => {
    if (!sceneRef.current) return;
    sceneRef.current.targetLon = 0;
    sceneRef.current.targetLat = 0;
    sceneRef.current.requestRender();
    setHeadingDeg(0);
    setShowSeamGuides(true);
    setShowTrimPanel(true);
  };

  const maxTrim4Right = hasSlices && slice4Meta
    ? Math.max(40, Math.min(480, Math.round(slice4Meta.width * 0.45)))
    : project.originalPanorama
    ? Math.max(80, Math.min(900, Math.round(project.originalPanorama.width * 0.25)))
    : 400;
  const maxTrim1Left = hasSlices && slice1Meta
    ? Math.max(40, Math.min(480, Math.round(slice1Meta.width * 0.45)))
    : project.originalPanorama
    ? Math.max(80, Math.min(900, Math.round(project.originalPanorama.width * 0.25)))
    : 400;

  const handleApplyWrapTrim = async (nextRight = draftTrim4Right, nextLeft = draftTrim1Left) => {
    if (!onUpdate) return;
    setBusyApplyTrim(true);
    try {
      let result;
      let nextEdgeTrims;

      if (hasSlices && slice4 && slice1) {
        nextEdgeTrims = {
          ...(project.stitchSettings.edgeTrims || {}),
          [slice4.index]: {
            ...(project.stitchSettings.edgeTrims?.[slice4.index] || { leftPx: 0, rightPx: 0 }),
            rightPx: nextRight,
          },
          [slice1.index]: {
            ...(project.stitchSettings.edgeTrims?.[slice1.index] || { leftPx: 0, rightPx: 0 }),
            leftPx: nextLeft,
          },
        };
        result = await stitchPanorama(
          project.slices,
          { ...project.stitchSettings, edgeTrims: nextEdgeTrims },
          getAssetBlob
        );
      } else if (project.originalPanorama) {
        const origBlob = await getAssetBlob(project.originalPanorama.blobKey);
        if (!origBlob) throw new Error('Could not read original panorama from local storage.');
        nextEdgeTrims = {
          ...(project.stitchSettings.edgeTrims || {}),
          0: { leftPx: nextLeft, rightPx: nextRight },
        };
        result = await trimPanoramaWrapEdges(origBlob, nextLeft, nextRight);
      } else {
        return;
      }

      const nextSettings = {
        ...project.stitchSettings,
        edgeTrims: nextEdgeTrims,
      };

      const thumbBlob = await createThumbnailBlob(result.blob, 1024);
      const blobKey = createAssetKey(project.id, 'final_panorama');
      const thumbBlobKey = createAssetKey(project.id, 'final_panorama_thumb');
      await saveAssetBlob(blobKey, result.blob);
      await saveAssetBlob(thumbBlobKey, thumbBlob);

      const meta: ImageAssetMeta = {
        blobKey,
        thumbBlobKey,
        originalName: `${sanitizeFileSlug(project.name)}_360_final.png`,
        width: result.width,
        height: result.height,
        aspectRatio: result.width / result.height,
        fileSize: result.fileSize,
        format: 'PNG',
        importedAt: Date.now(),
      };

      onUpdate(
        {
          stitchSettings: nextSettings,
          finalPanorama: meta,
          stitchReport: {
            stitchedAt: Date.now(),
            width: result.width,
            height: result.height,
            fileSize: result.fileSize,
            blendedSeams: hasSlices ? nextSettings.applyFeatherBlend : false,
            blendWidthPx: nextSettings.blendWidthPx,
            sourceLabel: result.sourceLabel,
          },
          status: 'reassembled',
        },
        true
      );
      setSourceMode('final');
      if (sceneRef.current) {
        sceneRef.current.targetLon = 0;
        sceneRef.current.targetLat = 0;
        sceneRef.current.requestRender();
      }
      onNotify(`Trimmed wrap seam (${result.width} × ${result.height} px) — preview updated!`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not apply trim.', 'error');
    } finally {
      setBusyApplyTrim(false);
    }
  };

  const handleAutoMatchWrap = async () => {
    if (!onUpdate) return;
    setBusyAutoTrim(true);
    try {
      let leftBlob: Blob | null = null;
      let rightBlob: Blob | null = null;
      let maxFraction = 0.25;

      if (hasSlices && slice4 && slice1) {
        const s4Meta = getActiveSliceMeta(slice4);
        const s1Meta = getActiveSliceMeta(slice1);
        [leftBlob, rightBlob] = await Promise.all([
          getAssetBlob(s4Meta.blobKey),
          getAssetBlob(s1Meta.blobKey),
        ]);
        maxFraction = 0.42;
      } else if (project.originalPanorama) {
        const origBlob = await getAssetBlob(project.originalPanorama.blobKey);
        leftBlob = origBlob;
        rightBlob = origBlob;
        maxFraction = 0.25;
      }

      if (!leftBlob || !rightBlob) {
        throw new Error('Could not read panorama image from local storage.');
      }

      const res = await detectAutoSeamTrim(leftBlob, rightBlob, maxFraction);
      const nextRight = Math.max(0, Math.min(maxTrim4Right, res.trimRightPx));
      const nextLeft = Math.max(0, Math.min(maxTrim1Left, res.trimLeftPx));

      setDraftTrim4Right(nextRight);
      setDraftTrim1Left(nextLeft);

      if (nextRight + nextLeft > 0) {
        await handleApplyWrapTrim(nextRight, nextLeft);
        onNotify(res.message, res.confidence === 'weak' ? 'info' : 'ok');
      } else {
        onNotify(res.message, 'info');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Auto-match failed.', 'error');
    } finally {
      setBusyAutoTrim(false);
    }
  };

  const handleZoom = (deltaFov: number) => {
    if (!sceneRef.current) return;
    const next = THREE.MathUtils.clamp(sceneRef.current.targetFov + deltaFov, 30, 100);
    sceneRef.current.targetFov = next;
    setFovDisplay(Math.round(next));
    sceneRef.current.requestRender();
  };

  const toggleFullscreen = async () => {
    const el = viewerRootRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      onNotify('Fullscreen is not supported in this window.', 'info');
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleDownloadActive = async () => {
    if (!activeMeta) return;
    const blob = await getAssetBlob(activeMeta.blobKey);
    if (!blob) {
      onNotify('Could not read panorama image from local storage.', 'error');
      return;
    }
    triggerBlobDownload(blob, activeMeta.originalName);
    onNotify(`Downloaded ${activeMeta.originalName}`, 'ok');
  };

  if (!hasFinal && !hasOrig) {
    return (
      <section className="rounded-2xl border border-[#2A2722] bg-[#FBF8EE] p-8 text-center">
        <Compass className="mx-auto h-8 w-8 text-[#4D4739]" />
        <h2 className="mt-3 font-display text-2xl font-semibold text-[#141311]">
          No panorama to explore yet
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#4D4739]">
          Import or load a sample panorama first, and you can swipe around it in full 360° right
          here.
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

  return (
    <div
      ref={viewerRootRef}
      className={`relative overflow-hidden rounded-2xl border border-[#2A2722] bg-[#141311] ${
        isFullscreen
          ? 'h-screen w-screen rounded-none border-none'
          : compact
          ? 'h-[210px] sm:h-[240px]'
          : 'h-[60vh] min-h-[340px] max-h-[640px]'
      }`}
    >
      {/* Isolated WebGL mount */}
      <div ref={canvasMountRef} className="h-full w-full" />

      {/* Loading / Fallback Overlay */}
      {webglError ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#141311] p-6 text-center text-white">
          <p className="max-w-md text-sm">{webglError}</p>
        </div>
      ) : (
        !textureReady && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#141311]/75 text-white">
            <Loader2 className="h-6 w-6 animate-spin" />
            <span className="text-xs font-medium">Loading 360° environment…</span>
          </div>
        )
      )}

      {/* Minimal Top-Left Label (solid rgba — no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute left-3 top-3 rounded-xl bg-[#141311]/80 px-3.5 py-2 text-white">
        <p className="font-display text-sm font-semibold leading-tight">{project.name}</p>
        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#EFE7D0]">
          {activeMeta ? `${activeMeta.width} × ${activeMeta.height}` : ''} · {headingDeg}° · FOV {fovDisplay}°
        </p>
      </div>

      {/* Top-Right Fullscreen Button */}
      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#141311]/80 text-white hover:bg-[#141311]"
        aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen preview'}
      >
        {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      </button>

      {/* Collapsible Unified Bottom Control Dock + 4|1 Quick Trim Panel */}
      <div className="absolute inset-x-0 bottom-3 flex flex-col items-center px-3">
        {showTrimPanel && (
          <div className="mb-2 w-full max-w-[min(560px,96vw)] rounded-2xl border border-[#F2C94C]/40 bg-[#141311]/94 p-3.5 text-white shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0">
                <Scissors className="h-3.5 w-3.5 shrink-0 text-[#F2C94C]" />
                <span className="truncate font-display text-xs font-semibold sm:text-sm">
                  {hasSlices && slice4 ? `Trim Wrap Seam (${slice4.index} | 1)` : 'Trim Wrap Edges'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {hasSlices && onOpenStitch && (
                  <button
                    type="button"
                    onClick={onOpenStitch}
                    className="flex min-h-[28px] items-center gap-1 rounded-lg bg-white/10 px-2.5 text-[11px] font-medium text-[#D5E5EA] hover:bg-white/20 whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    <span>All seams</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowTrimPanel(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-[#EFE7D0] hover:bg-white/20 hover:text-white"
                  aria-label="Close wrap seam trim tool"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-3 space-y-3">
              <p className="text-[11px] text-[#EFE7D0]">
                Shave duplicated pixels off either side of the gold line, then tap Apply to update the 360° view. Original stays safe.
              </p>

              <div className="grid gap-3 sm:grid-cols-2">
                {/* Right side of seam (Slice 4 right edge OR right edge of full image) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#EFE7D0]">
                      {hasSlices && slice4 ? `Trim Slice ${slice4.index} right` : 'Trim right edge'}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#F2C94C]">
                      {draftTrim4Right} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={maxTrim4Right}
                    step={1}
                    value={draftTrim4Right}
                    onChange={(e) => setDraftTrim4Right(Number(e.target.value))}
                    aria-label="Trim right edge"
                    className="w-full accent-[#F2C94C]"
                  />
                  <div className="flex gap-1">
                    {[-10, -1, 1, 10].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setDraftTrim4Right((v) => Math.max(0, Math.min(maxTrim4Right, v + d)))
                        }
                        className="min-h-[28px] flex-1 rounded-md bg-white/10 font-mono text-[11px] tabular-nums hover:bg-white/20"
                      >
                        {d > 0 ? `+${d}` : d}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Left side of seam (Slice 1 left edge OR left edge of full image) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#EFE7D0]">
                      {hasSlices ? 'Trim Slice 1 left' : 'Trim left edge'}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[#F2C94C]">
                      {draftTrim1Left} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={maxTrim1Left}
                    step={1}
                    value={draftTrim1Left}
                    onChange={(e) => setDraftTrim1Left(Number(e.target.value))}
                    aria-label="Trim left edge"
                    className="w-full accent-[#F2C94C]"
                  />
                  <div className="flex gap-1">
                    {[-10, -1, 1, 10].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setDraftTrim1Left((v) => Math.max(0, Math.min(maxTrim1Left, v + d)))
                        }
                        className="min-h-[28px] flex-1 rounded-md bg-white/10 font-mono text-[11px] tabular-nums hover:bg-white/20"
                      >
                        {d > 0 ? `+${d}` : d}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busyApplyTrim || busyAutoTrim || !onUpdate}
                    onClick={() => void handleAutoMatchWrap()}
                    className="flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#F2C94C]/50 bg-[#F2C94C]/15 px-3 text-xs font-semibold text-[#F2C94C] hover:bg-[#F2C94C]/25 disabled:opacity-40 whitespace-nowrap"
                  >
                    {busyAutoTrim ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        <span>Matching…</span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="h-3 w-3" />
                        <span>Auto</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={
                      busyApplyTrim ||
                      busyAutoTrim ||
                      (draftTrim4Right === 0 &&
                        draftTrim1Left === 0 &&
                        savedTrim4Right === 0 &&
                        savedTrim1Left === 0)
                    }
                    onClick={() => {
                      setDraftTrim4Right(0);
                      setDraftTrim1Left(0);
                      void handleApplyWrapTrim(0, 0);
                    }}
                    className="flex min-h-[34px] items-center gap-1 rounded-lg bg-white/10 px-3 text-xs font-medium text-[#EFE7D0] hover:bg-white/20 disabled:opacity-40 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={busyApplyTrim || busyAutoTrim || !onUpdate}
                  onClick={() => void handleApplyWrapTrim(draftTrim4Right, draftTrim1Left)}
                  className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#B82924] px-4 text-xs font-semibold text-white hover:bg-[#8E1F1B] disabled:opacity-60 whitespace-nowrap"
                >
                  {busyApplyTrim ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Updating…</span>
                    </>
                  ) : (
                    <span>Apply trim & update 360°</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1.5 flex min-h-[30px] items-center gap-1 rounded-lg bg-[#141311]/85 px-3 py-1 text-[11px] font-medium text-[#EFE7D0] hover:bg-[#141311]"
        >
          {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          <span>{dockOpen ? 'Hide Controls' : 'Show Controls'}</span>
        </button>

        {dockOpen && (
          <div className="flex max-w-[min(900px,96vw)] flex-wrap items-center justify-center gap-2 rounded-2xl bg-[#141311]/90 px-3 py-2.5 text-white shadow-xl border border-white/10">
            {hasFinal && hasOrig && (
              <div className="flex items-center rounded-xl bg-white/10 p-0.5">
                <button
                  type="button"
                  onClick={() => setSourceMode('final')}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    sourceMode === 'final' ? 'bg-[#B82924] text-white' : 'text-[#EFE7D0] hover:text-white'
                  }`}
                >
                  Final
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('original')}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    sourceMode === 'original' ? 'bg-[#B82924] text-white' : 'text-[#EFE7D0] hover:text-white'
                  }`}
                >
                  Original
                </button>
              </div>
            )}

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleZoom(10)}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleZoom(-10)}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetView}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-medium hover:bg-white/20 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={handleLookWrapSeam}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                showTrimPanel
                  ? 'bg-[#F2C94C] text-[#141311] font-semibold'
                  : 'bg-white/10 text-[#F2C94C] hover:bg-white/20'
              }`}
            >
              <span>{hasSlices && slice4 ? `Check ${slice4.index}|1 Seam` : 'Check Wrap Seam'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSeamGuides((v) => !v)}
              className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                showSeamGuides ? 'bg-[#B82924] text-white' : 'bg-white/10 hover:bg-white/20'
              }`}
            >
              Guides {showSeamGuides ? 'On' : 'Off'}
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadActive()}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#B82924] px-3 text-xs font-semibold text-white hover:bg-[#8E1F1B] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>PNG</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
