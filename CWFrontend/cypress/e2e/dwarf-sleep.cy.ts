// CAV-026 E2E — the visible dwarf sleep cycle (test design E2E-01..04, D9).
//
// The game renders into an opaque WebGL canvas; all assertions go through the
// app-bundle debug hook (`window.__cw`), never spec-side game-module imports
// (second module graph problem — see cypress/support/e2e.ts header).
//
// Drive pattern (resolved open decision #1 / R11): tiredness is driven through
// the public surface — one `dwarf.UpdateNeeds(SLEEP_INTERVAL)` call in the SAME
// synchronous tick as the addDwarf seed, so LifeGoal's first WhatsNext already
// sees the tired dwarf (a later drive would race the started wander: the tired
// branch only engages when the current goal stack drains). Numeric literals
// stand in for the constants (no game-module imports).
//
// Waits (no cy.wait race assertions): convergence and wake use `.should`
// retry windows with explicit generous timeouts against the live frame loop;
// the hold sampling window (3 s) is far below the 60 s sleep duration.

const HOUSE = { x: 117, y: 64 };
// The MainHouse door cell: house position +1.5 floored (production SpawnService
// spawns here; the boot house is at (117, 64) per the WorldRuntime layout).
const DOOR_CELL = { x: 118, y: 64 };
// A walkable boot strip cell a few cells left of the door (map is freed
// x 114..123 on row 64 — see the selection-panel spec's footprint notes).
const AWAY_CELL = { x: 114, y: 64 };
const SLEEP_INTERVAL = 1800;

// Clear every dwarf and park the spawner (hover-footprint/selection-panel
// precedent): the seeded dwarf is the only one, and it cannot be replaced
// mid-test by a boot spawn.
function clearDwarfs(win: any) {
  const service = win.__cw.services.EntityService.Instance;
  service.dwarfs.forEach((d: any) => win.__cw.world.scene.remove(d.object));
  service.dwarfs = [];
  win.__cw.world.spawnService.status = -1000000;
}

// Seed a homed dwarf at (x, y) and drive it tired in the same tick.
function seedTiredDwarf(x: number, y: number) {
  let dwarf: any = null;
  cy.window().then((win: any) => {
    clearDwarfs(win);
    dwarf = win.__cw.helpers.addDwarf(x, y);
    dwarf.UpdateNeeds(SLEEP_INTERVAL);
  });
  return () => dwarf;
}

// E2E-01 (AC 1, 2): the seed helper homes the dwarf — production parity (D9).
describe('E2E-01: a seeded dwarf has a home and is registered in its residence', () => {
  it('addDwarf assigns the boot MainHouse and populates the residence', () => {
    cy.visit('/');

    cy.window().then((win: any) => {
      clearDwarfs(win);
      const dwarf = win.__cw.helpers.addDwarf(DOOR_CELL.x, DOOR_CELL.y);

      expect(dwarf.home, 'dwarf home is the boot MainHouse').to.eq(win.__cw.world.runtime.mainHouse);
      expect(win.__cw.world.runtime.mainHouse.residence, 'residence contains the dwarf').to.include(dwarf);
    });
  });
});

// E2E-02 (AC 3, 8): the tired dwarf walks home and stays put for the sleep
// window — converge on the exact door cell (the walk snaps to its target),
// then a 3 s hold sampling window with an unchanged position.
describe('E2E-02: a tired dwarf goes home and stays there for the sleep window', () => {
  it('walks to the door cell and freezes in place', () => {
    cy.visit('/');
    const getDwarf = seedTiredDwarf(AWAY_CELL.x, AWAY_CELL.y);

    // Converge: generous bounded window for the walk (turn cadence + seek
    // velocity put the ~4-cell walk well under 90 s). The walk SNAPS to the
    // exact door cell on completion (WalkGoal zeroes velocity and clones the
    // target into position), so converge tight: a ±0.5 band admits a
    // mid-walk poll and lets the sampling window below start before the walk
    // has finished — the flake this spec originally shipped with.
    cy.window({ timeout: 90000 }).should((win: any) => {
      const dwarf = getDwarf();
      expect(dwarf.position.x, 'dwarf x converged to the door cell').to.be.closeTo(DOOR_CELL.x, 0.05);
      expect(dwarf.position.y, 'dwarf y converged to the door cell').to.be.closeTo(DOOR_CELL.y, 0.05);
    });

    // Sampling window: hold — the position must not change at all.
    let sampleX: number | null = null;
    let sampleY: number | null = null;
    cy.window().then((win: any) => {
      const dwarf = getDwarf();
      sampleX = dwarf.position.x;
      sampleY = dwarf.position.y;
    });
    cy.wait(3000);
    cy.window().should((win: any) => {
      const dwarf = getDwarf();
      expect(dwarf.position.x, 'dwarf stayed on the door cell during the sleep window').to.eq(sampleX);
      expect(dwarf.position.y, 'dwarf stayed on the door cell during the sleep window').to.eq(sampleY);
      expect(dwarf.tired, 'dwarf is still tired during the sleep window').to.be.true;
    });
  });
});

