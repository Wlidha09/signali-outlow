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
  double _selectedFine = 100.0;
  final TextEditingController _rejectController = TextEditingController();
  String? _statusMsg;

  @override
  void dispose() {
    _rejectController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pending = widget.store.reports
        .where((r) => r.status == ReportStatus.enAttente)
        .toList();
    final current = pending.isNotEmpty ? pending.first : null;
    final split = FineDistribution.compute(_selectedFine);

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Validation Autorités (70% / 5% / 25%)',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
          ),
          const SizedBox(height: 6),
          Text(
            '${pending.length} dossier(s) en attente d’instruction',
            style: const TextStyle(fontSize: 13, color: Color(0xFF64748B)),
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
                    onPressed: () async {
                      final res = await widget.store.validateReport(current.id, _selectedFine);
                      setState(() {
                        _statusMsg =
                            'Dossier ${current.id} validé · +${res.citizenShareTnd.toStringAsFixed(2)} TND crédités au portefeuille.';
                      });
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
                    onPressed: () async {
                      if (_rejectController.text.trim().length < 5) {
                        setState(() => _statusMsg = 'Saisissez un motif de rejet (min. 5 caractères).');
                        return;
                      }
                      await widget.store.rejectReport(current.id, _rejectController.text);
                      _rejectController.clear();
                      setState(() => _statusMsg = 'Dossier ${current.id} rejeté avec motif enregistré.');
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
