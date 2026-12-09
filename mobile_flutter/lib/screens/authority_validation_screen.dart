import 'package:flutter/material.dart';
import '../models/signali_models.dart';
import '../services/signali_api_service.dart';

class AuthorityValidationScreen extends StatefulWidget {
  final SignaliStore store;

  const AuthorityValidationScreen({super.key, required this.store});

  @override
  State<AuthorityValidationScreen> createState() => _AuthorityValidationScreenState();
}

class _AuthorityValidationScreenState extends State<AuthorityValidationScreen> {
  final TextEditingController _emailController = TextEditingController(text: 'admin@signali.tn');
  final TextEditingController _passwordController = TextEditingController();
  final TextEditingController _rejectController = TextEditingController();

  double _selectedFine = 100.0;
  bool _needsClaim = false;
  bool _loading = false;
  String? _statusMsg;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadStatus();
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    _rejectController.dispose();
    super.dispose();
  }

  Future<void> _loadStatus() async {
    try {
      final status = await widget.store.api.fetchAdminStatus();
      if (mounted) {
        setState(() => _needsClaim = status.needsInitialClaim);
      }
      if (widget.store.adminToken != null) {
        await widget.store.refreshAuthorityQueue();
      }
    } on SignaliApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _loginOrClaim() async {
    if (_passwordController.text.length < 8) {
      setState(() => _error = 'Mot de passe administrateur (8 caractères minimum) requis.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.store.authenticateAdmin(
        email: _emailController.text,
        password: _passwordController.text,
        initialClaim: _needsClaim,
      );
      if (!mounted) return;
      _passwordController.clear();
      setState(() {
        _loading = false;
        _needsClaim = false;
      });
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _confirmResetTestData() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Purger les données de test ?'),
        content: const Text(
          'Cette action supprime les utilisateurs de test, signalements, retraits, OTP et médias téléversés tout en conservant le compte administrateur.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Annuler'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
              foregroundColor: Colors.white,
            ),
            child: const Text('Confirmer la purge'),
          ),
        ],
      ),
    );

    if (confirmed != true) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final outcome = await widget.store.resetTestData();
      if (!mounted) return;
      setState(() {
        _loading = false;
        _statusMsg =
            'Purge terminée (${outcome.clearedReports} signalement(s), ${outcome.clearedMediaFiles} média(s) supprimé(s)). Compteurs remis à zéro.';
      });
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (widget.store.adminToken == null) {
      return SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: const Color(0xFFE2E8F0)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                _needsClaim
                    ? 'Activation initiale Autorités'
                    : 'Connexion Portail Autorités',
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 6),
              Text(
                _needsClaim
                    ? 'Définissez le mot de passe administrateur principal pour ouvrir la console de validation.'
                    : 'Authentification agent municipal requise pour valider les infractions et gérer la purge.',
                style: const TextStyle(fontSize: 13, color: Color(0xFF475569)),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _emailController,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Email administrateur',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _passwordController,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Mot de passe / Passcode',
                  border: OutlineInputBorder(),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
                Text(_error!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
              ],
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _loading ? null : _loginOrClaim,
                style: ElevatedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                  backgroundColor: const Color(0xFF0F172A),
                  foregroundColor: Colors.white,
                ),
                child: Text(_loading
                    ? 'Connexion...'
                    : _needsClaim
                        ? 'Activer le compte administrateur'
                        : 'Ouvrir l’espace Autorités'),
              ),
            ],
          ),
        ),
      );
    }

    final pending = widget.store.authorityReports
        .where((r) => r.status == ReportStatus.enAttente)
        .toList();
    final current = pending.isNotEmpty ? pending.first : null;
    final split = FineDistribution.compute(_selectedFine);

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Expanded(
                child: Text(
                  'Validation Autorités (70% / 5% / 25%)',
                  style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
                ),
              ),
              TextButton(
                onPressed: widget.store.signOutAdmin,
                child: const Text('Déconnexion'),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            '${pending.length} dossier(s) en attente d’instruction',
            style: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _loading ? null : _confirmResetTestData,
            icon: const Icon(Icons.delete_sweep_outlined, size: 18),
            label: const Text('Purger les données de test'),
            style: OutlinedButton.styleFrom(
              foregroundColor: const Color(0xFFDC2626),
              side: const BorderSide(color: Color(0xFFFCA5A5)),
            ),
          ),
          if (_statusMsg != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Text(_statusMsg!, style: const TextStyle(color: Colors.white, fontSize: 13)),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 10),
            Text(_error!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
          ],
          const SizedBox(height: 16),
          if (current == null)
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: const Text(
                'Aucun signalement en attente. Soumettez un nouveau dossier depuis l’onglet Signaler.',
                textAlign: TextAlign.center,
              ),
            )
          else
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    '${current.id} · ${kSignaliCategories[current.category]!.label}',
                    style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    current.subCategory,
                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 6),
                  Text('GPS : ${current.gpsCoords} · ${current.timestamp}'),
                  if (current.licensePlate != null)
                    Text(
                      'Matricule : ${current.licensePlate}',
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  const SizedBox(height: 14),
                  const Text('Montant amende réglementaire :', style: TextStyle(fontWeight: FontWeight.w700)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: [60.0, 100.0, 200.0].map((amt) {
                      return ChoiceChip(
                        label: Text('${amt.toInt()} TND'),
                        selected: _selectedFine == amt,
                        onSelected: (_) => setState(() => _selectedFine = amt),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Text(
                      'Citoyen 70% : +${split.citizenShareTnd.toStringAsFixed(2)} TND · État 25% : ${split.stateShareTnd.toStringAsFixed(2)} TND · Signali 5% : ${split.platformShareTnd.toStringAsFixed(2)} TND',
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                    ),
                  ),
                  const SizedBox(height: 14),
                  ElevatedButton(
                    onPressed: _loading
                        ? null
                        : () async {
                            setState(() {
                              _loading = true;
                              _error = null;
                            });
                            try {
                              final res = await widget.store.validateReport(current.id, _selectedFine);
                              if (!mounted) return;
                              setState(() {
                                _loading = false;
                                _statusMsg =
                                    'Dossier ${current.id} validé · +${res.citizenShareTnd.toStringAsFixed(2)} TND crédités au portefeuille.';
                              });
                            } on SignaliApiException catch (e) {
                              if (!mounted) return;
                              setState(() {
                                _loading = false;
                                _error = e.message;
                              });
                            }
                          },
                    style: ElevatedButton.styleFrom(
                      minimumSize: const Size.fromHeight(48),
                      backgroundColor: const Color(0xFF059669),
                      foregroundColor: Colors.white,
                    ),
                    child: Text(
                      'Valider et créditer ${split.citizenShareTnd.toStringAsFixed(2)} TND',
                    ),
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    controller: _rejectController,
                    decoration: const InputDecoration(
                      labelText: 'Motif de rejet obligatoire',
                      hintText: 'Ex : Plaque illisible ou autorisation affichée',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: _loading
                        ? null
                        : () async {
                            if (_rejectController.text.trim().length < 5) {
                              setState(() => _error = 'Saisissez un motif de rejet (min. 5 caractères).');
                              return;
                            }
                            setState(() {
                              _loading = true;
                              _error = null;
                            });
                            try {
                              await widget.store.rejectReport(current.id, _rejectController.text);
                              _rejectController.clear();
                              if (!mounted) return;
                              setState(() {
                                _loading = false;
                                _statusMsg = 'Dossier ${current.id} rejeté avec motif enregistré.';
                              });
                            } on SignaliApiException catch (e) {
                              if (!mounted) return;
                              setState(() {
                                _loading = false;
                                _error = e.message;
                              });
                            }
                          },
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(44),
                      foregroundColor: const Color(0xFFDC2626),
                      side: const BorderSide(color: Color(0xFFDC2626)),
                    ),
                    child: const Text('Rejeter avec motif'),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
