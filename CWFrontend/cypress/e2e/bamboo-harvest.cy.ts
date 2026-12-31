import { clickCell, seedStorage } from '../support/e2e';

// CAV-038 E2E — the reported bamboo repro, user-visible: a dense bamboo row
// (a section's right neighbour cell is occupied bamboo) is harvested by a
// dwarf, and the yield reaches the storage. Pre-fix the harvesting dwarf
// targeted the occupied cell to the right of its section and livelocked
// there; post-fix the harvest completes reliably.
//
// Determinism pattern (woodworks/goods-prep precedent): clear the boot dwarf
// and park the spawner; place on the proven buildable strip; seed an empty
// storage on the proven strip cells. Bamboo matures in ~5 real minutes, so
// maturity is forced through the app-bundle hook exactly the way the unit
// suites pin it (frame = MatureFrame = 32) — the story context's sanctioned
// determinism seam. ItemIds literal: Bamboo = 9.
const BAMBOO_CELLS = [
  { x: 121, y: 64 },
  { x: 122, y: 64 },
  { x: 123, y: 64 },
];
const STORAGE_CELL = { x: 126, y: 64 };
const DWARF_CELL = { x: 132, y: 64 };
const BAMBOO_ITEM_ID = 9;

function clearDwarfs(win: any) {
  const service = win.__cw.services.EntityService.Instance;
  service.dwarfs.forEach((d: any) => win.__cw.world.scene.remove(d.object));
  service.dwarfs = [];
  win.__cw.world.spawnService.status = -1000000;
}

function bambooSections(win: any): any[] {
  const fields = win.__cw.services.EntityService.Instance.buildings.filter(
    (b: any) => b.name === 'Bamboo');
  return fields.flatMap((field: any) => field.sections);
}

// Arm → click per plant (placement does not auto-disarm), then disarm.
function placeBambooRow(): void {
  for (const cell of BAMBOO_CELLS) {
    cy.get('img[alt="Bamboo"]').click();
    clickCell(cell.x, cell.y);
  }
  cy.get('img[alt="Bamboo"]').click();
}

describe('CAV-038 bamboo harvest (reported repro)', () => {
  it('E2E-01: a dwarf harvests a mature section of a dense bamboo row and stores 6 Bamboo', () => {
    // Arrange — parked spawner, one free dwarf, an empty storage on the strip.
    cy.visit('/');
    cy.window().then((win: any) => clearDwarfs(win));
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, 'Bamboo', 0);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    // Placement sanity — granular CanPlace inputs so a divergence pinpoints
    // itself (selection-panel precedent): the 1x2 footprint must be buildable.
    cy.window().should((win: any) => {
      const map = win.__cw.services.MapService.Instance;
      for (const cell of BAMBOO_CELLS) {
        expect(map.buildable[cell.x][cell.y], `buildable[${cell.x}][${cell.y}]`).to.eq(true);
        expect(map.buildable[cell.x][cell.y + 1], `buildable[${cell.x}][${cell.y + 1}]`).to.eq(true);
      }
    });

    // Act — plant the dense row (touching sections: every section's right
    // neighbour cell except the last is another bamboo section).
    placeBambooRow();

    cy.window().should((win: any) => {
      expect(bambooSections(win), 'three bamboo sections registered').to.have.length(3);
    });

    // Force maturity through the hook (the unit suites' frame-pinning seam):
    // growth stays capped while the harvest job opens on the next field tick.
    cy.window().then((win: any) => {
      bambooSections(win).forEach((section: any) => {
        section.frame = 32;
        section.growthElapsed = 32 * 60;
      });
    });

    // The field opens its harvest job and a dwarf takes it.
    cy.window({ timeout: 120000 }).should((win: any) => {
      const job = win.__cw.services.JobService.Instance.jobs.find(
        (candidate: any) => candidate.constructor.name === 'BambooHarvestJob');
      expect(job, 'harvest job registered').to.not.be.undefined;
      expect(job.dwarfs.length, 'a dwarf took the job').to.be.greaterThan(0);
    });

    // A section is harvested away and its 6 Bamboo reach the storage — the
    // user-visible proof that the dwarf no longer hangs at the wrong spot.
    cy.window({ timeout: 600000 }).should((win: any) => {
      expect(bambooSections(win).length, 'a section was harvested away').to.be.lessThan(3);

      const storages = win.__cw.services.EntityService.Instance.buildings.filter(
        (b: any) => b.name === 'SmallStorageHouse');
      const stored = storages.reduce(
        (sum: number, storage: any) =>
          sum + win.__cw.services.InventoryService.Instance.Count(storage, BAMBOO_ITEM_ID),
        0);
      expect(stored, 'the harvested Bamboo reached the storage').to.be.at.least(6);
    });
  });
});
