import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'firebase_options.dart';
import 'screens/authority_validation_screen.dart';
import 'screens/home_wallet_screen.dart';
import 'screens/kyc_auth_screen.dart';
import 'screens/report_flow_screen.dart';
import 'services/firebase_phone_auth_service.dart';
import 'services/signali_api_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  try {
    await Firebase.initializeApp(
      options: SignaliFirebaseOptions.currentPlatform,
    );
  } catch (e) {
    debugPrint('Initialisation Firebase ignorée hors configuration native : $e');
  }
  runApp(const SignaliApp());
}

class SignaliApp extends StatelessWidget {
  const SignaliApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Signali',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        scaffoldBackgroundColor: const Color(0xFFF1F5F9),
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF059669),
          primary: const Color(0xFF059669),
          secondary: const Color(0xFF0F172A),
        ),
      ),
      home: const SignaliRootShell(),
    );
  }
}

class SignaliRootShell extends StatefulWidget {
  const SignaliRootShell({super.key});

  @override
  State<SignaliRootShell> createState() => _SignaliRootShellState();
}

class _SignaliRootShellState extends State<SignaliRootShell> {
  final SignaliStore _store = SignaliStore();
  final FirebasePhoneAuthService _phoneAuth = FirebasePhoneAuthService();
  int _index = 0;

  @override
  void initState() {
    super.initState();
    _store.addListener(_onStoreChange);
    _store.refreshSession().catchError((_) {});
  }

  @override
  void dispose() {
    _store.removeListener(_onStoreChange);
    _store.dispose();
    super.dispose();
  }

  void _onStoreChange() {
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final screens = [
      HomeWalletScreen(
        store: _store,
        onStartReport: () => setState(() => _index = 1),
        onOpenKyc: () => setState(() => _index = 3),
      ),
      ReportFlowScreen(
        store: _store,
        onSubmitted: () => setState(() => _index = 0),
        onOpenKyc: () => setState(() => _index = 3),
      ),
      AuthorityValidationScreen(store: _store),
      KycAuthScreen(
        store: _store,
        phoneAuthService: _phoneAuth,
        onVerified: () => setState(() => _index = 0),
      ),
    ];

    return Scaffold(
      appBar: AppBar(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.white,
        title: const Text(
          'Signali',
          style: TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
        ),
      ),
      body: SafeArea(child: screens[_index]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined), label: 'Accueil'),
          NavigationDestination(icon: Icon(Icons.camera_alt_outlined), label: 'Signaler'),
          NavigationDestination(icon: Icon(Icons.verified_user_outlined), label: 'Autorités'),
          NavigationDestination(icon: Icon(Icons.badge_outlined), label: 'Compte'),
        ],
      ),
    );
  }
}
