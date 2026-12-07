# Signali Mobile Android (.apk) — Guide de Compilation & Signature

Ce dossier contient le projet **Flutter (Dart)** complet pour compiler l'application Android **Signali** (`tn.signali.app`), sans dépendance à la galerie photo (caméra directe obligatoire, GPS en temps réel et OCR ML Kit pour la catégorie *Circulation & Stationnement*).

---

## 1. Prérequis Locaux
- **Flutter SDK** `>= 3.24.x` (avec Dart `>= 3.4.0`)
- **Java JDK 17** (requis par Android Gradle Plugin 8.5+)
- **Android SDK** (`compileSdk 34`, `build-tools 34.0.0`) ou Android Studio

---

## 2. Générer la clé de signature Android (Release uniquement)
Pour un APK signé prêt pour distribution ou Play Store :
```bash
cd mobile_flutter/android
keytool -genkey -v -keystore signali-release.jks \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias signali-release
```
Puis copiez `android/key.properties.example` vers `android/key.properties` et renseignez vos mots de passe (`storePassword`, `keyPassword`, `keyAlias`, `storeFile`).

---

## 3. Compiler l'APK en Local (Debug ou Release)
```bash
cd mobile_flutter

# 1) Initialiser les wrappers Gradle si absents
flutter create . --platforms=android --org tn.signali --project-name signali_mobile

# 2) Télécharger les packages (camera, geolocator, mlkit_text_recognition, http)
flutter pub get

# 3) Lancer les tests métier (70% Citoyen / 5% Signali / 25% État + validations CIN/matricule)
flutter test

# 4) Compiler un APK Debug (test rapide sur téléphone/émulateur)
flutter build apk --debug --dart-define=API_BASE_URL=https://api.signali.tn

# 5) OU compiler l'APK Release signé
flutter build apk --release --dart-define=API_BASE_URL=https://api.signali.tn
```

Les fichiers générés se trouvent dans :
- Debug : `mobile_flutter/build/app/outputs/flutter-apk/app-debug.apk`
- Release : `mobile_flutter/build/app/outputs/flutter-apk/app-release.apk`

---

## 4. Tester sur Émulateur ou Téléphone Android (`adb`)
Activez le **Débogage USB** sur votre smartphone Android, puis exécutez :
```bash
adb devices
adb install -r build/app/outputs/flutter-apk/app-release.apk
```

---

## 5. Compilation Automatique via GitHub Actions (Sans Installer Android SDK en Local)
Le workflow `.github/workflows/build-signali-apk.yml` est déjà inclus dans le dépôt :
1. Poussez ce dépôt sur GitHub (`main`).
2. (Optionnel pour APK signé) Ajoutez les secrets GitHub : `ANDROID_KEYSTORE_BASE64`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_PASSWORD`, `ANDROID_KEY_ALIAS`.
3. Ouvrez **Actions -> Build Signali Android APK -> Run workflow** et téléchargez l'artefact `signali-android-apk` contenant le `.apk` prêt à installer.
