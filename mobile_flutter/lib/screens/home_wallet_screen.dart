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

  Future<void> _openWithdrawDialog() async {
    final amountController = TextEditingController(
      text: widget.store.balanceTnd >= 10 ? widget.store.balanceTnd.toStringAsFixed(2) : '10.00',
    );
    var channel = widget.store.user.payoutChannel;
    final destController = TextEditingController(text: widget.store.user.payoutDestination);
    String? dialogError;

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
                        destController.text = channel == PayoutChannel.rib
                            ? '08001234567890128841'
                            : widget.store.user.phone;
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
                    onPressed: () async {
                      final amount = double.tryParse(amountController.text.replaceAll(',', '.')) ?? 0;
                      final dest = destController.text.trim();
                      if (amount < 10 || amount > widget.store.balanceTnd) {
                        setModalState(() => dialogError = 'Montant invalide ou solde insuffisant.');
                        return;
                      }
                      if (!SignaliValidators.isValidPayoutDestination(channel, dest)) {
                        setModalState(() => dialogError = 'Destination invalide pour ce canal.');
                        return;
                      }
                      await widget.store.requestPayout(
                        amountTnd: amount,
                        channel: channel,
                        destination: dest,
                      );
                      if (ctx.mounted) Navigator.pop(ctx);
                    },
                    style: ElevatedButton.styleFrom(
                      minimumSize: const Size.fromHeight(48),
                      backgroundColor: const Color(0xFF059669),
                      foregroundColor: Colors.white,
                    ),
                    child: const Text('Confirmer le retrait'),
                  ),
                ],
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

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Carte Wallet Citoyen (Bleu Ardoise Nuit)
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
                      '${SignaliValidators.channelLabel(user.payoutChannel)} actif · CIN •••• ${user.cin.substring(4)}',
                      style: const TextStyle(fontSize: 12, color: Color(0xFF34D399), fontWeight: FontWeight.w600),
                    ),
                    GestureDetector(
                      onTap: widget.onOpenKyc,
                      child: Text(
                        'Trust ${user.trustScore}/100',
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
                        onPressed: widget.onStartReport,
                        icon: const Icon(Icons.camera_alt_outlined, size: 18),
                        label: const Text('Signaler'),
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
                        onPressed: _openWithdrawDialog,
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

          // Signalements + filtres
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Mes signalements',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
              ),
              Text(
                '${filteredReports.length} dossier(s)',
                style: const TextStyle(fontSize: 12, color: Color(0xFF64748B)),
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
          ...filteredReports.map(
            (report) => Container(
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

          const SizedBox(height: 16),

          // Historique des retraits
          const Text(
            'Historique des retraits',
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
          ),
          const SizedBox(height: 10),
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
    );
  }
}
