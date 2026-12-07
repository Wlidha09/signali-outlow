import type { AppSection } from '../types/signali';

export interface UxScreenSpec {
  section: AppSection;
  indexLabel: string;
  title: string;
  purpose: string;
  layoutNotes: string;
  keyElements: string[];
}

export const UX_JOURNEY_SPECS: UxScreenSpec[] = [
  {
    section: 'kyc',
    indexLabel: '01 · Authentification & KYC',
    title: 'Identité CIN + OTP SMS + Canal de Retrait',
    purpose: 'Certifier chaque citoyen et sécuriser les versements (70% des amendes validées).',
    layoutNotes: 'Grille 2 colonnes plein cadre : formulaire progressif 3 étapes à gauche, garanties & Trust Score à droite.',
    keyElements: [
      'Numéro de CIN tunisien strictement à 8 chiffres',
      'Téléphone tunisien (+216) + validation OTP SMS à 6 chiffres',
      'Configuration du moyen de retrait : D17, Flouci ou RIB (20 chiffres)',
    ],
  },
  {
    section: 'accueil',
    indexLabel: '02 · Accueil & Portefeuille',
    title: 'Tableau de Bord Citoyen, Wallet & Historique',
    purpose: 'Rendre immédiatement lisibles le solde retirable, le Trust Score, les signalements et les retraits.',
    layoutNotes: 'Hero Wallet Bleu Ardoise + calculateur 70/25/5 en haut ; liste des signalements et historique des retraits côte à côte.',
    keyElements: [
      'Solde Retirable mis en valeur en JetBrains Mono tabulaire + Trust Score /100',
      'CTA direct « Signaler une infraction » + filtre statuts (Validé, En attente, Rejeté)',
      'Historique complet des retraits affiché en direct (montant, date, canal, statut)',
    ],
  },
  {
    section: 'signaler',
    indexLabel: '03 · Parcours de Signalement',
    title: 'Catégories, Caméra Directe & Validation',
    purpose: 'Capturer une preuve certifiée en 3 étapes sans photo par défaut ni import galerie.',
    layoutNotes: 'Barre de progression horizontale 3 étapes + viseur optique plein cadre avec télémétrie GPS/heure.',
    keyElements: [
      '3 catégories : Circulation & Stationnement (OCR), Propreté & Environnement, Urbanisme & Bâtiments',
      'Capteur optique vierge par défaut · zéro import galerie · prise de vue directe',
      'Champ matricule + scan OCR affiché uniquement pour Circulation & Stationnement',
    ],
  },
  {
    section: 'portefeuille',
    indexLabel: '04 · Portefeuille & Retraits',
    title: 'Demande de Retrait & Registre Chronologique',
    purpose: 'Permettre le retrait vers D17, Flouci ou RIB et suivre chaque virement.',
    layoutNotes: 'Formulaire de demande à gauche + tableau chronologique complet des opérations à droite.',
    keyElements: [
      'Sélecteur D17 / Flouci / RIB avec contrôle automatique du format et du solde',
      'Calcul immédiat et mise à jour du solde retirable',
      'Historique détaillé : montant, date, canal, référence et statut (Versé / En cours / Échoué)',
    ],
  },
  {
    section: 'autorites',
    indexLabel: '05 · Espace Autorités',
    title: 'Instruction, Validation (70/5/25) & Rejet Motivé',
    purpose: 'Outiller les agents municipaux pour vérifier les preuves et déclencher les répartitions.',
    layoutNotes: '4 KPI synthétiques en haut, file d’instruction à gauche et panneau de preuve + décision à droite.',
    keyElements: [
      'Visualisation de la photo certifiée, GPS, horodatage et matricule si applicable',
      'Calcul instantané 70% Citoyen / 25% État / 5% Signali à la validation',
      'Rejet impossible sans motif officiel explicite (minimum 5 caractères)',
    ],
  },
];

