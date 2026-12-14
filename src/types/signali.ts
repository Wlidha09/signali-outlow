export type InfractionCategory = 'circulation' | 'proprete' | 'urbanisme';

export type ReportStatus = 'en_attente' | 'valide' | 'rejete';

export type PayoutChannel = 'D17' | 'Flouci' | 'RIB';

export type WithdrawalStatus = 'complete' | 'en_cours' | 'echoue';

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
  cinPhotosVerified?: boolean;
  cinPhotosCapturedAt?: string;
}

export interface CitizenReport {
  id: string;
  category: InfractionCategory;
  subCategory?: string;
  title: string;
  location: string;
  gpsCoords: string;
  timestamp: string;
  licensePlate?: string;
  status: ReportStatus;
  totalFineTnd: number;
  citizenRewardTnd: number;
  evidenceImage: string;
  rejectionReason?: string;
}

export interface WithdrawalRecord {
  id: string;
  amountTnd: number;
  channel: PayoutChannel;
  destination: string;
  dateLabel: string;
  status: WithdrawalStatus;
  reference: string;
}
