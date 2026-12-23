import React, { Component } from 'react';
import { PlacementService } from '_services/index';
import { TextureService } from '_services/TextureService';
import type { TextureLoadProgress } from '_services/TextureService';
import World from './World';
import SelectionPanel from './components/Panel/SelectionPanel';
import { BuildingIds, JobIds } from '_utilities/Enums';
import { startupTextureNames } from './services/startupTextureNames';

type StartupPhase = 'clearing' | 'loading' | 'failed' | 'ready';

interface GameComponentState {
  phase: StartupPhase;
  progress: TextureLoadProgress;
  error: string | null;
}

const EMPTY_PROGRESS: TextureLoadProgress = {
  loaded: 0,
  total: 0,
  failures: [],
};

class GameComponent extends Component<{}, GameComponentState> {
  container: any;
  world: World | null;
  private mounted: boolean;
  private cacheCleared: boolean;
  private textureServiceInitialized: boolean;
  private unsubscribeProgress: (() => void) | null;

  constructor(props: any) {
    super(props);

    this.world = null;
    this.mounted = false;
    this.cacheCleared = false;
    this.textureServiceInitialized = false;
    this.unsubscribeProgress = null;
    this.state = {
      phase: 'clearing',
      progress: EMPTY_PROGRESS,
      error: null,
    };
  }

  componentDidMount() {
    this.mounted = true;
    void this.startGame(false);
  }

  componentWillUnmount() {
    this.mounted = false;
    this.unsubscribeProgress?.();
    if (this.world) {
      this.world.destroy();
    } else if (this.textureServiceInitialized) {
      TextureService.Instance.Destroy();
    }
  }

  private async clearSiteAssetCache() {
    if (!('caches' in window))
      return;

    const cacheNames = await window.caches.keys();
    await Promise.all(cacheNames.map(cacheName => window.caches.delete(cacheName)));
    const remainingCaches = await window.caches.keys();
    if (remainingCaches.length > 0)
      throw new Error(`Unable to clear site asset caches: ${remainingCaches.join(', ')}`);
  }

  private async startGame(retry: boolean) {
    this.setState({ phase: 'clearing', error: null });
    try {
      if (!this.cacheCleared) {
        await this.clearSiteAssetCache();
        this.cacheCleared = true;
      }
      if (!this.mounted)
        return;

      if (!this.textureServiceInitialized) {
        TextureService.Setup();
        this.textureServiceInitialized = true;
      }

      const textureService = TextureService.Instance;
      this.unsubscribeProgress?.();
      this.unsubscribeProgress = textureService.SubscribeToLoadProgress(progress => {
        if (this.mounted)
          this.setState({ progress });
      });

      const loading = retry
        ? textureService.RetryFailedTextures()
        : textureService.PreloadTextures(startupTextureNames);
      this.setState({
        phase: 'loading',
        progress: textureService.GetLoadProgress(),
        error: null,
      });
      await loading;

      if (!this.mounted)
        return;

      this.world = new World(this.container);
      this.world.start();
      this.setState({ phase: 'ready' });
    } catch (error) {
      if (this.mounted) {
        this.setState({
          phase: 'failed',
          error: error instanceof Error ? error.message : 'Unable to load the game.',
        });
      }
    }
  }

  private renderLoadingScreen() {
    const { progress, error, phase } = this.state;
    return (
      <main className="loading-screen" aria-busy={phase === 'loading'}>
        <section className="loading-screen__panel" aria-live="polite">
          <h1>Caveworld</h1>
          <p>
            {phase === 'failed'
              ? 'Some game images could not be loaded.'
              : `Loading images: ${progress.loaded} / ${progress.total}`}
          </p>
          <progress
            className="loading-screen__progress"
            max={progress.total || 1}
            value={progress.loaded}
            aria-label="Game image loading progress"
          />
          {progress.failures.length > 0 && (
            <ul className="loading-screen__failures">
              {progress.failures.map(failure => (
                <li key={failure.name}>
                  <strong>{failure.name}</strong>: {failure.message}
                </li>
              ))}
            </ul>
          )}
          {error && <p className="loading-screen__error">{error}</p>}
          {phase === 'failed' && (
            <button type="button" onClick={() => void this.startGame(true)}>
              Retry
            </button>
          )}
        </section>
      </main>
    );
  }

