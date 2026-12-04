import { Vector3 } from 'three';
import { Mine } from './Mine';

class CrystalMine extends Mine {
  constructor(position: Vector3) {
    super('Crystalmine', position);
  }
}

export { CrystalMine };
