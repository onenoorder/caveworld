import { Vector3 } from 'three';
import { Mine } from './Mine';

class GoldMine extends Mine {
  constructor(position: Vector3) {
    super('Goldmine', position);
  }
}

export { GoldMine };
