import { IBuilding } from '_buildings/index';
import { IDwarf } from '_dwarfs/index';
import { SlotView, IInventory } from '_buildings/inventory/IInventory';
import { ItemIds, DwarfKind } from '_utilities/Enums';
import { EntityService, InventoryService, JobService } from '_services/index';
import { IConstruction } from '_constructions/index';
import { IJob } from '_jobs/index';
import { CountItem, GoodsRequirement, SCAFFOLD_BAMBOO_PER_CELL } from '_buildings/inventory/ConstructionGoodsConfig';

// CAV-021 (architecture D5/D6): pure view-model mapping for the selection
// panel. Data-in/data-out — no React, no Three.js, no state. Every value is
// read through the existing service seams (GetBuildingStock, the CAV-019
// carried fields, EntityService.dwarfs) and never re-derived here: slot status
// already arrives projected from the seam (CAV-020 S1), stacking rules stay
// upstream, and the panel components render exactly this shape.

export interface BuildingPanelView {
  name: string;
  state: number;
  // CAV-043: the building's own completion answer (IsFullyBuilt) — the
  // projection ASKS the family, it never re-derives "built" from a raw
  // state number (mines complete at state 6, not the base state 4).
  isBuilt: boolean;
  slots: SlotView[];
  isHouse?: boolean;
  residents?: string[];
  residentLabels?: string[];
  // CAV-034 (architecture D5): the On/Off projection. canToggle is the
  // FAMILY check (isMine || isFactory — never a recipe lookup, so the
  // inert Gold/Crystal/Mithril mines keep their control); isOperational
  // reads the live flag with the ?? true default for flag-less doubles.
    canToggle?: boolean;
  isOperational?: boolean;
  // CAV-042: the workers projection (read-only). showWorkers is the FAMILY
  // gate (factory, mine, planted plant); workers lists the dwarfs currently
  // ASSIGNED to the building's jobs (Job.dwarfs rosters — the Factory.workers
  // array is dormant by design and is never read). [] under the gate means
  // the explicit "No workers" empty state, never a hidden section.
  showWorkers: boolean;
  workers: string[];
  // CAV-042: the construction-goods projection (read-only). One row per
  // requirement line while the building is under construction and its
  // BuildingConstructionJob carries ≥ 1 requirement; null once built
  // (IsFullyBuilt), with no job, or with zero requirements (MainHouse,
  // plants) — the section disappears when the reason to show it is gone.
  constructionGoods: ConstructionGoodView[] | null;
}

// CAV-042: one goods-progress line — displayed math mirrors the staging gate
// (BuildingConstructionJob.AreGoodsStaged) so the panel can never claim
// "delivered" while the gate says unstaged. missing is clamped at 0
// (the GoodsPrepJob.CreateShortfall precedent).
export interface ConstructionGoodView {
  itemName: string;
  delivered: number;
  required: number;
  missing: number;
}

export interface DwarfPanelView {
  kind: DwarfKind;
  kindLabel: string;
  // Position in EntityService.dwarfs — the header renders `${kindLabel} #${index + 1}`
  // (UX design; the registry is stable today, no dwarf removal exists).
  index: number;
    hasCarriedContract: boolean;
  carriedItem: ItemIds | null;
  carriedCount: number;
  homeName?: string | null;
  // CAV-033: the dwarf's current goal and job. goalLabel includes the active
  // composite-goal path after the life-cycle root; job is null when the dwarf
  // holds no job — the mapper
  // projects the explicit 'Idle' / 'None' fallbacks and the component
  // renders them as plain states, never invented entities.
  goalLabel: string;
  jobLabel: string;
}

export type DwarfJobTarget = IBuilding | IConstruction;

const KIND_LABELS: Record<DwarfKind, string> = {
  [DwarfKind.RED]: 'Red Dwarf',
  [DwarfKind.GREEN]: 'Green Dwarf',
  [DwarfKind.BLUE]: 'Blue Dwarf',
};

export function GetBuildingPanelView(building: IBuilding): BuildingPanelView {
  const isHouse = 'residence' in building;
  const residents = isHouse
    ? (building as IBuilding & { residence: IDwarf[] }).residence.map(dwarf => {
        const index = EntityService.Instance.dwarfs.indexOf(dwarf);
        return `${KIND_LABELS[dwarf.kind]}${index >= 0 ? ` #${index + 1}` : ''}`;
      })
    : [];

    return {
    name: building.name,
    state: building.state,
    // CAV-043: ASK the building instead of guessing from the state number.
    // The panel layer holds no family branching; a family with a different
    // completion state overrides IsFullyBuilt and this projection (and the
    // panel) never change.
    isBuilt: building.IsFullyBuilt(),
    slots: InventoryService.Instance.GetBuildingStock(building),
    isHouse,
    residents,
    residentLabels: residents,
    // CAV-034 (architecture D5): the toggle projection — family-based
    // visibility, live operational state. The panel components render
    // exactly this shape; the write path goes through SetBuildingOperational
    // below (the ONE write seam).
        canToggle: building.isMine === true || building.isFactory === true,
    isOperational: building.isOperational ?? true,
    // CAV-042: the two new read-only projections — data-in/data-out over the
    // established service seams (JobService.jobs, the job-owned staging,
    // EntityService.dwarfs / constructions), rendered verbatim by the panel.
    showWorkers: IsWorkerBuilding(building),
    workers: GetBuildingWorkers(building),
    constructionGoods: GetBuildingConstructionGoods(building),
  };
}

