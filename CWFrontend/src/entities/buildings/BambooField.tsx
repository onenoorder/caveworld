import { Material, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { Building } from './Building';
import { Bamboo } from './Bamboo';
import type { IPlant } from './IPlant';
import type { SeedCellSource } from './Plant';
import { BambooHarvestJob } from '_jobs/BambooHarvestJob';
import { EntityService, JobService, MapService } from '_services/index';
import type { IDwarf } from '_entities/dwarfs/index';

const BAMBOO_SEED_WINDOW_SECONDS = (Bamboo.MatureFrame * 60) / 2;
const BAMBOO_SEED_ROLL_SECONDS = 60;

class BambooField extends Building implements IPlant {
  private static nextHarvestJobId: number = 1;

  sections: Bamboo[];
  frameCount: number = Bamboo.FrameCount;
  planted: boolean = false;
  elapsedSincePlanted: number = 0;
  nextSeedAt: number = BAMBOO_SEED_WINDOW_SECONDS;
  seedCellSource?: SeedCellSource;
  private harvestJob: BambooHarvestJob | null = null;
  private absorbedInto: BambooField | null = null;
  private objectBuilt: boolean = false;

  constructor(position: Vector3, seedCellSource?: SeedCellSource) {
    super('Bamboo', position.clone(), 2, 1, 0);
    this.sections = [new Bamboo(position)];
    this.seedCellSource = seedCellSource;
  }

  get frame(): number {
    return this.Resolve().sections[0]?.frame || 0;
  }

  get fullyGrownTills(): number {
    return this.MatureSectionCount;
  }

  get MatureSectionCount(): number {
    return this.Resolve().sections.filter(section => section.IsMature).length;
  }

  get IsAbsorbed(): boolean {
    return this.absorbedInto !== null;
  }

  ResolveField(): BambooField {
    return this.Resolve();
  }

  ContainsCell(x: number, y: number): boolean {
    return this.Resolve().sections.some(section =>
      x >= Math.floor(section.position.x) &&
      x < Math.floor(section.position.x) + 1 &&
      y >= Math.floor(section.position.y) &&
      y < Math.floor(section.position.y) + 2);
  }

  IsBuild(): boolean {
    return this.planted || this.Resolve().planted;
  }

  Plant(): void {
    const field = this.Resolve();
    if (field.planted)
      return;

    field.planted = true;
    field.elapsedSincePlanted = 0;
    field.nextSeedAt = BAMBOO_SEED_WINDOW_SECONDS;
    field.sections.forEach(section => section.Plant());
    field.object.visible = true;
  }

  Seed(cell: Vector3): IPlant {
    this.AddSeededSection(cell);
    return this.Resolve();
  }

  AddSeededSection(position: Vector3): Bamboo {
    const field = this.Resolve();
    const section = new Bamboo(position, true);
    field.sections.push(section);
    field.planted = true;
    field.sections.forEach(item => item.Plant());
    field.object.visible = true;
    field.RefreshBoundsAndMeshes();
    return section;
  }

  Tick(delta: number): void {
    if (this.IsAbsorbed)
      return;

    for (const section of this.sections.slice()) {
      if (section.Tick(delta) &&
          !EntityService.Instance.RemoveBambooSection(this, section.id))
        throw new Error(`Harvested Bamboo section ${section.id} could not be removed from its field`);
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
    const field = this.Resolve();
    const section = field.FindSection(sectionId);
    if (!section)
      throw new Error(`Bamboo section ${sectionId} no longer belongs to its field`);

    // CAV-038: the stand cell must be a walk-graph node. The old fixed
    // section.position + (1,0,0) is often occupied by a connected neighbor
    // section, so pathfinding returned no route and the dwarf livelocked at
    // the wrong spot. Prefer the right side (the historical visual
    // convention), then left, then the cells below/above the 1x2 column.
    const standCell = field.FindStandCell(section);
    if (!standCell)
      throw new Error(`Bamboo section ${sectionId} has no walkable stand cell`);
    return standCell;
  }

  IsConnectedTo(other: BambooField): boolean {
    const left = this.Resolve();
    const right = other.Resolve();
    if (left === right)
      return false;

    return left.sections.some(first =>
      right.sections.some(second => first.IsConnectedTo(second)));
  }

  Absorb(other: BambooField): void {
    const survivor = this.Resolve();
    const absorbed = other.Resolve();
    if (survivor === absorbed)
      return;

    survivor.sections.push(...absorbed.sections);
    if (absorbed.planted)
      survivor.planted = true;
    if (survivor.planted) {
      survivor.sections.forEach(section => section.Plant());
    }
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
    const field = this.Resolve();
    if (field.harvestJob)
      JobService.Instance.Remove(field.harvestJob);
    field.harvestJob = null;
    field.sections.forEach(section => {
      if (!section.IsHarvesting)
        section.CancelReservation();
    });
  }

  RemoveSection(sectionId: number): Bamboo | null {
    const field = this.Resolve();
    const index = field.sections.findIndex(section => section.id === sectionId);
    if (index < 0)
      return null;

    const [section] = field.sections.splice(index, 1);
    field.object.remove(section.object);
    section.Destroy();
    field.RefreshBoundsAndMeshes();
    return section;
  }

  GetLeftCorner(): Vector3 {
    const field = this.Resolve();
    if (field.sections.length === 0)
      return field.position.clone();
    return field.sections.reduce((leftmost, section) =>
      section.position.x < leftmost.position.x ||
      (section.position.x === leftmost.position.x &&
       section.position.y < leftmost.position.y)
        ? section
        : leftmost,
      field.sections[0]).position.clone();
  }

  GetRightCorner(): Vector3 {
    const field = this.Resolve();
    if (field.sections.length === 0)
      return field.position.clone();
    const rightmost = field.sections.reduce((right, section) =>
      section.position.x > right.position.x ? section : right,
      field.sections[0]);
    return rightmost.position.clone();
  }

  BuildObject(): Mesh {
    this.UpdateBounds();
    const geometry = new PlaneGeometry(this.width, this.height);
    const material = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.object = new Mesh(geometry, material);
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

    private Resolve(): BambooField {
    return this.absorbedInto ? this.absorbedInto.Resolve() : this;
  }

  // CAV-038: first adjacent cell of the section's footprint that is a member
  // of the walk graph (probe: MapService.paths.HasPosition). Preference order:
  // right, left, below, above — the walk graph only contains cells freed by
  // MapService.Free, never cells occupied by a plant section.
  private FindStandCell(section: Bamboo): Vector3 | null {
    const base = section.position;
    const candidates = [
      new Vector3(base.x + 1, base.y, 0),
      new Vector3(base.x - 1, base.y, 0),
      new Vector3(base.x, base.y - 1, 0),
      new Vector3(base.x, base.y + 2, 0),
    ];
    for (const candidate of candidates) {
      if (MapService.Instance.paths.HasPosition(candidate))
        return candidate;
    }
    return null;
  }

  private FindSection(sectionId: number): Bamboo | undefined {
    if (this.IsAbsorbed)
      return this.Resolve().FindSection(sectionId);
    return this.sections.find(section => section.id === sectionId);
  }

  private TickSeeding(delta: number): void {
    this.elapsedSincePlanted += delta * Bamboo.GrowthSpeedMultiplier;
    while (this.elapsedSincePlanted >= this.nextSeedAt) {
      this.nextSeedAt += BAMBOO_SEED_ROLL_SECONDS;

      const cell = this.GetSeedCell();
      if (!cell || !MapService.Instance.CanPlace(cell, 2, 1))
        continue;

      EntityService.Instance.EnqueueSeed(this, cell);
    }
  }

  private GetSeedCell(): Vector3 | null {
    const matureSections = this.sections.filter(section => section.IsMature);
    if (matureSections.length === 0)
      return null;

    if (this.seedCellSource)
      return this.FindValidSeedCell([this.seedCellSource()], matureSections);

    const candidates: Vector3[] = [];
    matureSections.forEach(section => {
      EntityService.Instance.GetSeedCells(section.position, 2, 1).forEach(cell => {
        if (!candidates.some(candidate =>
          candidate.x === cell.x && candidate.y === cell.y))
          candidates.push(cell);
      });
    });
    const available = this.FilterValidSeedCells(candidates, matureSections);
    if (available.length === 0)
      return null;
    return available[Math.floor(Math.random() * available.length)];
  }

  private FindValidSeedCell(
    candidates: Array<Vector3 | null>,
    matureSections: Bamboo[]
  ): Vector3 | null {
    const available = this.FilterValidSeedCells(
      candidates.filter((cell): cell is Vector3 => cell !== null),
      matureSections);
    return available[0] || null;
  }

  private FilterValidSeedCells(candidates: Vector3[], matureSections: Bamboo[]): Vector3[] {
    return candidates.filter(cell =>
      matureSections.some(section => section.IsConnectedToPosition(cell)) &&
      MapService.Instance.CanPlace(cell, 2, 1));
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

    const jobId = BambooField.nextHarvestJobId++;
    selected.forEach(section => {
      section.reservedJobId = jobId;
    });
    this.harvestJob = new BambooHarvestJob(
      this, selected.map(section => section.id), jobId);
    JobService.Instance.AddJob(this.harvestJob);
  }

  private SortForHarvest(sections: Bamboo[]): Bamboo[] {
    const minX = Math.min(...this.sections.map(section => section.position.x));
    const maxX = Math.max(...this.sections.map(section => section.position.x));
    const minY = Math.min(...this.sections.map(section => section.position.y));
    const maxY = Math.max(...this.sections.map(section => section.position.y));
    const hasXRange = minX !== maxX;
    const hasYRange = minY !== maxY;
    const rank = (section: Bamboo): number => {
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
    return sections.slice().sort((first, second) =>
      rank(first) - rank(second) ||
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
      this.height = 2;
      return;
    }
    const minX = Math.min(...this.sections.map(section => section.position.x));
    const maxX = Math.max(...this.sections.map(section => section.position.x));
    const minY = Math.min(...this.sections.map(section => section.position.y));
    const maxY = Math.max(...this.sections.map(section => section.position.y));
    this.position.set(minX, minY, this.position.z);
    this.width = maxX - minX + 1;
    this.height = maxY - minY + 2;
  }

  private RebuildSectionMeshes(): void {
    this.sections.forEach(section => {
      const mesh = section.BuildObject();
      section.SetRenderPosition(new Vector3(
        section.position.x + 0.5 - (this.position.x + this.width / 2),
        section.position.y + 1 - (this.position.y + this.height / 2),
        0.00001));
      this.object.add(mesh);
    });
  }
}

export { BambooField };
