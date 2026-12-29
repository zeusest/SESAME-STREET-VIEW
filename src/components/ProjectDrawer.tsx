import { Copy, FolderOpen, Layers, Plus, Trash2, X } from 'lucide-react';
import { useBlobUrl } from '../lib/useBlobUrl';
import type { PanoramaProject } from '../types/studio';

interface ProjectDrawerProps {
  open: boolean;
  projects: PanoramaProject[];
  activeProjectId: string | null;
  loadingSample: boolean;
  onClose: () => void;
  onSelect: (project: PanoramaProject) => void;
  onNew: () => void;
  onLoadSample: () => void;
  onDuplicate: (project: PanoramaProject) => void;
  onDelete: (project: PanoramaProject) => void;
}

const STATUS_SHORT: Record<PanoramaProject['status'], string> = {
  'draft-idea': 'Draft',
  'prompt-ready': 'Prompt ready',
  imported: 'Imported',
  sliced: 'Sliced 4×',
  enhancing: 'Enhancing',
  reassembled: 'Stitched',
};

function DrawerProjectRow({
  project,
  active,
  onSelect,
  onDuplicate,
  onDelete,
}: {
  project: PanoramaProject;
  active: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const thumbKey =
    project.finalPanorama?.thumbBlobKey ||
    project.finalPanorama?.blobKey ||
    project.originalPanorama?.thumbBlobKey ||
    project.originalPanorama?.blobKey;

  const { url } = useBlobUrl(thumbKey);
  const dims = project.finalPanorama
    ? `${project.finalPanorama.width}×${project.finalPanorama.height}`
    : project.originalPanorama
    ? `${project.originalPanorama.width}×${project.originalPanorama.height}`
    : 'Empty';

  return (
    <div
      className={`flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${
        active
          ? 'border-[#B82924] bg-[#E2ECEE]/60'
          : 'border-[#2A2722] bg-[#FBF8EE] hover:border-[#B82924]/40'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <div className="h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-[#141311]">
          {url ? (
            <img
              src={url}
              alt={project.name}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-white/40">
              <Layers className="h-4 w-4" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-semibold text-[#141311]">
            {project.name}
          </p>
          <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-[#4D4739]">
            {STATUS_SHORT[project.status]} · {dims}
          </p>
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onDuplicate}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311]"
          title="Duplicate"
          aria-label={`Duplicate ${project.name}`}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-[#4D4739] hover:bg-[#FBECEC] hover:text-[#A62C2B]"
          title="Delete"
          aria-label={`Delete ${project.name}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ProjectDrawer({
  open,
  projects,
  activeProjectId,
  loadingSample,
  onClose,
  onSelect,
  onNew,
  onLoadSample,
  onDuplicate,
  onDelete,
}: ProjectDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-[#141311]/45"
      role="dialog"
      aria-modal="true"
      aria-label="Project library"
    >
      <div className="flex h-full w-full max-w-sm flex-col border-r border-[#2A2722] bg-[#EAE1C8] shadow-2xl">
        <div className="flex h-[56px] items-center justify-between border-b border-[#2A2722] bg-[#FBF8EE] px-4">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-[#B82924]" />
            <h2 className="font-display text-base font-semibold text-[#141311]">
              Project Library
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#4D4739]">
              ({projects.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#4D4739] hover:bg-[#E5DBC0] hover:text-[#141311]"
            aria-label="Close library"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-2 border-b border-[#2A2722] bg-[#FBF8EE] p-3">
          <button
            type="button"
            onClick={() => {
              onNew();
              onClose();
            }}
            className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#B82924] px-3 text-xs font-semibold text-white hover:bg-[#8E1F1B]"
          >
            <Plus className="h-4 w-4" />
            <span>New Environment</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onLoadSample();
              onClose();
            }}
            disabled={loadingSample}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#2A2722] bg-[#EAE1C8] px-3 text-xs font-semibold text-[#141311] hover:bg-[#E5DBC0] disabled:opacity-50"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Sample</span>
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {projects.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#4D4739]">
              No saved environments yet.
            </p>
          ) : (
            projects.map((p) => (
              <DrawerProjectRow
                key={p.id}
                project={p}
                active={p.id === activeProjectId}
                onSelect={() => {
                  onSelect(p);
                  onClose();
                }}
                onDuplicate={() => onDuplicate(p)}
                onDelete={() => onDelete(p)}
              />
            ))
          )}
        </div>

        <div className="border-t border-[#2A2722] bg-[#FBF8EE] px-4 py-3 text-[11px] text-[#4D4739]">
          Saved locally on this device (IndexedDB). Original files preserved.
        </div>
      </div>

      {/* Click backdrop to close */}
      <button
        type="button"
        className="flex-1 cursor-default"
        aria-label="Close project library"
        onClick={onClose}
      />
    </div>
  );
}
