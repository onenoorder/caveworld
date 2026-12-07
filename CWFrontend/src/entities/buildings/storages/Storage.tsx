import { Vector3, MeshBasicMaterial, Material } from 'three';
import { TextureService } from '_services/index';
import { Building } from '_buildings/index';
import { IDwarf } from '_dwarfs/index';
import { IStorage } from '.';

class Storage extends Building implements IStorage {
  // CAV-018 (architecture D2): worker-capability surface — job/worker capacity
  // only. Item capacity is a separate concept: slotCount × STACK_SIZE_LIMIT
  // (64) from BUILDING_SLOT_COUNTS, read exclusively through InventoryService.
  // The two capacities never interact and are never compared.
  workers: IDwarf[];
	maxWorkers: number;

	constructor(name: string, position: Vector3, height: number, width: number, door: number, maxWorkers: number) {
		super(name, position, height, width, door);

		this.maxWorkers = maxWorkers;
		this.workers = [];
	}

	Add(dwarf: IDwarf) {
		this.workers.push(dwarf);
	}

	Remove(dwarf: IDwarf) {
		const index = this.workers.indexOf(dwarf, 0);
		if (index > -1) {
			this.workers.splice(index, 1);
		}
	}

	// CAV-018 (architecture D2): worker limit at state 4 — the House/Factory
	// GetLimit() precedent. This is worker (job) capacity, NOT item capacity;
	// item capacity is derived (slotCount × 64) via InventoryService.
	GetLimit(): number {
		return this.state === 4 ? this.maxWorkers : 0;
	}

	CreateMaterial(): Material {
    return new MeshBasicMaterial({ 
      map: TextureService.Instance.GetBuildingTextureWithState(this.name, this.state), 
      depthTest: false, 
      transparent: true 
    });
  }
}

export { Storage };