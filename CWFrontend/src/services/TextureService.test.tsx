import { TextureService } from '_services/index';
import { Texture, TextureLoader } from 'three';

// CAV-004 T1 (test design 0f67245b): texture naming — the optional
// stateCount generalization must preserve the existing 4-state contract
// (buildings: <Name>0..3.png + <Name>.png) and add the plant contract
// (frame < stateCount -> <Name><frame>.png; frame == stateCount ->
// <Name>.png). Asserted via a boundary double of the loader (TextureService
// itself is on the strategy allow-list).

function makeRecordedService(): { svc: any, requested: string[] } {
  const requested: string[] = [];
  // The class's constructor is private (singleton); reach the real naming
  // logic through the prototype with GetTexture intercepted at the boundary.
  const Svc = TextureService as any;
  const inst = Object.create(Svc.prototype);
  inst.textures = new Map();
  inst.loaded = new Map();
  inst.buildingsMap = 'buildings/';
  inst.housesMap = 'buildings/houses/';
  inst.storagesMap = 'buildings/storages/';
  inst.shopsMap = 'buildings/shops/';
  inst.entertainmentsMap = 'buildings/entertainments/';
  inst.factoriesMap = 'buildings/factories/';
  inst.houseNames = [
    'MainHouse',
    'TinyHouse',
    'SmallHouse',
    'MediumHouse',
    'BigHouse',
    'HugeHouse'
  ];
  inst.storageNames = [
    'SmallStorageHouse',
    'MediumStorageHouse',
    'BigStorageHouse'
  ];
  inst.shopNames = ['Supermarket', 'Drugstore'];
  inst.entertainmentNames = ['Pub', 'Snackbar'];
  inst.factoryNames = [
    'CharcoalBurner',
    'CogwheelFactory',
    'CrystalLoadingstation',
    'FoodFactory',
    'Laboratory',
    'Steelworks',
    'Stoneworks',
    'ToolFactory',
    'Waterworks',
    'Woodworks'
  ];
  inst.bambooMap = 'plants/bamboo/';
  inst.treeMap = 'plants/tree/';
  inst.minesMap = 'buildings/mines/';
  inst.mineConstructionMap = 'construction/mines/';
  inst.GetTexture = (name: string) => {
    requested.push(name);
    return { dispose: jest.fn() } as any;
  };
  return { svc: inst, requested };
}

describe('GetBuildingTextureWithState naming (CAV-004 T1)', () => {
  it('default stateCount 4 preserves the existing building behavior', () => {
    // Arrange
    const { svc, requested } = makeRecordedService();

    // Act
    svc.GetBuildingTextureWithState('TinyHouse', 0);
    svc.GetBuildingTextureWithState('TinyHouse', 1);
    svc.GetBuildingTextureWithState('TinyHouse', 2);
    svc.GetBuildingTextureWithState('TinyHouse', 3);
    svc.GetBuildingTextureWithState('TinyHouse', 4);

    // Assert
    expect(requested).toEqual([
      'buildings/houses/TinyHouse/TinyHouse0',
      'buildings/houses/TinyHouse/TinyHouse1',
      'buildings/houses/TinyHouse/TinyHouse2',
      'buildings/houses/TinyHouse/TinyHouse3',
      'buildings/houses/TinyHouse/TinyHouse',
    ]);
  });

  it('storage houses resolve under the storages folder', () => {
    const { svc, requested } = makeRecordedService();

    svc.GetBuildingTextureWithState('SmallStorageHouse', 0);
    svc.GetBuildingTextureWithState('MediumStorageHouse', 3);
    svc.GetBuildingTextureWithState('BigStorageHouse', 4);
    svc.GetBuildingTextureWithState('Pub', 3);
    svc.GetBuildingTextureWithState('Supermarket', 14);
    svc.GetBuildingTextureWithState('Drugstore', 3);
    svc.GetBuildingTextureWithState('Snackbar', 3);

    expect(requested).toEqual([
      'buildings/storages/SmallStorageHouse/SmallStorageHouse0',
      'buildings/storages/MediumStorageHouse/MediumStorageHouse3',
      'buildings/storages/BigStorageHouse/BigStorageHouse',
      'buildings/entertainments/Pub/Pub3',
      'buildings/shops/Supermarket/Supermarket14',
      'buildings/shops/Drugstore/Drugstore3',
      'buildings/entertainments/Snackbar/Snackbar3',
    ]);
  });

  it('factories resolve under the factories folder', () => {
    const { svc, requested } = makeRecordedService();

    svc.GetBuildingTextureWithState('CharcoalBurner', 15, 15);
    svc.GetBuildingTextureWithState('CogwheelFactory', 0, 15);
    svc.GetBuildingTextureWithState('CrystalLoadingstation', 15, 15);
    svc.GetBuildingTextureWithState('Woodworks', 15, 15);

    expect(requested).toEqual([
      'buildings/factories/CharcoalBurner/CharcoalBurner',
      'buildings/factories/CogwheelFactory/CogwheelFactory0',
      'buildings/factories/CrystalLoadingstation/CrystalLoadingstation',
      'buildings/factories/Woodworks/Woodworks',
    ]);
  });

  it('a plant stateCount maps growth frames to <Name><frame>.png and the mature frame to <Name>.png', () => {
    // Arrange — Bamboo: N = 33 states, stateCount = 32;
    // Tree: 15 growth frames plus the mature image, stateCount = 15.
    const { svc, requested } = makeRecordedService();

    // Act
    svc.GetBuildingTextureWithState('Bamboo', 0, 32);
    svc.GetBuildingTextureWithState('Bamboo', 21, 32);
    svc.GetBuildingTextureWithState('Bamboo', 31, 32);
    svc.GetBuildingTextureWithState('Bamboo', 32, 32);
    svc.GetBuildingTextureWithState('Tree', 0, 15);
    svc.GetBuildingTextureWithState('Tree', 14, 15);
    svc.GetBuildingTextureWithState('Tree', 15, 15);

    // Assert
    expect(requested).toEqual([
      'plants/bamboo/Bamboo0',
      'plants/bamboo/Bamboo21',
      'plants/bamboo/Bamboo31',
      'plants/bamboo/Bamboo',
      'plants/tree/Tree0',
      'plants/tree/Tree14',
      'plants/tree/Tree',
    ]);
  });
});

