import { Vector3 } from 'three';
import { Mine } from './Mine';

class IronMine extends Mine {
  constructor(position: Vector3) {
    super('Ironmine', position);
  }
}

export { IronMine };
