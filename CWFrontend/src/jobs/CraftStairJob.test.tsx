import { Vector3 } from 'three';
import { CraftStairJob } from './CraftStairJob';
import { CraftStairGoal, StoreCarriedGoodsGoal } from '_goals/index';

describe('CraftStairJob', () => {
  it('stores leftover carried goods after all stair tiles are built', () => {
    const job = new CraftStairJob(new Vector3(2, 0, 0), new Vector3(2, 3, 0));
    const dwarf = { position: new Vector3(2, 0, 0) } as any;

    expect(job.Work(dwarf)).toBeInstanceOf(CraftStairGoal);
    expect(job.Work(dwarf)).toBeInstanceOf(CraftStairGoal);
    expect(job.Work(dwarf)).toBeInstanceOf(CraftStairGoal);
    expect(job.Work(dwarf)).toBeInstanceOf(StoreCarriedGoodsGoal);
  });
});
