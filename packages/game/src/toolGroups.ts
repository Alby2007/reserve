import type { BuildTool } from './gameController';

export const TOOL_GROUPS: Array<{ label: string; tools: Array<{ id: BuildTool; label: string }> }> =
  [
    {
      label: 'Build',
      tools: [
        { id: 'foundation', label: 'Foundation' },
        { id: 'floor', label: 'Floor' },
        { id: 'wall', label: 'Wall' },
        { id: 'door', label: 'Door' },
        { id: 'vault-door', label: 'Vault door' },
      ],
    },
    {
      label: 'Remove',
      tools: [
        { id: 'bulldoze', label: 'Bulldoze' },
        { id: 'demolish', label: 'Demolish' },
        { id: 'sell', label: 'Sell' },
      ],
    },
    {
      label: 'Rooms',
      tools: [
        { id: 'room-banking-hall', label: 'Banking hall' },
        { id: 'room-vault', label: 'Vault' },
        { id: 'room-office', label: 'Office' },
        { id: 'room-clear', label: 'Clear' },
      ],
    },
    {
      label: 'Items',
      tools: [
        { id: 'item-teller-counter', label: 'Teller counter' },
        { id: 'item-chair', label: 'Chair' },
        { id: 'item-desk', label: 'Desk' },
        { id: 'item-filing-cabinet', label: 'Filing cabinet' },
        { id: 'item-safe', label: 'Safe' },
      ],
    },
  ];
