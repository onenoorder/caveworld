import { Vector3 } from 'three';
import { Mine } from './Mine';

class MithrilMine extends Mine {
  constructor(position: Vector3) {
    super('Mithrilmine', position);
  }
}

export { MithrilMine };
