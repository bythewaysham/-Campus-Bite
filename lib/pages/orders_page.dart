part of '../main.dart';

class OrdersPage extends StatelessWidget {
  const OrdersPage({
    required this.orders,
    required this.latestOrderId,
    required this.loadError,
    required this.onRetry,
    required this.onExplore,
    super.key,
  });

  final List<CampusOrder> orders;
  final String? latestOrderId;
  final String? loadError;
  final VoidCallback onRetry;
  final VoidCallback onExplore;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
      children: [
        Text('Your orders', style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 5),
        const Text('Every bite, from order to pickup.'),
        const SizedBox(height: 20),
        if (loadError != null) ...[
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFFF9EDEA),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    loadError!,
                    style: const TextStyle(
                      color: Color(0xFFAD4542),
                      fontSize: 12,
                    ),
                  ),
                ),
                TextButton(onPressed: onRetry, child: const Text('Retry')),
              ],
            ),
          ),
          const SizedBox(height: 12),
        ],
        if (orders.isEmpty) _emptyOrders() else ...orders.map(_orderCard),
      ],
    );
  }

  Widget _emptyOrders() {
    return Container(
      margin: const EdgeInsets.only(top: 38),
      padding: const EdgeInsets.fromLTRB(24, 28, 24, 26),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(23),
        border: Border.all(color: const Color(0xFFECEBE5)),
      ),
      child: Column(
        children: [
          Container(
            width: 70,
            height: 70,
            decoration: BoxDecoration(
              color: const Color(0xFFE8F0E6),
              borderRadius: BorderRadius.circular(24),
            ),
            child: const Icon(
              Icons.receipt_long_rounded,
              size: 34,
              color: _green,
            ),
          ),
          const SizedBox(height: 16),
          const Text(
            'No orders yet',
            style: TextStyle(
              color: _ink,
              fontSize: 18,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 7),
          const Text(
            'Your next break-time favourite is just a few taps away.',
            textAlign: TextAlign.center,
            style: TextStyle(color: _muted, fontSize: 13, height: 1.4),
          ),
          const SizedBox(height: 19),
          FilledButton.icon(
            onPressed: onExplore,
            style: FilledButton.styleFrom(
              backgroundColor: _green,
              foregroundColor: Colors.white,
            ),
            icon: const Icon(Icons.restaurant_menu_rounded, size: 17),
            label: const Text('Explore canteens'),
          ),
        ],
      ),
    );
  }

  Widget _orderCard(CampusOrder order) {
    final isLatest = order.id == latestOrderId;
    return Container(
      margin: const EdgeInsets.only(bottom: 13),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(19),
        border: Border.all(color: const Color(0xFFECEBE5)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  order.canteen,
                  style: const TextStyle(
                    color: _ink,
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                decoration: BoxDecoration(
                  color: isLatest
                      ? const Color(0xFFE8F0E6)
                      : const Color(0xFFF2F0EA),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  _statusLabel(order.status),
                  style: TextStyle(
                    color: isLatest ? _green : _muted,
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 5),
          Text(
            'Order ${order.id}',
            style: const TextStyle(color: _muted, fontSize: 11),
          ),
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 12),
            child: Divider(height: 1, color: Color(0xFFECEBE5)),
          ),
          Text(
            order.summary,
            style: const TextStyle(color: _ink, fontSize: 12, height: 1.5),
          ),
          const SizedBox(height: 11),
          Row(
            children: [
              const Icon(Icons.schedule_rounded, color: _green, size: 15),
              const SizedBox(width: 5),
              Expanded(
                child: Text(
                  'Pickup ${order.pickup}',
                  style: const TextStyle(
                    color: _green,
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              Text(
                '₹${order.total}',
                style: const TextStyle(
                  color: _ink,
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
          const SizedBox(height: 5),
          Text(
            'Payment: ${order.payment}',
            style: const TextStyle(color: _muted, fontSize: 10),
          ),
        ],
      ),
    );
  }

  String _statusLabel(String status) => switch (status) {
    'accepted' => 'Accepted',
    'preparing' => 'Being prepared',
    'ready' => 'Ready for pickup',
    'completed' => 'Completed',
    'cancelled' => 'Cancelled',
    _ => 'Order placed',
  };
}
