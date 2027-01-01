import { Vector3 } from 'three';
import { EntityService, InventoryService, JobService, MapService, TextureService } from '_services/index';
import { Bamboo, BambooField, SmallStorageHouse } from '_buildings/index';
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
    buildings: [],
    GetSeedCells: jest.fn(() => []),
    EnqueueSeed: jest.fn(),
    RemoveBambooSection: jest.fn((field: BambooField, sectionId: number) =>
      field.RemoveSection(sectionId) !== null),
  };
    (MapService as any).Instance = {
    CanPlace: jest.fn(() => false),
    Free: jest.fn(),
    // The test graph treats every section position as walkable so harvesting
    // can route directly to the selected bamboo.
    // The path double mirrors Graph.ShortestUnweightedPath for the on-target
    // dwarf: a same-cell query yields the single-node path, never [].
    paths: {
      HasPosition: jest.fn(() => true),
      ShortestUnweightedPath: jest.fn((from: Vector3, to: Vector3) =>
        [from, to].map(position => ({
          position: position.clone(),
          EqualsPosition: (other: Vector3) =>
            other.x === position.x && other.y === position.y,
        }))),
    },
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

function makePlantedField(sections: Vector3[]): BambooField {
  const field = new BambooField(sections[0], () => null);
  field.BuildObject();
  field.Plant();
  sections.slice(1).forEach(position => field.AddSeededSection(position));
  return field;
}

describe('Bamboo field harvesting', () => {
  let textureNames: string[];

  beforeEach(() => {
    textureNames = setupServices();
  });

  it('stores and advances each bamboo section independently', () => {
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
    ]);

    expect(field.sections[0]).toBeInstanceOf(Bamboo);
    field.sections[0].Tick(10);

    expect(field.sections[0].frame).toBe(1);
    expect(field.sections[1].frame).toBe(0);
  });

  it('creates one field-level job at three mature sections and reserves all but one', () => {
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);

    field.Tick(319);
    expect(field.MatureSectionCount).toBe(0);
    expect(JobService.Instance.jobs).toHaveLength(0);

    field.Tick(1);
    expect(field.MatureSectionCount).toBe(3);
    expect(JobService.Instance.jobs).toHaveLength(1);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    expect(job.field).toBe(field);
    expect(job.tasks.Size()).toBe(2);
    expect(job.dwarfsLimit).toBe(2);
    expect(new Set(job.sectionIds).size).toBe(2);
  });

  it('selects outer corners and boundary sections before the center', () => {
    const positions: Vector3[] = [];
    for (let y = 10; y <= 14; y += 2) {
      for (let x = 10; x <= 12; x++)
        positions.push(new Vector3(x, y, 0));
    }
    const field = makePlantedField(positions);
    field.Tick(320);

    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const selected = job.sectionIds.map(id =>
      field.sections.find(section => section.id === id) as NonNullable<typeof field.sections[number]>);
    const center = field.sections.find(section =>
      section.position.x === 11 && section.position.y === 12);

    expect(selected).toHaveLength(8);
    expect(selected.slice(0, 4).every(section =>
      (section.position.x === 10 || section.position.x === 12) &&
      (section.position.y === 10 || section.position.y === 14))).toBe(true);
    expect(job.sectionIds).not.toContain(center?.id);
  });

  it('shows frames 33–35 for two seconds each, grants six items, and removes only that section', () => {
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const dwarf = makeDwarf();
    const goal = job.Work(dwarf) as BambooHarvestGoal;
    const storage = new SmallStorageHouse(goal.target.clone());
    storage.state = 4;
    // Keep the storage door on the harvest target so this test isolates
    // harvesting and depositing from travel-path behavior.
    storage.door = 0;
    EntityService.Instance.buildings.push(storage);
    const sectionId = goal.sectionId;

    goal.Run(0);
    goal.Run(0);
    expect(textureNames).toContain('Bamboo33');
    field.Tick(2);
    goal.Run(2);
    expect(textureNames.slice(-1)).toEqual(['Bamboo34']);
    field.Tick(2);
    goal.Run(2);
    expect(textureNames.slice(-1)).toEqual(['Bamboo35']);
    expect(field.sections.some(section => section.id === sectionId)).toBe(true);
    field.Tick(2);
    goal.Run(2);

    expect(dwarf.carriedItem).toBe(ItemIds.Bamboo);
    expect(dwarf.carriedCount).toBe(6);
    expect(field.sections.some(section => section.id === sectionId)).toBe(false);
    expect(field.sections).toHaveLength(2);
    for (let index = 0; index < 6 && !goal.completed; index++)
      goal.Run(0.3);

    expect(goal.completed).toBe(true);
    expect(dwarf.carriedCount).toBe(0);
    expect(InventoryService.Instance.Count(storage, ItemIds.Bamboo)).toBe(6);
  });

  it('closes the field job after harvesting leaves one mature section', () => {
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    field.Tick(320);
    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const harvesters = job.sectionIds.map(() => makeDwarf());

    job.sectionIds.forEach((sectionId, index) => {
      expect(field.TryStartHarvest(sectionId, job.id, harvesters[index])).toBe(true);
      field.Tick(2);
      field.Tick(2);
      field.Tick(2);
    });

    expect(field.MatureSectionCount).toBe(1);
    expect(job.IsCompleted()).toBe(true);
  });

  it('assigns unique section tasks only to empty-handed dwarves', () => {
    const field = makePlantedField([
      new Vector3(10, 10, 0),
      new Vector3(11, 10, 0),
      new Vector3(12, 10, 0),
    ]);
    field.Tick(320);

    const job = JobService.Instance.jobs[0] as BambooHarvestJob;
    const carryingDwarf = makeDwarf(ItemIds.Planks, 1);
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
});