export const COLOR_TOKENS = [
  {
    name: 'Ardoise Plein Jour',
    token: '--bg-canvas',
    hex: '#F1F5F9',
    usage: 'Toile de fond neutre (60%) — lecture confortable sans éblouissement',
    contrast: '16.8:1 avec Ardoise Nuit',
  },
  {
    name: 'Bleu Ardoise Nuit',
    token: '--surface-slate',
    hex: '#0F172A',
    usage: 'Carte Wallet, calculateur de répartition et barres d’autorité',
    contrast: 'WCAG AAA sur blanc',
  },
  {
    name: 'Blanc Surface Élevée',
    token: '--surface-card',
    hex: '#FFFFFF',
    usage: 'Cartes arrondies (24px) avec ombres douces calibrées',
    contrast: 'Séparation nette sur #F1F5F9',
  },
  {
    name: 'Émeraude Civique',
    token: '--accent-emerald',
    hex: '#059669',
    usage: 'CTA principaux (Signaler, Retirer, Valider) et statut Validé',
    contrast: '4.6:1 texte blanc',
  },
  {
    name: 'Ambre Instruction',
    token: '--status-pending',
    hex: '#B45309',
    usage: 'Statut En attente / Retrait en cours (toujours couplé à une icône)',
    contrast: '5.0:1 sur fond clair',
  },
  {
    name: 'Rubis Rejet',
    token: '--status-rejected',
    hex: '#DC2626',
    usage: 'Statut Rejeté, motif obligatoire et erreurs de validation',
    contrast: '4.8:1 sur blanc',
  },
];

export const DIRECT_CODE_HOME_SNIPPET = `// AccueilWalletDashboard.tsx — Présentation directe plein cadre (sans décor)
export function AccueilWalletDashboard({ user, balanceTnd, reports, withdrawals, onStartReport }) {
  return (
    <div className="max-w-[1380px] mx-auto px-6 py-6 space-y-6">
      {/* Ligne supérieure : Wallet Citoyen + Répartition 70/25/5 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 rounded-3xl bg-gradient-to-br from-[#0F172A] to-[#1E293B] text-white p-6">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>Solde Retirable · Part Citoyenne 70%</span>
            <span className="font-mono text-[#34D399]">Trust Score {user.trustScore}/100</span>
          </div>
          <p className="mt-2 font-mono text-4xl font-bold tabular-nums">
            {balanceTnd.toFixed(2)} TND
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              onClick={onStartReport}
              className="h-12 px-5 rounded-xl bg-[#059669] text-white font-bold text-sm"
            >
              Signaler une infraction
            </button>
          </div>
        </section>

        <section className="lg:col-span-5 rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="text-sm font-bold text-[#0F172A]">Transparence financière</h2>
          <p className="text-xs text-slate-600 mt-1">70% Citoyen · 25% État · 5% Signali</p>
        </section>
      </div>

      {/* Ligne inférieure : Signalements (statuts) + Historique des retraits */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-[#0F172A]">Signalements récents</h2>
          {/* Lignes avec statut Validé / En attente / Rejeté */}
        </section>

        <section className="lg:col-span-5 rounded-3xl bg-white p-6 shadow-sm">
          <h2 className="text-base font-bold text-[#0F172A]">Historique des retraits</h2>
          {/* Montant, date, canal (D17/Flouci/RIB), statut */}
        </section>
      </div>
    </div>
  );
}`;

export const DIRECT_CODE_REPORT_SNIPPET = `// ParcoursSignalementDirect.tsx — Caméra In-App sans photo par défaut ni galerie
export function ParcoursSignalementDirect({ category, captured, onCapture }) {
  const needsPlate = category === 'circulation'; // Uniquement Circulation & Stationnement

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Viseur optique direct plein cadre */}
      <div className="lg:col-span-7 rounded-3xl bg-[#0F172A] text-white p-5">
        {captured ? (
          <img src={liveCaptureUrl} alt="Preuve directe horodatée" className="w-full h-80 object-cover rounded-2xl" />
        ) : (
          <div className="w-full h-80 rounded-2xl border border-white/15 flex flex-col items-center justify-center">
            <p className="font-mono text-xs text-[#34D399]">Capteur prêt · Aucune image par défaut</p>
            <p className="text-xs text-slate-400 mt-1">Import galerie désactivé</p>
          </div>
        )}
        <div className="mt-4 flex items-center justify-between">
          <span className="font-mono text-xs text-slate-300">36.7992° N, 10.1802° E · Direct 14:24</span>
          <button onClick={onCapture} className="h-12 px-5 rounded-xl bg-[#059669] text-white font-bold text-sm">
            Prendre la photo en direct
          </button>
        </div>
      </div>

      {/* Panneau contextuel + Matricule conditionnel */}
      <div className="lg:col-span-5 rounded-3xl bg-white p-6 space-y-4">
        {needsPlate && (
          <div>
            <label className="text-xs font-bold text-[#0F172A]">Matricule OCR (obligatoire)</label>
            <input type="text" placeholder="123 TUN 4567" className="w-full h-11 px-3 rounded-xl border" />
          </div>
        )}
      </div>
    </div>
  );
}`;

