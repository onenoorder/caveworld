import { Texture, TextureLoader } from 'three';

export interface TextureLoadFailure {
  name: string;
  message: string;
}

export interface TextureLoadProgress {
  loaded: number;
  total: number;
  failures: TextureLoadFailure[];
}

class TextureService {
  textures: Map<string, Texture>;
  loaded: Map<string, boolean>;
  texturesMap: string = 'textures/';
  buildingsMap: string = 'buildings/';
  housesMap: string = 'buildings/houses/';
  storagesMap: string = 'buildings/storages/';
  shopsMap: string = 'buildings/shops/';
  entertainmentsMap: string = 'buildings/entertainments/';
  factoriesMap: string = 'buildings/factories/';
  houseNames: string[] = [
    'MainHouse',
    'TinyHouse',
    'SmallHouse',
    'MediumHouse',
    'BigHouse',
    'HugeHouse'
  ];
  storageNames: string[] = [
    'SmallStorageHouse',
    'MediumStorageHouse',
    'BigStorageHouse'
  ];
  shopNames: string[] = ['Supermarket', 'Drugstore'];
  entertainmentNames: string[] = ['Pub', 'Snackbar'];
  factoryNames: string[] = [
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
  bambooMap: string = 'plants/bamboo/';
  treeMap: string = 'plants/tree/';
  minesMap: string = 'buildings/mines/';
  mineConstructionMap: string = 'construction/mines/';
  excavationMaskTexturePrefix: string = 'excavation/ExcavationMask';
  scaffoldTexturePrefix: string = 'construction/Scaffold';
  dwarfsMap: string = 'dwarf/';
  public static Instance: TextureService;
  private failures: Map<string, string>;
  private pendingLoads: Map<string, Promise<void>>;
  private preloadNames: string[];
  private progressListeners: Set<(progress: TextureLoadProgress) => void>;
  private destroyed: boolean;

  private constructor() {
    this.textures = new Map<string, Texture>();
    this.loaded = new Map<string, boolean>();
    this.failures = new Map<string, string>();
    this.pendingLoads = new Map<string, Promise<void>>();
    this.preloadNames = [];
    this.progressListeners = new Set<(progress: TextureLoadProgress) => void>();
    this.destroyed = false;
  }

  public static Setup(reuseExisting: boolean = false) {
    if (TextureService.Instance && reuseExisting && !TextureService.Instance.destroyed)
      return;
    if (TextureService.Instance)
      TextureService.Instance.Destroy();

    TextureService.Instance = new TextureService();
  }

  PreloadTextures(names: string[]): Promise<void> {
    this.preloadNames = Array.from(new Set(names));
    this.notifyProgressListeners();

    return Promise.all(this.preloadNames.map(name => this.loadTexture(name))).then(() => {
      const failures = this.GetLoadProgress().failures;
      if (failures.length > 0) {
        throw new Error(`Failed to load ${failures.length} image(s): ${failures.map(failure => failure.name).join(', ')}`);
      }
    });
  }

  RetryFailedTextures(): Promise<void> {
    this.GetLoadProgress().failures.forEach(({ name }) => {
      this.textures.get(name)?.dispose();
      this.textures.delete(name);
      this.loaded.delete(name);
      this.failures.delete(name);
    });
    return this.PreloadTextures(this.preloadNames);
  }

  GetLoadProgress(): TextureLoadProgress {
    const failures = this.preloadNames
      .filter(name => this.failures.has(name))
      .map(name => ({ name, message: this.failures.get(name) as string }));
    return {
      loaded: this.preloadNames.filter(name => this.loaded.get(name) === true).length,
      total: this.preloadNames.length,
      failures,
    };
  }

  SubscribeToLoadProgress(listener: (progress: TextureLoadProgress) => void): () => void {
    this.progressListeners.add(listener);
    listener(this.GetLoadProgress());
    return () => this.progressListeners.delete(listener);
  }

  private notifyProgressListeners() {
    const progress = this.GetLoadProgress();
    this.progressListeners.forEach(listener => listener(progress));
  }

  private loadTexture(name: string): Promise<void> {
    if (this.loaded.get(name) === true || this.failures.has(name))
      return Promise.resolve();
    const pending = this.pendingLoads.get(name);
    if (pending)
      return pending;

    const url = this.texturesMap + name + '.png';
    this.loaded.set(name, false);

    let resolveLoad: () => void = () => {};
    const loadPromise = new Promise<void>(resolve => {
      resolveLoad = resolve;
    });
    this.pendingLoads.set(name, loadPromise);

    let texture = new Texture();
    try {
      texture = new TextureLoader().load(
        url,
        () => {
          if (this.destroyed) {
            texture.dispose();
            resolveLoad();
            return;
          }
          this.loaded.set(name, true);
          this.failures.delete(name);
          this.pendingLoads.delete(name);
          this.notifyProgressListeners();
          resolveLoad();
        },
        undefined,
        error => {
          if (!this.destroyed) {
            this.loaded.set(name, false);
            this.failures.set(name, this.getLoadError(url, error));
            this.pendingLoads.delete(name);
            this.notifyProgressListeners();
          }
          resolveLoad();
        }
      );
      this.textures.set(name, texture);
    } catch (error) {
      this.textures.set(name, texture);
      this.loaded.set(name, false);
      this.failures.set(name, this.getLoadError(url, error));
      this.pendingLoads.delete(name);
      this.notifyProgressListeners();
      resolveLoad();
    }

    return loadPromise;
  }

  private getLoadError(url: string, error: unknown): string {
    const detail = error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
        ? error.message
        : '';
    return detail ? `${url}: ${detail}` : `Failed to load ${url}`;
  }

  GetTexture(name: string): Texture {
    if (this.textures.has(name)) {
      return this.textures.get(name) as Texture;
    }
    void this.loadTexture(name);
    return this.textures.get(name) as Texture;
  }

  GetBuildingTexture(name: string): Texture {
    const factoryNames = this.factoryNames || [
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
    const factoryName = factoryNames.find(factoryName => name === factoryName || name.startsWith(factoryName));
    if (factoryName)
      return this.GetTexture((this.factoriesMap || 'buildings/factories/') + factoryName + '/' + name);
    const shopNames = this.shopNames || ['Supermarket', 'Drugstore'];
    const shopName = shopNames.find(shopName => name === shopName || name.startsWith(shopName));
    if (shopName)
      return this.GetTexture((this.shopsMap || 'buildings/shops/') + shopName + '/' + name);
    const entertainmentNames = this.entertainmentNames || ['Pub', 'Snackbar'];
    const entertainmentName = entertainmentNames.find(entertainmentName => name === entertainmentName || name.startsWith(entertainmentName));
    if (entertainmentName)
      return this.GetTexture((this.entertainmentsMap || 'buildings/entertainments/') + entertainmentName + '/' + name);
    const storageNames = this.storageNames || [
      'SmallStorageHouse',
      'MediumStorageHouse',
      'BigStorageHouse'
    ];
    const storageName = storageNames.find(storageName => name === storageName || name.startsWith(storageName));
    if (storageName)
      return this.GetTexture((this.storagesMap || 'buildings/storages/') + storageName + '/' + name);
    const houseNames = this.houseNames || [
      'MainHouse',
      'TinyHouse',
      'SmallHouse',
      'MediumHouse',
      'BigHouse',
      'HugeHouse'
    ];
    const houseName = houseNames.find(houseName => name === houseName || name.startsWith(houseName));
    if (houseName)
      return this.GetTexture((this.housesMap || 'buildings/houses/') + houseName + '/' + name);
    const map = name === 'Bamboo' || name.startsWith('Bamboo')
      ? this.bambooMap
      : name === 'Tree' || name.startsWith('Tree')
        ? this.treeMap
        : this.buildingsMap;
    return this.GetTexture(map + name);
  }

  GetMineTexture(name: string): Texture {
    const folders: { [name: string]: string } = {
      Coalmine: 'coalmine',
      Crystalmine: 'crystalmine',
      Goldmine: 'goldmine',
      Ironmine: 'ironmine',
      Mithrilmine: 'mithrilmine'
    };
    const folder = folders[name];
    if (!folder)
      return this.GetBuildingTexture(name);
    const texture = this.GetTexture(this.minesMap + folder + '/' + name);
    (texture as Texture & { colorSpace: string }).colorSpace = 'srgb';
    texture.needsUpdate = true;
    return texture;
  }

  GetMineConstructionTexture(stage: number): Texture {
    return this.GetTexture(this.mineConstructionMap + 'Mine' + stage.toString());
  }

  GetBuildingTextureWithState(name: string, state: number, stateCount: number = 4): Texture {
    if (state === stateCount) {
      return this.GetBuildingTexture(name);
    } else {
      return this.GetBuildingTexture(name + state.toString());
    }
  }

  IsLoaded(name: string): boolean {
    return this.loaded.get(name) || false;
  }

  GetExcavationTexture(number: number): Texture {
    return this.GetTexture(this.excavationMaskTexturePrefix + number.toString());
  }

  IsExcavationLoaded(number: number): boolean {
    return this.loaded.get(this.excavationMaskTexturePrefix + number.toString()) || false;
  }

  GetScaffoldTexture(number: number): Texture {
    return this.GetTexture(this.scaffoldTexturePrefix + number.toString());
  }

  GetDwarfTexture(kind: string, job: string, number: number): Texture {
    return this.GetTexture(this.dwarfsMap + kind + '/' + job + number.toString());
  }

  Destroy() {
    this.destroyed = true;
    this.textures.forEach(texture => {
      texture.dispose();
    });
    this.textures.clear();
    this.loaded.clear();
    this.failures.clear();
    this.pendingLoads.clear();
    this.preloadNames = [];
    this.progressListeners.clear();
  }
}

export { TextureService };