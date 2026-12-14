import 'package:flutter/material.dart';
import '../models/signali_models.dart';
import '../services/signali_api_service.dart';

class HomeWalletScreen extends StatefulWidget {
  final SignaliStore store;
  final VoidCallback onStartReport;
  final VoidCallback onOpenKyc;

  const HomeWalletScreen({
    super.key,
    required this.store,
    required this.onStartReport,
    required this.onOpenKyc,
  });

  @override
  State<HomeWalletScreen> createState() => _HomeWalletScreenState();
}

class _HomeWalletScreenState extends State<HomeWalletScreen> {
  ReportStatus? _filter;
  bool _refreshing = false;
  String? _networkError;

  Future<void> _refresh() async {
    setState(() {
      _refreshing = true;
      _networkError = null;
    });
    try {
      await widget.store.refreshSession();
    } on SignaliApiException catch (e) {
      if (mounted) setState(() => _networkError = e.message);
    } finally {
      if (mounted) setState(() => _refreshing = false);
    }
  }

  Future<void> _openWithdrawDialog() async {
    final user = widget.store.user;
    if (user == null) {
      widget.onOpenKyc();
      return;
    }

    final amountController = TextEditingController(
      text: widget.store.balanceTnd >= 10 ? widget.store.balanceTnd.toStringAsFixed(2) : '10.00',
    );
    var channel = user.payoutChannel;
    final destController = TextEditingController(text: user.payoutDestination);
    String? dialogError;
    var submitting = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Demander un retrait',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Solde disponible : ${widget.store.balanceTnd.toStringAsFixed(2)} TND (min. 10.00 TND)',
                    style: const TextStyle(fontSize: 13, color: Color(0xFF475569)),
                  ),
                  const SizedBox(height: 14),
                  SegmentedButton<PayoutChannel>(
                    segments: const [
                      ButtonSegment(value: PayoutChannel.d17, label: Text('D17')),
                      ButtonSegment(value: PayoutChannel.flouci, label: Text('Flouci')),
                      ButtonSegment(value: PayoutChannel.rib, label: Text('RIB')),
                    ],
                    selected: {channel},
                    onSelectionChanged: (s) {
                      setModalState(() {
                        channel = s.first;
                        destController.text = channel == PayoutChannel.rib ? '' : user.phone;
                      });
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: amountController,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(
                      labelText: 'Montant (TND)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: destController,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      labelText: channel == PayoutChannel.rib
                          ? 'RIB (20 chiffres)'
                          : 'Numéro ${SignaliValidators.channelLabel(channel)}',
                      border: const OutlineInputBorder(),
                    ),
                  ),
                  if (dialogError != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      dialogError!,
                      style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12),
                    ),
                  ],
                  const SizedBox(height: 16),
                  ElevatedButton(
                    onPressed: submitting
                        ? null
                        : () async {
                            final amount =
                                double.tryParse(amountController.text.replaceAll(',', '.')) ?? 0;
                            final dest = destController.text.replaceAll(RegExp(r'\s+'), '');
                            if (amount < 10 || amount > widget.store.balanceTnd) {
                              setModalState(
                                () => dialogError = 'Montant invalide ou solde insuffisant.',
                              );
                              return;
                            }
                            if (!SignaliValidators.isValidPayoutDestination(channel, dest)) {
                              setModalState(
                                () => dialogError = 'Destination invalide pour ce canal.',
                              );
                              return;
                            }
                            setModalState(() {
                              submitting = true;
                              dialogError = null;
                            });
                            try {
                              await widget.store.requestPayout(
                                amountTnd: amount,
                                channel: channel,
                                destination: dest,
                              );
                              if (ctx.mounted) Navigator.pop(ctx);
                            } on SignaliApiException catch (e) {
                              setModalState(() {
                                submitting = false;
                                dialogError = e.message;
                              });
                            }
                          },
                    style: ElevatedButton.styleFrom(
                      minimumSize: const Size.fromHeight(48),
                      backgroundColor: const Color(0xFF059669),
                      foregroundColor: Colors.white,
                    ),
                    child: Text(submitting ? 'Traitement...' : 'Confirmer le retrait'),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _openReportDetails(CitizenReport report) async {
    final commentController = TextEditingController();
    List<ReportComment> comments = <ReportComment>[];
    bool loadingComments = true;
    bool posting = false;
    bool initialized = false;
    String? commentError;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            if (!initialized) {
              initialized = true;
              widget.store.listReportComments(report.id).then((loaded) {
                if (ctx.mounted) {
                  setModalState(() {
                    comments = loaded;
                    loadingComments = false;
                  });
                }
              }).catchError((_) {
                if (ctx.mounted) {
                  setModalState(() => loadingComments = false);
                }
              });
            }

            return Padding(
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 20,
                bottom: MediaQuery.of(ctx).viewInsets.bottom + 24,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            report.subCategory,
                            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                          ),
                        ),
                        _statusChip(report.status),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      '${report.id} · ${report.gpsCoords} · ${report.timestamp}',
                      style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                    ),
                    if (report.licensePlate != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        'Matricule : ${report.licensePlate}',
                        style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                      ),
                    ],
                    if (report.rejectionReason != null && report.rejectionReason!.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          'Motif de rejet : ${report.rejectionReason}',
                          style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12),
                        ),
                      ),
                    ],
                    if (report.evidenceUrl != null && report.evidenceUrl!.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      if (report.evidenceMediaType == EvidenceMediaType.video)
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFF0F172A),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Text(
                            'Preuve vidéo archivée sur Firebase Storage (${report.evidenceStoragePath ?? "reports/"})',
                            style: const TextStyle(color: Color(0xFF34D399), fontSize: 12),
                          ),
                        )
                      else
                        ClipRRect(
                          borderRadius: BorderRadius.circular(14),
                          child: Image.network(
                            report.evidenceUrl!,
                            height: 180,
                            fit: BoxFit.cover,
                          ),
                        ),
                    ],
                    const SizedBox(height: 14),
                    const Text(
                      'Commentaires (Firestore)',
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 8),
                    if (loadingComments)
                      const LinearProgressIndicator()
                    else if (comments.isEmpty)
                      const Text(
                        'Aucun commentaire pour ce dossier.',
                        style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                      )
                    else
                      ...comments.map(
                        (c) => Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.all(10),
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
                              const SizedBox(height: 2),
                              Text(c.body, style: const TextStyle(fontSize: 12)),
                            ],
                          ),
                        ),
                      ),
                    if (commentError != null) ...[
                      const SizedBox(height: 6),
                      Text(commentError!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
                    ],
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: commentController,
                            decoration: const InputDecoration(
                              hintText: 'Ajouter une précision...',
                              border: OutlineInputBorder(),
                              isDense: true,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        ElevatedButton(
                          onPressed: posting
                              ? null
                              : () async {
                                  final text = commentController.text.trim();
                                  if (text.isEmpty) return;
                                  setModalState(() {
                                    posting = true;
                                    commentError = null;
                                  });
                                  try {
                                    final added = await widget.store.addReportComment(
                                      reportId: report.id,
                                      authorRole: 'citizen',
                                      authorLabel: widget.store.user?.fullName ?? 'Citoyen',
                                      body: text,
                                    );
                                    commentController.clear();
                                    if (ctx.mounted) {
                                      setModalState(() {
                                        posting = false;
                                        comments = <ReportComment>[...comments, added];
                                      });
                                    }
                                  } on SignaliApiException catch (e) {
                                    if (ctx.mounted) {
                                      setModalState(() {
                                        posting = false;
                                        commentError = e.message;
                                      });
                                    }
                                  }
                                },
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF059669),
                            foregroundColor: Colors.white,
                          ),
                          child: const Text('Envoyer'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Widget _statusChip(ReportStatus status) {
    switch (status) {
      case ReportStatus.valide:
        return const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.check_circle, size: 14, color: Color(0xFF059669)),
            SizedBox(width: 4),
            Text('Validé', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF059669))),
          ],
        );
      case ReportStatus.enAttente:
        return const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.schedule, size: 14, color: Color(0xFFB45309)),
            SizedBox(width: 4),
            Text('En attente', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFFB45309))),
          ],
        );
      case ReportStatus.rejete:
        return const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.cancel, size: 14, color: Color(0xFFDC2626)),
            SizedBox(width: 4),
            Text('Rejeté', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFFDC2626))),
          ],
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = widget.store.user;
    final filteredReports = _filter == null
        ? widget.store.reports
        : widget.store.reports.where((r) => r.status == _filter).toList();

    return RefreshIndicator(
      onRefresh: _refresh,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_networkError != null) ...[
              Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFFEF2F2),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: const Color(0xFFFECACA)),
                ),
                child: Text(
                  _networkError!,
                  style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12, fontWeight: FontWeight.w600),
                ),
              ),
            ],

            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                borderRadius: BorderRadius.circular(24),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        user == null
                            ? 'Compte non vérifié (KYC requis)'
                            : '${SignaliValidators.channelLabel(user.payoutChannel)} actif · CIN •••• ${user.cin.substring(4)}',
                        style: TextStyle(
                          fontSize: 12,
                          color: user == null ? const Color(0xFFFBBF24) : const Color(0xFF34D399),
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      GestureDetector(
                        onTap: widget.onOpenKyc,
                        child: Text(
                          user == null ? 'Vérifier KYC' : 'Trust ${user.trustScore}/100',
                          style: const TextStyle(fontSize: 12, color: Colors.white, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Solde Retirable (70% des amendes validées)',
                    style: TextStyle(fontSize: 12, color: Color(0xFF94A3B8)),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${widget.store.balanceTnd.toStringAsFixed(2)} TND',
                    style: const TextStyle(
                      fontSize: 34,
                      fontWeight: FontWeight.w800,
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Expanded(
                        child: ElevatedButton.icon(
                          onPressed: user == null ? widget.onOpenKyc : widget.onStartReport,
                          icon: const Icon(Icons.camera_alt_outlined, size: 18),
                          label: Text(user == null ? 'Activer KYC' : 'Signaler'),
                          style: ElevatedButton.styleFrom(
                            minimumSize: const Size.fromHeight(48),
                            backgroundColor: const Color(0xFF059669),
                            foregroundColor: Colors.white,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: OutlinedButton(
                          onPressed: user == null ? null : _openWithdrawDialog,
                          style: OutlinedButton.styleFrom(
                            minimumSize: const Size.fromHeight(48),
                            foregroundColor: Colors.white,
                            side: const BorderSide(color: Color(0xFF475569)),
                          ),
                          child: const Text('Retirer'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),

            const SizedBox(height: 20),

            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Mes signalements',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
                ),
                Row(
                  children: [
                    Text(
                      '${filteredReports.length} dossier(s)',
                      style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                    ),
                    IconButton(
                      onPressed: _refreshing ? null : _refresh,
                      icon: const Icon(Icons.refresh, size: 18),
                      tooltip: 'Actualiser',
                    ),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                ChoiceChip(
                  label: const Text('Tous'),
                  selected: _filter == null,
                  onSelected: (_) => setState(() => _filter = null),
                ),
                ChoiceChip(
                  label: const Text('En attente'),
                  selected: _filter == ReportStatus.enAttente,
                  onSelected: (_) => setState(() => _filter = ReportStatus.enAttente),
                ),
                ChoiceChip(
                  label: const Text('Validés'),
                  selected: _filter == ReportStatus.valide,
                  onSelected: (_) => setState(() => _filter = ReportStatus.valide),
                ),
                ChoiceChip(
                  label: const Text('Rejetés'),
                  selected: _filter == ReportStatus.rejete,
                  onSelected: (_) => setState(() => _filter = ReportStatus.rejete),
                ),
              ],
            ),
            const SizedBox(height: 10),
            if (filteredReports.isEmpty)
              Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: const Text(
                  'Aucun signalement enregistré pour le moment.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                ),
              )
            else
              ...filteredReports.map(
                (report) => InkWell(
                  onTap: () => _openReportDetails(report),
                  borderRadius: BorderRadius.circular(18),
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: const Color(0xFFE2E8F0)),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                report.subCategory,
                                style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${report.id} · ${report.location} · ${report.timestamp}',
                                style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                              ),
                              if (report.licensePlate != null) ...[
                                const SizedBox(height: 4),
                                Text(
                                  report.licensePlate!,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 12,
                                    color: Color(0xFF0F172A),
                                  ),
                                ),
                              ],
                              if (report.evidenceMediaType == EvidenceMediaType.video) ...[
                                const SizedBox(height: 4),
                                const Text(
                                  'Preuve vidéo Storage · Toucher pour suivre',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFF059669),
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            _statusChip(report.status),
                            const SizedBox(height: 4),
                            Text(
                              report.status == ReportStatus.valide
                                  ? '+${report.citizenRewardTnd.toStringAsFixed(2)} TND'
                                  : report.status == ReportStatus.enAttente
                                      ? '~${report.citizenRewardTnd.toStringAsFixed(2)} TND'
                                      : '0.00 TND',
                              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ),

            const SizedBox(height: 16),

            const Text(
              'Historique des retraits',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
            ),
            const SizedBox(height: 10),
            if (widget.store.withdrawals.isEmpty)
              Container(
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: const Color(0xFFE2E8F0)),
                ),
                child: const Text(
                  'Aucun retrait effectué.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: Color(0xFF64748B)),
                ),
              )
            else
              ...widget.store.withdrawals.map(
                (w) => Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: const Color(0xFFE2E8F0)),
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            w.destination,
                            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                          ),
                          Text(
                            '${w.dateLabel} · ${w.reference}',
                            style: const TextStyle(fontSize: 11, color: Color(0xFF64748B)),
                          ),
                        ],
                      ),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Text(
                            '-${w.amountTnd.toStringAsFixed(2)} TND',
                            style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                          ),
                          Text(
                            w.status == WithdrawalStatus.complete ? 'Versé' : 'En cours',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: w.status == WithdrawalStatus.complete
                                  ? const Color(0xFF059669)
                                  : const Color(0xFFB45309),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
