import * as THREE from 'three';
import { JobService, MapService, ScaffoldService } from '_services/index';
import { IHouse } from '_houses/index';
import { IDwarf } from '_dwarfs/index';
import { BambooField, IBuilding, IPlant, TreeForest } from '_buildings/index';
import { IConstruction } from '_constructions/index';
import { IJob } from '_jobs/index';
import { BambooHarvestJob, PlantingJob, TreeHarvestJob } from '_jobs/index';
import { BuildingConstructionJob, GoodsPrepJob } from '_jobs/index';
import { ConstructionFactory } from '_factories/ConstructionFactory';
import { IEntity, Scaffold, Stair } from '_entities/index';

class EntityService {
  scene: THREE.Scene;
  buildings: IBuilding[];
  constructions: IConstruction[];
  stairs: Stair[];
  houses: IHouse[];
  dwarfs: IDwarf[];
  seedQueue: { plant: IPlant, cell: THREE.Vector3 }[];

  public static Instance: EntityService;

  private constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.buildings = [];
    this.constructions = [];
    this.stairs = [];
    this.houses = [];
    this.dwarfs = [];
    this.seedQueue = [];
  }

  public static Setup(scene: THREE.Scene) {
    if (EntityService.Instance)
      EntityService.Instance.Destroy();

    EntityService.Instance = new EntityService(scene);
  }

  TryAddBuilding(building: IBuilding) {
    let canPlace = MapService.Instance.CanPlace(building.position, building.height, building.width) &&
      (!building.isMine || this.CanPlaceMine(building.position));

    if (canPlace) {
      this.AddBuilding(building);
    }

    return canPlace;
  }

  CanPlaceMine(position: THREE.Vector3): boolean {
    return !this.buildings.some((building) => {
      if (!building.isMine)
        return false;

      const deltaX = building.position.x - position.x;
      const deltaY = building.position.y - position.y;
      return deltaX * deltaX + deltaY * deltaY <= 4;
    });
  }

    AddBuilding(building: IBuilding) {
      if (building instanceof BambooField) {
        this.AddBambooField(building);
        return;
      }
      if (building instanceof TreeForest) {
        this.AddTreeForest(building);
        return;
      }

    if (this.IsHouse(building)) {
      this.houses.push(building as IHouse);
    }

    this.buildings.push(building);
    this.scene.add(building.BuildObject());
    MapService.Instance.Build(building.position, building.height, building.width);

        if (this.IsPlant(building)) {
      const job = new PlantingJob(building as IPlant);
      this.AddConstruction(ConstructionFactory.BuildFromJob(job));
    } else if (this.buildings.length > 1) {
      let construction = ConstructionFactory.Build(building);
      this.AddConstruction(construction);
      // CAV-023 (architecture D3): the goods-prep registration hook. The
      // construction branch wraps the building in a BuildingConstructionJob;
      // when that job carries requirements, its prep job joins the same
      // JobService queue so dwarfs haul the goods before construction starts.
      // Synchronous within the placement click path — no dwarf tick
      // interleaves. Unconfigured types (mines, MainHouse, plants) resolve to
      // zero requirements and register nothing (fail-safe). Stairs need no
      // hook: the builder carries the Bamboo himself (architecture D7).
      const job = construction.job;
      if (job instanceof BuildingConstructionJob && job.requirements.length > 0) {
        this.AddJob(new GoodsPrepJob(job));
      }
    }
  }

  IsPlant(building: IBuilding): boolean {
    return 'planted' in building;
  }

  // CAV-004 (D6): plants enqueue seeded offspring instead of mutating
  // buildings[] mid-iteration; Tick flushes the queue after the iteration.
  EnqueueSeed(plant: IPlant, cell: THREE.Vector3) {
    this.seedQueue.push({ plant, cell });
  }

  // Registers a seeded plant: CanPlace re-validation + registration + map
  // build + scene add for ordinary plants. Bamboo and tree forests instead add
  // sections to their owning field so it remains the sole registered entity.
  RegisterSeed(plant: IPlant, cell: THREE.Vector3): boolean {
    const bambooField = plant instanceof BambooField ? plant : null;
    const treeForest = plant instanceof TreeForest ? plant : null;
    if (!MapService.Instance.CanPlace(
      cell,
      bambooField ? 2 : treeForest ? 3 : plant.height,
      bambooField || treeForest ? 1 : plant.width))
      return false;

    if (bambooField) {
      const field = bambooField.ResolveField();
      const section = field.AddSeededSection(cell);
      MapService.Instance.Build(section.position, 2, 1);
      this.MergeBambooFields(field);
      return true;
    }
    if (treeForest) {
      const forest = treeForest.ResolveForest();
      const section = forest.AddSeededSection(cell);
      MapService.Instance.Build(section.position, 3, 1);
      this.MergeTreeForests(forest);
      return true;
    }

    const offspring = plant.Seed(cell);
    this.buildings.push(offspring);
    this.scene.add(offspring.BuildObject());
    MapService.Instance.Build(cell, plant.height, plant.width);
    return true;
  }

  // All candidate cells whose footprint could host a same-type seed next to
  // the given footprint (architecture D6): the free corner cells plus the
  // flanks one column beyond each side edge, at the bottom row.
  GetSeedCells(position: THREE.Vector3, height: number, width: number): THREE.Vector3[] {
    let cells: THREE.Vector3[] = [];

    for (let x = position.x - 1; x <= position.x + width; x++)
      cells.push(new THREE.Vector3(x, position.y, 0));

    return cells;
  }

  AddConstruction(construction: IConstruction) {
    this.constructions.push(construction);
    this.scene.add(construction.BuildObject());
  }

  RemoveConstruction(construction: IConstruction) {
    const index = this.constructions.indexOf(construction, 0);
		if (index > -1) {
			this.constructions.splice(index, 1);
      this.scene.remove(construction.object);
		}
  }

    AddScaffold(scaffold: Scaffold) {
    ScaffoldService.Instance.AddScaffold(scaffold);
  }

  RemoveScaffold(scaffold: Scaffold) {
    ScaffoldService.Instance.RemoveScaffold(scaffold);
  }

  IsHouse(building: IBuilding): boolean {
    return 'residence' in building;
  }

  AddDwarf(dwarf: IDwarf) {
    this.dwarfs.push(dwarf);
    this.scene.add(dwarf.BuildObject());
  }

  AddJob(job: IJob) {
    JobService.Instance.AddJob(job);
    //this.scene.add(job.BuildObject());
  }

  AddStair(stair: Stair) {
    this.stairs.push(stair);
    this.scene.add(stair.BuildObject());
    MapService.Instance.Build(stair.position, 1, 1);
    MapService.Instance.SetClimbable(stair.position);
  }

    HasStair(position: THREE.Vector3) : Boolean {
    return this.stairs.some((stair) => {
      return stair.position.x === position.x && stair.position.y === position.y;
    });
  }

    GetEntityAtPosition(position: THREE.Vector3): IEntity | null {
    const cellX = Math.floor(position.x);
    const cellY = Math.floor(position.y);

    // Dwarfs are resolved first: they render in front of every other entity
    // (renderOrder 999, depthTest disabled), so when a dwarf stands in front
    // of a building the cursor must target the dwarf, not the building whose
    // footprint also covers the cell.
    for (let index = 0; index < this.dwarfs.length; index++) {
      // Dwarfs move on fractional positions while their sprite spans exactly
      // one cell around its centre ([p, p+1]). Math.round resolves the cell
      // holding the majority of the sprite (the cell the dwarf is visually
      // "on"), so the hitbox tracks the visible dwarf instead of lagging one
      // cell behind whenever the fractional part passes 0.5.
      if (Math.round(this.dwarfs[index].position.x) === cellX &&
          Math.round(this.dwarfs[index].position.y) === cellY)
        return this.dwarfs[index];
    }

    for (let index = 0; index < this.stairs.length; index++) {
      if (Math.floor(this.stairs[index].position.x) === cellX && Math.floor(this.stairs[index].position.y) === cellY)
        return this.stairs[index];
    }

    // Buildings are selectable across their whole footprint, not just their
    // origin cell: cells [x, x + width) x [y, y + height) — the same
    // convention MapService.Build uses to mark the grid.
    for (let index = 0; index < this.buildings.length; index++) {
      const building = this.buildings[index];
      if (building instanceof BambooField) {
        if (building.ContainsCell(cellX, cellY))
          return building;
        continue;
      }
      if (building instanceof TreeForest) {
        if (building.ContainsCell(cellX, cellY))
          return building;
        continue;
      }

      if (cellX >= Math.floor(building.position.x) &&
          cellX < Math.floor(building.position.x) + building.width &&
          cellY >= Math.floor(building.position.y) &&
          cellY < Math.floor(building.position.y) + building.height)
        return building;
    }

    return null;
  }

  RemoveBambooSection(field: BambooField, sectionId: number): boolean {
    const section = field.RemoveSection(sectionId);
    if (!section)
      return false;
    MapService.Instance.Free(section.position, 2, 1);
    return true;
  }

  RemoveTreeSection(forest: TreeForest, sectionId: number): boolean {
    const section = forest.RemoveSection(sectionId);
    if (!section)
      return false;
    MapService.Instance.Free(section.position, 3, 1);
    return true;
  }

  private AddBambooField(field: BambooField): void {
    field.sections.forEach(section => {
      MapService.Instance.Build(section.position, 2, 1);
    });
    this.MergeBambooFields(field);
  }

  private MergeBambooFields(candidate: BambooField): BambooField {
    const cluster = [candidate];
    let foundConnectedField = true;
    while (foundConnectedField) {
      foundConnectedField = false;
      for (let index = 0; index < this.buildings.length; index++) {
        const building = this.buildings[index];
        if (!(building instanceof BambooField) || cluster.includes(building))
          continue;
        for (let clusterIndex = 0; clusterIndex < cluster.length; clusterIndex++) {
          if (cluster[clusterIndex].IsConnectedTo(building)) {
            cluster.push(building);
            foundConnectedField = true;
            break;
          }
        }
      }
    }

    if (cluster.length > 1)
      cluster.forEach(field => this.RemoveBambooFieldWork(field));
    else if (candidate.planted)
      this.RemoveBambooPlantingJob(candidate);
    const survivor = cluster.slice().sort((first, second) => {
      const firstLeft = first.GetLeftCorner();
      const secondLeft = second.GetLeftCorner();
      return firstLeft.x - secondLeft.x || firstLeft.y - secondLeft.y;
    })[0];

    cluster.forEach(field => {
      if (field === survivor)
        return;
      survivor.Absorb(field);
      const index = this.buildings.indexOf(field);
      if (index >= 0) {
        this.buildings.splice(index, 1);
        this.scene.remove(field.object);
      }
      field.Destroy();
    });

    if (!this.buildings.includes(survivor)) {
      this.buildings.push(survivor);
      this.scene.add(survivor.BuildObject());
    }
    this.EnsureBambooPlantingJob(survivor);
    return survivor;
  }

  private RemoveBambooFieldWork(field: BambooField): void {
    field.CancelHarvestJob();
    const fieldJobs = JobService.Instance.jobs.filter(job =>
      job instanceof BambooHarvestJob && job.field === field);
    fieldJobs.forEach(job => this.RemoveBambooJob(job));
    this.RemoveBambooPlantingJob(field);
  }

  private RemoveBambooPlantingJob(field: BambooField): void {
    const plantingJobs = JobService.Instance.jobs.filter(job =>
      job instanceof PlantingJob && job.plant === field);
    plantingJobs.forEach(job => this.RemoveBambooJob(job));
  }

  private RemoveBambooJob(job: IJob): void {
    JobService.Instance.Remove(job);
    const construction = this.constructions.find(item => item.job === job);
    if (construction)
      this.RemoveConstruction(construction);
  }

  private EnsureBambooPlantingJob(field: BambooField): void {
    if (field.planted)
      return;
    if (JobService.Instance.jobs.some(job =>
      job instanceof PlantingJob && job.plant === field))
      return;

    const job = new PlantingJob(field);
    this.AddConstruction(ConstructionFactory.BuildFromJob(job));
  }

  private AddTreeForest(forest: TreeForest): void {
    forest.sections.forEach(section => {
      MapService.Instance.Build(section.position, 3, 1);
    });
    this.MergeTreeForests(forest);
  }

  private MergeTreeForests(candidate: TreeForest): TreeForest {
    const cluster = [candidate];
    let foundConnectedForest = true;
    while (foundConnectedForest) {
      foundConnectedForest = false;
      for (let index = 0; index < this.buildings.length; index++) {
        const building = this.buildings[index];
        if (!(building instanceof TreeForest) || cluster.includes(building))
          continue;
        for (let clusterIndex = 0; clusterIndex < cluster.length; clusterIndex++) {
          if (cluster[clusterIndex].IsConnectedTo(building)) {
            cluster.push(building);
            foundConnectedForest = true;
            break;
          }
        }
      }
    }

    if (cluster.length > 1)
      cluster.forEach(forest => this.RemoveTreeForestWork(forest));
    else if (candidate.planted)
      this.RemoveTreePlantingJob(candidate);
    const survivor = cluster.slice().sort((first, second) => {
      const firstLeft = first.GetLeftCorner();
      const secondLeft = second.GetLeftCorner();
      return firstLeft.x - secondLeft.x || firstLeft.y - secondLeft.y;
    })[0];

    cluster.forEach(forest => {
      if (forest === survivor)
        return;
      survivor.Absorb(forest);
      const index = this.buildings.indexOf(forest);
      if (index >= 0) {
        this.buildings.splice(index, 1);
        this.scene.remove(forest.object);
      }
      forest.Destroy();
    });

    if (!this.buildings.includes(survivor)) {
      this.buildings.push(survivor);
      this.scene.add(survivor.BuildObject());
    }
    this.EnsureTreePlantingJob(survivor);
    return survivor;
  }

  private RemoveTreeForestWork(forest: TreeForest): void {
    forest.CancelHarvestJob();
    const forestJobs = JobService.Instance.jobs.filter(job =>
      job instanceof TreeHarvestJob && job.forest === forest);
    forestJobs.forEach(job => this.RemoveTreeJob(job));
    this.RemoveTreePlantingJob(forest);
  }

  private RemoveTreePlantingJob(forest: TreeForest): void {
    const plantingJobs = JobService.Instance.jobs.filter(job =>
      job instanceof PlantingJob && job.plant === forest);
    plantingJobs.forEach(job => this.RemoveTreeJob(job));
  }

  private RemoveTreeJob(job: IJob): void {
    JobService.Instance.Remove(job);
    const construction = this.constructions.find(item => item.job === job);
    if (construction)
      this.RemoveConstruction(construction);
  }

  private EnsureTreePlantingJob(forest: TreeForest): void {
    if (forest.planted)
      return;
    if (JobService.Instance.jobs.some(job =>
      job instanceof PlantingJob && job.plant === forest))
      return;

    const job = new PlantingJob(forest);
    this.AddConstruction(ConstructionFactory.BuildFromJob(job));
  }

  Destroy() {
    this.buildings.forEach((building) => {
      building.Destroy();
    });

    this.constructions.forEach((construction) => {
      construction.Destroy();
    });

    this.dwarfs.forEach((dwarf) => {
      dwarf.Destroy();
    });
  }

    Tick(delta: number) {
    this.buildings.forEach((building) => {
      building.Tick(delta);
    });

    // CAV-004 (D6): flush seeds only after the buildings iteration — no
    // mid-iteration mutation of buildings[] (deterministic, test M5).
    if (this.seedQueue.length > 0) {
      const pending = this.seedQueue;
      this.seedQueue = [];
      pending.forEach((seed) => {
        this.RegisterSeed(seed.plant, seed.cell);
      });
    }

    this.constructions.forEach((construction) => {
      construction.Tick(delta);
      if (construction.IsCompleted()) {
        this.RemoveConstruction(construction);
      }
    });

    this.dwarfs.forEach((dwarf) => {
      dwarf.Tick(delta);
    });
  }
}

export { EntityService };