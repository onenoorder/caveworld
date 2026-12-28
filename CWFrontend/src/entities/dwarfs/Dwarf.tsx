import { BufferGeometry, Material, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { IHouse } from '_buildings/houses/index';
import { TextureService } from '_services/index';
import { IDwarf } from '.';
import { IGoal, LifeGoal } from '_goals/index';
import { IJob } from '_jobs/index';
import { DwarfKind } from '_utilities/Enums';
import { CarriedBadge } from './CarriedBadge';

// CAV-026 (architecture D2): fatigue cadence in delta-seconds — the sole time
// source is the per-frame delta (World.tick's THREE.Clock.getDelta). 30
// minutes of accumulated awake time trigger the sleep cycle; the sleep hold
// lasts 1 minute ("30 minutes / 1 minute" are real-time minutes per the
// story's recorded interpretation; a game clock would only change these
// constants). Exported for SleepGoal, the unit suites and the e2e spec;
// re-exported through the dwarfs barrel.
export const SLEEP_INTERVAL = 30 * 60;
export const SLEEP_DURATION = 60;

class Dwarf implements IDwarf {
	position: Vector3;
	object: Mesh<BufferGeometry, Material | Material[]>;
	height: number;
	width: number;
  velocity: Vector3;
  velocityCalculate: Vector3;
	home: IHouse | null;
    speed: Vector3;
	maxSpeed: Vector3;
	direction: Vector3;
	kind: DwarfKind;
  rotation: number;
  goal: IGoal;
	job: IJob | null;
		carriedItem: IDwarf['carriedItem'];
	carriedCount: number;
	badge: CarriedBadge;
		awakeTime: number;
	tired: boolean;
	dugCells: number;

	constructor(position: Vector3, home: IHouse | null, kind: DwarfKind) {
    this.position = position;
    this.position.z = 0.00001;
    this.height = 1;
    this.width = 1;
    this.home = home;
		this.kind = kind;
		this.velocity = new Vector3(0, 0, 0);
		this.velocityCalculate = new Vector3(0, 0, 0);
		this.speed = new Vector3(0.2, 0.1, 0.01);
		this.maxSpeed = new Vector3(0.5, 0.2, 0.01);
		this.direction = new Vector3(0, 0, 0);
    this.object = new Mesh();
    this.rotation = 0;

    // CAV-019 (architecture D1/D7): carried-goods init — plain data, the
    // serializable phase-2 shape. The InventoryService is the only writer;
    // these fields are the read surface.
    this.carriedItem = null;
    this.carriedCount = 0;

        this.badge = new CarriedBadge();

    // CAV-026 (architecture D1): fatigue need state — plain per-dwarf data,
    // the serializable phase-2 shape. Dwarf is the single writer (UpdateNeeds
    // accumulates/evaluates, Wake resets); IDwarf exposes the read surface.
        this.awakeTime = 0;
    this.tired = false;

    // CAV-028 (architecture D4): the completed-dig-cell tally - plain
    // per-dwarf data, the serializable phase-2 shape. DigGoal is the single
    // writer (the once-per-cell completion seam); it starts at 0 and never
    // resets (AC-1 persistence across cells and jobs).
    this.dugCells = 0;

    this.goal = new LifeGoal(this);
    this.job = null;
  }

	BuildObject() {
    const geometry = new PlaneGeometry(this.width, this.height);
    this.object = new Mesh(geometry, this.CreateMaterial());
    this.object.renderOrder = 999;
    this.object.position.x += this.position.x + (this.width / 2);
    this.object.position.y += this.position.y + (this.height / 2);
    // CAV-019 (architecture D8): the badge rides as a child of the dwarf mesh
    // — rigid tracking (UX UD5), cleared with the dwarf mesh on Destroy.
    this.object.add(this.badge.mesh);
    return this.object;
  }

  CreateMaterial(): Material {
    return new MeshBasicMaterial({ 
      map: TextureService.Instance.GetDwarfTexture(this.kind, this.goal.GetName(), this.goal.GetState()), 
      depthTest: false,
      transparent: true
    });
  }

    UpdateNeeds(delta: number) {
    // CAV-026 (architecture D2/D6): accumulate awake time every frame; a
    // dwarf only tires when it has a home to sleep in (null-home guard —
    // a dwarf without a home skips the sleep cycle entirely, AC 7).
    this.awakeTime += delta;
    if (this.awakeTime >= SLEEP_INTERVAL && this.home !== null) {
      this.tired = true;
    }
  }

  Wake() {
    // CAV-026 (architecture D1/D6): SleepGoal calls this at the end of the
    // sleep hold — the interval resets so the next cycle starts fresh (AC 5).
    this.awakeTime = 0;
    this.tired = false;
  }

  Tick(delta: number) {
    this.velocityCalculate = new Vector3(0, 0, 0);
    let acceleration = this.goal.Run(delta);

    this.UpdateNeeds(delta);

    this.velocity.add(acceleration);
    this.position.add(this.velocity.clone().multiply(this.direction).multiply(new Vector3(delta, delta, delta)));

    this.object.position.x = this.position.x + 0.5;
    this.object.position.y = this.position.y + 0.5;
    this.object.position.z = this.position.z;
    (this.object.material as MeshBasicMaterial).map = TextureService.Instance.GetDwarfTexture(this.kind, this.goal.GetName(), this.goal.GetState());

    // CAV-019 (architecture D8): badge dirty-check — read-only over carried
    // state (render layer never writes). SetCount caches glyphs 1..6 and is
    // idempotent for an unchanged count, so a per-frame call is cheap; the
    // visible-vs-hidden swap happens only when the count crosses 0.
    this.badge.SetCount(this.carriedCount);
  }

  Destroy() {
    this.object.clear();
  }
}

export { Dwarf };