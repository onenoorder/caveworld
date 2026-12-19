import * as THREE from 'three';
import { MeshBasicMaterial } from 'three';
import { Plant, SeedCellSource, GROWTH_FRAME_SECONDS } from '_buildings/index';
import { IPlant } from '_buildings/index';
import { JobService, InventoryService, TextureService } from '_services/index';
import { ItemIds } from '_utilities/Enums';
import { IDwarf } from '_entities/dwarfs/index';
import { BambooHarvestJob } from '_jobs/index';

const BAMBOO_TILL_LIMIT = 3;
const BAMBOO_ITEMS_PER_TILL = 6;
const BAMBOO_HARVEST_FRAME_SECONDS = 2;
const BAMBOO_POST_HARVEST_GROWTH_DELAY_SECONDS = 5;
const BAMBOO_GROWTH_SPEED_MULTIPLIER = 6;
const BAMBOO_FRAME_COUNT = 33;
const BAMBOO_GROWTH_CYCLE_SECONDS = (BAMBOO_FRAME_COUNT - 1) * GROWTH_FRAME_SECONDS;

interface ActiveHarvest {
  dwarf: IDwarf;
  id: number;
  frame: number;
  elapsed: number;
}

// Bamboo0.png through Bamboo31.png are growth frames, Bamboo.png is mature,
// and Bamboo33.png through Bamboo35.png are the harvest animation.
class Bamboo extends Plant {
  private tillGrowthElapsed: number = 0;
  private tillGrowthCooldown: number = 0;
  private fullGrownTillCount: number = 0;
  private harvestJob: BambooHarvestJob | null = null;
  private activeHarvest: ActiveHarvest | null = null;
  private nextHarvestId: number = 1;
  private completedHarvestId: number = 0;

  constructor(position: THREE.Vector3, seedCellSource?: SeedCellSource) {
    super('Bamboo', position, 2, 1, BAMBOO_FRAME_COUNT, seedCellSource);
    this.growthSpeedMultiplier = BAMBOO_GROWTH_SPEED_MULTIPLIER;
  }

  get fullyGrownTills(): number {
    return this.fullGrownTillCount;
  }

  Plant(): void {
    const wasPlanted = this.planted;
    super.Plant();
    if (!wasPlanted)
      this.tillGrowthElapsed = 0;
  }

  Tick(delta: number): void {
    if (this.activeHarvest) {
      this.TickHarvest(delta);
      return;
    }

    super.Tick(delta);
    if (!this.planted)
      return;

    this.GrowTills(delta);

    if (this.harvestJob && this.harvestJob.IsCompleted())
      this.harvestJob = null;

    if (this.fullGrownTillCount >= BAMBOO_TILL_LIMIT && !this.harvestJob) {
      this.harvestJob = new BambooHarvestJob(this);
      JobService.Instance.AddJob(this.harvestJob);
    }
  }

  TryStartHarvest(dwarf: IDwarf): number | null {
    if (this.activeHarvest ||
        this.frame !== this.frameCount - 1 ||
        this.fullGrownTillCount <= 1 ||
        dwarf.carriedItem !== null ||
        dwarf.carriedCount !== 0)
      return null;

    const id = this.nextHarvestId++;
    this.activeHarvest = { dwarf, id, frame: 33, elapsed: 0 };
    this.ShowHarvestFrame(33);
    return id;
  }

  IsHarvestComplete(id: number): boolean {
    return this.completedHarvestId >= id;
  }

  Seed(cell: THREE.Vector3): IPlant {
    // Seeded plants are planted by definition (architecture D6): visible at
    // frame 0 with growth + seeding running — no dwarf, no PlantingJob.
    const offspring = new Bamboo(cell);
    offspring.Plant();
    return offspring;
  }

  private GrowTills(delta: number): void {
    if (this.fullGrownTillCount >= BAMBOO_TILL_LIMIT)
      return;

    const cooldownDelta = Math.min(this.tillGrowthCooldown, delta);
    this.tillGrowthCooldown -= cooldownDelta;
    this.tillGrowthElapsed +=
      (delta - cooldownDelta) * BAMBOO_GROWTH_SPEED_MULTIPLIER;
    while (this.tillGrowthElapsed >= BAMBOO_GROWTH_CYCLE_SECONDS &&
           this.fullGrownTillCount < BAMBOO_TILL_LIMIT) {
      this.tillGrowthElapsed -= BAMBOO_GROWTH_CYCLE_SECONDS;
      this.fullGrownTillCount++;
    }
  }

  private TickHarvest(delta: number): void {
    const harvest = this.activeHarvest as ActiveHarvest;
    harvest.elapsed += delta;
    if (harvest.elapsed < BAMBOO_HARVEST_FRAME_SECONDS)
      return;

    harvest.elapsed -= BAMBOO_HARVEST_FRAME_SECONDS;
    if (harvest.frame < 35) {
      harvest.frame++;
      this.ShowHarvestFrame(harvest.frame);
      return;
    }

    const reward = InventoryService.Instance.Give(
      harvest.dwarf, ItemIds.Bamboo, BAMBOO_ITEMS_PER_TILL);
    if (reward.accepted !== BAMBOO_ITEMS_PER_TILL) {
      throw new Error(
        `Bamboo harvest ${harvest.id} could not grant all ${BAMBOO_ITEMS_PER_TILL} Bamboo items`);
    }

    this.fullGrownTillCount--;
    this.tillGrowthCooldown = BAMBOO_POST_HARVEST_GROWTH_DELAY_SECONDS;
    this.completedHarvestId = harvest.id;
    this.activeHarvest = null;

    if (this.fullGrownTillCount <= 1) {
      this.tillGrowthElapsed = 0;
      this.ResetGrowth();
    } else {
      this.SetGrowthFrame(this.frameCount - 1);
    }
  }

  private ShowHarvestFrame(frame: number): void {
    (this.object.material as MeshBasicMaterial).map =
      TextureService.Instance.GetBuildingTexture('Bamboo' + frame.toString());
  }
}

export { Bamboo };
