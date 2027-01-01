import { clickCell, seedStorage } from '../support/e2e';

// CAV-034 shared helpers for the operational-toggle spec family.
//
// WHY A FAMILY (2027-01-01): the five e2e cases lived in ONE spec file, so the
// compose per-spec loop gave them one shared Electron session — and under the
// software-GL workaround that session degrades run-long (CAV-034, 2026-12-31:
// "one session degrades run-long under software GL; fresh process boots in
// under 80 s"). The degradation showed up WITHIN the spec: E1 (first test,
// freshest session) passed every window while E2..E7 — starved of world ticks
// by the accumulating GPU damage — stalled their construction/production arcs.
//
// WHY SERVICE-SEAM INPUT + A SIM PUMP (2027-01-01): this host's Electron GPU
// process also crashes MID-TEST (`GPU process exited ... exit_code=512`). A
// crashed session stops scheduling RAF, so canvas mouse events are never
// consumed and World.tick never runs — every RAF-dependent step hangs
// (hover gates frozen, construction arcs stalled). But the crash only kills
// the RENDER loop: the JS thread, the DOM, and every service singleton keep
// working. So the family drives the game the way the unit suites do
// (Woodworks.test drives `Tick(0.016)` — injected-delta determinism is the
// project's documented pattern):
//   arm     : the real DOM toolbar click (React onClick — RAF-free)
//   place   : PlacementService.TryBuild (the exact function Mouse.Click
//             routes to; factory → prerequisites → TryAddBuilding is all
//             production code — only mouse→cell routing is bypassed, which is
//             CAV-002/CAV-021 coverage, not this story's)
//   select  : InteractionService.Select (synchronous notify → panel mounts)
//   simulate: pumpTicks/pumpUntil advance EntityService.Tick — the same
//             delta-driven entry point World.tick calls — so the FULL
//             construction arc (goods staging → scaffolding → build) and the
//             production cycle proceed deterministically, simulated seconds
//             per wall-millisecond, regardless of the renderer's fate.
// Assertions are UNCHANGED in meaning: the panel DOM, the assignment gate,
// the freeze/resume semantics, the family visibility.

// ItemIds literals (the enum is not on the __cw hook): Log = 10, Planks = 0.
export const LOG = 10;
export const PLANKS = 0;

// Boot plateau geometry (stoneworks-production precedent, probed against the
// live boot layout): the y=64 corridor runs x105..116 with the MainHouse at
// x117..120, so the 3x5 Woodworks sits at the corridor's left end at (107,64).
// The 2-wide storage goes to (114,64) (the stoneworks spec's proven storage
// cell) and the seeded dwarf to (123,64) (proven corridor cell right of the
// MainHouse).
export const DWARF_CELL = { x: 123, y: 64 };
export const PLACEMENT_CELL = { x: 107, y: 64 };
export const STORAGE_CELL = { x: 114, y: 64 };

export function clearDwarfs(win: any) {
  const service = win.__cw.services.EntityService.Instance;
  service.dwarfs.forEach((d: any) => win.__cw.world.scene.remove(d.object));
  service.dwarfs = [];
  win.__cw.world.spawnService.status = -1000000;
}

export function prep(): void {
  cy.visit('/');
  cy.window().then((win: any) => clearDwarfs(win));
}

// Arm the Woodworks tool through the REAL toolbar, place through the
// production TryBuild chain, disarm through the same toggle the toolbar's
// second click uses. No canvas events, no RAF dependency.
export function placeWoodworks(): void {
  cy.get('img[alt="Woodworks"]').click();
  cy.window().should((win: any) => {
    expect(win.__cw.services.PlacementService.Instance.placementPreview.buildingId, 'Woodworks tool armed').to.be.greaterThan(0);
  });
  cy.window().then((win: any) => {
    // TryBuild clones the position (BuildingFactory.Build), so hand it a
    // real THREE.Vector3 — cloned from the preview's own position and
    // pointed at the proven cell.
    const position = win.__cw.services.PlacementService.Instance.placementPreview.position.clone();
    position.set(PLACEMENT_CELL.x, PLACEMENT_CELL.y, 0);
    win.__cw.services.PlacementService.Instance.TryBuild(position);
    // Disarm (the toolbar's second click toggles the tool off).
    win.__cw.services.PlacementService.Instance.PlaceBuilding(
      win.__cw.services.PlacementService.Instance.placementPreview.buildingId,
    );
  });
  cy.window().should((win: any) => {
    const placed = placedEntity(win);
    expect(placed, 'Woodworks placed on the proven cell').to.not.be.null;
  });
}

// Select the building through the selection service (synchronous notify →
// the panel mounts through React, which does not need RAF) and wait for the
// Working row (the row exists for family buildings at ANY build state — UD2).
export function selectWorkingRow(): void {
  cy.window().then((win: any) => {
    const placed = placedEntity(win);
    expect(placed, 'building present for selection').to.not.be.null;
    win.__cw.services.InteractionService.Instance.Select(placed);
  });
  cy.window({ timeout: 60000 }).should((win: any) => {
    const panel = win.document.querySelector('[data-testid="selection-panel"]');
    expect(panel, 'panel mounted').to.not.be.null;
    expect(panel.querySelector('[data-testid="operational-row"]'), 'Working row present').to.not.be.null;
  });
}

