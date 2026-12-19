import { Vector3 } from 'three';
import { EntityService, InventoryService, JobService, MapService, TextureService } from '_services/index';
import { Bamboo } from '_buildings/index';
import { BambooHarvestGoal } from '_goals/index';
import { BambooHarvestJob } from '_jobs/index';
import { IDwarf } from '_entities/dwarfs/index';
import { ItemIds } from '_utilities/Enums';

function setupServices() {
  const textureNames: string[] = [];
  const fakeTexture = { dispose: jest.fn() } as any;
  (TextureService as any).Instance = {
    Destroy: jest.fn(),
    GetTexture: jest.fn(() => fakeTexture),
    GetBuildingTexture: jest.fn((name: string) => {
      textureNames.push(name);
      return fakeTexture;
    }),
    GetBuildingTextureWithState: jest.fn(() => fakeTexture),
  };
  (EntityService as any).Instance = {
    GetSeedCells: jest.fn(() => []),
    EnqueueSeed: jest.fn(),
  };
  (MapService as any).Instance = {
    paths: { ShortestUnweightedPath: jest.fn(() => []) },
  };
  JobService.Setup();
  InventoryService.Setup();
  return textureNames;
}

function makeDwarf(
  carriedItem: ItemIds | null = null,
  carriedCount: number = 0,
  position: Vector3 = new Vector3(10, 10, 0)
): IDwarf {
  return {
    position,
    carriedItem,
    carriedCount,
  } as IDwarf;
}

describe('Bamboo harvesting', () => {
  let textureNames: string[];

  beforeEach(() => {
    textureNames = setupServices();
  });

  it('rejects harvest before any till is fully grown', () => {
    const plant = new Bamboo(new Vector3(10, 10, 0));
    plant.BuildObject();
    plant.Plant();
    plant.Tick(319);
    const harvester = makeDwarf();

    expect(plant.fullyGrownTills).toBe(0);
    expect(plant.TryStartHarvest(harvester)).toBeNull();
    expect(harvester.carriedItem).toBeNull();
    expect(harvester.carriedCount).toBe(0);
    expect(textureNames).not.toContain('Bamboo33');
  });

  it('creates exactly one job after three growth cycles produce three mature tills', () => {
    const plant = new Bamboo(new Vector3(10, 10, 0));
    plant.BuildObject();
    plant.Plant();

    plant.Tick(959);

    expect(plant.fullyGrownTills).toBe(2);
    expect(JobService.Instance.jobs).toHaveLength(0);

    plant.Tick(1);

    expect(plant.fullyGrownTills).toBe(3);
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    expect(job.tasks.Size()).toBe(2);
    expect(job.dwarfsLimit).toBe(2);
  });

  it('shows harvest frames in order and grants six Bamboo items for each till', () => {
    const plant = new Bamboo(new Vector3(10, 10, 0));
    plant.BuildObject();
    plant.Plant();
    plant.Tick(960);

    const firstHarvester = makeDwarf();
    const secondHarvester = makeDwarf();
    const firstHarvest = plant.TryStartHarvest(firstHarvester);

    expect(firstHarvest).not.toBeNull();
    expect(plant.TryStartHarvest(secondHarvester)).toBeNull();
    expect(textureNames).toContain('Bamboo33');

    plant.Tick(1);
    expect(textureNames).not.toContain('Bamboo34');
    plant.Tick(1);
    expect(textureNames.slice(-1)).toEqual(['Bamboo34']);
    plant.Tick(2);
    expect(textureNames.slice(-1)).toEqual(['Bamboo35']);
    expect(plant.fullyGrownTills).toBe(3);

    plant.Tick(2);

    expect(firstHarvester.carriedItem).toBe(ItemIds.Bamboo);
    expect(firstHarvester.carriedCount).toBe(6);
    expect(plant.fullyGrownTills).toBe(2);
    expect(plant.IsHarvestComplete(firstHarvest as number)).toBe(true);

    const secondHarvest = plant.TryStartHarvest(secondHarvester);
    expect(secondHarvest).not.toBeNull();
    plant.Tick(2);
    plant.Tick(2);
    plant.Tick(2);

    expect(secondHarvester.carriedItem).toBe(ItemIds.Bamboo);
    expect(secondHarvester.carriedCount).toBe(6);
    expect(plant.fullyGrownTills).toBe(1);
    expect(plant.frame).toBe(0);
    expect((JobService.Instance.jobs[0] as BambooHarvestJob).IsCompleted()).toBe(true);

    plant.Tick(4);
    expect(plant.fullyGrownTills).toBe(1);
    plant.Tick(1);
    plant.Tick(319);
    expect(plant.fullyGrownTills).toBe(1);
    plant.Tick(1);
    expect(plant.fullyGrownTills).toBe(2);
    expect(plant.frame).toBe(32);
  });

  it('assigns two one-till tasks only to empty-handed dwarves', () => {
    const plant = new Bamboo(new Vector3(10, 10, 0));
    plant.BuildObject();
    plant.Plant();
    plant.Tick(960);

    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const carryingDwarf = makeDwarf(ItemIds.Wood, 1);
    const firstHarvester = makeDwarf();
    const secondHarvester = makeDwarf();

    expect(JobService.Instance.Find(carryingDwarf)).toBeNull();
    expect(JobService.Instance.Find(firstHarvester)).toBe(job);
    job.AddDwarf(firstHarvester);
    expect(job.Work(firstHarvester)).toBeInstanceOf(BambooHarvestGoal);
    expect(job.Work(firstHarvester)).toBeNull();
    expect(JobService.Instance.Find(secondHarvester)).toBe(job);
    job.AddDwarf(secondHarvester);
    expect(job.Work(secondHarvester)).toBeInstanceOf(BambooHarvestGoal);
  });

  it('walks to an adjacent harvest position, runs the sequence, and completes the task', () => {
    const plant = new Bamboo(new Vector3(10, 10, 0));
    plant.BuildObject();
    plant.Plant();
    plant.Tick(960);

    const harvester = makeDwarf(null, 0, new Vector3(11, 10, 0));
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    job.AddDwarf(harvester);
    const goal = job.Work(harvester) as BambooHarvestGoal;

    goal.Run(0);
    goal.Run(0);
    expect(textureNames).toContain('Bamboo33');

    for (let frame = 0; frame < 3; frame++) {
      plant.Tick(2);
      goal.Run(2);
    }

    expect(goal.completed).toBe(true);
    expect(harvester.carriedItem).toBe(ItemIds.Bamboo);
    expect(harvester.carriedCount).toBe(6);
  });
});