  render() {
    const { phase } = this.state;
    return (<>
      <div style={{width:"80%", height:"calc(100% - 40px)", position:"absolute"}}
        ref={thisNode => this.container=thisNode}
      />
      {phase === 'clearing' ? null : phase === 'ready' ? <>
      <SelectionPanel />
      <div style={{width:"20%", height:"32px", position:"absolute", right:0, bottom:"72px"}}>
        <img style={{width:"32px", height:"32px", float:"left", objectFit:"scale-down"}} alt="Coal Mine" src={"textures/buildings/mines/coalmine/Coalmine.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.CoalMine)} />
        <img style={{width:"32px", height:"32px", float:"left", objectFit:"scale-down"}} alt="Crystal Mine" src={"textures/buildings/mines/crystalmine/Crystalmine.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.CrystalMine)} />
        <img style={{width:"32px", height:"32px", float:"left", objectFit:"scale-down"}} alt="Gold Mine" src={"textures/buildings/mines/goldmine/Goldmine.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.GoldMine)} />
        <img style={{width:"32px", height:"32px", float:"left", objectFit:"scale-down"}} alt="Iron Mine" src={"textures/buildings/mines/ironmine/Ironmine.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.IronMine)} />
        <img style={{width:"32px", height:"32px", float:"left", objectFit:"scale-down"}} alt="Mithril Mine" src={"textures/buildings/mines/mithrilmine/Mithrilmine.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.MithrilMine)} />
      </div>
      <div style={{width:"20%", height:"32px", position:"absolute", right:0, bottom:"40px"}}>
        <img style={{width:"32px", height:"32px", float:"left", objectFit:"scale-down"}} alt="Dig" src={"textures/Dig.png"} onClick={() => PlacementService.Instance.PlaceJob(JobIds.Dig)} />
        <img style={{width:"32px", height:"32px", float:"left", objectFit:"scale-down"}} alt="Stair" src={"textures/Stair.png"} onClick={() => PlacementService.Instance.PlaceJob(JobIds.Stair)} />
      </div>
      <div style={{width:"100%", height:"40px", position:"absolute", bottom:0}}>
        <img style={{width:"40px", height:"40px", float:"left", objectFit:"scale-down"}} alt="TinyHouse" src={"textures/buildings/houses/TinyHouse/TinyHouse.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.TinyHouse)} />
        <img style={{width:"40px", height:"40px", float:"left", objectFit:"scale-down"}} alt="SmallHouse" src={"textures/buildings/houses/SmallHouse/SmallHouse.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.SmallHouse)} />
        <img style={{width:"40px", height:"40px", float:"left", objectFit:"scale-down"}} alt="MediumHouse" src={"textures/buildings/houses/MediumHouse/MediumHouse.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.MediumHouse)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="BigHouse" src={"textures/buildings/houses/BigHouse/BigHouse.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.BigHouse)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="HugeHouse" src={"textures/buildings/houses/HugeHouse/HugeHouse.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.HugeHouse)} />
        <img style={{width:"40px", height:"40px", float:"left", objectFit:"scale-down"}} alt="SmallStorageHouse" src={"textures/buildings/storages/SmallStorageHouse/SmallStorageHouse.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.SmallStorageHouse)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="MediumStorageHouse" src={"textures/buildings/storages/MediumStorageHouse/MediumStorageHouse.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.MediumStorageHouse)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="BigStorageHouse" src={"textures/buildings/storages/BigStorageHouse/BigStorageHouse.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.BigStorageHouse)} />

        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="Woodworks" src={"textures/buildings/factories/Woodworks/Woodworks.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.Woodworks)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="Stoneworks" src={"textures/buildings/factories/Stoneworks/Stoneworks.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.Stoneworks)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="Steelworks" src={"textures/buildings/factories/Steelworks/Steelworks.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.Steelworks)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="Waterworks" src={"textures/buildings/factories/Waterworks/Waterworks.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.Waterworks)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="ToolFactory" src={"textures/buildings/factories/ToolFactory/ToolFactory.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.ToolFactory)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="CogwheelFactory" src={"textures/buildings/factories/CogwheelFactory/CogwheelFactory.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.CogwheelFactory)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="FoodFactory" src={"textures/buildings/factories/FoodFactory/FoodFactory.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.FoodFactory)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="CharcoalBurner" src={"textures/buildings/factories/CharcoalBurner/CharcoalBurner.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.CharcoalBurner)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="Laboratory" src={"textures/buildings/factories/Laboratory/Laboratory.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.Laboratory)} />
        <img style={{width:"60px", height:"40px", float:"left", objectFit:"scale-down"}} alt="CrystalLoadingstation" src={"textures/buildings/factories/CrystalLoadingstation/CrystalLoadingstation.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.CrystalLoadingstation)} />

        <img style={{width:"40px", height:"40px", float:"left", objectFit:"scale-down"}} alt="Bamboo" title="Plant Bamboo" src={"textures/plants/bamboo/Bamboo.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.Bamboo)} />
        <img style={{width:"40px", height:"40px", float:"left", objectFit:"scale-down"}} alt="Tree" title="Plant Tree" src={"textures/plants/tree/Tree.png"} onClick={() => PlacementService.Instance.PlaceBuilding(BuildingIds.Tree)} />
      </div>
      </> : this.renderLoadingScreen()}
    </>);
  }
}

export default GameComponent;