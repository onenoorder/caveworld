import { Mesh, MeshBasicMaterial, Vector3 } from 'three';
import { EntityService, JobService, MapService, PlacementService, ScaffoldService, TextureService } from '_services/index';
import { IEntity, Scaffold } from '_entities/index';
import { Stair } from '_entities/Stair';
import { MainHouse, TinyHouse, SmallHouse } from '_houses/index';
import { RedDwarf } from '_dwarfs/index';
import { SmallStorageHouse } from '_buildings/storages/index';
import { BambooField, Tree, TreeForest } from '_buildings/index';
import { CoalMine, CrystalMine } from '_buildings/mines';
import { PlantingJob, GoodsPrepJob, BuildingConstructionJob, BambooHarvestJob, TreeHarvestJob } from '_jobs/index';
import { ItemIds } from '_utilities/Enums';

function makeIEntityDouble(x: number, y: number): IEntity {
  return {
    position: new Vector3(x, y, 0),
    object: new Mesh(undefined, new MeshBasicMaterial({ color: 0xffff00 })),
    height: 1,
    width: 1,
    BuildObject: () => new Mesh(),
    Destroy: jest.fn(),
  };
}

function makeStair(x: number, y: number): Stair {
  return new Stair(new Vector3(x, y, 0));
}

describe('EntityService (CAV-002)', () => {
  let service: EntityService;

  beforeEach(() => {
    // Real private constructor behind the public Setup seam, with a plain
    // double for the THREE.Scene (only .add/.remove/.clear are ever called).
    EntityService.Setup({ add: jest.fn(), remove: jest.fn(), clear: jest.fn() } as any);
    service = EntityService.Instance;
    ScaffoldService.Setup({ add: jest.fn(), remove: jest.fn() } as any);
    JobService.Setup();
    // TextureService is on the strategy allow-list (texture loading/caching);
    // hand it a boundary double that hands back inert texture stand-ins.
    const fakeTexture = { dispose: jest.fn() } as any;
    (TextureService as any).Instance = {
      Destroy: jest.fn(),
      GetTexture: jest.fn(() => fakeTexture),
      GetBuildingTexture: jest.fn(() => fakeTexture),
      GetBuildingTextureWithState: jest.fn(() => fakeTexture),
      GetMineConstructionTexture: jest.fn(() => fakeTexture),
      GetMineTexture: jest.fn(() => fakeTexture),
      GetScaffoldTexture: jest.fn(() => fakeTexture),
      GetDwarfTexture: jest.fn(() => fakeTexture),
    };
    (PlacementService as any).Instance = { TryPlace: jest.fn() };
    (MapService as any).Instance = {
      width: 240,
      height: 135,
      CanPlace: jest.fn(() => true),
      Build: jest.fn(),
      SetClimbable: jest.fn(),
      Free: jest.fn(),
    } as any;
  });

  describe('GetEntityAtPosition (UC-1..UC-5, UC-11)', () => {
    it('returns the building whose floored grid position matches the cell', () => {
      // Arrange
      const house = new MainHouse(new Vector3(10, 5, 0));

      // Act
      service.TryAddBuilding(house);

      // Assert
      expect(service.GetEntityAtPosition(new Vector3(10, 5, 0))).toBe(house);
    });

    it('returns the dwarf at a matching cell', () => {
      // Arrange
      const dwarf = new RedDwarf(new Vector3(20, 10, 0), null);

      // Act
      service.AddDwarf(dwarf);

      // Assert
      expect(service.GetEntityAtPosition(new Vector3(20, 10, 0))).toBe(dwarf);
    });

    it('returns the stair at a matching cell', () => {
      // Arrange
      const stair = makeStair(30, 15);
      service.stairs.push(stair);

      // Act + Assert
      expect(service.GetEntityAtPosition(new Vector3(30, 15, 0))).toBe(stair);
    });

        it('quantizes fractional dwarf coordinates to the visually occupied cell', () => {
      // Arrange — dwarf sprite spans [7.4, 8.4] x [3.4, 4.4]; round resolves
      // each axis to the cell holding the majority of the sprite.
      const dwarf = new RedDwarf(new Vector3(7.4, 3.4, 0), null);
      service.dwarfs.push(dwarf);

      // Act
      const result = service.GetEntityAtPosition(new Vector3(7, 3, 0));

      // Assert
      expect(result).toBe(dwarf);
    });

    it('returns null when no entity occupies the cell', () => {
      // Arrange
      service.buildings.push(new MainHouse(new Vector3(10, 5, 0)));

      // Act + Assert
      expect(service.GetEntityAtPosition(new Vector3(0, 0, 0))).toBeNull();
    });

        it('returns null on a boundary mismatch (x matches, y is outside the footprint)', () => {
      // Arrange — MainHouse at (10,5) covers y = 5..7; y = 8 is above it.
      service.buildings.push(new MainHouse(new Vector3(10, 5, 0)));

      // Act + Assert
      expect(service.GetEntityAtPosition(new Vector3(10, 8, 0))).toBeNull();
    });

        it('returns the dwarf when a dwarf and a building share a cell (dwarfs render in front)', () => {
      // Arrange
      const house = new MainHouse(new Vector3(3, 4, 0));
      const dwarf = new RedDwarf(new Vector3(3, 4, 0), null);
      service.TryAddBuilding(house);
      service.dwarfs.push(dwarf);

      // Act
      const result = service.GetEntityAtPosition(new Vector3(3, 4, 0));

      // Assert
      expect(result).toBe(dwarf);
    });

        it('returns the dwarf when a dwarf and a stair share a cell', () => {
      // Arrange
      const dwarf = new RedDwarf(new Vector3(3, 4, 0), null);
      const stair = makeStair(3, 4);
      service.dwarfs.push(dwarf);
      service.stairs.push(stair);

      // Act
      const result = service.GetEntityAtPosition(new Vector3(3, 4, 0));

      // Assert
      expect(result).toBe(dwarf);
    });

    it('returns the stair when a stair sits inside a building footprint', () => {
      // Arrange
      const house = new MainHouse(new Vector3(3, 4, 0));
      service.TryAddBuilding(house);
      const stair = makeStair(4, 5);
      service.stairs.push(stair);

      // Act
      const result = service.GetEntityAtPosition(new Vector3(4, 5, 0));

      // Assert
      expect(result).toBe(stair);
    });

    it('matches a building across its whole footprint, not just its origin cell (regression)', () => {
      // Arrange — MainHouse is 3 tall x 4 wide, covering cells (10..13, 5..7).
      const house = new MainHouse(new Vector3(10, 5, 0));
      service.TryAddBuilding(house);

      // Act + Assert — every cell of the footprint resolves to the building.
      for (let x = 10; x <= 13; x++) {
        for (let y = 5; y <= 7; y++) {
          expect(service.GetEntityAtPosition(new Vector3(x, y, 0))).toBe(house);
        }
      }
    });

    it('does not match a building outside its footprint', () => {
      // Arrange — MainHouse covers (10..13, 5..7).
      const house = new MainHouse(new Vector3(10, 5, 0));
      service.TryAddBuilding(house);

      // Act + Assert — cells just outside every edge are empty.
      expect(service.GetEntityAtPosition(new Vector3(9, 5, 0))).toBeNull();
      expect(service.GetEntityAtPosition(new Vector3(14, 5, 0))).toBeNull();
      expect(service.GetEntityAtPosition(new Vector3(10, 4, 0))).toBeNull();
      expect(service.GetEntityAtPosition(new Vector3(10, 8, 0))).toBeNull();
    });

    it('rounds fractional dwarf positions to the cell the dwarf is visually on (regression)', () => {
      // Arrange — a dwarf walking across the boundary of two cells: the sprite
      // spans [7.6, 8.6], so it is mostly on cell 8; floor would wrongly report 7.
      const dwarf = new RedDwarf(new Vector3(7.6, 3.9, 0), null);
      service.dwarfs.push(dwarf);

      // Act + Assert
      expect(service.GetEntityAtPosition(new Vector3(8, 4, 0))).toBe(dwarf);
      expect(service.GetEntityAtPosition(new Vector3(7, 3, 0))).toBeNull();
    });

    it('resolves a dwarf standing in front of a building to the dwarf (regression)', () => {
      // Arrange — the dwarf's cell is also covered by the house footprint;
      // dwarfs render in front, so the dwarf must win the lookup.
      const house = new MainHouse(new Vector3(10, 5, 0));
      service.TryAddBuilding(house);
      const dwarf = new RedDwarf(new Vector3(12, 6, 0), null);
      service.dwarfs.push(dwarf);

      // Act
      const result = service.GetEntityAtPosition(new Vector3(12, 6, 0));

      // Assert
      expect(result).toBe(dwarf);
    });

    it('resolves matches consistently across repeated calls (no per-call allocation behavior)', () => {
      // Arrange
      service.buildings.push(new MainHouse(new Vector3(1, 1, 0)), new MainHouse(new Vector3(2, 2, 0)));
      service.dwarfs.push(new RedDwarf(new Vector3(3, 3, 0), null));
      service.stairs.push(makeStair(4, 4));

      // Act
      const first = service.GetEntityAtPosition(new Vector3(1, 1, 0));
      const second = service.GetEntityAtPosition(new Vector3(2, 2, 0));
      const third = service.GetEntityAtPosition(new Vector3(3, 3, 0));
      const fourth = service.GetEntityAtPosition(new Vector3(4, 4, 0));

      // Assert
      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      expect(third).not.toBeNull();
      expect(fourth).not.toBeNull();
    });
  });

  describe('TryAddBuilding / AddBuilding / AddConstruction / RemoveConstruction', () => {
    it('TryAddBuilding places the building when the map allows it and registers it for lookup', () => {
      // Arrange
      const house = new MainHouse(new Vector3(10, 10, 0));

      // Act
      const canPlace = service.TryAddBuilding(house);

      // Assert
      expect(canPlace).toBe(true);
      expect(service.buildings).toContain(house);
      expect(service.GetEntityAtPosition(new Vector3(10, 10, 0))).toBe(house);
      expect((MapService as any).Instance.CanPlace).toHaveBeenCalledWith(house.position, 3, 4);
    });

    it('TryAddBuilding rejects the building when the map disallows it', () => {
      // Arrange
      const house = new MainHouse(new Vector3(10, 10, 0));
      (MapService as any).Instance.CanPlace = jest.fn(() => false);

      // Act
      const canPlace = service.TryAddBuilding(house);

      // Assert
      expect(canPlace).toBe(false);
      expect(service.buildings).not.toContain(house);
    });

    it('prevents mines from being placed within a 2-cell radius of another mine', () => {
      const firstMine = new CoalMine(new Vector3(10, 10, 0));
      const nearbyMine = new CrystalMine(new Vector3(12, 10, 0));

      expect(service.TryAddBuilding(firstMine)).toBe(true);
      expect(service.TryAddBuilding(nearbyMine)).toBe(false);
      expect(service.buildings).toContain(firstMine);
      expect(service.buildings).not.toContain(nearbyMine);
    });

        it('allows mines outside the 2-cell radius and does not apply the restriction to other buildings', () => {
      const firstMine = new CoalMine(new Vector3(10, 10, 0));
      const distantMine = new CrystalMine(new Vector3(13, 10, 0));
      const nearbyHouse = new TinyHouse(new Vector3(11, 10, 0));

      expect(service.TryAddBuilding(firstMine)).toBe(true);
      expect(service.TryAddBuilding(distantMine)).toBe(true);
      expect(service.TryAddBuilding(nearbyHouse)).toBe(true);
    });

    // Mine-radius sweep continuation (unrelated to CAV-019's dwarf carrying;
    // a gate-only line): non-mine buildings in the registry are skipped by
    // CanPlaceMine — a mine may be placed right next to a house. Guards the
    // 2-cell mine rule against ever extending to non-mine neighbors, which
    // is exactly what the CanPlaceMine some() callback's early return means.
    it('CanPlaceMine skips non-mine buildings entirely — a mine next to a house is allowed', () => {
      // Arrange — a house occupies the cell right next to the mine spot.
      const house = new TinyHouse(new Vector3(10, 10, 0));
      service.TryAddBuilding(house);
      const mine = new CoalMine(new Vector3(11, 10, 0));

      // Act — the house is within 1 cell (< 2-cell mine radius), but it is
      // not a mine: the restriction does not see it.
      const canPlace = service.TryAddBuilding(mine);

      // Assert
      expect(canPlace).toBe(true);
      expect(service.buildings).toContain(mine);
    });

    it('a non-mine building inside the 2-cell radius does not block a mine — the early return skips it', () => {
      // Arrange — a house already registered 2 cells from where the mine
      // goes: the radius sweep must iterate past the non-mine (early return)
      // without treating it as a colliding mine.
      const house = new TinyHouse(new Vector3(10, 10, 0));
      const mine = new CoalMine(new Vector3(12, 10, 0));
      service.TryAddBuilding(house);

      // Act — (12,10) is within 2 cells of the HOUSE, but no mine is nearby.
      const placed = service.TryAddBuilding(mine);

      // Assert — the house is not a mine: the placement goes through.
      expect(placed).toBe(true);
      expect(service.buildings).toContain(mine);
    });

    it('AddBuilding keeps houses out of the houses registry only when they are not residences', () => {
      // Arrange
      const house = new MainHouse(new Vector3(10, 10, 0));
      service.TryAddBuilding(house);

      // Act + Assert
      expect(service.houses).toContain(house);
    });

    it('AddBuilding registers a non-residence building without touching the houses registry', () => {
      // Arrange
      const house = new MainHouse(new Vector3(10, 10, 0));
      service.TryAddBuilding(house);
      const storage = new SmallStorageHouse(new Vector3(50, 50, 0));

      // Act
      service.AddBuilding(storage);

      // Assert
      expect(service.buildings).toContain(storage);
      expect(service.houses).not.toContain(storage);
    });

    it('AddBuilding beyond the first building creates and registers a construction', () => {
      // Arrange
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));

      // Act
      service.AddBuilding(new TinyHouse(new Vector3(20, 20, 0)));

      // Assert
      expect(service.constructions).toHaveLength(1);
      expect(service.constructions[0].position.x).toBe(20);
      expect(service.constructions[0].position.y).toBe(20);
    });

    it('AddConstruction registers the construction and adds its mesh to the scene', () => {
      // Arrange
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));
      service.AddBuilding(new TinyHouse(new Vector3(20, 20, 0)));
      const construction = service.constructions[0];
      service.constructions = [];

      // Act
      service.AddConstruction(construction);

      // Assert
      expect(service.constructions).toContain(construction);
    });

    it('RemoveConstruction removes the matching construction only', () => {
      // Arrange
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));
      service.AddBuilding(new TinyHouse(new Vector3(20, 20, 0)));
      const construction = service.constructions[0];
      const other = makeIEntityDouble(0, 0) as any;
      service.constructions.push(other);

      // Act
      service.RemoveConstruction(construction);

      // Assert
      expect(service.constructions).not.toContain(construction);
      expect(service.constructions).toContain(other);
    });

    it('RemoveConstruction is a no-op for a construction that is not registered', () => {
      // Arrange
      const foreign = makeIEntityDouble(0, 0) as any;

      // Act
      service.RemoveConstruction(foreign);

      // Assert
      expect(service.constructions).toHaveLength(0);
    });
  });

  describe('AddStair and HasStair (regression: previously always returned false)', () => {
    it('AddStair registers the stair, builds the cell and marks it climbable', () => {
      // Arrange
      const stair = makeStair(12, 8);

      // Act
      service.AddStair(stair);

      // Assert
      expect(service.stairs).toContain(stair);
      expect((MapService as any).Instance.Build).toHaveBeenCalledWith(stair.position, 1, 1);
      expect((MapService as any).Instance.SetClimbable).toHaveBeenCalledWith(stair.position);
    });

    it('HasStair returns true for a registered stair position', () => {
      // Arrange
      const stair = makeStair(12, 8);
      service.AddStair(stair);

      // Act + Assert
      expect(service.HasStair(new Vector3(12, 8, 0))).toBe(true);
    });

    it('HasStair returns false when no stair exists at the position (regression)', () => {
      // Arrange
      service.AddStair(makeStair(12, 8));

      // Act + Assert
      expect(service.HasStair(new Vector3(13, 8, 0))).toBe(false);
    });

    it('HasStair ignores the z coordinate', () => {
      // Arrange
      service.AddStair(makeStair(12, 8));

      // Act + Assert
      expect(service.HasStair(new Vector3(12, 8, 7))).toBe(true);
    });
  });

  describe('AddJob delegates to JobService', () => {
    it('pushes the job into the JobService registry', () => {
      // Arrange
      const job = {
        position: new Vector3(1, 1, 0),
        IsCompleted: () => false,
        IsFull: () => false,
        GetName: () => 'Dig',
      } as any;

      // Act
      service.AddJob(job);

      // Assert
      expect(JobService.Instance.jobs).toContain(job);
    });
  });

  describe('scaffold delegation (scene ops live in ScaffoldService)', () => {
    it('AddScaffold and RemoveScaffold delegate to the ScaffoldService', () => {
      // Arrange
      const scaffold = new Scaffold(new Vector3(5, 5, 0), 6);
      const addScaffold = jest.spyOn(ScaffoldService.Instance, 'AddScaffold').mockImplementation(() => undefined);
      const removeScaffold = jest.spyOn(ScaffoldService.Instance, 'RemoveScaffold').mockImplementation(() => undefined);

      // Act
      service.AddScaffold(scaffold);
      service.RemoveScaffold(scaffold);

      // Assert
      expect(addScaffold).toHaveBeenCalledWith(scaffold);
      expect(removeScaffold).toHaveBeenCalledWith(scaffold);
    });
  });

  describe('Destroy and Tick', () => {
    it('Destroy destroys registered buildings, constructions and dwarfs', () => {
      // Arrange
      const house = new MainHouse(new Vector3(10, 10, 0));
      service.TryAddBuilding(house);
      service.AddBuilding(new TinyHouse(new Vector3(20, 20, 0)));
      const construction = service.constructions[0];
      const constructionDestroy = jest.spyOn(construction, 'Destroy');
      const dwarf = new RedDwarf(new Vector3(1, 1, 0), null);
      const dwarfDestroy = jest.spyOn(dwarf, 'Destroy');
      service.dwarfs.push(dwarf);

      // Act
      service.Destroy();

      // Assert
      expect(constructionDestroy).toHaveBeenCalled();
      expect(dwarfDestroy).toHaveBeenCalled();
    });

    it('Tick ticks buildings, removes completed constructions and ticks dwarfs', () => {
      // Arrange
      const house = new MainHouse(new Vector3(10, 10, 0));
      service.TryAddBuilding(house);
      service.AddBuilding(new TinyHouse(new Vector3(20, 20, 0)));
      const construction = service.constructions[0];
      const dwarf = new RedDwarf(new Vector3(1, 1, 0), null);
      service.dwarfs.push(dwarf);
      const constructionTick = jest.spyOn(construction, 'Tick');
      // RedDwarf.Tick drives the full goal stack (LifeGoal → jobs → goals that
      // need the live map graph); stub at the Dwarf boundary — the registry
      // behavior under test is that dwarfs in the list get ticked.
      const dwarfTick = jest.spyOn(dwarf, 'Tick').mockImplementation(() => new Vector3());
      jest.spyOn(construction, 'IsCompleted').mockReturnValue(true);

            // Act
      service.Tick(0.016);

      // Assert
      expect(constructionTick).toHaveBeenCalledWith(0.016);
      expect(service.constructions).not.toContain(construction);
      expect(dwarfTick).toHaveBeenCalledWith(0.016);
    });
  });

  describe('CAV-004: plant registration, seeding and regression seams (M1, M5, M6)', () => {
    it('AddBuilding(plant) registers a PlantingJob and displays its flag construction', () => {
      // Arrange
      const plant = new BambooField(new Vector3(10, 10, 0));

      // Act
      service.AddBuilding(plant);

      // Assert — a PlantingJob and its flag are registered.
      const job = JobService.Instance.jobs[0];
      expect(job).toBeInstanceOf(PlantingJob);
      expect(JobService.Instance.jobs).toContain(job);
      expect(service.constructions).toHaveLength(1);
      expect(service.scene.add).toHaveBeenCalledWith(service.constructions[0].object);
    });

    it('keeps the plant flag until the planting task completes, then removes it', () => {
      // Arrange
      service.AddBuilding(new BambooField(new Vector3(10, 10, 0)));
      const construction = service.constructions[0];
      const job = JobService.Instance.jobs[0] as PlantingJob;
      const goal = job.Work({ position: new Vector3(0, 0, 0) } as any)!;

      // Act — task handed to a dwarf is not yet a completed planting.
      service.Tick(0.016);

      // Assert
      expect(service.constructions).toContain(construction);

      // Complete the planting goal; the next entity tick removes its flag.
      goal.completed = true;
      service.Tick(0.016);
      expect(service.constructions).not.toContain(construction);
      expect(service.scene.remove).toHaveBeenCalledWith(construction.object);
    });

    it('M1: IsPlant duck-types on the planted marker (and non-plants stay non-plants)', () => {
      // Arrange
      const plant = new Tree(new Vector3(4, 4, 0));
      const house = new MainHouse(new Vector3(10, 10, 0));

      // Act + Assert
      expect(service.IsPlant(plant)).toBe(true);
      expect(service.IsPlant(house)).toBe(false);
    });

    it('M6: AddBuilding(non-plant building) still routes through ConstructionFactory exactly as before (regression seam)', () => {
      // Arrange
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));

      // Act
      service.AddBuilding(new TinyHouse(new Vector3(20, 20, 0)));

      // Assert — pre-CAV-004 behavior: every building after the first gets
      // its BuildingConstruction job.
      expect(service.constructions).toHaveLength(1);
      expect(JobService.Instance.jobs.some(j => !(j instanceof PlantingJob))).toBe(true);
    });

    it('M5: a deferred bamboo seed adds a section to its existing field', () => {
      // Arrange — one building observes the registry before the seed flush.
      const observer = new MainHouse(new Vector3(10, 10, 0));
      const sizesSeen: number[] = [];
      const parent = new BambooField(new Vector3(30, 10, 0));
      const cell = new Vector3(31, 10, 0);
      service.AddBuilding(parent);
      service.buildings.push(observer);
      jest.spyOn(observer, 'Tick').mockImplementation(() => {
        sizesSeen.push(service.buildings.length);
      });
      (MapService as any).Instance.CanPlace = jest.fn(() => true);

      // Act — enqueue while "inside" the iteration (before Tick's flush).
      service.EnqueueSeed(parent, cell);
      expect(service.buildings).toHaveLength(2);
      service.Tick(0.016);

      // Assert — the field count did not change during the building loop;
      // after the flush the section is owned by the same sole field entity.
      expect(sizesSeen).toEqual([2]);
      expect(service.buildings).toHaveLength(2);
      expect(service.buildings[0]).toBe(parent);
      expect(parent.sections).toHaveLength(2);
      expect(parent.sections[1].position).toEqual(cell);
      expect(parent.sections[1].planted).toBe(true);
      expect((MapService as any).Instance.Build).toHaveBeenCalledWith(cell, 2, 1);
      expect(JobService.Instance.jobs.filter(j => j instanceof PlantingJob)).toHaveLength(0);
    });

    it('M5: RegisterSeed re-validates CanPlace and rejects (returning false) when the cell went invalid', () => {
      // Arrange
      const parent = new Tree(new Vector3(30, 10, 0));
      const cell = new Vector3(31, 10, 0);
      (MapService as any).Instance.CanPlace = jest.fn(() => false);

      // Act
      const registered = service.RegisterSeed(parent, cell);

      // Assert — nothing was created, added or built.
      expect(registered).toBe(false);
      expect(service.buildings).toHaveLength(0);
      expect(service.scene.add).not.toHaveBeenCalled();
      expect((MapService as any).Instance.Build).not.toHaveBeenCalled();
    });

    it('merges connected fields into the left-hand field and reconciles planting jobs', () => {
      const left = new BambooField(new Vector3(30, 10, 0));
      const right = new BambooField(new Vector3(32, 10, 0));
      const transferredSection = right.sections[0];
      transferredSection.frame = 17;
      transferredSection.growthElapsed = 1020;
      service.AddBuilding(left);
      service.AddBuilding(right);
      // A live harvest job on the absorbed field: the merge sweep must strip
      // it from the JobService queue alongside the planting job.
      const rightHarvest = new BambooHarvestJob(right, [right.sections[0].id], 7);
      service.AddJob(rightHarvest);
      (MapService as any).Instance.CanPlace = jest.fn(() => true);

      expect(service.RegisterSeed(left, new Vector3(31, 10, 0))).toBe(true);

      expect(service.buildings.filter(building => building instanceof BambooField)).toEqual([left]);
      expect(left.sections).toHaveLength(3);
      expect(left.sections).toContain(transferredSection);
      expect(transferredSection.frame).toBe(17);
      expect(transferredSection.growthElapsed).toBe(1020);
      expect(right.IsAbsorbed).toBe(true);
      expect(JobService.Instance.jobs.filter(job => job instanceof PlantingJob)).toHaveLength(0);
      expect(service.constructions).toHaveLength(0);
      expect(service.scene.remove).toHaveBeenCalledWith(right.object);
      // The absorbed field's harvest job left the queue with it.
      expect(JobService.Instance.jobs.filter(job => job === rightHarvest)).toHaveLength(0);
    });

    it('uses section footprints rather than the field bounding box for entity lookup', () => {
      const field = new BambooField(new Vector3(10, 10, 0));
      field.AddSeededSection(new Vector3(10, 12, 0));
      field.AddSeededSection(new Vector3(11, 12, 0));
      service.AddBuilding(field);

      expect(service.GetEntityAtPosition(new Vector3(10, 10, 0))).toBe(field);
      expect(service.GetEntityAtPosition(new Vector3(11, 10, 0))).toBeNull();
      expect(service.GetEntityAtPosition(new Vector3(11, 13, 0))).toBe(field);
    });

    it('keeps individual tree sections selectable without selecting gaps in the forest bounds', () => {
      const forest = new TreeForest(new Vector3(10, 10, 0));
      forest.AddSeededSection(new Vector3(11, 10, 0));
      forest.AddSeededSection(new Vector3(11, 13, 0));
      service.AddBuilding(forest);

      expect(service.GetEntityAtPosition(new Vector3(10, 10, 0))).toBe(forest);
      expect(service.GetEntityAtPosition(new Vector3(11, 15, 0))).toBe(forest);
      expect(service.GetEntityAtPosition(new Vector3(10, 13, 0))).toBeNull();

      const harvestedPosition = forest.sections[0].position.clone();
      expect(service.RemoveTreeSection(forest, forest.sections[0].id)).toBe(true);
      expect((MapService as any).Instance.Free)
        .toHaveBeenCalledWith(harvestedPosition, 3, 1);
      expect(service.GetEntityAtPosition(new Vector3(10, 10, 0))).toBeNull();
    });

    it('merges connected tree forests into the left forest and preserves section growth', () => {
      const left = new TreeForest(new Vector3(30, 10, 0));
      const right = new TreeForest(new Vector3(31, 10, 0));
      const transferredSection = right.sections[0];
      transferredSection.frame = 7;
      transferredSection.growthElapsedSincePlanted = 420;
      // A live harvest job on the soon-absorbed forest — registered BEFORE
      // the AddBuilding call, because adjacent forests merge inside it and
      // the sweep must strip the job from the queue alongside the planting.
      const rightHarvest = new TreeHarvestJob(right, [transferredSection.id], 9);
      service.AddJob(rightHarvest);

      service.AddBuilding(left);
      service.AddBuilding(right);

      expect(service.buildings.filter(building => building instanceof TreeForest))
        .toEqual([left]);
      expect(left.sections).toContain(transferredSection);
      expect(transferredSection.frame).toBe(7);
      expect(transferredSection.growthElapsedSincePlanted).toBe(420);
      expect(right.IsAbsorbed).toBe(true);
      expect(JobService.Instance.jobs.filter(job => job instanceof PlantingJob))
        .toHaveLength(1);
      expect((JobService.Instance.jobs[0] as PlantingJob).plant).toBe(left);
      // The absorbed forest's harvest job left the queue with it.
      expect(JobService.Instance.jobs.filter(job => job === rightHarvest)).toHaveLength(0);
    });

    it('registers a seeded tree as a section of its existing forest', () => {
      const forest = new TreeForest(new Vector3(30, 10, 0));
      service.AddBuilding(forest);
      const cell = new Vector3(31, 10, 0);

      expect(service.RegisterSeed(forest, cell)).toBe(true);

      expect(service.buildings.filter(building => building instanceof TreeForest))
        .toEqual([forest]);
      expect(forest.sections).toHaveLength(2);
      expect(forest.sections[1].position).toEqual(cell);
      expect(forest.sections[1].planted).toBe(true);
      expect((MapService as any).Instance.Build).toHaveBeenCalledWith(cell, 3, 1);
      expect(JobService.Instance.jobs.filter(job => job instanceof PlantingJob))
        .toHaveLength(0);
    });

    it('M5: RegisterSeed registers a planted offspring at the cell with map build + scene add (happy path)', () => {
      // Arrange
      const parent = new Tree(new Vector3(30, 10, 0));
      const cell = new Vector3(31, 10, 0);
      (MapService as any).Instance.CanPlace = jest.fn(() => true);

      // Act
      const registered = service.RegisterSeed(parent, cell);

      // Assert
      expect(registered).toBe(true);
      expect(service.buildings).toHaveLength(1);
      const offspring = service.buildings[0];
      expect(offspring).toBeInstanceOf(Tree);
      expect(offspring).not.toBe(parent);
      expect(offspring.position.x).toBe(31);
      expect((offspring as Tree).planted).toBe(true);
      expect(service.scene.add).toHaveBeenCalledWith(offspring.object);
      expect((MapService as any).Instance.Build).toHaveBeenCalledWith(cell, 3, 1);
    });

    it('GetSeedCells returns the flank and corner cells along the bottom row around the footprint', () => {
      // Arrange — a building 3 wide at (10,5): candidates at x 9..13, y 5.
      // Act
      const cells = service.GetSeedCells(new Vector3(10, 5, 0), 2, 3);

      // Assert
      expect(cells.map(c => `${c.x},${c.y}`)).toEqual(['9,5', '10,5', '11,5', '12,5', '13,5']);
    });
  });

  // CAV-023 test design suite ENT: the goods-prep registration hook in
  // AddBuilding (architecture D3) — a building whose BuildingConstructionJob
  // carries requirements gets a GoodsPrepJob on the same JobService queue;
  // zero-requirement buildings (MainHouse boot, mines, plants) register none.
  describe('AddBuilding goods-prep registration (CAV-023 ENT)', () => {
    it('ENT-01: placing a TinyHouse registers one GoodsPrepJob alongside its construction', () => {
      // Arrange — boot MainHouse first (the buildings.length > 1 branch).
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));

      // Act
      service.TryAddBuilding(new TinyHouse(new Vector3(20, 20, 0)));

      // Assert — exactly one prep job, wired to the new construction's job.
      const prepJobs = JobService.Instance.jobs.filter(j => j instanceof GoodsPrepJob) as GoodsPrepJob[];
      expect(prepJobs).toHaveLength(1);
      expect(service.constructions).toHaveLength(1);
      const buildJob = (service.constructions[0] as any).job as BuildingConstructionJob;
      expect(prepJobs[0].buildJob).toBe(buildJob);
      expect(prepJobs[0].staging).toBe(buildJob.staging);
            // The legs cover the TinyHouse requirement (Bamboo 20 + Stone 4 →
      // ceil(20/6) + ceil(4/6) = 4 + 1 = 5 legs, CAV-041 scaffold rate).
      expect(prepJobs[0].tasks.Size()).toBe(5);
    });

    it('ENT-02: MainHouse at boot never gains a prep job (unconfigured name)', () => {
      // Arrange + Act — the boot building.
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));

      // Assert — the first building takes no construction branch at all and
      // would resolve to zero requirements anyway.
      expect(service.constructions).toHaveLength(0);
      expect(JobService.Instance.jobs.filter(j => j instanceof GoodsPrepJob)).toHaveLength(0);
    });

    it('ENT-03: a mine registers its construction and its six-Log prep job (CAV-029)', () => {
      // Arrange — boot building, then a mine.
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));

      // Act
      service.TryAddBuilding(new CoalMine(new Vector3(20, 20, 0)));

      // Assert — construction exists (isMine jobs skip scaffold phases) and
      // the prep job now registers too: six Logs = one carry-leg.
      expect(service.constructions).toHaveLength(1);
      const prepJobs = JobService.Instance.jobs.filter(j => j instanceof GoodsPrepJob) as GoodsPrepJob[];
      expect(prepJobs).toHaveLength(1);
      expect(prepJobs[0].tasks.Size()).toBe(1);
    });

    it('ENT-04: a planted seed registers no prep job and no job at all', () => {
      // Arrange — boot building, then a planted BambooField.
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));
      (MapService as any).Instance.CanPlace = jest.fn(() => true);
      const parent = new BambooField(new Vector3(30, 10, 0));
      const cell = new Vector3(31, 10, 0);

      // Act
      expect(service.RegisterSeed(parent, cell)).toBe(true);

      // Assert — seeds skip the job/construction branches entirely.
      expect(JobService.Instance.jobs.filter(j => j instanceof GoodsPrepJob)).toHaveLength(0);
    });

    it('ENT-05: every prep leg references the shared staging inventory (conservation surface)', () => {
      // Arrange + Act
      service.TryAddBuilding(new MainHouse(new Vector3(10, 10, 0)));
      service.TryAddBuilding(new SmallHouse(new Vector3(20, 20, 0)));

      // Assert — SmallHouse (scaffolding 4/cell × 9 = 36 + tier 4 = 40 Bamboo
            // → ceil(40/6) = 7 legs (CAV-041); Stone 4 → 1 leg): every task writes
      // the same staging the build job gates on.
      const prepJob = JobService.Instance.jobs.find(j => j instanceof GoodsPrepJob) as GoodsPrepJob;
      expect(prepJob).toBeDefined();
      expect(prepJob.buildJob.building.name).toBe('SmallHouse');
      expect(prepJob.requirements).toEqual([
        { itemType: ItemIds.Bamboo, count: 40 },
        { itemType: ItemIds.Stone, count: 4 },
      ]);
      expect(prepJob.staging.slotCount).toBe(2); // ceil(40/64) + ceil(4/64)
      expect(prepJob.tasks.Size()).toBe(8);
    });
  });

  // CAV-028 gate restoration: the hard 100% global threshold swept these
  // EntityService branches red after master's post-CAV-027 test churn (the
  // source itself is unchanged since the CAV-027 merge). Each test drives a
  // real registration/removal seam — coverage by behavior, never ignores.
  describe('registration and reconciliation seams (CAV-028 gate restoration)', () => {
    it('AddBuilding registers a plain plant (Tree) with its PlantingJob and flag construction', () => {
      // Arrange — a Tree is a plant but neither a BambooField nor a
      // TreeForest, so it must fall through to the generic planting branch.
      const tree = new Tree(new Vector3(40, 10, 0));

      // Act
      service.AddBuilding(tree);

      // Assert — the PlantingJob and its flag are registered.
      expect(JobService.Instance.jobs[0]).toBeInstanceOf(PlantingJob);
      expect(service.constructions).toHaveLength(1);
      expect(service.buildings).toContain(tree);
    });

    it('RemoveBambooSection frees the section cell and reports success; an unknown id reports false', () => {
      // Arrange
      const field = new BambooField(new Vector3(50, 10, 0));
      service.AddBuilding(field);
      const sectionId = field.sections[0].id;
      const sectionPosition = field.sections[0].position.clone();

      // Act + Assert — success: the cell is freed and the section is gone.
      expect(service.RemoveBambooSection(field, sectionId)).toBe(true);
      expect((MapService as any).Instance.Free).toHaveBeenCalledWith(sectionPosition, 2, 1);
      expect(field.sections).toHaveLength(0);

      // Unknown id: the removal reports false without touching the map.
      expect(service.RemoveBambooSection(field, 99999)).toBe(false);
    });

    it('RemoveTreeSection reports false for an unknown section id (no map touch)', () => {
      // Arrange
      const forest = new TreeForest(new Vector3(52, 10, 0));
      service.AddBuilding(forest);

      // Act + Assert
      expect(service.RemoveTreeSection(forest, 99999)).toBe(false);
      expect((MapService as any).Instance.Free).not.toHaveBeenCalled();
    });

    it('re-registering an unplanted bamboo field dedups its PlantingJob (the Ensure guard)', () => {
      // Arrange + Act — the same field registered twice.
      const field = new BambooField(new Vector3(60, 10, 0));
      service.AddBuilding(field);
      service.AddBuilding(field);

      // Assert — exactly one PlantingJob and one flag construction survive.
      const plantingJobs = JobService.Instance.jobs.filter(j => j instanceof PlantingJob);
      expect(plantingJobs).toHaveLength(1);
      expect((plantingJobs[0] as PlantingJob).plant).toBe(field);
      expect(service.constructions).toHaveLength(1);
    });

    it('re-registering an unplanted tree forest dedups its PlantingJob (the Ensure guard)', () => {
      // Arrange + Act — the same forest registered twice.
      const forest = new TreeForest(new Vector3(62, 10, 0));
      service.AddBuilding(forest);
      service.AddBuilding(forest);

      // Assert — exactly one PlantingJob and one flag construction survive.
      const plantingJobs = JobService.Instance.jobs.filter(j => j instanceof PlantingJob);
      expect(plantingJobs).toHaveLength(1);
      expect((plantingJobs[0] as PlantingJob).plant).toBe(forest);
      expect(service.constructions).toHaveLength(1);
    });

    it('re-registering a forest that is still in the registry splices the absorbed duplicate out', () => {
      // Arrange — both forests registered (the stale-duplicate state the
      // absorbed-forest splice reconciles): the survivor stays, the stale
      // twin is removed from the registry and the scene.
      const left = new TreeForest(new Vector3(70, 10, 0));
      const right = new TreeForest(new Vector3(71, 10, 0));
      service.AddBuilding(left);
      service.buildings.push(right);

      // Act
      service.AddBuilding(right);

      // Assert — the registry holds only the survivor; the twin left the
      // scene and was destroyed.
      expect(service.buildings.filter(b => b instanceof TreeForest)).toEqual([left]);
      expect(service.scene.remove).toHaveBeenCalledWith(right.object);
      expect(right.IsAbsorbed).toBe(true);
    });
  });
});