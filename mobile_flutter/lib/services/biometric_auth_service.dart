import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:local_auth/local_auth.dart';

class BiometricCredentials {
  final String identifier;
  final String password;

  const BiometricCredentials({
    required this.identifier,
    required this.password,
  });
}

class BiometricAuthException implements Exception {
  final String message;

  const BiometricAuthException(this.message);

  @override
  String toString() => message;
}

class BiometricAuthService {
  static const String _identifierKey = 'signali_bio_identifier';
  static const String _passwordKey = 'signali_bio_password';

  final LocalAuthentication _localAuth;
  final FlutterSecureStorage _secureStorage;

  BiometricAuthService({
    LocalAuthentication? localAuth,
    FlutterSecureStorage? secureStorage,
  })  : _localAuth = localAuth ?? LocalAuthentication(),
        _secureStorage = secureStorage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
            );

  Future<bool> isBiometricAvailable() async {
    try {
      final supported = await _localAuth.isDeviceSupported();
      final canCheck = await _localAuth.canCheckBiometrics;
      if (!supported || !canCheck) return false;
      final available = await _localAuth.getAvailableBiometrics();
      return available.isNotEmpty;
    } on PlatformException {
      return false;
    } catch (_) {
      return false;
    }
  }

  Future<bool> hasSavedCredentials() async {
    try {
      final identifier = await _secureStorage.read(key: _identifierKey);
      final password = await _secureStorage.read(key: _passwordKey);
      return identifier != null &&
          identifier.isNotEmpty &&
          password != null &&
          password.isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  Future<String?> getSavedIdentifierHint() async {
    try {
      final raw = await _secureStorage.read(key: _identifierKey);
      if (raw == null || raw.isEmpty) return null;
      if (raw.length <= 4) return raw;
      return '•••• ${raw.substring(raw.length - 4)}';
    } catch (_) {
      return null;
    }
  }

  Future<void> enableBiometricLogin({
    required String identifier,
    required String password,
  }) async {
    final available = await isBiometricAvailable();
    if (!available) {
      throw const BiometricAuthException(
        'Capteur d’empreinte digitale indisponible sur cet appareil.',
      );
    }
    try {
      final verified = await _localAuth.authenticate(
        localizedReason:
            'Confirmez votre empreinte digitale pour activer la connexion rapide Signali.',
        options: const AuthenticationOptions(
          biometricOnly: true,
          stickyAuth: true,
        ),
      );
      if (!verified) {
        throw const BiometricAuthException(
          'Authentification biométrique annulée.',
        );
      }
      await _secureStorage.write(key: _identifierKey, value: identifier.trim());
      await _secureStorage.write(key: _passwordKey, value: password);
    } on PlatformException catch (e) {
      throw BiometricAuthException(_mapPlatformError(e));
    }
  }

  Future<BiometricCredentials> authenticateAndReadCredentials() async {
    final hasCreds = await hasSavedCredentials();
    if (!hasCreds) {
      throw const BiometricAuthException(
        'Aucune empreinte enregistrée. Connectez-vous d’abord avec votre mot de passe.',
      );
    }
    try {
      final verified = await _localAuth.authenticate(
        localizedReason:
            'Utilisez votre empreinte digitale pour vous connecter à Signali.',
        options: const AuthenticationOptions(
          biometricOnly: true,
          stickyAuth: true,
        ),
      );
      if (!verified) {
        throw const BiometricAuthException('Vérification biométrique annulée.');
      }
      final identifier = await _secureStorage.read(key: _identifierKey);
      final password = await _secureStorage.read(key: _passwordKey);
      if (identifier == null ||
          identifier.isEmpty ||
          password == null ||
          password.isEmpty) {
        throw const BiometricAuthException(
          'Identifiants sécurisés introuvables. Reconnectez-vous par mot de passe.',
        );
      }
      return BiometricCredentials(identifier: identifier, password: password);
    } on PlatformException catch (e) {
      throw BiometricAuthException(_mapPlatformError(e));
    }
  }

  Future<void> clearCredentials() async {
    try {
      await _secureStorage.delete(key: _identifierKey);
      await _secureStorage.delete(key: _passwordKey);
    } catch (_) {
      // ignore secure storage cleanup errors
    }
  }

  String _mapPlatformError(PlatformException e) {
    switch (e.code) {
      case 'NotAvailable':
        return 'Biométrie non disponible sur cet appareil.';
      case 'NotEnrolled':
        return 'Aucune empreinte digitale enregistrée dans les réglages du téléphone.';
      case 'LockedOut':
      case 'PermanentlyLockedOut':
        return 'Capteur biométrique temporairement verrouillé. Utilisez votre mot de passe.';
      default:
        return e.message ?? 'Échec de la vérification biométrique.';
    }
  }
}
