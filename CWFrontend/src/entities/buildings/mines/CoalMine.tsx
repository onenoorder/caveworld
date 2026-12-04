import { Vector3 } from 'three';
import { Mine } from './Mine';

class CoalMine extends Mine {
  constructor(position: Vector3) {
    super('Coalmine', position);
  }
}

export { CoalMine };
