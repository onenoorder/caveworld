import { Vector3 } from 'three';
import { CraftJob } from '_jobs/index';
import { DigTask, StoreCarriedGoodsTask } from '_tasks/index';

class DigJob extends CraftJob {
  constructor(startPosition: Vector3, endPosition: Vector3) {
    super(0, 0, 'Dig', 0, 1, startPosition, endPosition);

    // Stack tasks are consumed last-in-first-out, so queue the final haul
    // before the dig cells. It runs only after every cell in this job.
    this.tasks.Push(new StoreCarriedGoodsTask());

    let direction = startPosition.x > endPosition.x ? +1 : -1;
    for(let x = endPosition.x; x !== startPosition.x; x += direction) {
      let digSite = startPosition.clone();
      digSite.x = x;
      let digStartPosition = digSite.clone().add(new Vector3(direction));
      this.tasks.Push(new DigTask(digSite, digStartPosition));
    }
  }
}

export { DigJob };