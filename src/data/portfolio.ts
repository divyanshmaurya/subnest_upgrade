// A fictional portfolio of three owned buildings with vacant suites.
import type { Building, Suite } from '../../shared/types';

export const BUILDINGS: Building[] = [
  { id: 'b-corvane', name: 'The Corvane Building', address: '412 Corvane Avenue, New York, NY', submarket: 'Hudson Square', totalSf: 182_000, floors: 16 },
  { id: 'b-tillford', name: 'Tillford Lofts', address: '55 Tillford Street, New York, NY', submarket: 'Flatiron', totalSf: 96_000, floors: 9 },
  { id: 'b-brackett', name: 'Brackett Plaza Tower', address: '1 Brackett Plaza, New York, NY', submarket: 'Midtown', totalSf: 540_000, floors: 30 },
];

export const SUITES: Suite[] = [
  { id: 's-corvane-1400', buildingId: 'b-corvane', suite: '1400', floor: 14, sf: 11_200, askingRent: 72, availableDate: '2027-02-01', features: 'Full floor, south light, pre-built' },
  { id: 's-corvane-602', buildingId: 'b-corvane', suite: '602', floor: 6, sf: 4_800, askingRent: 64, availableDate: '2026-12-01', features: 'Move-in ready, 2 conference rooms' },
  { id: 's-tillford-300', buildingId: 'b-tillford', suite: '300', floor: 3, sf: 9_600, askingRent: 68, availableDate: '2027-04-01', features: 'Loft, 12-foot ceilings' },
  { id: 's-tillford-801', buildingId: 'b-tillford', suite: '801', floor: 8, sf: 2_900, askingRent: 70, availableDate: '2026-12-15', features: 'Pre-built and furnished' },
  { id: 's-brackett-2200', buildingId: 'b-brackett', suite: '2200', floor: 22, sf: 18_000, askingRent: 84, availableDate: '2027-06-01', features: 'Full floor, park views' },
  { id: 's-brackett-1105', buildingId: 'b-brackett', suite: '1105', floor: 11, sf: 6_500, askingRent: 76, availableDate: '2027-01-15', features: 'Partial floor, corner offices' },
];
