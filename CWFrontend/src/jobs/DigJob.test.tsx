import { Vector3 } from 'three';
import { DigGoal, StoreCarriedGoodsGoal } from '_goals/index';
import { DigJob } from './DigJob';

describe('DigJob', () => {
  it('queues the leftover-goods haul after every dig cell', () => {
    const job = new DigJob(new Vector3(3, 1, 0), new Vector3(1, 1, 0));
    const dwarf = {} as any;

    expect(job.Work(dwarf)).toBeInstanceOf(DigGoal);
    expect(job.Work(dwarf)).toBeInstanceOf(DigGoal);
    expect(job.IsCompleted()).toBe(false);
    expect(job.Work(dwarf)).toBeInstanceOf(StoreCarriedGoodsGoal);
    expect(job.IsCompleted()).toBe(true);
  });
});
