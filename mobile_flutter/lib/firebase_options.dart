import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';

class SignaliFirebaseOptions {
  static const String projectId = 'isometric-helper-8ln7n';
  static const String storageBucket = 'isometric-helper-8ln7n.firebasestorage.app';
  static const String messagingSenderId = '1020132542901';
  static const String authDomain = 'isometric-helper-8ln7n.firebaseapp.com';
  static const String firestoreDatabaseId =
      'ai-studio-signalicivicenfo-5dcf1625-1b1d-4511-8331-e85f19f2f6a6';
  static const String adminAuthorityEmail = 'wlidha09@gmail.com';

  static FirebaseOptions get currentPlatform {
    if (kIsWeb) {
      return web;
    }
    switch (defaultTargetPlatform) {
      case TargetPlatform.android:
        return android;
      case TargetPlatform.iOS:
      case TargetPlatform.macOS:
        return ios;
      default:
        return android;
    }
  }

  static const FirebaseOptions web = FirebaseOptions(
    apiKey: 'AIzaSyCLDogJvnHDzMJP_WWZgE_MyKqc7Vw_beU',
    appId: '1:1020132542901:web:5d7906b259febc9d7d31fc',
    messagingSenderId: messagingSenderId,
    projectId: projectId,
    authDomain: authDomain,
    storageBucket: storageBucket,
  );

  static const FirebaseOptions android = FirebaseOptions(
    apiKey: 'AIzaSyCLDogJvnHDzMJP_WWZgE_MyKqc7Vw_beU',
    appId: '1:1020132542901:web:5d7906b259febc9d7d31fc',
    messagingSenderId: messagingSenderId,
    projectId: projectId,
    storageBucket: storageBucket,
  );

  static const FirebaseOptions ios = FirebaseOptions(
    apiKey: 'AIzaSyCLDogJvnHDzMJP_WWZgE_MyKqc7Vw_beU',
    appId: '1:1020132542901:web:5d7906b259febc9d7d31fc',
    messagingSenderId: messagingSenderId,
    projectId: projectId,
    storageBucket: storageBucket,
  );
}