// CAV-042: the workers FAMILY gate — factories and mines by marker (the
// canToggle register), plants only once PLANTED ('planted' in building
// mirrors EntityService.IsPlant; planting is the plant's construction phase,
// so the section stays hidden until the plant exists).
function IsWorkerBuilding(building: IBuilding): boolean {
  return building.isFactory === true ||
    building.isMine === true ||
    ('planted' in building && (building as { planted: boolean }).planted === true);
}

// CAV-042: the worker labels — the Residents mapping applied to job rosters:
// `${KIND_LABELS[kind]} #${registryIndex + 1}`. Dwarfs are collected in scan
// order (JobService.jobs order, then job.dwarfs roster order) and deduped
// (one physical dwarf never occupies two rows), so rows are stable across
// the 100 ms polls.
export function GetBuildingWorkers(building: IBuilding): string[] {
  const workers: string[] = [];
  const seen = new Set<IDwarf>();
  // Defensive pre-boot read (the GetDwarfJobTarget register): the panel can
  // derive before JobService.Setup, and an absent Instance maps to no jobs.
  const jobs = JobService.Instance?.jobs ?? [];

  for (const job of jobs) {
    if (JobTargetsBuilding(job, building) && !IsConstructionOrPrepJob(job)) {
      for (const dwarf of job.dwarfs) {
        if (!seen.has(dwarf)) {
          seen.add(dwarf);
          workers.push(GetWorkerLabel(dwarf));
        }
      }
    }
  }

  return workers;
}

// CAV-042: the goods rows — one per requirement line, order = the job's
// requirements order verbatim (never re-sorted between polls). The gate is
// the building's own completion answer (CAV-043): mines complete at state 6,
// so the story's intent "hidden once built" rides IsFullyBuilt, not a raw
// state number. Displays nothing when there is nothing to track.
export function GetBuildingConstructionGoods(building: IBuilding): ConstructionGoodView[] | null {
  if (building.IsFullyBuilt()) {
    return null;
  }

  const buildJob = FindBuildingConstructionJob(building);
  if (!buildJob) {
    return null;
  }

  // Zero-requirement jobs (MainHouse, plants) and unconfigured types have no
  // goods story — the projection returns null, exactly AreGoodsStaged's
  // vacuous-true shape.
  if (buildJob.requirements.length === 0) {
    return null;
  }

  return buildJob.requirements.map(requirement => ProjectGoodsLine(buildJob, requirement));
}

// The per-line display math — a byte-mirror of AreGoodsStaged
// (BuildingConstructionJob.tsx): the scaffold share (SCAFFOLD_BAMBOO_PER_CELL
// × width × height, CAV-041) leaves the requirement the moment it is
// consumed, so the displayed missing count stays stable across the
// scaffold→construct transition even though both displayed numbers shrink.
function ProjectGoodsLine(
  buildJob: ConstructionJobWithGoods,
  requirement: GoodsRequirement,
): ConstructionGoodView {
  const scaffoldBamboo = buildJob.scaffoldGoodsConsumed && requirement.itemType === ItemIds.Bamboo
    ? SCAFFOLD_BAMBOO_PER_CELL * buildJob.building.width * buildJob.building.height
    : 0;
  const required = requirement.count - scaffoldBamboo;
  const delivered = CountItem(buildJob.staging, requirement.itemType);
  return {
    itemName: ItemIds[requirement.itemType],
    delivered,
    required,
    missing: Math.max(0, required - delivered),
  };
}

// The reverse target scan — the mirror direction of GetDwarfJobTarget. The
// target-property set is closed per story_context (verified 2027-01-01):
// building (ProductionJob/BuildingConstructionJob), buildJob?.building
// (GoodsPrepJob), plant (PlantingJob), forest (TreeHarvestJob), field
// (BambooHarvestJob); no other job types exist.
function JobTargetsBuilding(job: IJob, building: IBuilding): boolean {
  const jobWithTarget = job as typeof job & {
    building?: IBuilding;
    buildJob?: { building?: IBuilding };
    plant?: IBuilding;
    forest?: IBuilding;
    field?: IBuilding;
  };
  return jobWithTarget.building === building ||
    jobWithTarget.buildJob?.building === building ||
    jobWithTarget.plant === building ||
    jobWithTarget.forest === building ||
    jobWithTarget.field === building;
}