export const DIRECT_WIREFRAMES = `[ 01. ACCUEIL PLEIN CADRE — WALLET, SIGNALEMENTS & HISTORIQUE DES RETRAITS ]
+---------------------------------------------------------------------------------+
| Signali | Accueil | Signaler | Portefeuille | Autorités | Design System | [KYC] |
+---------------------------------------------------------------------------------+
|  +------------------------------------------+  +-----------------------------+  |
|  | WALLET CITOYEN (Bleu Ardoise #0F172A)    |  | RÉPARTITION 70% / 25% / 5%  |  |
|  | Solde Retirable : 42.00 TND   Trust 94%  |  | [60 TND] [100 TND] [200 TND]|  |
|  | [ Signaler une infraction ] [ Retirer ]  |  | 42.00 Cit · 15.00 État · 3  |  |
|  +------------------------------------------+  +-----------------------------+  |
|                                                                                 |
|  +------------------------------------------+  +-----------------------------+  |
|  | MES SIGNALEMENTS [Tous|Val.|Att.|Rej.]   |  | HISTORIQUE DES RETRAITS     |  |
|  | > Passage piéton · 123 TUN 4567 [Validé] |  | -42.00 TND · D17    [Versé] |  |
|  | > Gravats Lafayette          [En attente]|  | -70.00 TND · Flouci [Versé] |  |
|  | > Chantier Médina               [Rejeté] |  | -140.00 TND · RIB   [Versé] |  |
|  +------------------------------------------+  +-----------------------------+  |
+---------------------------------------------------------------------------------+

[ 02. PARCOURS DE SIGNALEMENT EN 3 ÉTAPES (PRÉSENTATION DIRECTE) ]
Étape 1 : [ Circulation & Stationnement (OCR) ] [ Propreté & Environnement ] [ Urbanisme & Bâtiments ]
Étape 2 :
+-----------------------------------------------+---------------------------------+
| VISEUR CAMÉRA IN-APP (ZÉRO PHOTO PAR DÉFAUT)  | PARAMÈTRES DE CAPTURE           |
| [ Capteur optique vierge · Zéro galerie     ] | Catégorie : Circulation         |
| GPS: 36.7992°N, 10.1802°E · Direct 14:24      | Matricule + Scan OCR* : [123TUN]|
| [ Prendre la photo en direct ]                | (*Masqué si Propreté/Urbanisme) |
+-----------------------------------------------+---------------------------------+
Étape 3 : Récapitulatif preuve + GPS + part estimée 70% -> [ Envoyer le signalement ]

[ 03. ESPACE DE TRAITEMENT AUTORITÉS ]
+---------------------------------------------------------------------------------+
| À traiter (1) | Validés (1) | Reversé Citoyens (70%): 42 TND | État (25%): 15  |
+-------------------------------+-------------------------------------------------+
| File à instruire              | Inspection Dossier #SIG-849155                  |
| > Gravats · Lafayette [Att.]  | [Photo preuve]  GPS: 36.8065°N · Direct 16:15   |
|   Passage piéton      [Val.]  | Matricule : affiché uniquement si Circulation   |
|   Chantier Médina     [Rej.]  | Amende: [60][100][200] -> 70 Cit / 25 Ét / 5 Pl |
|                               | [ ✓ Valider l'infraction ] [ ✕ Rejeter + motif ]|
+-------------------------------+-------------------------------------------------+`;

export interface AndroidApkArtifact {
  id: string;
  label: string;
  fileName: string;
  summary: string;
  content: string;
}

