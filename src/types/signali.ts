export type InfractionCategory = 'circulation' | 'proprete' | 'urbanisme';

export type ReportStatus = 'en_attente' | 'valide' | 'rejete';

export type PayoutChannel = 'D17' | 'Flouci' | 'RIB';

export type WithdrawalStatus = 'complete' | 'en_cours' | 'echoue';

export type EvidenceMediaType = 'image' | 'video';

export type AppSection =
  | 'accueil'
  | 'signaler'
  | 'portefeuille'
  | 'kyc'
  | 'autorites'
  | 'design_system';

export type ReportStep = 'category' | 'camera' | 'confirm';

export type DesktopSpecTab =
  | 'design_system'
  | 'parcours_ux'
  | 'code_wireframes'
  | 'android_apk';

export interface CitizenUser {
  id?: string;
  uid?: string;
  firebaseUid?: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  birthPlace?: string;
  address?: string;
  cin: string;
  phone: string;
  trustScore: number;
  payoutChannel: PayoutChannel;
  payoutDestination: string;
  verified: boolean;
  balanceTnd?: number;
  cinRectoPath?: string;
  cinVersoPath?: string;
  cinRectoUrl?: string;
  cinVersoUrl?: string;
  cinPhotosVerified?: boolean;
  cinPhotosCapturedAt?: string;
}

export interface CitizenReport {
  id: string;
  citizenId?: string;
  category: InfractionCategory;
  subCategory?: string;
  title: string;
  location: string;
  gpsCoords: string;
  timestamp: string;
  licensePlate?: string;
  note?: string;
  status: ReportStatus;
  totalFineTnd: number;
  citizenRewardTnd: number;
  evidenceStoragePath?: string;
  evidenceImage: string;
  evidenceMediaType?: EvidenceMediaType;
  rejectionReason?: string;
}

export interface ReportComment {
  id: string;
  reportId: string;
  authorUid: string;
  authorRole: 'citizen' | 'authority';
  authorLabel: string;
  body: string;
  createdAtLabel?: string;
}

export interface WithdrawalRecord {
  id: string;
  citizenId?: string;
  amountTnd: number;
  channel: PayoutChannel;
  destination: string;
  dateLabel: string;
  status: WithdrawalStatus;
  reference: string;
}
