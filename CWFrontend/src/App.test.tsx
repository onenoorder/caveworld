import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';
import { PlacementService } from '_services/index';
import { BuildingIds } from '_utilities/Enums';

// The real World boots a WebGL renderer, which jsdom cannot provide —
// the app shell test only verifies rendering of the game chrome.
jest.mock('./World');

test('renders the game toolbar', () => {
  render(<App />);
  expect(screen.getByAltText('Dig')).toBeInTheDocument();
});

test('renders five 32x32 mine controls and dispatches mine ids', () => {
  const placeBuilding = jest.fn();
  (PlacementService as any).Instance = { PlaceBuilding: placeBuilding };

  render(<App />);

  const mines = [
    ['Coal Mine', BuildingIds.CoalMine],
    ['Crystal Mine', BuildingIds.CrystalMine],
    ['Gold Mine', BuildingIds.GoldMine],
    ['Iron Mine', BuildingIds.IronMine],
    ['Mithril Mine', BuildingIds.MithrilMine],
  ] as const;

  for (const [alt, id] of mines) {
    const control = screen.getByAltText(alt);
    expect(control).toHaveStyle({ width: '32px', height: '32px' });
    fireEvent.click(control);
    expect(placeBuilding).toHaveBeenCalledWith(id);
  }

  expect(screen.getByAltText('Dig')).toBeInTheDocument();
  expect(screen.getByAltText('Stair')).toBeInTheDocument();
});
