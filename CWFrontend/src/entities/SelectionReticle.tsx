import { EdgesGeometry, LineBasicMaterial, LineSegments, Material, PlaneGeometry } from 'three';
import { IEntity } from './IEntity';

// CAV-021 (architecture D7): selection reticle — a 1px quarry-blue outline
// around the selected entity's bounds. LineSegments reads as *bounds* while
// World's hover *tint* reads as surface, so both quarry-blue signals layer
// without competing (UX visual language).
//
// Three.js mechanics only — the attach/detach/only-one policy lives in
// InteractionService (gated); this module is a mesh wrapper and joins the
// jest allow-list in the same PR, per the test-strategy family rule
// (TextureService, CarriedBadge precedent).

// Quarry-blue (#3a6a8a) — Style Guide "Selection reticle" color, the same
// hue as the World hover tint (HIGHLIGHT_COLOR).
export const RETICLE_COLOR = 0x3a6a8a;

// Tiny local z so the outline clears the parent's own plane without a
// visible offset at gameplay zoom levels.
export const RETICLE_Z_OFFSET = 0.00003;

export interface ReticleHandle {
  // The mesh added to the entity; DetachReticle removes it from its parent.
  mesh: LineSegments;
  // The entity the reticle was attached to (its object owns the mesh).
  owner: IEntity;
}

// Builds the outline and adds it as a child of entity.object. Both buildings
// and dwarfs centre their meshes on the footprint (position + width/2,
// height/2 — Building.BuildObject, Dwarf.BuildObject), so a child at local
// origin inherits the correct centre and tracks a walking dwarf rigidly with
// zero per-frame sync (CAV-019 UD5 no-lag convention).
export function AttachReticle(entity: IEntity): ReticleHandle {
  const geometry = new EdgesGeometry(new PlaneGeometry(entity.width, entity.height));
  const material = new LineBasicMaterial({
    color: RETICLE_COLOR,
    depthTest: false,
    transparent: true,
  });

  const mesh = new LineSegments(geometry, material);
  // Above dwarfs (renderOrder 999) and every building — the CAV-019 badge
  // layering precedent; z is a small epsilon above the parent plane.
  mesh.renderOrder = 1000;
  mesh.position.set(0, 0, RETICLE_Z_OFFSET);

  entity.object.add(mesh);

  return { mesh, owner: entity };
}

// Removes the reticle from its parent and disposes its geometry/material —
// the repo's dispose conventions (Placement.Destroy, Building.Destroy).
export function DetachReticle(handle: ReticleHandle): void {
  const parent = handle.mesh.parent;
  if (parent)
    parent.remove(handle.mesh);

  handle.mesh.geometry.dispose();
  (handle.mesh.material as Material).dispose();
}