describe('mine texture naming', () => {
  it('resolves every mine folder and the final type-specific texture', () => {
    const { svc, requested } = makeRecordedService();

    svc.GetMineTexture('Coalmine');
    svc.GetMineTexture('Crystalmine');
    svc.GetMineTexture('Goldmine');
    svc.GetMineTexture('Ironmine');
    svc.GetMineTexture('Mithrilmine');

    expect(requested).toEqual([
      'buildings/mines/coalmine/Coalmine',
      'buildings/mines/crystalmine/Crystalmine',
      'buildings/mines/goldmine/Goldmine',
      'buildings/mines/ironmine/Ironmine',
      'buildings/mines/mithrilmine/Mithrilmine',
    ]);
  });

  it('marks mine artwork as sRGB so rendered colors match the source image', () => {
    const { svc } = makeRecordedService();
    const texture = new Texture();
    svc.GetTexture = jest.fn(() => texture);

    const result = svc.GetMineTexture('Coalmine');

    expect(result).toBe(texture);
    expect((texture as Texture & { colorSpace: string }).colorSpace).toBe('srgb');
    expect(texture.version).toBe(1);
  });

  it('resolves shared Mine0 through Mine5 construction frames', () => {
    const { svc, requested } = makeRecordedService();

    for (let stage = 0; stage <= 5; stage++)
      svc.GetMineConstructionTexture(stage);

    expect(requested).toEqual([
      'construction/mines/Mine0',
      'construction/mines/Mine1',
      'construction/mines/Mine2',
      'construction/mines/Mine3',
      'construction/mines/Mine4',
      'construction/mines/Mine5',
    ]);
  });
});

describe('texture preload progress', () => {
  let requests: Array<{ url: string; succeed: () => void; fail: (error: Error) => void }>;
  let loaderSpy: jest.SpyInstance;

  beforeEach(() => {
    requests = [];
    loaderSpy = jest.spyOn(TextureLoader.prototype, 'load').mockImplementation((url, onLoad, _onProgress, onError) => {
      requests.push({
        url,
        succeed: () => onLoad?.(new Texture()),
        fail: error => onError?.(new ErrorEvent('error', { message: error.message })),
      });
      return new Texture();
    });
    TextureService.Setup();
  });

  afterEach(() => {
    TextureService.Instance.Destroy();
    loaderSpy.mockRestore();
  });

  it('counts unique successful loads and exposes failures until retry succeeds', async () => {
    const service = TextureService.Instance;
    const load = service.PreloadTextures(['first', 'first', 'second']);

    expect(requests.map(request => request.url)).toEqual([
      'textures/first.png',
      'textures/second.png',
    ]);
    expect(service.GetLoadProgress()).toMatchObject({ loaded: 0, total: 2, failures: [] });

    requests[0].succeed();
    requests[1].fail(new Error('404'));
    await expect(load).rejects.toThrow('second');
    expect(service.GetLoadProgress()).toMatchObject({
      loaded: 1,
      total: 2,
      failures: [{ name: 'second', message: 'textures/second.png: 404' }],
    });

    const retry = service.RetryFailedTextures();
    expect(requests).toHaveLength(3);
    requests[2].succeed();
    await expect(retry).resolves.toBeUndefined();
    expect(service.GetLoadProgress()).toMatchObject({ loaded: 2, total: 2, failures: [] });
  });
});
