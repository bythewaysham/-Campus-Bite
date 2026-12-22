part of '../main.dart';

class CampusHomePage extends StatefulWidget {
  const CampusHomePage({
    required this.student,
    required this.api,
    required this.onSignOut,
    super.key,
  });

  final StudentProfile student;
  final CampusBiteApi api;
  final Future<void> Function() onSignOut;

  @override
  State<CampusHomePage> createState() => _CampusHomePageState();
}

class _CampusHomePageState extends State<CampusHomePage> {
  late String _studentName;
  List<Canteen> _canteenData = List.of(_canteens);
  Map<String, List<MenuItem>> _menusData = {
    for (final entry in _menusByCanteen.entries)
      _canteens[entry.key].slug: entry.value,
  };
  int _selectedCanteen = 0;
  int _selectedTab = 0;
  String _category = 'All';
  String _search = '';
  String? _lastOrderId;
  String? _ordersError;
  final Map<String, int> _cart = {};
  final List<CampusOrder> _orders = [];

  @override
  void initState() {
    super.initState();
    _studentName = widget.student.name;
    _loadCatalog();
    _loadOrders();
  }

  Future<void> _loadCatalog() async {
    try {
      final canteens = await widget.api.getCanteens();
      if (canteens.isEmpty) {
        throw const ApiException('No canteens are currently available.');
      }
      final menus = await Future.wait(
        canteens.map((canteen) => widget.api.getMenu(canteen.slug)),
      );
      if (!mounted) return;
      setState(() {
        _canteenData = canteens;
        _menusData = {
          for (var index = 0; index < canteens.length; index++)
            canteens[index].slug: menus[index],
        };
        _selectedCanteen = _selectedCanteen.clamp(0, canteens.length - 1);
        _catalogError = null;
        _cart.clear();
      });
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() => _catalogError = error.message);
    }
  }

  Future<void> _loadOrders() async {
    try {
      final orders = await widget.api.getOrders();
      if (!mounted) return;
      setState(() {
        _orders
          ..clear()
          ..addAll(orders);
        _ordersError = null;
      });
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() => _ordersError = error.message);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(error.message),
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  String? _catalogError;
  Canteen get _canteen => _canteenData[_selectedCanteen];
  List<MenuItem> get _canteenMenu => _menusData[_canteen.slug] ?? const [];

  int get _cartCount => _cart.values.fold(0, (sum, quantity) => sum + quantity);

  int get _cartTotal {
    return _cart.entries.fold(0, (sum, entry) {
      final item = _canteenMenu.firstWhere(
        (menuItem) => menuItem.name == entry.key,
      );
      return sum + item.price * entry.value;
    });
  }

  List<MenuItem> get _visibleMenu {
    return _canteenMenu.where((item) {
      final matchesCategory = _category == 'All' || item.category == _category;
      final query = _search.trim().toLowerCase();
      final matchesSearch =
          query.isEmpty ||
          item.name.toLowerCase().contains(query) ||
          item.description.toLowerCase().contains(query);
      return matchesCategory && matchesSearch;
    }).toList();
  }

  void _changeQuantity(MenuItem item, int change) {
    setState(() {
      final next = (_cart[item.name] ?? 0) + change;
      if (next <= 0) {
        _cart.remove(item.name);
      } else {
        _cart[item.name] = next;
      }
    });
  }

  Future<void> _openCheckout() async {
    if (_cart.isEmpty) return;
    final order = await showModalBottomSheet<CampusOrder>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (context) => CheckoutSheet(
        canteen: _canteen,
        menu: _canteenMenu,
        items: Map.of(_cart),
        total: _cartTotal,
        api: widget.api,
      ),
    );
    if (order == null || !mounted) return;
    setState(() {
      _orders.insert(0, order);
      _lastOrderId = order.id;
      _cart.clear();
      _selectedTab = 1;
    });
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('Order ${order.id} placed — we’ll see you at pickup!'),
        behavior: SnackBarBehavior.floating,
        backgroundColor: _green,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            _topBar(),
            Expanded(
              child: switch (_selectedTab) {
                0 => _homeContent(),
                1 => _ordersContent(),
                _ => _profileContent(),
              },
            ),
            if (_selectedTab == 0 && _cartCount > 0) _cartBar(),
            _bottomNavigation(),
          ],
        ),
      ),
    );
  }

  Widget _topBar() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(22, 14, 20, 10),
      child: Row(
        children: [
          Container(
            width: 39,
            height: 39,
            decoration: BoxDecoration(
              color: _green,
              borderRadius: BorderRadius.circular(13),
            ),
            child: const Icon(
              Icons.restaurant_rounded,
              color: Colors.white,
              size: 22,
            ),
          ),
          const SizedBox(width: 10),
          RichText(
            text: const TextSpan(
              style: TextStyle(
                fontSize: 21,
                letterSpacing: -0.9,
                fontWeight: FontWeight.w800,
                color: _ink,
              ),
              children: [
                TextSpan(text: 'campus'),
                TextSpan(
                  text: 'bite',
                  style: TextStyle(color: _green),
                ),
              ],
            ),
          ),
          const Spacer(),
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(13),
              border: Border.all(color: const Color(0xFFECEBE5)),
            ),
            child: const Icon(Icons.school_rounded, color: _green, size: 19),
          ),
        ],
      ),
    );
  }

  Widget _homeContent() {
    return ListView(
      padding: const EdgeInsets.only(bottom: 14),
      children: [
        if (_catalogError != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFFF9EDEA),
                borderRadius: BorderRadius.circular(13),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      _catalogError!,
                      style: const TextStyle(
                        color: Color(0xFFAD4542),
                        fontSize: 11,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: _loadCatalog,
                    child: const Text('Retry'),
                  ),
                ],
              ),
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(22, 12, 22, 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Hey, hungry?',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              const SizedBox(height: 4),
              const Text('Good food, ready when your break begins.'),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: _breakBanner(),
        ),
        const SizedBox(height: 25),
        _sectionHeading(
          'Pick your canteen',
          '${_canteenData.length} spots on campus',
        ),
        const SizedBox(height: 12),
        SizedBox(
          height: 121,
          child: ListView.separated(
            key: const ValueKey('canteen-carousel'),
            padding: const EdgeInsets.symmetric(horizontal: 20),
            scrollDirection: Axis.horizontal,
            itemCount: _canteenData.length,
            separatorBuilder: (_, _) => const SizedBox(width: 10),
            itemBuilder: (context, index) {
              final canteen = _canteenData[index];
              return _canteenCard(canteen, index, index == _selectedCanteen);
            },
          ),
        ),
        const SizedBox(height: 26),
        _sectionHeading('What sounds good?', 'Prices from ₹59'),
        const SizedBox(height: 12),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: _searchField(),
        ),
        const SizedBox(height: 12),
        _categoryPicker(),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 4),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  _canteen.name,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
              const Icon(
                Icons.star_rounded,
                color: Color(0xFFEEA83B),
                size: 18,
              ),
              const SizedBox(width: 2),
              Text(
                _canteen.rating,
                style: const TextStyle(
                  color: _ink,
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
          child: Row(
            children: [
              const Icon(Icons.schedule_rounded, size: 14, color: _muted),
              const SizedBox(width: 4),
              Text(
                'Ready in ${_canteen.wait}',
                style: const TextStyle(fontSize: 12, color: _muted),
              ),
              const SizedBox(width: 12),
              const Icon(Icons.payments_outlined, size: 14, color: _muted),
              const SizedBox(width: 4),
              Expanded(
                child: Text(
                  _canteen.payments.join(' · '),
                  style: const TextStyle(fontSize: 12, color: _muted),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
        ),
        if (_visibleMenu.isEmpty)
          const Padding(
            padding: EdgeInsets.all(36),
            child: Center(child: Text('No dishes match that search.')),
          )
        else
          ..._visibleMenu.map(_menuCard),
      ],
    );
  }

  Widget _breakBanner() {
    return Container(
      padding: const EdgeInsets.fromLTRB(19, 17, 15, 17),
      decoration: BoxDecoration(
        color: _green,
        borderRadius: BorderRadius.circular(23),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFF36764F),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.bolt_rounded, size: 13, color: Colors.white),
                      SizedBox(width: 3),
                      Text(
                        'BEAT THE RUSH',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 9,
                          letterSpacing: 0.7,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const Text(
                  'Your break,\nserved better.',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 22,
                    height: 1.08,
                    letterSpacing: -0.6,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  'Pre-order now. Pick up on time.',
                  style: TextStyle(
                    color: Colors.white.withValues(alpha: 0.78),
                    fontSize: 12,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Container(
            width: 92,
            height: 92,
            decoration: BoxDecoration(
              color: const Color(0xFF36764F),
              borderRadius: BorderRadius.circular(30),
            ),
            child: const Icon(
              Icons.lunch_dining_rounded,
              color: Color(0xFFFFD88D),
              size: 54,
            ),
          ),
        ],
      ),
    );
  }

  Widget _sectionHeading(String title, String trailing) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Row(
        children: [
          Expanded(
            child: Text(title, style: Theme.of(context).textTheme.titleLarge),
          ),
          Text(
            trailing,
            style: const TextStyle(
              color: _muted,
              fontSize: 11,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }

  Widget _canteenCard(Canteen canteen, int index, bool selected) {
    return InkWell(
      onTap: () => setState(() {
        _selectedCanteen = index;
        _cart.clear();
        _category = 'All';
      }),
      borderRadius: BorderRadius.circular(18),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        width: 148,
        padding: const EdgeInsets.all(11),
        decoration: BoxDecoration(
          color: selected ? const Color(0xFFE8F0E6) : Colors.white,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: selected ? _green : const Color(0xFFECEBE5),
            width: selected ? 1.5 : 1,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    color: canteen.color,
                    borderRadius: BorderRadius.circular(11),
                  ),
                  child: Icon(canteen.icon, size: 18, color: _green),
                ),
                const Spacer(),
                const Icon(
                  Icons.star_rounded,
                  color: Color(0xFFEEA83B),
                  size: 14,
                ),
                Text(
                  canteen.rating,
                  style: const TextStyle(
                    color: _ink,
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
            const Spacer(),
            Text(
              canteen.shortName,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: _ink,
                fontSize: 12,
                fontWeight: FontWeight.w800,
              ),
            ),
            const SizedBox(height: 3),
            Text(
              canteen.wait,
              style: const TextStyle(color: _muted, fontSize: 10),
            ),
          ],
        ),
      ),
    );
  }

  Widget _searchField() {
    return TextField(
      onChanged: (value) => setState(() => _search = value),
      decoration: InputDecoration(
        hintText: 'Search dishes, snacks, drinks...',
        hintStyle: const TextStyle(color: _muted, fontSize: 13),
        prefixIcon: const Icon(Icons.search_rounded, color: _muted, size: 20),
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(vertical: 13),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(15),
          borderSide: const BorderSide(color: Color(0xFFECEBE5)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(15),
          borderSide: const BorderSide(color: Color(0xFFECEBE5)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(15),
          borderSide: const BorderSide(color: _green, width: 1.2),
        ),
      ),
    );
  }

  Widget _categoryPicker() {
    const categories = ['All', 'Meals', 'Snacks', 'Drinks'];
    return SizedBox(
      height: 38,
      child: ListView.separated(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        scrollDirection: Axis.horizontal,
        itemCount: categories.length,
        separatorBuilder: (_, _) => const SizedBox(width: 8),
        itemBuilder: (context, index) {
          final category = categories[index];
          final selected = category == _category;
          return ChoiceChip(
            label: Text(category),
            selected: selected,
            showCheckmark: false,
            onSelected: (_) => setState(() => _category = category),
            labelStyle: TextStyle(
              color: selected ? Colors.white : _muted,
              fontSize: 12,
              fontWeight: FontWeight.w700,
            ),
            backgroundColor: Colors.white,
            selectedColor: _green,
            side: BorderSide(
              color: selected ? _green : const Color(0xFFECEBE5),
            ),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(18),
            ),
            padding: const EdgeInsets.symmetric(horizontal: 11),
          );
        },
      ),
    );
  }

  Widget _menuCard(MenuItem item) {
    final quantity = _cart[item.name] ?? 0;
    return Container(
      margin: const EdgeInsets.fromLTRB(20, 6, 20, 7),
      padding: const EdgeInsets.all(11),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: const Color(0xFFECEBE5)),
      ),
      child: Row(
        children: [
          Container(
            width: 75,
            height: 75,
            decoration: BoxDecoration(
              color: item.color,
              borderRadius: BorderRadius.circular(14),
            ),
            child: Icon(item.icon, size: 35, color: _green),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (item.popular)
                  const Padding(
                    padding: EdgeInsets.only(bottom: 3),
                    child: Text(
                      '★  STUDENT FAVOURITE',
                      style: TextStyle(
                        color: Color(0xFFB26D20),
                        fontSize: 8,
                        letterSpacing: 0.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                Text(
                  item.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: _ink,
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 3),
                Text(
                  item.description,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: _muted,
                    fontSize: 10,
                    height: 1.25,
                  ),
                ),
                const SizedBox(height: 7),
                Text(
                  '₹${item.price}',
                  style: const TextStyle(
                    color: _ink,
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          _quantityControl(item, quantity),
        ],
      ),
    );
  }

  Widget _quantityControl(MenuItem item, int quantity) {
    if (quantity == 0) {
      return SizedBox(
        height: 34,
        child: OutlinedButton(
          onPressed: () => _changeQuantity(item, 1),
          style: OutlinedButton.styleFrom(
            foregroundColor: _green,
            side: const BorderSide(color: _green),
            padding: const EdgeInsets.symmetric(horizontal: 12),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(10),
            ),
          ),
          child: const Text(
            'ADD',
            style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800),
          ),
        ),
      );
    }
    return Container(
      height: 34,
      decoration: BoxDecoration(
        color: _green,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          _quantityButton(
            Icons.remove_rounded,
            () => _changeQuantity(item, -1),
          ),
          Text(
            '$quantity',
            style: const TextStyle(
              color: Colors.white,
              fontSize: 12,
              fontWeight: FontWeight.w800,
            ),
          ),
          _quantityButton(Icons.add_rounded, () => _changeQuantity(item, 1)),
        ],
      ),
    );
  }

  Widget _quantityButton(IconData icon, VoidCallback onPressed) {
    return InkWell(
      onTap: onPressed,
      borderRadius: BorderRadius.circular(10),
      child: SizedBox(
        width: 29,
        height: 34,
        child: Icon(icon, size: 15, color: Colors.white),
      ),
    );
  }

  Widget _cartBar() {
    return Container(
      padding: const EdgeInsets.fromLTRB(18, 11, 18, 12),
      color: _cream,
      child: SizedBox(
        height: 53,
        child: FilledButton(
          onPressed: _openCheckout,
          style: FilledButton.styleFrom(
            backgroundColor: _green,
            foregroundColor: Colors.white,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
          ),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  '$_cartCount',
                  style: const TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              const SizedBox(width: 11),
              const Expanded(
                child: Text(
                  'View your bag',
                  style: TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              Text(
                '₹$_cartTotal',
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(width: 8),
              const Icon(Icons.arrow_forward_rounded, size: 19),
            ],
          ),
        ),
      ),
    );
  }

  Widget _ordersContent() {
    return OrdersPage(
      orders: _orders,
      latestOrderId: _lastOrderId,
      loadError: _ordersError,
      onRetry: _loadOrders,
      onExplore: () => setState(() => _selectedTab = 0),
    );
  }

  Widget _profileContent() {
    return ProfilePage(
      student: StudentProfile(name: _studentName, email: widget.student.email),
      orderCount: _orders.length,
      canteenCount: _canteenData.length,
      onNameChanged: (name) async {
        try {
          final updated = await widget.api.updateProfile(name);
          if (mounted) setState(() => _studentName = updated.name);
        } on ApiException catch (error) {
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(error.message)),
          );
        }
      },
      onOrdersTap: () => setState(() => _selectedTab = 1),
      onSignOut: widget.onSignOut,
    );
  }

  Widget _bottomNavigation() {
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 8, 14, 18),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(top: BorderSide(color: Color(0xFFECEBE5))),
      ),
      child: Row(
        children: [
          _navItem(0, Icons.home_rounded, 'Home'),
          _navItem(1, Icons.receipt_long_rounded, 'Orders'),
          _navItem(2, Icons.person_outline_rounded, 'Profile'),
        ],
      ),
    );
  }

  Widget _navItem(int index, IconData icon, String label) {
    final selected = _selectedTab == index;
    return Expanded(
      child: InkWell(
        key: ValueKey('tab-${label.toLowerCase()}'),
        onTap: () {
          setState(() => _selectedTab = index);
        },
        borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                icon,
                size: 21,
                color: selected ? _green : const Color(0xFF92968E),
              ),
              const SizedBox(height: 3),
              Text(
                label,
                style: TextStyle(
                  color: selected ? _green : const Color(0xFF92968E),
                  fontSize: 10,
                  fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
