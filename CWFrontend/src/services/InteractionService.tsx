import { Vector3 } from 'three';
import { EntityService } from './EntityService';
import { IBuilding } from '_buildings/index';
import { IDwarf } from '_dwarfs/index';
import { IEntity } from '_entities/index';
import { IConstruction } from '_constructions/index';
import { ReticleHandle, AttachReticle, DetachReticle } from '_entities/SelectionReticle';

// CAV-021: interaction/selection state owner. Repurposed from the empty
// InteractiontService stub (Core Architecture: InteractionService is the
// assigned selection/inventory UI surface — extend, never add a parallel
// service). The misspelled class name is fixed in the same rename.
//
// The service is React-free (Core Architecture boundary): the panel bridge
// subscribes through RegisterSelectionListener and reads selectedEntity;
// nothing below GameComponent ever imports React.

export type SelectableEntity = IBuilding | IDwarf | IConstruction;

// Pure structural classification (architecture D2) — the repo's duck-typing
// precedent (EntityService.IsPlant/IsHouse). 'inventory' in e → building
// (dwarfs are pinned slotless, CAV-019 DWF-01/02); else 'kind' in e → dwarf;
// else 'job' in e → construction marker; other entities remain non-selectable.
export function ClassifyEntity(entity: IEntity): 'building' | 'dwarf' | 'job' | 'other' {
  if ('inventory' in entity)
    return 'building';
  if ('kind' in entity)
    return 'dwarf';
  if ('job' in entity)
    return 'job';
  return 'other';
}

type SelectionListener = (entity: SelectableEntity | null) => void;

class InteractionService {
  // The single source of truth for selection (World's hover tint keeps its
  // own, separately named transient state).
  public selectedEntity: SelectableEntity | null;
  // The live reticle handle (only ever one — swap detaches the previous).
  private reticle: ReticleHandle | null;
  private listeners: SelectionListener[];

  public static Instance: InteractionService;

  private constructor() {
    this.selectedEntity = null;
    this.reticle = null;
    this.listeners = [];
  }

  public static Setup() {
    if (InteractionService.Instance)
      InteractionService.Instance.Destroy();

    InteractionService.Instance = new InteractionService();
  }

  Destroy() {
    // World teardown path (World.destroy). Clear selection state (detaching
    // the reticle), then drop every listener so a re-Setup on hot reload
    // never notifies a stale subscriber.
    this.Deselect();
    this.listeners = [];
  }

  // Click→query path (architecture D1): a thin wrapper over
  // EntityService.GetEntityAtPosition — dwarf-first/stair/footprint priority
  // is reused exactly as CAV-004 established it, never re-implemented.
  // 'other' (stairs) and null (empty ground) both deselect.
  TryInteract(position: Vector3): boolean {
    const entity = EntityService.Instance.GetEntityAtPosition(position);

    if (entity === null || ClassifyEntity(entity) === 'other') {
      this.Deselect();
      return false;
    }

    this.Select(entity as SelectableEntity);
    return true;
  }

  Select(entity: SelectableEntity) {
    // Re-select of the already-selected entity is a no-op — no listener
    // event, no reticle churn (UX edge case).
    if (entity === this.selectedEntity)
      return;

    if (this.reticle)
      DetachReticle(this.reticle);
    this.reticle = AttachReticle(entity);

    this.selectedEntity = entity;
    this.notify(entity);
  }

  Deselect() {
    if (this.reticle) {
      DetachReticle(this.reticle);
      this.reticle = null;
    }

    // Deselect with nothing selected is a no-op — no event (INT-11).
    if (this.selectedEntity === null)
      return;

    this.selectedEntity = null;
    this.notify(null);
  }

  // Selection events (architecture D5): synchronous notification so the
  // panel swaps with zero latency on the transition the player caused.
  // Returns the unsubscribe closure the hook calls on unmount.
  RegisterSelectionListener(listener: SelectionListener): () => void {
    this.listeners.push(listener);

    return () => {
      const index = this.listeners.indexOf(listener, 0);
      if (index > -1)
        this.listeners.splice(index, 1);
    };
  }

  private notify(entity: SelectableEntity | null) {
    for (const listener of this.listeners) {
      listener(entity);
    }
  }
}

export { InteractionService };
