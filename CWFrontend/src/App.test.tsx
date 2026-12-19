import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Texture, TextureLoader } from 'three';
import App from './App';
import { PlacementService } from '_services/index';
import { BuildingIds } from '_utilities/Enums';

// The real World boots a WebGL renderer, which jsdom cannot provide —
// the app shell test only verifies rendering of the game chrome.
jest.mock('./World');
jest.mock('./services/startupTextureNames', () => ({ startupTextureNames: ['test-image'] }));

beforeEach(() => {
  jest.spyOn(TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    const texture = new Texture();
    onLoad?.(texture);
    return texture;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('renders the game toolbar after startup images load', async () => {
  render(<App />);
  await waitFor(() => expect(screen.getByAltText('Dig')).toBeInTheDocument());
});

test('keeps the game hidden until all startup images load', async () => {
  let finishLoading: (() => void) | undefined;
  jest.spyOn(TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    const texture = new Texture();
    finishLoading = () => onLoad?.(texture);
    return texture;
  });

  render(<App />);
  await waitFor(() => expect(screen.getByText('Loading images: 0 / 1')).toBeInTheDocument());
  expect(screen.queryByAltText('Dig')).not.toBeInTheDocument();

  finishLoading?.();
  await waitFor(() => expect(screen.getByAltText('Dig')).toBeInTheDocument());
});

test('renders five 32x32 mine controls and dispatches mine ids', async () => {
  const placeBuilding = jest.fn();
  (PlacementService as any).Instance = { PlaceBuilding: placeBuilding };

  render(<App />);
  await waitFor(() => expect(screen.getByAltText('Dig')).toBeInTheDocument());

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
