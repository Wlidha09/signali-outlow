import 'dart:async';
import 'package:firebase_auth/firebase_auth.dart';
import '../models/signali_models.dart';

class FirebasePhoneSession {
  final String uid;
  final String phoneNumber;
  final String idToken;

  const FirebasePhoneSession({
    required this.uid,
    required this.phoneNumber,
    required this.idToken,
  });
}

class FirebasePhoneAuthException implements Exception {
  final String code;
  final String message;

  const FirebasePhoneAuthException({
    required this.code,
    required this.message,
  });

  @override
  String toString() => message;
}

class FirebasePhoneAuthService {
  final FirebaseAuth? _injectedAuth;

  FirebasePhoneAuthService({FirebaseAuth? auth}) : _injectedAuth = auth;

  FirebaseAuth get _auth => _injectedAuth ?? FirebaseAuth.instance;

  static String mapFirebaseErrorMessage(FirebaseAuthException e) {
    switch (e.code) {
      case 'invalid-phone-number':
        return 'Numéro de téléphone international invalide (ex. +216 22458910).';
      case 'invalid-verification-code':
        return 'Code OTP à 6 chiffres incorrect. Vérifiez le SMS reçu.';
      case 'session-expired':
      case 'code-expired':
        return 'Ce code SMS a expiré. Demandez un nouvel envoi.';
      case 'too-many-requests':
        return 'Trop de tentatives SMS effectuées. Patientez avant de réessayer.';
      case 'quota-exceeded':
        return 'Quota d’envoi SMS temporairement atteint. Réessayez plus tard.';
      case 'network-request-failed':
        return 'Connexion réseau requise pour contacter Firebase Phone Auth.';
      case 'app-not-authorized':
      case 'missing-client-identifier':
        return 'Empreinte SHA-1/SHA-256 ou google-services.json manquant dans la console Firebase.';
      case 'captcha-check-failed':
        return 'Échec de la vérification reCAPTCHA / Play Integrity.';
      default:
        return e.message ?? 'Échec d’authentification Firebase (${e.code}).';
    }
  }

  /// Lance verifyPhoneNumber et gère verificationCompleted, verificationFailed,
  /// codeSent et codeAutoRetrievalTimeout.
  Future<void> verifyPhoneNumber({
    required String internationalPhone,
    int? forceResendingToken,
    Duration timeout = const Duration(seconds: 60),
    required void Function(String verificationId, int? resendToken) onCodeSent,
    required void Function(FirebasePhoneSession session) onAutoCompleted,
    required void Function(String verificationId) onAutoRetrievalTimeout,
    required void Function(FirebasePhoneAuthException error) onFailed,
  }) async {
    final formatted = SignaliValidators.formatInternationalPhone(internationalPhone);
    if (!SignaliValidators.isValidInternationalPhone(formatted)) {
      onFailed(
        const FirebasePhoneAuthException(
          code: 'invalid-phone-number',
          message: 'Format international E.164 requis (ex. +21622458910).',
        ),
      );
      return;
    }

    try {
      await _auth.verifyPhoneNumber(
        phoneNumber: formatted,
        timeout: timeout,
        forceResendingToken: forceResendingToken,
        verificationCompleted: (PhoneAuthCredential credential) async {
          try {
            final userCred = await _auth.signInWithCredential(credential);
            final user = userCred.user;
            final token = await user?.getIdToken(true);
            if (user != null && token != null && token.isNotEmpty) {
              onAutoCompleted(
                FirebasePhoneSession(
                  uid: user.uid,
                  phoneNumber: user.phoneNumber ?? formatted,
                  idToken: token,
                ),
              );
            }
          } on FirebaseAuthException catch (e) {
            onFailed(
              FirebasePhoneAuthException(
                code: e.code,
                message: mapFirebaseErrorMessage(e),
              ),
            );
          }
        },
        verificationFailed: (FirebaseAuthException e) {
          onFailed(
            FirebasePhoneAuthException(
              code: e.code,
              message: mapFirebaseErrorMessage(e),
            ),
          );
        },
        codeSent: (String verificationId, int? resendToken) {
          onCodeSent(verificationId, resendToken);
        },
        codeAutoRetrievalTimeout: (String verificationId) {
          onAutoRetrievalTimeout(verificationId);
        },
      );
    } on FirebaseAuthException catch (e) {
      onFailed(
        FirebasePhoneAuthException(
          code: e.code,
          message: mapFirebaseErrorMessage(e),
        ),
      );
    } catch (_) {
      onFailed(
        const FirebasePhoneAuthException(
          code: 'firebase-unavailable',
          message: 'Firebase Auth indisponible. Vérifiez google-services.json et votre connexion.',
        ),
      );
    }
  }

  /// Valide le code SMS à 6 chiffres via PhoneAuthProvider.credential + signInWithCredential.
  Future<FirebasePhoneSession> verifySmsCode({
    required String verificationId,
    required String smsCode,
  }) async {
    final cleanedCode = smsCode.trim();
    if (!SignaliValidators.isValidOtp(cleanedCode)) {
      throw const FirebasePhoneAuthException(
        code: 'invalid-verification-code',
        message: 'Le code OTP doit contenir exactement 6 chiffres.',
      );
    }

    try {
      final credential = PhoneAuthProvider.credential(
        verificationId: verificationId,
        smsCode: cleanedCode,
      );
      final userCred = await _auth.signInWithCredential(credential);
      final user = userCred.user;
      final token = await user?.getIdToken(true);
      if (user == null || token == null || token.isEmpty) {
        throw const FirebasePhoneAuthException(
          code: 'missing-id-token',
          message: 'Impossible de récupérer le jeton Firebase après vérification.',
        );
      }
      return FirebasePhoneSession(
        uid: user.uid,
        phoneNumber: user.phoneNumber ?? '',
        idToken: token,
      );
    } on FirebaseAuthException catch (e) {
      throw FirebasePhoneAuthException(
        code: e.code,
        message: mapFirebaseErrorMessage(e),
      );
    }
  }

  Future<String?> getCurrentIdToken({bool forceRefresh = false}) async {
    try {
      return await _auth.currentUser?.getIdToken(forceRefresh);
    } catch (_) {
      return null;
    }
  }

  Future<void> signOut() async {
    try {
      await _auth.signOut();
    } catch (_) {
      // Ignore if Firebase was not initialized in headless test environment
    }
  }
}
