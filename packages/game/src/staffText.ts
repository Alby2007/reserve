import type { StaffRole, StaffStatus } from '@reserve/sim';

export function formatStaffStatus(status: StaffStatus, role?: StaffRole): string {
  if (role === 'loan-officer') {
    if (status === 'at-counter') return 'At desk';
    if (status === 'no-counter') return 'No desk';
  }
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

export function formatStaffRole(role: StaffRole): string {
  return role === 'loan-officer' ? 'Loan officer' : 'Teller';
}
