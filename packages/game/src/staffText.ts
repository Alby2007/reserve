import type { StaffStatus } from '@reserve/sim';

export function formatStaffStatus(status: StaffStatus): string {
  const labels: Record<StaffStatus, string> = {
    'walking-in': 'Walking in',
    'at-counter': 'At counter',
    'no-counter': 'No counter',
    leaving: 'Leaving',
    'off-shift': 'Off shift',
    unpaid: 'Not paid',
  };
  return labels[status];
}
