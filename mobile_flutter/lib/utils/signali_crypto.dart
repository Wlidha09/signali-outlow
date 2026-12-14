import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';
import 'package:crypto/crypto.dart';

class SignaliCrypto {
  static const int pbkdf2Iterations = 100000;

  static String bytesToHex(List<int> bytes) {
    final sb = StringBuffer();
    for (final b in bytes) {
      sb.write((b & 0xff).toRadixString(16).padLeft(2, '0'));
    }
    return sb.toString();
  }

  static Uint8List hexToBytes(String hex) {
    final clean = hex.trim();
    if (clean.length.isOdd) {
      throw const FormatException('Chaîne hexadécimale invalide.');
    }
    final out = Uint8List(clean.length ~/ 2);
    for (var i = 0; i < out.length; i++) {
      out[i] = int.parse(clean.substring(i * 2, i * 2 + 2), radix: 16);
    }
    return out;
  }

  static String sha256Hex(String input) {
    final digest = sha256.convert(utf8.encode(input));
    return bytesToHex(digest.bytes);
  }

  static Uint8List _randomSalt([int length = 16]) {
    final rng = Random.secure();
    final bytes = Uint8List(length);
    for (var i = 0; i < length; i++) {
      bytes[i] = rng.nextInt(256);
    }
    return bytes;
  }

  /// PBKDF2-HMAC-SHA256 (100 000 itérations, 256 bits) compatible bit-à-bit avec Web Crypto.
  static String hashPasswordPbkdf2(
    String password, {
    String? existingSaltHex,
    int iterations = pbkdf2Iterations,
  }) {
    final saltBytes = existingSaltHex != null ? hexToBytes(existingSaltHex) : _randomSalt(16);
    final saltHex = existingSaltHex ?? bytesToHex(saltBytes);
    final hmac = Hmac(sha256, utf8.encode(password));

    // Bloc unique 1 (32 octets = taille du digest SHA-256)
    final initialBlock = Uint8List(saltBytes.length + 4)
      ..setRange(0, saltBytes.length, saltBytes)
      ..[saltBytes.length] = 0
      ..[saltBytes.length + 1] = 0
      ..[saltBytes.length + 2] = 0
      ..[saltBytes.length + 3] = 1;

    var prev = Uint8List.fromList(hmac.convert(initialBlock).bytes);
    final result = Uint8List.fromList(prev);

    for (var i = 1; i < iterations; i++) {
      prev = Uint8List.fromList(hmac.convert(prev).bytes);
      for (var j = 0; j < result.length; j++) {
        result[j] ^= prev[j];
      }
    }

    return '$saltHex:${bytesToHex(result)}';
  }

  static bool verifyPasswordPbkdf2(String password, String storedVerifier) {
    final parts = storedVerifier.split(':');
    if (parts.length != 2 || parts[0].isEmpty || parts[1].isEmpty) {
      return false;
    }
    try {
      final computed = hashPasswordPbkdf2(password, existingSaltHex: parts[0]);
      if (computed.length != storedVerifier.length) return false;
      var diff = 0;
      for (var i = 0; i < computed.length; i++) {
        diff |= computed.codeUnitAt(i) ^ storedVerifier.codeUnitAt(i);
      }
      return diff == 0;
    } catch (_) {
      return false;
    }
  }
}