export function placedEntity(win: any): any {
  return win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
}

// Find the site's ProductionJob by SHAPE, not constructor.name: the compose
// container serves the minified production bundle, where class names are
// mangled — a name-based match never fires there (this exact predicate is why
// the CAV-027 woodworks spec is known master-debt in containers). Duck-typing
// is the repo's own dispatch convention ("jobs dispatch by shape"; the
// ProductionJob duck-typed read precedent): the ProductionJob is the only job
// carrying BOTH `building` (this site) and a `recipe`.
export function productionJobOf(win: any): any {
  const placed = placedEntity(win);
  const jobs = win.__cw.services.JobService.Instance.jobs as any[];
  return jobs.find((job: any) => (job as any).building === placed && (job as any).recipe !== undefined);
}

export function planksIn(win: any, building: any): number {
  return win.__cw.services.InventoryService.Instance.Count(building, PLANKS);
}

// Advance the simulation by `seconds` of SIMULATED time in small delta steps
// — exactly what World.tick does per RAF frame. RAF merely calls this; under
// a crashed GPU process it stops, so the specs pump it themselves. 0.05 s
// steps mirror frame-scale integration for walking/turn goals.
export function pumpTicks(seconds: number, step: number = 0.05): void {
  cy.window().then((win: any) => {
    const service = win.__cw.services.EntityService.Instance;
    for (let elapsed = 0; elapsed < seconds; elapsed += step) {
      service.Tick(step);
    }
  });
}

// Pump in chunks until `condition` holds or `maxSeconds` of simulated time
// pass. Returns the simulated seconds consumed; on exhaustion it throws with
// a rich world-state dump (placement, buildings, jobs, dwarf) so a boot-map
// or goods-chain divergence pinpoints itself instead of cascading.
export function pumpUntil(description: string, maxSeconds: number, condition: (win: any) => boolean, step: number = 0.05): Cypress.Chainable<number> {
  let consumed = 0;
  return cy.window().then((win: any) => {
    const service = win.__cw.services.EntityService.Instance;
    while (!condition(win)) {
      service.Tick(step);
      consumed += step;
      if (consumed >= maxSeconds) {
        const placed = placedEntity(win);
        const jobs = win.__cw.services.JobService.Instance.jobs as any[];
        const dump = {
          condition: description,
          simulatedSeconds: consumed,
          placedEntity: placed ? { name: placed.name, state: placed.state, buildProgress: placed.buildProgress, isOperational: (placed as any).isOperational } : null,
          buildings: win.__cw.services.EntityService.Instance.buildings.map((b: any) => b.name),
          jobs: jobs.map((job: any) => ({
            kind: job.constructor.name,
            name: job.name,
            dwarfs: job.dwarfs.length,
            dwarfsLimit: job.dwarfsLimit,
            full: job.IsFull(),
            completed: job.IsCompleted(),
            canAssign: (() => { try { return job.CanAssign(win.__cw.services.EntityService.Instance.dwarfs[0]); } catch { return 'n/a'; } })(),
          })),
          dwarf: win.__cw.services.EntityService.Instance.dwarfs.length
            ? (() => {
                const d = win.__cw.services.EntityService.Instance.dwarfs[0];
                return {
                  position: { x: d.position.x, y: d.position.y },
                  job: d.job ? d.job.constructor.name : null,
                  goal: d.goal ? d.goal.GetName() : null,
                  tired: d.tired,
                };
              })()
            : null,
        };
        throw new Error(`pumpUntil exhausted after ${consumed}s of simulated time: ${description}\n${JSON.stringify(dump, null, 2)}`);
      }
    }
    return consumed;
  });
}

// The full production arc: goods staged (Bamboo 21 + Stone 6 + Planks 6 for
// the 'bigger' tier — hauled trip-by-trip from the boot MainHouse by up to 2
// prep dwarfs), scaffolding placed, the 3x5 build accumulated, the
// ProductionJob registered at state 4, one worker assigned, input hauled from
// the seeded storage, first planks processed (30 s per log). The unit-tested
// seeds and the real-time specs' 4-minute windows all point at several
// thousand simulated seconds for the whole chain — cheap at pump speed.
export function pumpToProductionStarted(): void {
  pumpUntil('production started (built + assigned + first planks)', 8000, (win: any) => {
    const job = productionJobOf(win);
    return job !== undefined
      && job.dwarfs.length === 1
      && planksIn(win, placedEntity(win)) > 0;
  });
  cy.window({ timeout: 60000 }).should((win: any) => {
    const job = productionJobOf(win);
    expect(job, 'production job registered').to.not.be.undefined;
    expect(job.dwarfs, 'worker assigned').to.have.length(1);
    expect(planksIn(win, placedEntity(win)), 'production started').to.be.greaterThan(0);
  });
}

export { clickCell, seedStorage };
