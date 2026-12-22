part of '../main.dart';

class CheckoutSheet extends StatefulWidget {
  const CheckoutSheet({
    required this.canteen,
    required this.menu,
    required this.items,
    required this.total,
    required this.api,
    super.key,
  });

  final Canteen canteen;
  final List<MenuItem> menu;
  final Map<String, int> items;
  final int total;
  final CampusBiteApi api;

  @override
  State<CheckoutSheet> createState() => _CheckoutSheetState();
}

class _CheckoutSheetState extends State<CheckoutSheet> {
  late String _payment = widget.canteen.payments.first;
  int _pickupMinutes = 5;
  bool _isSubmitting = false;
  String? _submitError;
  late final String _idempotencyKey = _newIdempotencyKey();

  String _newIdempotencyKey() {
    final random = Random.secure();
    return base64UrlEncode(
      List<int>.generate(32, (_) => random.nextInt(256)),
    ).replaceAll('=', '');
  }

  Future<void> _placeOrder() async {
    if (_isSubmitting) return;
    setState(() {
      _isSubmitting = true;
      _submitError = null;
    });
    final pickupAt = DateTime.now().add(Duration(minutes: _pickupMinutes));
    try {
      final order = await widget.api.createOrder(
        canteen: widget.canteen.name,
        items: widget.items,
        pickupAt: pickupAt,
        paymentMethod: _payment,
        idempotencyKey: _idempotencyKey,
      );
      if (mounted) Navigator.of(context).pop(order);
    } on ApiException catch (error) {
      if (mounted) setState(() => _submitError = error.message);
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final entries = widget.items.entries.toList();
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;
    final now = DateTime.now();
    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Container(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.9,
        ),
        padding: const EdgeInsets.fromLTRB(22, 11, 22, 20),
        decoration: const BoxDecoration(
          color: _cream,
          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        ),
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 38,
                  height: 4,
                  decoration: BoxDecoration(
                    color: const Color(0xFFD9D8D0),
                    borderRadius: BorderRadius.circular(5),
                  ),
                ),
              ),
              const SizedBox(height: 18),
              const Text(
                'Almost yours.',
                style: TextStyle(
                  color: _ink,
                  fontSize: 24,
                  letterSpacing: -0.6,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'Pickup from ${widget.canteen.name}',
                style: const TextStyle(color: _muted, fontSize: 13),
              ),
              const SizedBox(height: 18),
              ...entries.map((entry) {
                final item = widget.menu.firstWhere(
                  (menuItem) => menuItem.name == entry.key,
                );
                return Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          '${entry.value} × ${entry.key}',
                          style: const TextStyle(
                            color: _ink,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      Text(
                        '₹${item.price * entry.value}',
                        style: const TextStyle(
                          color: _ink,
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                );
              }),
              const Divider(color: Color(0xFFE2E0D8), height: 21),
              _checkoutSectionTitle('PICKUP TIME'),
              const SizedBox(height: 9),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [5, 30].map((minutes) {
                  final pickupTime = now.add(Duration(minutes: minutes));
                  final label =
                      'In $minutes min · ${TimeOfDay.fromDateTime(pickupTime).format(context)}';
                  final selected = minutes == _pickupMinutes;
                  return ChoiceChip(
                    label: Text(label),
                    selected: selected,
                    showCheckmark: false,
                    onSelected: (_) => setState(() => _pickupMinutes = minutes),
                    labelStyle: TextStyle(
                      color: selected ? Colors.white : _ink,
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                    ),
                    selectedColor: _green,
                    backgroundColor: Colors.white,
                    side: BorderSide(
                      color: selected ? _green : const Color(0xFFE4E2DA),
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 17),
              _checkoutSectionTitle(
                'PAYMENT AT ${widget.canteen.name.toUpperCase()}',
              ),
              const SizedBox(height: 9),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: widget.canteen.payments.map((method) {
                  final selected = method == _payment;
                  return ChoiceChip(
                    avatar: Icon(
                      method == 'UPI'
                          ? Icons.qr_code_rounded
                          : method == 'Card'
                          ? Icons.credit_card_rounded
                          : Icons.storefront_rounded,
                      size: 15,
                      color: selected ? Colors.white : _green,
                    ),
                    label: Text(method),
                    selected: selected,
                    showCheckmark: false,
                    onSelected: (_) => setState(() => _payment = method),
                    labelStyle: TextStyle(
                      color: selected ? Colors.white : _ink,
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                    ),
                    selectedColor: _green,
                    backgroundColor: Colors.white,
                    side: BorderSide(
                      color: selected ? _green : const Color(0xFFE4E2DA),
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 16),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFE8F0E6),
                  borderRadius: BorderRadius.circular(13),
                ),
                child: const Row(
                  children: [
                    Icon(Icons.info_outline_rounded, color: _green, size: 18),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Payment is not charged here. Complete it at pickup or use a payment provider.',
                        style: TextStyle(
                          color: _green,
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              if (_submitError != null) ...[
                const SizedBox(height: 8),
                Text(
                  _submitError!,
                  style: const TextStyle(
                    color: Color(0xFFAD4542),
                    fontSize: 12,
                  ),
                ),
              ],
              const SizedBox(height: 13),
              SizedBox(
                width: double.infinity,
                height: 52,
                child: FilledButton(
                  onPressed: _isSubmitting ? null : _placeOrder,
                  style: FilledButton.styleFrom(
                    backgroundColor: _green,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(15),
                    ),
                  ),
                  child: _isSubmitting
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : Text(
                          'Place order  ·  ₹${widget.total}',
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _checkoutSectionTitle(String title) {
    return Text(
      title,
      style: const TextStyle(
        color: _muted,
        fontSize: 10,
        letterSpacing: 0.8,
        fontWeight: FontWeight.w800,
      ),
    );
  }
}
