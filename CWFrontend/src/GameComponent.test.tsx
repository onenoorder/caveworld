import React from 'react';
import { act, render, screen } from '@testing-library/react';
// Import order matters: services enter the buildings/factories cycle first
// (the established convention; this file also mocks ./World).
import { InteractionService, InventoryService, EntityService, PlacementService } from '_services/index';
import { TextureService } from '_services/TextureService';
import GameComponent from './GameComponent';
import World from './World';
import { IBuilding, SlotView, SlotStatus } from '_buildings/index';
import { ItemIds, DwarfKind, BuildingIds, JobIds } from '_utilities/Enums';
import { IDwarf } from '_dwarfs/index';
import { Vector3 } from 'three';

// CAV-021 test design suite GC: the React chrome shell joins the coverage
// pool (this story modifies it — the booted flag + panel mount). The real
// World boots WebGL, which jsdom cannot provide — `./World` is auto-mocked
// (App.test precedent; the mocked constructor records instances, and the
// prototype methods start/destroy arrive as jest.fn doubles) and
// InteractionService is doubled at the singleton boundary so the panel bridge
// runs against a controllable selection (SPN capture pattern).

jest.mock('./World');

// The capture-capable InteractionService double (same as the SPN suite).
function setupInteractionDouble(initial: IBuilding | IDwarf | null = null) {
  const listeners: Array<(entity: IBuilding | IDwarf | null) => void> = [];
  (InteractionService as any).Instance = {
    selectedEntity: initial,
    RegisterSelectionListener: jest.fn((listener: (entity: IBuilding | IDwarf | null) => void) => {
      listeners.push(listener);
      return () => {
        const index = listeners.indexOf(listener, 0);
        if (index > -1)
          listeners.splice(index, 1);
      };
    }),
  };
  return {
    select: (entity: IBuilding | IDwarf | null) => {
      (InteractionService as any).Instance.selectedEntity = entity;
      for (const listener of listeners)
        listener(entity);
    },
  };
}

function makeBuilding(slots: SlotView[]): IBuilding {
  return {
    position: new Vector3(0, 0, 0),
    object: {} as any,
    height: 3,
    width: 4,
    name: 'MainHouse',
    door: 1,
    buildProgress: 100,
    state: 4,
    inventory: {} as any,
    GetDoorPosition: () => new Vector3(),
    GetLeftCorner: () => new Vector3(),
    GetRightCorner: () => new Vector3(),
    Build: () => undefined,
    IsBuild: () => true,
    // CAV-043 (missed in the merge, repaired during CAV-042 validation): the
    // double must answer the completion question — GetBuildingPanelView calls
    // IsFullyBuilt on every selected building. Same fix SelectionPanel.test's
    // makeBuilding already carries.
    IsFullyBuilt: () => true,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
    Tick: () => undefined,
  } as unknown as IBuilding;
}

function makeDwarf(): IDwarf {
  return {
    position: new Vector3(1, 1, 0),
    object: {} as any,
    height: 1,
    width: 1,
    kind: DwarfKind.RED,
    carriedItem: ItemIds.Stone,
    carriedCount: 3,
    BuildObject: () => ({}) as any,
    Destroy: () => undefined,
    Tick: () => undefined,
  } as unknown as IDwarf;
}

function stubSeams(dwarfs: IDwarf[] = []) {
  (InventoryService as any).Instance = {
    GetBuildingStock: jest.fn(() => [
      { itemType: ItemIds.Planks, count: 20, status: SlotStatus.Partial },
    ]),
    // CAV-017: the gated building strip reads world stock through the hook.
    // Met by default so GC-06's dispatch contract (every icon dispatches when
    // its requirements are met) holds; the gate-specific suites double this
    // per case.
    CountWorldStock: jest.fn(() => 999),
  };
  (EntityService as any).Instance = { dwarfs };
}

