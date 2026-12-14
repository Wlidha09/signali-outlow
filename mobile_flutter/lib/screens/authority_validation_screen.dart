import 'package:flutter/material.dart';
import '../firebase_options.dart';
import '../models/signali_models.dart';
import '../services/signali_api_service.dart';

class AuthorityValidationScreen extends StatefulWidget {
  final SignaliStore store;

  const AuthorityValidationScreen({super.key, required this.store});

  @override
  State<AuthorityValidationScreen> createState() => _AuthorityValidationScreenState();
}

class _AuthorityValidationScreenState extends State<AuthorityValidationScreen> {
  final TextEditingController _rejectController = TextEditingController();
  final TextEditingController _commentController = TextEditingController();

  double _selectedFine = 100.0;
  bool _loading = false;
  bool _loadingComments = false;
  String? _loadedCommentsReportId;
  List<ReportComment> _comments = <ReportComment>[];
  String? _statusMsg;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.store.adminToken != null) {
      _refreshQueue();
    }
  }

  @override
  void dispose() {
    _rejectController.dispose();
    _commentController.dispose();
    super.dispose();
  }

  Future<void> _refreshQueue() async {
    try {
      await widget.store.refreshAuthorityQueue();
      final pending = widget.store.authorityReports
          .where((r) => r.status == ReportStatus.enAttente)
          .toList();
      if (pending.isNotEmpty) {
        await _loadComments(pending.first.id);
      }
    } on SignaliApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _loadComments(String reportId) async {
    setState(() {
      _loadingComments = true;
      _loadedCommentsReportId = reportId;
    });
    try {
      final list = await widget.store.listReportComments(reportId);
      if (mounted && _loadedCommentsReportId == reportId) {
        setState(() {
          _comments = list;
          _loadingComments = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loadingComments = false);
    }
  }

  Future<void> _signInWithGoogle() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.store.authenticateAdminWithGoogle();
      if (!mounted) return;
      final pending = widget.store.authorityReports
          .where((r) => r.status == ReportStatus.enAttente)
          .toList();
      if (pending.isNotEmpty) {
        await _loadComments(pending.first.id);
      }
      if (!mounted) return;
      setState(() => _loading = false);
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _postAuthorityComment(String reportId) async {
    final text = _commentController.text.trim();
    if (text.isEmpty) return;
    try {
      final added = await widget.store.addReportComment(
        reportId: reportId,
        authorRole: 'authority',
        authorLabel: 'Autorité municipale',
        body: text,
      );
      _commentController.clear();
      if (!mounted) return;
      setState(() => _comments = <ReportComment>[..._comments, added]);
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    }
  }

  Future<void> _confirmResetTestData() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Purger Firestore et Firebase Storage ?'),
        content: const Text(
          'Cette action supprime les utilisateurs, signalements, commentaires, retraits, verrous CIN/téléphone dans Firestore et tous les médias dans Firebase Storage.',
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
        _comments = <ReportComment>[];
        _loadedCommentsReportId = null;
        _statusMsg =
            'Purge terminée : ${outcome.clearedUsers} compte(s), ${outcome.clearedReports} signalement(s), ${outcome.clearedComments} commentaire(s) et ${outcome.clearedMediaFiles} fichier(s) Storage supprimés.';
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
              const Icon(Icons.shield_outlined, size: 36, color: Color(0xFF0F172A)),
              const SizedBox(height: 12),
              const Text(
                'Connexion Portail Autorités',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 8),
              const Text(
                'Connectez-vous avec votre compte Google administrateur autorisé (${SignaliFirebaseOptions.adminAuthorityEmail}) pour instruire les dossiers Firestore et accéder aux preuves Storage.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 13, color: Color(0xFF475569)),
              ),
              if (_error != null) ...[
                const SizedBox(height: 12),
                Text(
                  _error!,
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12),
                ),
              ],
              const SizedBox(height: 18),
              ElevatedButton.icon(
                onPressed: _loading ? null : _signInWithGoogle,
                icon: const Icon(Icons.login),
                label: Text(_loading ? 'Connexion Google...' : 'Se connecter avec Google'),
                style: ElevatedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                  backgroundColor: const Color(0xFF0F172A),
                  foregroundColor: Colors.white,
                ),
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
    if (current != null && _loadedCommentsReportId != current.id && !_loadingComments) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _loadComments(current.id);
      });
    }
    final citizenSummary =
        current?.citizenId != null ? widget.store.authorityCitizens[current!.citizenId!] : null;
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
              IconButton(
                onPressed: _loading ? null : _refreshQueue,
                icon: const Icon(Icons.refresh),
                tooltip: 'Actualiser Firestore',
              ),
              TextButton(
                onPressed: widget.store.signOutAdmin,
                child: const Text('Déconnexion'),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            '${pending.length} dossier(s) en attente · ${widget.store.stats.totalUsers} citoyen(s) · ${widget.store.stats.totalReports} signalement(s)',
            style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _loading ? null : _confirmResetTestData,
            icon: const Icon(Icons.delete_sweep_outlined, size: 18),
            label: const Text('Purger Firestore & Storage (données de test)'),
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
                'Aucun signalement en attente dans Firestore.',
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
                  if (current.evidenceUrl != null && current.evidenceUrl!.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    if (current.evidenceMediaType == EvidenceMediaType.video)
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0F172A),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Text(
                          'Preuve vidéo stockée sur Firebase Storage (${current.evidenceStoragePath ?? "reports/"})',
                          style: const TextStyle(color: Color(0xFF34D399), fontSize: 12),
                        ),
                      )
                    else
                      ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: Image.network(
                          current.evidenceUrl!,
                          height: 170,
                          fit: BoxFit.cover,
                        ),
                      ),
                  ],
                  if (citizenSummary != null) ...[
                    const SizedBox(height: 12),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFFE2E8F0)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Citoyen : ${citizenSummary.fullName ?? "Vérifié"} · CIN •••• ${citizenSummary.cinLast4} · Trust ${citizenSummary.trustScore}/100',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
                          ),
                          if (citizenSummary.cinRectoUrl != null ||
                              citizenSummary.cinVersoUrl != null) ...[
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                if (citizenSummary.cinRectoUrl != null)
                                  Expanded(
                                    child: ClipRRect(
                                      borderRadius: BorderRadius.circular(8),
                                      child: Image.network(
                                        citizenSummary.cinRectoUrl!,
                                        height: 70,
                                        fit: BoxFit.cover,
                                      ),
                                    ),
                                  ),
                                if (citizenSummary.cinRectoUrl != null &&
                                    citizenSummary.cinVersoUrl != null)
                                  const SizedBox(width: 8),
                                if (citizenSummary.cinVersoUrl != null)
                                  Expanded(
                                    child: ClipRRect(
                                      borderRadius: BorderRadius.circular(8),
                                      child: Image.network(
                                        citizenSummary.cinVersoUrl!,
                                        height: 70,
                                        fit: BoxFit.cover,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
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
                  const SizedBox(height: 16),
                  const Text(
                    'Commentaires du dossier',
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 6),
                  if (_loadingComments)
                    const LinearProgressIndicator()
                  else if (_comments.isEmpty)
                    const Text(
                      'Aucun commentaire.',
                      style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                    )
                  else
                    ..._comments.map(
                      (c) => Container(
                        margin: const EdgeInsets.only(bottom: 6),
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: c.authorRole == 'authority'
                              ? const Color(0xFFECFDF5)
                              : const Color(0xFFF8FAFC),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${c.authorLabel} · ${c.createdAtLabel}',
                              style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700),
                            ),
                            Text(c.body, style: const TextStyle(fontSize: 12)),
                          ],
                        ),
                      ),
                    ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _commentController,
                          decoration: const InputDecoration(
                            hintText: 'Note officielle autorité...',
                            border: OutlineInputBorder(),
                            isDense: true,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      ElevatedButton(
                        onPressed: () => _postAuthorityComment(current.id),
                        child: const Text('Envoyer'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
