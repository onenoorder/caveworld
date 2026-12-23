import React, { Component } from 'react';
import { PlacementService } from '_services/index';
import World from './World';
import SelectionPanel from './components/Panel/SelectionPanel';
import BuildingMenu from './components/Menu/BuildingMenu';
import { BuildingIds, JobIds } from '_utilities/Enums';

class GameComponent extends Component {
  container: any;
  world: World | null;
  // CAV-021: the selection panel mounts once the services exist — the World
  // constructs them in componentDidMount (after the first render), so one
  // explicit re-render after boot flips the panel on.
  state: { booted: boolean };

  constructor(props: any) {
    super(props);

    this.world = null;
    this.state = { booted: false };
  }

  componentDidMount() {
    this.world = new World(this.container);
    this.world.start();
    this.setState({ booted: true });
  }

  componentWillUnmount() {
    this.world?.destroy();
  }

    render() {
    return (<>
      <div style={{width:"80%", height:"calc(100% - 40px)", position:"absolute"}}
        ref={thisNode => this.container=thisNode}
      />
      {/* CAV-021: selection panel — right strip, mounts only while a
          selection exists (hidden = absence). Read-only view of the sim
          through the InteractionService bridge; the sim never re-renders per
          React state and the panel never writes to services. */}
            {this.state.booted && <SelectionPanel />}
      {/* CAV-017: the gated building strip — mounts once the services exist
          (the SelectionPanel precedent). Mines + dig/stair strips below are
          untouched (zero-requirement types / jobs, out of scope). */}
      {this.state.booted && <BuildingMenu />}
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
    </>);
  }
}

export default GameComponent;