describe('GameComponent (GC)', () => {
  beforeEach(() => {
    jest.spyOn(TextureService, 'Setup').mockImplementation(() => {
      (TextureService as any).Instance = {
        SubscribeToLoadProgress: jest.fn(listener => {
          listener({ loaded: 0, total: 0, failures: [] });
          return jest.fn();
        }),
        PreloadTextures: jest.fn(() => Promise.resolve()),
        RetryFailedTextures: jest.fn(() => Promise.resolve()),
        GetLoadProgress: jest.fn(() => ({ loaded: 0, total: 0, failures: [] })),
        Destroy: jest.fn(),
      };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    (InventoryService as any).Instance = undefined;
    (EntityService as any).Instance = undefined;
    (InteractionService as any).Instance = undefined;
    (PlacementService as any).Instance = undefined;
  });

  async function renderReadyGame() {
    const view = render(<GameComponent />);
    await screen.findByAltText('Dig');
    return view;
  }

  it('GC-01: boots the World and renders the toolbar chrome (regression)', async () => {
    // Arrange
    setupInteractionDouble(null);
    stubSeams();
    (PlacementService as any).Instance = { PlaceBuilding: jest.fn(), PlaceJob: jest.fn() };

    // Act
    await renderReadyGame();

    // Assert — the pre-existing chrome is untouched; one World was constructed.
    expect(screen.getByAltText('Dig')).toBeInTheDocument();
    expect(screen.getByAltText('TinyHouse')).toBeInTheDocument();
    expect((World as any).mock.instances).toHaveLength(1);
    expect((World as any).mock.instances[0].start).toHaveBeenCalledTimes(1);
  });

  // CAV-027: boot-path coverage completion — the unmount-before-boot branch
  // (lines 58-59, 81-82), the post-load mounted guard (106-107), and the
  // failure/retry UI path (113-114, 129-131, 142-150). The caches-clearing
  // path (67-71) is covered by GC-07 below; the early-return guards by
  // unmounting mid-load.
  it('GC-07: caches are cleared once before the first boot (jsdom CacheStorage double)', async () => {
    // Arrange — jsdom has no CacheStorage; the component feature-detects it,
    // so a minimal double enables the real clear path.
    const deletes: string[] = [];
    const keys = jest.fn()
      .mockResolvedValueOnce(['cw-assets', 'cw-stale'])
      .mockResolvedValueOnce([]);
    (window as any).caches = {
      keys,
      delete: jest.fn((name: string) => {
        deletes.push(name);
        return Promise.resolve();
      }),
    };
    setupInteractionDouble(null);
    stubSeams();

    // Act
    await renderReadyGame();

    // Assert — both stale caches deleted; the verify pass sees none left.
    expect(deletes).toEqual(['cw-assets', 'cw-stale']);
    expect(keys).toHaveBeenCalledTimes(2);
    delete (window as any).caches;
  });

  it('GC-07b: caches that refuse to clear fail the boot loudly (GC-07 continuation)', async () => {
    // Arrange — the verify pass still sees a stuck cache: clearSiteAssetCache
    // throws, the catch flips to failed with the message.
    (window as any).caches = {
      keys: jest.fn().mockResolvedValue(['cw-stuck']),
      delete: jest.fn().mockResolvedValue(undefined),
    };
    setupInteractionDouble(null);
    stubSeams();

    // Act
    render(<GameComponent />);
    await screen.findByText('Unable to clear site asset caches: cw-stuck');

    // Assert — the failure screen carries the exact message; no World booted.
    expect(screen.getByText('Some game images could not be loaded.')).toBeInTheDocument();
    expect((World as any).mock.instances).toHaveLength(0);
    delete (window as any).caches;
  });

  it('GC-08: a texture-load failure renders the failure screen with the retry path wired', async () => {
    // Arrange — PreloadTextures rejects with one failed texture: the catch
    // flips the phase, and the failure screen renders the message, the
    // failure list entry, and the retry button.
    jest.spyOn(TextureService, 'Setup').mockImplementation(() => {
      (TextureService as any).Instance = {
        SubscribeToLoadProgress: jest.fn(() => jest.fn()),
        PreloadTextures: jest.fn(() => Promise.reject(new Error('texture load exploded'))),
        RetryFailedTextures: jest.fn(() => Promise.resolve()),
        GetLoadProgress: jest.fn(() => ({
          loaded: 0,
          total: 2,
          failures: [{ name: 'cave.png', message: '404' }],
        })),
        Destroy: jest.fn(),
      };
    });
    setupInteractionDouble(null);
    stubSeams();

    // Act
    render(<GameComponent />);
    await screen.findByText('texture load exploded');

    // Assert — the failure UI carries the message, the failed-texture entry
    // (name + message across separate text nodes), and the retry control.
    expect(screen.getByText('Some game images could not be loaded.')).toBeInTheDocument();
    expect(screen.getByText('cave.png')).toBeInTheDocument();
    const failureEntry = screen.getAllByText((_, element) => element?.textContent === 'cave.png: 404');
    expect(failureEntry.length).toBeGreaterThan(0);
    const retry = screen.getByRole('button', { name: /retry/i });
    expect(retry).toBeInTheDocument();

    // Act — the retry click flips back to loading (RetryFailedTextures path).
    (TextureService as any).Instance.RetryFailedTextures = jest.fn(() => Promise.resolve());
    retry.click();
    await screen.findByAltText('Dig');

    // Assert — booted on the retry (the toolbar chrome renders again).
    expect(screen.getByAltText('Dig')).toBeInTheDocument();
  });

  it('GC-09: unmounting mid-load skips the world boot (mounted guards)', async () => {
    // Arrange — caches resolve immediately; PreloadTextures defers. The boot
    // runs normally up to the pending load; unmounting THERE hits the
    // post-load mounted guard (106-107) and the texture-only teardown
    // fallback (58-59) — line 82's guard is covered by the mounted boots.
    (window as any).caches = {
      keys: jest.fn().mockResolvedValue([]),
      delete: jest.fn(() => Promise.resolve()),
    };
    let resolveLoad: (() => void) | null = null;
    jest.spyOn(TextureService, 'Setup').mockImplementation(() => {
      (TextureService as any).Instance = {
        SubscribeToLoadProgress: jest.fn(() => jest.fn()),
        PreloadTextures: jest.fn(() => new Promise<void>(resolve => {
          resolveLoad = () => resolve();
        })),
        RetryFailedTextures: jest.fn(() => Promise.resolve()),
        GetLoadProgress: jest.fn(() => ({ loaded: 0, total: 0, failures: [] })),
        Destroy: jest.fn(),
      };
    });
    setupInteractionDouble(null);
    stubSeams();

    // Act — flush the boot into the pending texture load (cache keys x2,
    // the deletes, the verify pass, Setup, subscribe), unmount mid-load,
    // then let the load settle.
    const { unmount } = render(<GameComponent />);
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
    expect(resolveLoad).not.toBeNull();
    unmount();
    resolveLoad!();
    for (let i = 0; i < 4; i++) {
      await Promise.resolve();
    }

    // Cleanup BEFORE asserting — a failed assertion must never leak the
    // caches double into sibling tests.
    delete (window as any).caches;

    // Assert — no World was ever constructed; teardown used the
    // textureServiceInitialized fallback (line 58-59) instead of world.destroy.
    expect((World as any).mock.instances).toHaveLength(0);
    expect((TextureService as any).Instance.Destroy).toHaveBeenCalled();
  });

  it('GC-09b: unmounting mid-cache-clear aborts before the texture setup (line-82 guard)', async () => {
    // Arrange — the FIRST cache-key read defers (the boot stalls inside the
    // cache clear); later reads resolve immediately (the verify pass).
    // Unmounting while the clear is pending drives the mounted guard between
    // the clear and TextureService.Setup — the boot must return early.
    let firstKeysResolve: ((names: string[]) => void) | null = null;
    const firstKeys = new Promise<string[]>(resolve => {
      firstKeysResolve = resolve;
    });
    let keysCalls = 0;
    (window as any).caches = {
      keys: jest.fn(() => {
        keysCalls++;
        return keysCalls === 1 ? firstKeys : Promise.resolve([]);
      }),
      delete: jest.fn(() => Promise.resolve()),
    };
    const textureSetupSpy = jest.spyOn(TextureService, 'Setup');
    setupInteractionDouble(null);
    stubSeams();

    // Act — flush the boot into the pending key read, unmount, then release.
    const { unmount } = render(<GameComponent />);
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
    }
    unmount();
    firstKeysResolve!([]);
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
    }

    // Cleanup BEFORE asserting — a failed assertion must never leak the
    // caches double into sibling tests.
    delete (window as any).caches;

    // Assert — the cache clear consumed the keys but TextureService.Setup
    // never ran (the line-82 mounted guard returned) and no World booted.
    expect(textureSetupSpy).not.toHaveBeenCalled();
    expect((World as any).mock.instances).toHaveLength(0);
  });

  it('GC-04: the booted flag flips once after componentDidMount (panel layer armed)', async () => {
    // Arrange
    setupInteractionDouble(null);
    stubSeams();

    // Act
    await renderReadyGame();

    // Assert — the World mock was started once; the booted re-render happened
    // without errors (GC-03 asserts the visible outcome of that re-render).
    expect((World as any).mock.instances[0].start).toHaveBeenCalledTimes(1);
  });

  it('GC-02: no selection → the panel is absent from the component tree', async () => {
    // Arrange
    setupInteractionDouble(null);
    stubSeams();

    // Act
    await renderReadyGame();

    // Assert
    expect(screen.queryByTestId('selection-panel')).toBeNull();
  });

  it('GC-03: a selection mounts the panel in the chrome layer', async () => {
    // Arrange
    const { select } = setupInteractionDouble(null);
    stubSeams();

    // Act
    await renderReadyGame();
    act(() => select(makeBuilding([])));

    // Assert
    const panel = screen.getByTestId('selection-panel');
    expect(panel).toHaveAttribute('data-entity-view', 'building');
    expect(screen.getByText('MainHouse')).toBeInTheDocument();
  });

  it('GC-05: unmount destroys the World exactly once', async () => {
    // Arrange
    setupInteractionDouble(null);
    stubSeams();
    const { unmount } = await renderReadyGame();
    const worldInstance = (World as any).mock.instances[0];

    // Act
    unmount();

    // Assert
    expect(worldInstance.destroy).toHaveBeenCalledTimes(1);
  });

  it('GC-06: every toolbar icon dispatches its placement id through the service', async () => {
    // Arrange — one case drives every onClick closure (the gate covers the
    // whole chrome; the per-icon dispatch contract was pinned by App.test).
    const placeBuilding = jest.fn();
    const placeJob = jest.fn();
    (PlacementService as any).Instance = { PlaceBuilding: placeBuilding, PlaceJob: placeJob };
    setupInteractionDouble(null);
    stubSeams();

    // Act + Assert — building icons.
    const buildings: Array<[string, BuildingIds]> = [
      ['Coal Mine', BuildingIds.CoalMine],
      ['Crystal Mine', BuildingIds.CrystalMine],
      ['Gold Mine', BuildingIds.GoldMine],
      ['Iron Mine', BuildingIds.IronMine],
      ['Mithril Mine', BuildingIds.MithrilMine],
      ['TinyHouse', BuildingIds.TinyHouse],
      ['SmallHouse', BuildingIds.SmallHouse],
      ['MediumHouse', BuildingIds.MediumHouse],
      ['BigHouse', BuildingIds.BigHouse],
      ['HugeHouse', BuildingIds.HugeHouse],
      ['SmallStorageHouse', BuildingIds.SmallStorageHouse],
      ['MediumStorageHouse', BuildingIds.MediumStorageHouse],
      ['BigStorageHouse', BuildingIds.BigStorageHouse],
      ['Woodworks', BuildingIds.Woodworks],
      ['Stoneworks', BuildingIds.Stoneworks],
      ['Steelworks', BuildingIds.Steelworks],
      ['Waterworks', BuildingIds.Waterworks],
      ['ToolFactory', BuildingIds.ToolFactory],
      ['CogwheelFactory', BuildingIds.CogwheelFactory],
      ['FoodFactory', BuildingIds.FoodFactory],
      ['CharcoalBurner', BuildingIds.CharcoalBurner],
      ['Laboratory', BuildingIds.Laboratory],
      ['CrystalLoadingstation', BuildingIds.CrystalLoadingstation],
      ['Bamboo', BuildingIds.Bamboo],
      ['Tree', BuildingIds.Tree],
    ];
    await renderReadyGame();
    for (const [alt, id] of buildings) {
      (placeBuilding as jest.Mock).mockClear();
      act(() => screen.getByAltText(alt).click());
      expect(placeBuilding).toHaveBeenCalledWith(id);
    }

    // Act + Assert — job icons.
    for (const [alt, id] of [['Dig', JobIds.Dig], ['Stair', JobIds.Stair]] as Array<[string, JobIds]>) {
      (placeJob as jest.Mock).mockClear();
            act(() => screen.getByAltText(alt).click());
      expect(placeJob).toHaveBeenCalledWith(id);
    }
  });

  it('T-GC-01: the bottom strip lives only inside BuildingMenu (extraction purity)', async () => {
    // Arrange — wait for texture preloading and world startup before asserting
    // the ready-state menu.
    setupInteractionDouble(null);
    stubSeams();
    (PlacementService as any).Instance = { PlaceBuilding: jest.fn(), PlaceJob: jest.fn() };

    // Act
    await renderReadyGame();

    // Assert — the TinyHouse icon appears exactly once and inside the menu.
    const tinyHouse = screen.getAllByAltText('TinyHouse');
    expect(tinyHouse).toHaveLength(1);
    expect(tinyHouse[0].closest('[data-testid="building-menu"]')).not.toBeNull();
    // Every strip icon is owned by BuildingMenu (20 there, none outside).
    expect(screen.getAllByTestId('menu-icon')).toHaveLength(20);
  });

  it('T-GC-02: after startup, BuildingMenu mounts; mines and dig/stair strips remain (R6)', async () => {
    // Arrange
    setupInteractionDouble(null);
    stubSeams();
    (PlacementService as any).Instance = { PlaceBuilding: jest.fn(), PlaceJob: jest.fn() };

    // Act
    await renderReadyGame();

    // Assert — the building menu and the untouched mine/dig/stair strips are
    // present once the world has completed startup.
    expect(screen.getByTestId('building-menu')).toBeInTheDocument();
    expect(screen.getByAltText('Coal Mine')).toBeInTheDocument();
    expect(screen.getByAltText('Mithril Mine')).toBeInTheDocument();
    expect(screen.getByAltText('Dig')).toBeInTheDocument();
    expect(screen.getByAltText('Stair')).toBeInTheDocument();
    // The extracted strip renders the building icons through BuildingMenu.
    expect(screen.getAllByTestId('menu-icon').length).toBe(20);
  });
});
