import { clickCell, seedStorage } from '../support/e2e';

// CAV-023 E2E — goods preparation from storage houses (test design §7):
//   INT-1 (P0): seeded storage → place a TinyHouse → goods drawn exactly →
//               construction starts only after staging.
//   INT-4:      no stock → nothing progresses, prep job stays open →
//               seeding stock releases construction (wait-release proof).
//
// Determinism pattern (selection-panel precedent): clear the boot dwarf and
// park the spawner; the house is placed on the proven buildable strip cell
// (121, 64); storages sit on the 126..133 × 64..65 strip with the dwarf clear
// of their footprints; Bamboo is ItemIds 9, Stone 1 (the enum is not on the
// hook). The TinyHouse needs Bamboo 8 (4 scaffolding + 4 tier) + Stone 4.
const DWARF_CELL = { x: 132, y: 64 };
const PLACEMENT_CELL = { x: 121, y: 64 };
const STORAGE_CELL = { x: 126, y: 64 };
const BAMBOO = 9;
const STONE = 1;

function clearDwarfs(win: any) {
  const service = win.__cw.services.EntityService.Instance;
  service.dwarfs.forEach((d: any) => win.__cw.world.scene.remove(d.object));
  service.dwarfs = [];
  win.__cw.world.spawnService.status = -1000000;
}

function prep(): void {
  cy.visit('/');
  cy.window().then((win: any) => clearDwarfs(win));
}

describe('CAV-023 goods preparation (INT-1, INT-4)', () => {
  // INT-1 (P0, AC-1/AC-2): with stock seeded, the prep cycle draws exactly
  // the requirement from the storage and construction starts only after the
  // goods are staged at the site.
  it('INT-1: stock is drawn exactly and construction starts only after staging', () => {
    prep();

    // Arrange — one built storage holding plenty, one free dwarf nearby.
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, BAMBOO, 40);
    seedStorage(STORAGE_CELL.x + 3, STORAGE_CELL.y, STONE, 20);
    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    // Act — arm the TinyHouse tool and place it on the proven cell.
    cy.get('img[alt="TinyHouse"]').click();
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="TinyHouse"]').click(); // disarm

    // Assert — the site is registered, unbuilt, gated: buildProgress 0.
    cy.window().should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed, 'TinyHouse placed').to.not.be.null;
      expect(placed.name).to.eq('TinyHouse');
      expect(placed.buildProgress).to.eq(0);
    });

    // The prep job rides the queue while the build job is gated.
    cy.window().should((win: any) => {
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const prepJob = jobs.find((job: any) => job.buildJob !== undefined);
      expect(prepJob, 'GoodsPrepJob registered').to.not.be.undefined;
    });

    // AC-1: the storage stock drains by exactly the requirement (Bamboo 8,
    // Stone 4) — nothing more, nothing less. The full haul is 3 out-and-back
    // carry-legs (Bamboo 6+2, Stone 4) at the engine's walk speed (~0.2
    // cells/s, 0.5s per 30° turn step) — ~2 minutes of sim time end to end,
    // so the poll window is sized to the physics, not the CI clock.
    cy.window({ timeout: 240000 }).should((win: any) => {
      const storages = win.__cw.services.EntityService.Instance.buildings.filter(
        (b: any) => b.name === 'SmallStorageHouse'
      );
      const totalBamboo = storages.reduce((sum: number, s: any) => sum + win.__cw.services.InventoryService.Instance.Count(s, BAMBOO), 0);
      const totalStone = storages.reduce((sum: number, s: any) => sum + win.__cw.services.InventoryService.Instance.Count(s, STONE), 0);
      expect(totalBamboo, 'Bamboo drawn exactly').to.eq(32);
      expect(totalStone, 'Stone drawn exactly').to.eq(16);
    });

    // AC-2: with goods staged, construction starts (buildProgress advances).
    cy.window({ timeout: 240000 }).should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.buildProgress, 'construction started after staging').to.be.greaterThan(0);
    });
  });

  // INT-4 (P1, AC-7): with NO stock, nothing progresses and the prep job
  // stays open (bounded window); seeding stock releases construction.
  it('INT-4: without stock nothing builds; seeding releases the wait', () => {
    prep();

    cy.window().then((win: any) => {
      win.__cw.helpers.addDwarf(DWARF_CELL.x, DWARF_CELL.y);
    });

    // Act — place a house with empty storages everywhere.
    cy.get('img[alt="TinyHouse"]').click();
    clickCell(PLACEMENT_CELL.x, PLACEMENT_CELL.y);
    cy.get('img[alt="TinyHouse"]').click();

    // AC-7 negative, bounded: 3 s of frames — buildProgress must stay 0 and
    // the prep job must remain registered (the dwarf waits in place).
    cy.wait(3000);
    cy.window().should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.buildProgress, 'no progress without materials').to.eq(0);
      const jobs = win.__cw.services.JobService.Instance.jobs as any[];
      const prepJob = jobs.find((job: any) => job.buildJob !== undefined);
      expect(prepJob, 'prep job stays open while stock is missing').to.not.be.undefined;
    });

    // Wait-release: seed the stock; the polls find it and construction starts
    // (same haul-physics window as INT-1: 3 legs, ~2 minutes end to end).
    seedStorage(STORAGE_CELL.x, STORAGE_CELL.y, BAMBOO, 40);
    seedStorage(STORAGE_CELL.x + 3, STORAGE_CELL.y, STONE, 20);

    cy.window({ timeout: 240000 }).should((win: any) => {
      const placed = win.__cw.services.EntityService.Instance.GetEntityAtPosition({ x: PLACEMENT_CELL.x, y: PLACEMENT_CELL.y, z: 0 });
      expect(placed.buildProgress, 'construction starts after stock lands').to.be.greaterThan(0);
    });
  });
});