// CAV-042 (test design R2): construction-site workers are OUT of scope — the
// story covers factories/plants staffing, not builders/scaffolders. Marker
// exclusion keeps BuildingConstructionJob (staging + requirements) and
// GoodsPrepJob (buildJob) out of the workers scan while their target props
// still resolve for the goods lookup.
function IsConstructionOrPrepJob(job: IJob): boolean {
  return 'staging' in job || 'buildJob' in job;
}

// The registry-index label convention — identical to the house Residents
// mapping in GetBuildingPanelView.
function GetWorkerLabel(dwarf: IDwarf): string {
  const index = EntityService.Instance.dwarfs.indexOf(dwarf);
  return `${KIND_LABELS[dwarf.kind]}${index >= 0 ? ` #${index + 1}` : ''}`;
}

// The building's construction job: preferred lookup is the public JobService
// queue (job.building + staging marker disambiguates it from the building's
// ProductionJob); the fallback is the constructions registry reverse lookup —
// the GetDwarfJobTarget precedent — covering the window before registration
// or after removal from the queue.
type ConstructionJobWithGoods = {
  building: IBuilding;
  requirements: GoodsRequirement[];
  staging: IInventory;
  scaffoldGoodsConsumed: boolean;
};

function FindBuildingConstructionJob(building: IBuilding): ConstructionJobWithGoods | null {
  // Defensive pre-boot reads (the GetDwarfJobTarget register): an absent
  // service singleton contributes no candidates on either lookup path.
  const jobs = JobService.Instance?.jobs ?? [];
  const queued = jobs.find(job =>
    (job as { building?: IBuilding }).building === building && 'staging' in job) as
    ConstructionJobWithGoods | undefined;
  if (queued) {
    return queued;
  }

  const entityService = EntityService.Instance;
  const construction = entityService?.constructions?.find(
    item => (item.job as { building?: IBuilding }).building === building) as
    { job: ConstructionJobWithGoods } | undefined;
  return construction?.job ?? null;
}

// CAV-034 (architecture D5): the single write seam for the panel layer —
// the deliberate, one-extension of CAV-021's display-only panel contract.
// Pure data-in/data-out: no React, no service imports, the service layer
// stays React-free and the panel components stay render-thin. Safe no-op
// on flag-less IBuilding doubles (the defensive `?.` read-shape mirrored
// on the write side).
export function SetBuildingOperational(building: IBuilding, on: boolean): void {
  building.SetOperational?.(on);
}

export function GetDwarfPanelView(dwarf: IDwarf): DwarfPanelView {
  // D6: read the CAV-019 carried-goods contract defensively — when the fields
  // are absent the view reports the empty-handed data shape (the component
  // renders the explicit Empty-handed state); when they are present the guard
  // passes and this module needs zero changes. No parallel fields, no defaults.
  const hasCarriedContract = 'carriedItem' in dwarf && 'carriedCount' in dwarf;

  return {
    kind: dwarf.kind,
    kindLabel: KIND_LABELS[dwarf.kind],
    index: EntityService.Instance.dwarfs.indexOf(dwarf),
    hasCarriedContract,
        carriedItem: hasCarriedContract ? dwarf.carriedItem : null,
    carriedCount: hasCarriedContract ? dwarf.carriedCount : 0,
    homeName: dwarf.home?.name ?? null,
    // CAV-033: prefer the composite path when available; simple goal doubles
    // and non-composite goals retain the existing GetName() behavior.
    goalLabel: dwarf.goal && 'GetGoalPath' in dwarf.goal && typeof dwarf.goal.GetGoalPath === 'function'
      ? dwarf.goal.GetGoalPath()
      : dwarf.goal?.GetName() ?? 'Idle',
    jobLabel: dwarf.job?.name ?? 'None',
  };
}

export function GetDwarfJobTarget(dwarf: IDwarf): DwarfJobTarget | null {
  const job = dwarf.job;
  if (!job) return null;

  const jobWithTarget = job as typeof job & {
    building?: IBuilding;
    buildJob?: { building?: IBuilding };
    plant?: IBuilding;
    forest?: IBuilding;
    field?: IBuilding;
  };
  const building = jobWithTarget.building
    ?? jobWithTarget.buildJob?.building
    ?? jobWithTarget.plant
    ?? jobWithTarget.forest
    ?? jobWithTarget.field;
  if (building) return building;

  const entityService = EntityService.Instance;
  const construction = entityService?.constructions?.find(item => item.job === job);
  if (construction) return construction;

  return entityService?.buildings?.find(item =>
    item.position.x === job.position.x && item.position.y === job.position.y,
  ) ?? null;
}
