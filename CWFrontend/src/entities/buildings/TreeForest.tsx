import { Material, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { Building } from './Building';
import { Tree } from './Tree';
import type { IPlant } from './IPlant';
import type { SeedCellSource } from './Plant';
import { TreeHarvestJob } from '_jobs/TreeHarvestJob';
import { EntityService, JobService, MapService } from '_services/index';
import type { IDwarf } from '_entities/dwarfs/index';

const TREE_SEED_WINDOW_SECONDS = (Tree.MatureFrame * 60) / 2;
const TREE_SEED_ROLL_SECONDS = 60;

class TreeForest extends Building implements IPlant {
  private static nextHarvestJobId: number = 1;

  sections: Tree[];
  frameCount: number = 16;
  planted: boolean = false;
  elapsedSincePlanted: number = 0;
  nextSeedAt: number = TREE_SEED_WINDOW_SECONDS;
  seedCellSource?: SeedCellSource;
  private harvestJob: TreeHarvestJob | null = null;
  private absorbedInto: TreeForest | null = null;
  private objectBuilt: boolean = false;

  constructor(position: Vector3, seedCellSource?: SeedCellSource) {
    super('Tree', position.clone(), 3, 1, 0);
    this.sections = [new Tree(position)];
    this.seedCellSource = seedCellSource;
  }

  get frame(): number {
    return this.Resolve().sections[0]?.frame || 0;
  }

  get MatureSectionCount(): number {
    return this.Resolve().sections.filter(section => section.IsMature).length;
  }

  get IsAbsorbed(): boolean {
    return this.absorbedInto !== null;
  }

  ResolveForest(): TreeForest {
    return this.Resolve();
  }

  ContainsCell(x: number, y: number): boolean {
    return this.Resolve().sections.some(section =>
      x >= Math.floor(section.position.x) &&
      x < Math.floor(section.position.x) + 1 &&
      y >= Math.floor(section.position.y) &&
      y < Math.floor(section.position.y) + 3);
  }

  IsBuild(): boolean {
    return this.planted || this.Resolve().planted;
  }

  Plant(): void {
    const forest = this.Resolve();
    if (forest.planted)
      return;

    forest.planted = true;
    forest.elapsedSincePlanted = 0;
    forest.nextSeedAt = TREE_SEED_WINDOW_SECONDS;
    forest.sections.forEach(section => section.Plant());
    forest.object.visible = true;
  }

  Seed(cell: Vector3): IPlant {
    this.AddSeededSection(cell);
    return this.Resolve();
  }

  AddSeededSection(position: Vector3): Tree {
    const forest = this.Resolve();
    const section = new Tree(position);
    section.Plant();
    forest.sections.push(section);
    forest.planted = true;
    forest.object.visible = true;
    forest.RefreshBoundsAndMeshes();
    return section;
  }

  Tick(delta: number): void {
    if (this.IsAbsorbed)
      return;

    for (const section of this.sections.slice()) {
      section.Tick(delta);
      if (section.TickHarvest(delta) &&
          !EntityService.Instance.RemoveTreeSection(this, section.id))
        throw new Error(`Harvested Tree section ${section.id} could not be removed from its forest`);
    }

    if (this.planted)
      this.TickSeeding(delta);

    this.EnsureHarvestJob();
  }

  TryStartHarvest(sectionId: number, jobId: number, dwarf: IDwarf): boolean {
    if (this.IsAbsorbed)
      return false;

    const section = this.FindSection(sectionId);
    const activeHarvests = this.sections.filter(item => item.IsHarvesting).length;
    if (!section ||
        !section.IsMature ||
        section.reservedJobId !== jobId ||
        section.IsHarvesting ||
        this.MatureSectionCount - activeHarvests <= 1)
      return false;

    return section.TryStartHarvest(jobId, dwarf);
  }

  IsSectionHarvestComplete(sectionId: number): boolean {
    if (this.IsAbsorbed)
      return this.Resolve().IsSectionHarvestComplete(sectionId);
    return !this.sections.some(section => section.id === sectionId);
  }

  IsHarvestJobActive(jobId: number): boolean {
    return !this.IsAbsorbed && this.harvestJob !== null && this.harvestJob.id === jobId;
  }

    GetHarvestTarget(sectionId: number): Vector3 {
    const forest = this.Resolve();
    const section = forest.FindSection(sectionId);
    if (!section)
      throw new Error(`Tree section ${sectionId} no longer belongs to its forest`);

    // CAV-038: the stand cell must be a walk-graph node. The old fixed
    // section.position + (1,0,0) is often occupied by a connected neighbor
    // section, so pathfinding returned no route and the dwarf livelocked at
    // the wrong spot. Prefer the right side (the historical visual
    // convention), then left, then the cells below/above the 1x3 column.
    const standCell = forest.FindStandCell(section);
    if (!standCell)
      throw new Error(`Tree section ${sectionId} has no walkable stand cell`);
    return standCell;
  }

  IsConnectedTo(other: TreeForest): boolean {
    const left = this.Resolve();
    const right = other.Resolve();
    if (left === right)
      return false;

    return left.sections.some(first =>
      right.sections.some(second => first.IsConnectedTo(second)));
  }

  Absorb(other: TreeForest): void {
    const survivor = this.Resolve();
    const absorbed = other.Resolve();
    if (survivor === absorbed)
      return;

    survivor.sections.push(...absorbed.sections);
    if (absorbed.planted)
      survivor.planted = true;
    if (survivor.planted)
      survivor.sections.forEach(section => section.Plant());
    if (absorbed.planted) {
      survivor.elapsedSincePlanted = Math.max(
        survivor.elapsedSincePlanted,
        absorbed.elapsedSincePlanted);
      survivor.nextSeedAt = Math.min(survivor.nextSeedAt, absorbed.nextSeedAt);
    }

    absorbed.sections = [];
    absorbed.harvestJob = null;
    absorbed.absorbedInto = survivor;
    survivor.RefreshBoundsAndMeshes();
  }

  CancelHarvestJob(): void {
    const forest = this.Resolve();
    if (forest.harvestJob)
      JobService.Instance.Remove(forest.harvestJob);
    forest.harvestJob = null;
    forest.sections.forEach(section => {
      if (!section.IsHarvesting)
        section.CancelReservation();
    });
  }

  RemoveSection(sectionId: number): Tree | null {
    const forest = this.Resolve();
    const index = forest.sections.findIndex(section => section.id === sectionId);
    if (index < 0)
      return null;

    const [section] = forest.sections.splice(index, 1);
    forest.object.remove(section.object);
    section.Destroy();
    forest.RefreshBoundsAndMeshes();
    return section;
  }

  GetLeftCorner(): Vector3 {
    const forest = this.Resolve();
    if (forest.sections.length === 0)
      return forest.position.clone();
    return forest.sections.reduce((leftmost, section) =>
      section.position.x < leftmost.position.x ||
      (section.position.x === leftmost.position.x &&
       section.position.y < leftmost.position.y)
        ? section
        : leftmost,
      forest.sections[0]).position.clone();
  }

  GetRightCorner(): Vector3 {
    const forest = this.Resolve();
    if (forest.sections.length === 0)
      return forest.position.clone();
    return forest.sections.reduce((rightmost, section) =>
      section.position.x > rightmost.position.x ? section : rightmost,
      forest.sections[0]).position.clone();
  }

  BuildObject(): Mesh {
    this.UpdateBounds();
    this.object = new Mesh(
      new PlaneGeometry(this.width, this.height),
      this.CreateMaterial());
    this.object.position.set(
      this.position.x + this.width / 2,
      this.position.y + this.height / 2,
      this.position.z);
    this.object.visible = this.planted;
    this.objectBuilt = true;
    this.RebuildSectionMeshes();
    return this.object;
  }

  CreateMaterial(): Material {
    return new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  }

  Destroy(): void {
    this.sections.forEach(section => section.Destroy());
    this.sections = [];
    super.Destroy();
  }

    private Resolve(): TreeForest {
    return this.absorbedInto ? this.absorbedInto.Resolve() : this;
  }

  // CAV-038: first adjacent cell of the section's footprint that is a member
  // of the walk graph (probe: MapService.paths.HasPosition). Preference order:
  // right, left, below, above — the walk graph only contains cells freed by
  // MapService.Free, never cells occupied by a plant section.
  private FindStandCell(section: Tree): Vector3 | null {
    const base = section.position;
    const candidates = [
      new Vector3(base.x + 1, base.y, 0),
      new Vector3(base.x - 1, base.y, 0),
      new Vector3(base.x, base.y - 1, 0),
      new Vector3(base.x, base.y + 3, 0),
    ];
    for (const candidate of candidates) {
      if (MapService.Instance.paths.HasPosition(candidate))
        return candidate;
    }
    return null;
  }

  private FindSection(sectionId: number): Tree | undefined {
    if (this.IsAbsorbed)
      return this.Resolve().FindSection(sectionId);
    return this.sections.find(section => section.id === sectionId);
  }

  private TickSeeding(delta: number): void {
    this.elapsedSincePlanted += delta;
    if (this.elapsedSincePlanted < this.nextSeedAt)
      return;

    const elapsedRolls = Math.floor(
      (this.elapsedSincePlanted - this.nextSeedAt) / TREE_SEED_ROLL_SECONDS) + 1;
    this.nextSeedAt += elapsedRolls * TREE_SEED_ROLL_SECONDS;

    const cell = this.GetSeedCell();
    if (cell)
      EntityService.Instance.EnqueueSeed(this, cell);
  }

  private GetSeedCell(): Vector3 | null {
    const matureSections = this.sections.filter(section => section.IsMature);
    if (matureSections.length === 0)
      return null;

    if (this.seedCellSource) {
      const candidate = this.seedCellSource();
      return candidate && this.IsValidSeedCell(candidate, matureSections)
        ? candidate
        : null;
    }

    const candidates: Vector3[] = [];
    matureSections.forEach(section => {
      EntityService.Instance.GetSeedCells(section.position, 3, 1).forEach(cell => {
        if (!candidates.some(candidate =>
          candidate.x === cell.x && candidate.y === cell.y))
          candidates.push(cell);
      });
    });
    const available = candidates.filter(cell =>
      this.IsValidSeedCell(cell, matureSections));
    if (available.length === 0)
      return null;
    return available[Math.floor(Math.random() * available.length)];
  }

  private IsValidSeedCell(cell: Vector3, matureSections: Tree[]): boolean {
    return matureSections.some(section => section.IsConnectedToPosition(cell)) &&
      MapService.Instance.CanPlace(cell, 3, 1);
  }

  private EnsureHarvestJob(): void {
    if (this.harvestJob && this.harvestJob.IsCompleted()) {
      JobService.Instance.Remove(this.harvestJob);
      this.harvestJob = null;
    }
    if (this.harvestJob || this.MatureSectionCount < 3)
      return;

    const mature = this.sections.filter(section => section.IsMature);
    const active = mature.filter(section => section.IsHarvesting).length;
    const slots = mature.length - active - 1;
    if (slots <= 0)
      return;

        // CAV-038: only reserve sections with at least one walkable stand cell —
    // reserving unreachable sections churned reserve → skip → re-reserve.
    const selected = this.SortForHarvest(mature.filter(section =>
      section.reservedJobId === null &&
      this.FindStandCell(section) !== null)).slice(0, slots);
    if (selected.length === 0)
      return;

    const jobId = TreeForest.nextHarvestJobId++;
    selected.forEach(section => {
      section.reservedJobId = jobId;
    });
    this.harvestJob = new TreeHarvestJob(
      this, selected.map(section => section.id), jobId);
    JobService.Instance.AddJob(this.harvestJob);
  }

  private SortForHarvest(sections: Tree[]): Tree[] {
    const minX = Math.min(...this.sections.map(section => section.position.x));
    const maxX = Math.max(...this.sections.map(section => section.position.x));
    const minY = Math.min(...this.sections.map(section => section.position.y));
    const maxY = Math.max(...this.sections.map(section => section.position.y));
    const hasXRange = minX !== maxX;
    const hasYRange = minY !== maxY;
    const rank = (section: Tree): number => {
      const xEdge = section.position.x === minX || section.position.x === maxX;
      const yEdge = section.position.y === minY || section.position.y === maxY;
      const corner = hasXRange && hasYRange
        ? xEdge && yEdge
        : hasXRange
          ? xEdge
          : hasYRange
            ? yEdge
            : true;
      const boundary = (hasXRange && xEdge) || (hasYRange && yEdge);
      return corner ? 0 : boundary ? 1 : 2;
    };
    const boundaryDistance = (section: Tree): number => {
      if (!hasXRange && !hasYRange)
        return 0;
      const xDistance = hasXRange
        ? Math.min(section.position.x - minX, maxX - section.position.x)
        : Infinity;
      const yDistance = hasYRange
        ? Math.min(section.position.y - minY, maxY - section.position.y)
        : Infinity;
      return Math.min(xDistance, yDistance);
    };
    return sections.slice().sort((first, second) =>
      rank(first) - rank(second) ||
      boundaryDistance(first) - boundaryDistance(second) ||
      first.position.y - second.position.y ||
      first.position.x - second.position.x);
  }

  private RefreshBoundsAndMeshes(): void {
    this.UpdateBounds();
    if (!this.objectBuilt)
      return;

    this.sections.forEach(section => this.object.remove(section.object));
    this.object.geometry.dispose();
    this.object.geometry = new PlaneGeometry(this.width, this.height);
    this.object.position.set(
      this.position.x + this.width / 2,
      this.position.y + this.height / 2,
      this.position.z);
    this.RebuildSectionMeshes();
  }

  private UpdateBounds(): void {
    if (this.sections.length === 0) {
      this.width = 1;
      this.height = 3;
      return;
    }
    const minX = Math.min(...this.sections.map(section => section.position.x));
    const maxX = Math.max(...this.sections.map(section => section.position.x));
    const minY = Math.min(...this.sections.map(section => section.position.y));
    const maxY = Math.max(...this.sections.map(section => section.position.y));
    this.position.set(minX, minY, this.position.z);
    this.width = maxX - minX + 1;
    this.height = maxY - minY + 3;
  }

  private RebuildSectionMeshes(): void {
    this.sections.forEach(section => {
      const mesh = section.BuildObject();
      section.SetRenderPosition(new Vector3(
        section.position.x + 0.5 - (this.position.x + this.width / 2),
        section.position.y + 1.5 - (this.position.y + this.height / 2),
        0.00001));
      this.object.add(mesh);
    });
  }
}

export { TreeForest };
