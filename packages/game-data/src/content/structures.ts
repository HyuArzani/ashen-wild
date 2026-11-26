import type { StructureDefinition } from '../schemas';

/** 05_GAME_DATA §8. storageSlots and lightRadius are ASSUMPTIONS. */
export const STRUCTURES: readonly StructureDefinition[] = [
  {
    id: 'campfire',
    name: 'Campfire',
    description: 'Cooks food, pushes back the night, and anchors your respawn point.',
    footprint: { width: 2, height: 2 },
    functions: ['cooking', 'light', 'camp_anchor', 'crafting_station'],
    station: 'campfire',
    storageSlots: null,
    kitItemId: 'campfire_kit',
    lightRadiusUnits: 160,
  },
  {
    id: 'workbench',
    name: 'Workbench',
    description: 'Unlocks tools, equipment, storage and raft recipes.',
    footprint: { width: 2, height: 2 },
    functions: ['crafting_station'],
    station: 'workbench',
    storageSlots: null,
    kitItemId: 'workbench_kit',
    lightRadiusUnits: null,
  },
  {
    id: 'storage_box',
    name: 'Storage Box',
    description: 'Shared container. Contents persist and are visible to the whole party.',
    footprint: { width: 2, height: 1 },
    functions: ['storage'],
    station: null,
    storageSlots: 16,
    kitItemId: 'storage_box_kit',
    lightRadiusUnits: null,
  },
  {
    id: 'raft_dock',
    name: 'Raft Dock',
    description: 'Shoreline travel point. The party sails from here.',
    footprint: { width: 3, height: 2 },
    functions: ['travel'],
    station: null,
    storageSlots: null,
    kitItemId: 'raft_kit',
    lightRadiusUnits: null,
  },
];