// E2E-03 (AC 5, 8): after the 60 s sleep the dwarf wakes, resets its
// interval, and resumes goal activity (leaves the door area again).
describe('E2E-03: after the sleep window the dwarf wakes and resumes moving', () => {
  it('clears tiredness and leaves the door area within a bounded timeout', () => {
    cy.visit('/');
    const getDwarf = seedTiredDwarf(DOOR_CELL.x, DOOR_CELL.y);

    // The dwarf sleeps at the door (seeded on it — no walk needed).
    cy.window({ timeout: 30000 }).should((win: any) => {
      const dwarf = getDwarf();
      expect(dwarf.position.x, 'dwarf holds at the door cell').to.be.closeTo(DOOR_CELL.x, 0.5);
      expect(dwarf.tired, 'dwarf is tired').to.be.true;
    });

    // Bounded wake timeout: hold (60 s) + turn/walk margin — the dwarf must
    // leave the door area (IdleGoal wander / job walk after wake) and its
    // interval must be reset.
    cy.window({ timeout: 120000 }).should((win: any) => {
      const dwarf = getDwarf();
      const left = dwarf.position.x < DOOR_CELL.x - 2 ||
        dwarf.position.x > DOOR_CELL.x + 2 ||
        dwarf.position.y < DOOR_CELL.y - 1 ||
        dwarf.position.y > DOOR_CELL.y + 1;
      expect(left, 'dwarf left the door area after the sleep window').to.be.true;
      expect(dwarf.tired, 'tiredness cleared on wake').to.be.false;
      expect(dwarf.awakeTime, 'awake interval restarted after wake').to.be.lessThan(SLEEP_INTERVAL);
    });
  });
});

// E2E-04 (AC 4): a sleeping dwarf does not acquire a job — the job reference
// stays null across a sampling window while the sleep cycle is engaged.
describe('E2E-04: a sleeping dwarf does not pick up a job', () => {
  it('keeps the job reference null across the sampling window', () => {
    cy.visit('/');
    const getDwarf = seedTiredDwarf(DOOR_CELL.x, DOOR_CELL.y);

    // First observation: the sleep cycle is engaged (boot has no jobs, so
    // the dwarf must be null-jobbed here — it is asleep at its home door).
    cy.window({ timeout: 30000 }).should((win: any) => {
      const dwarf = getDwarf();
      expect(dwarf.tired, 'dwarf is tired').to.be.true;
      expect(dwarf.position.x, 'dwarf holds at the door cell').to.be.closeTo(DOOR_CELL.x, 0.5);
      expect(dwarf.job, 'no job acquired while tired').to.be.null;
    });

    // Sampling window: still null — LifeGoal does not re-enter WhatsNext
    // (and therefore JobService.Find) while the SleepGoal is on the stack.
    cy.wait(2500);
    cy.window().should((win: any) => {
      const dwarf = getDwarf();
      expect(dwarf.tired, 'still tired across the sampling window').to.be.true;
      expect(dwarf.position.x, 'still holding at the door cell').to.be.closeTo(DOOR_CELL.x, 0.5);
      expect(dwarf.job, 'still no job across the sampling window').to.be.null;
    });
  });
});
