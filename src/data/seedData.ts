import type { CitizenReport, CitizenUser, WithdrawalRecord } from '../types/signali';

export const INITIAL_CITIZEN: CitizenUser = {
  fullName: 'Youssef Ben Ali',
  cin: '09481234',
  phone: '22458910',
  trustScore: 94,
  payoutChannel: 'D17',
  payoutDestination: '22458910',
  verified: true,
};

export const INITIAL_BALANCE_TND = 42.0;

export const INITIAL_REPORTS: CitizenReport[] = [
  {
    id: 'SIG-849201',
    category: 'circulation',
    title: 'Stationnement passage piéton',
    location: 'Av. Habib Bourguiba, Tunis',
    gpsCoords: '36.7992° N, 10.1802° E',
    timestamp: 'Aujourd’hui · 11:40',
    licensePlate: '123 TUN 4567',
    status: 'valide',
    totalFineTnd: 60.0,
    citizenRewardTnd: 42.0,
    evidenceImage: '/src/assets/images/tunis_traffic_infraction_1796631914774.jpg',
  },
  {
    id: 'SIG-849155',
    category: 'proprete',
    title: 'Dépôt sauvage de gravats',
    location: 'Rue de Marseille, Lafayette',
    gpsCoords: '36.8065° N, 10.1815° E',
    timestamp: 'Hier · 16:15',
    status: 'en_attente',
    totalFineTnd: 100.0,
    citizenRewardTnd: 70.0,
    evidenceImage: '/src/assets/images/tunis_waste_infraction_1796631914739.jpg',
  },
  {
    id: 'SIG-848902',
    category: 'urbanisme',
    title: 'Empiètement chantier sur trottoir',
    location: 'Rue El Jazira, Médina',
    gpsCoords: '36.7948° N, 10.1729° E',
    timestamp: '04 Déc · 09:20',
    status: 'rejete',
    totalFineTnd: 200.0,
    citizenRewardTnd: 0,
    evidenceImage: '/src/assets/images/tunis_urban_infraction_1796631916138.jpg',
    rejectionReason: 'Autorisation municipale temporaire valide affichée sur site.',
  },
];

export const INITIAL_WITHDRAWALS: WithdrawalRecord[] = [
  {
    id: 'RET-4021',
    amountTnd: 42.0,
    channel: 'D17',
    destination: 'D17 · 22 ••• 910',
    dateLabel: '02 Déc 2026 · 18:04',
    status: 'complete',
    reference: 'TN-D17-908412',
  },
  {
    id: 'RET-3984',
    amountTnd: 70.0,
    channel: 'Flouci',
    destination: 'Flouci · 22 ••• 910',
    dateLabel: '21 Nov 2026 · 10:12',
    status: 'complete',
    reference: 'TN-FLC-774129',
  },
  {
    id: 'RET-3910',
    amountTnd: 140.0,
    channel: 'RIB',
    destination: 'RIB •••• 8841',
    dateLabel: '09 Nov 2026 · 14:47',
    status: 'complete',
    reference: 'TN-RIB-552019',
  },
];