export const ANDROID_APK_ARTIFACTS: AndroidApkArtifact[] = [
  {
    id: 'cli',
    label: 'Commandes CLI (.apk)',
    fileName: 'README_BUILD_APK.md',
    summary: 'Clé de signature keytool, compilation Debug/Release et test adb',
    content: `# 1. Générer le keystore de signature (Release)
cd mobile_flutter/android
keytool -genkey -v -keystore signali-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias signali-release
cp key.properties.example key.properties

# 2. Compiler l'APK Android (Flutter 3.24+ / Java 17 / Android SDK 34)
cd ..
flutter create . --platforms=android --org tn.signali --project-name signali_mobile
flutter pub get
flutter test

# APK Debug (sans clé de production)
flutter build apk --debug --dart-define=API_BASE_URL=https://api.signali.tn

# APK Release signé (build/app/outputs/flutter-apk/app-release.apk)
flutter build apk --release --dart-define=API_BASE_URL=https://api.signali.tn

# 3. Installer sur smartphone Android ou émulateur
adb devices
adb install -r build/app/outputs/flutter-apk/app-release.apk`,
  },
  {
    id: 'manifest',
    label: 'AndroidManifest.xml',
    fileName: 'AndroidManifest.xml',
    summary: 'Permissions CAMERA + ACCESS_FINE_LOCATION + OCR ML Kit (sans accès galerie)',
    content: `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-feature android:name="android.hardware.camera" android:required="true" />
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />

    <application
        android:label="Signali"
        android:name="\${applicationName}"
        android:icon="@mipmap/ic_launcher"
        android:allowBackup="false"
        android:usesCleartextTraffic="false">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:theme="@style/LaunchTheme"
            android:hardwareAccelerated="true"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <meta-data android:name="flutterEmbedding" android:value="2" />
        <meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="ocr" />
    </application>
</manifest>`,
  },
  {
    id: 'gradle',
    label: 'app/build.gradle',
    fileName: 'build.gradle',
    summary: 'Configuration Gradle minSdk 23 / targetSdk 34 et signature key.properties',
    content: `android {
    namespace = "tn.signali.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "tn.signali.app"
        minSdk = 23
        targetSdk = 34
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    buildTypes {
        release {
            signingConfig keystorePropertiesFile.exists() ? signingConfigs.release : signingConfigs.debug
            minifyEnabled true
            shrinkResources true
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
        }
        debug {
            applicationIdSuffix ".debug"
            debuggable true
        }
    }
}`,
  },
  {
    id: 'pubspec',
    label: 'pubspec.yaml',
    fileName: 'pubspec.yaml',
    summary: 'Packages Flutter : camera, geolocator, google_mlkit_text_recognition, http',
    content: `name: signali_mobile
description: Signali — Application citoyenne tunisienne (70% Citoyen / 5% Signali / 25% État).
version: 1.0.0+1

environment:
  sdk: '>=3.4.0 <4.0.0'

dependencies:
  flutter:
    sdk: flutter
  camera: ^0.11.0+2
  geolocator: ^13.0.2
  google_mlkit_text_recognition: ^0.14.0
  http: ^1.2.2
  intl: ^0.19.0
  path: ^1.9.0
  path_provider: ^2.1.5
  permission_handler: ^11.3.1`,
  },
  {
    id: 'workflow',
    label: 'GitHub Actions (.yml)',
    fileName: 'build-signali-apk.yml',
    summary: 'Pipeline CI pour compiler et télécharger le fichier .apk sans SDK local',
    content: `name: Build Signali Android APK
on:
  workflow_dispatch:
  push:
    branches: [ main ]
jobs:
  build-apk:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: mobile_flutter
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'
      - uses: subosito/flutter-action@v2
        with:
          flutter-version: '3.24.5'
      - run: flutter create . --platforms=android --org tn.signali --project-name signali_mobile
      - run: flutter pub get && flutter test
      - run: flutter build apk --release --dart-define=API_BASE_URL=\${{ vars.SIGNALI_API_BASE_URL || 'https://api.signali.tn' }}
      - uses: actions/upload-artifact@v4
        with:
          name: signali-android-apk
          path: mobile_flutter/build/app/outputs/flutter-apk/*.apk`,
  },
];
