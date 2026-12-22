import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:campus_bite/main.dart';

const _testCanteens = [
  Canteen(
    slug: 'the-green-fork',
    name: 'The Green Fork',
    shortName: 'Green Fork',
    subtitle: 'Fresh bowls & wraps',
    location: 'Student Centre',
    emoji: '🥗',
    wait: '8–12 min',
    rating: '4.8',
    color: Color(0xFFE4F0E3),
    icon: Icons.eco_rounded,
    payments: ['UPI', 'Card', 'Pay at pickup'],
  ),
  Canteen(
    slug: 'chai-and-chapters',
    name: 'Chai & Chapters',
    shortName: 'Chai & Chapters',
    subtitle: 'Chai, coffee & comfort',
    location: 'Library Courtyard',
    emoji: '☕',
    wait: '5–8 min',
    rating: '4.7',
    color: Color(0xFFF5E7D7),
    icon: Icons.coffee_rounded,
    payments: ['UPI', 'Pay at pickup'],
  ),
];

class _FakeCampusBiteApi implements CampusBiteApi {
  StudentProfile? _session;
  final List<CampusOrder> _orders = [];

  @override
  Future<StudentProfile?> restoreSession() async => _session;

  @override
  Future<StudentProfile> authenticate({
    required bool registering,
    required String name,
    required String email,
    required String password,
  }) async {
    _session = StudentProfile(
      name: registering ? name : email.split('@').first,
      email: email,
    );
    return _session!;
  }

  @override
  Future<void> signOut() async {
    _session = null;
  }

  @override
  Future<StudentProfile> updateProfile(String name) async {
    _session = StudentProfile(name: name, email: _session!.email);
    return _session!;
  }

  @override
  Future<List<Canteen>> getCanteens() async => _testCanteens;

  @override
  Future<List<MenuItem>> getMenu(String canteenSlug) async {
    if (canteenSlug == 'the-green-fork') {
      return const [
        MenuItem(
          name: 'Paneer Tikka Wrap',
          description: 'Smoky paneer · ready in 8 min',
          price: 119,
          category: 'Meals',
          icon: Icons.breakfast_dining_rounded,
          color: Color(0xFFE7D8BF),
          popular: true,
        ),
      ];
    }
    return const [
      MenuItem(
        name: 'Adrak Chai',
        description: 'Strong Assam tea with fresh ginger',
        price: 35,
        category: 'Drinks',
        icon: Icons.coffee_rounded,
        color: Color(0xFFE8D6C5),
      ),
    ];
  }

  @override
  Future<List<CampusOrder>> getOrders() async => List.of(_orders);

  @override
  Future<CampusOrder> createOrder({
    required String canteen,
    required Map<String, int> items,
    required DateTime pickupAt,
    required String paymentMethod,
    required String idempotencyKey,
  }) async {
    const prices = {'Paneer Tikka Wrap': 119, 'Adrak Chai': 35};
    final order = CampusOrder(
      id: '${_orders.length + 1}',
      canteen: canteen,
      summary: items.entries
          .map((entry) => '${entry.value} × ${entry.key}')
          .join(', '),
      total: items.entries.fold(
        0,
        (sum, entry) => sum + prices[entry.key]! * entry.value,
      ),
      pickup: '11:00 AM',
      payment: paymentMethod,
    );
    _orders.insert(0, order);
    return order;
  }
}

Future<void> _pumpApp(WidgetTester tester) async {
  await tester.pumpWidget(CampusBiteApp(api: _FakeCampusBiteApi()));
  await tester.pumpAndSettle();
}

Future<void> _signInToPreview(WidgetTester tester) async {
  await tester.enterText(
    find.byKey(const ValueKey('college-email')),
    'student@college.edu',
  );
  await tester.enterText(find.byKey(const ValueKey('password')), 'campus123');
  await tester.tap(find.byKey(const ValueKey('auth-submit')));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('student can place a canteen pre-order', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _pumpApp(tester);

    expect(find.text('Welcome back.'), findsOneWidget);
    await _signInToPreview(tester);
    expect(find.text('Pick your canteen'), findsOneWidget);
    expect(find.text('Green Fork'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Paneer Tikka Wrap'),
      250,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.drag(find.byType(ListView).first, const Offset(0, -180));
    await tester.pumpAndSettle();
    await tester.tap(find.text('ADD').first);
    await tester.pumpAndSettle();

    expect(find.text('View your bag'), findsOneWidget);
    expect(find.text('₹119'), findsWidgets);

    await tester.tap(find.text('View your bag'));
    await tester.pumpAndSettle();

    expect(find.text('Pickup from The Green Fork'), findsOneWidget);
    expect(find.text('UPI'), findsOneWidget);
    expect(find.text('Pay at pickup'), findsOneWidget);

    await tester.tap(find.text('Place order  ·  ₹119'));
    await tester.pumpAndSettle();

    expect(find.text('Your orders'), findsOneWidget);
    expect(find.text('The Green Fork'), findsOneWidget);
    expect(find.text('1 × Paneer Tikka Wrap'), findsOneWidget);
    expect(find.text('Order placed'), findsOneWidget);
  });

  testWidgets('canteen selection changes its menu and payment options', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _pumpApp(tester);
    await _signInToPreview(tester);
    await tester.drag(
      find.byKey(const ValueKey('canteen-carousel')),
      const Offset(-240, 0),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Chai & Chapters'));
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(
      find.text('Adrak Chai'),
      220,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.drag(find.byType(ListView).first, const Offset(0, -60));
    await tester.pumpAndSettle();
    expect(find.text('Adrak Chai'), findsOneWidget);
    final chaiRow = find
        .ancestor(of: find.text('Adrak Chai'), matching: find.byType(Row))
        .last;
    await tester.tap(find.descendant(of: chaiRow, matching: find.text('ADD')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('View your bag'));
    await tester.pumpAndSettle();

    expect(find.text('Pickup from Chai & Chapters'), findsOneWidget);
    expect(find.text('Pay at pickup'), findsOneWidget);
    expect(find.text('Card'), findsNothing);
    expect(find.text('1 × Adrak Chai'), findsOneWidget);
  });

  testWidgets('registration validates college email and matching password', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _pumpApp(tester);
    await tester.tap(find.text('Register'));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byKey(const ValueKey('student-name')),
      'Aanya Sharma',
    );
    await tester.enterText(
      find.byKey(const ValueKey('college-email')),
      'not-a-college-email',
    );
    await tester.enterText(find.byKey(const ValueKey('password')), 'campus123');
    await tester.enterText(
      find.byKey(const ValueKey('confirm-password')),
      'different123',
    );
    await tester.ensureVisible(find.byKey(const ValueKey('auth-submit')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('auth-submit')));
    await tester.pumpAndSettle();

    expect(find.text('Enter a valid college email address.'), findsOneWidget);
    expect(find.text('Passwords do not match.'), findsOneWidget);

    await tester.enterText(
      find.byKey(const ValueKey('college-email')),
      'aanya@college.edu',
    );
    await tester.enterText(
      find.byKey(const ValueKey('confirm-password')),
      'campus123',
    );
    await tester.ensureVisible(find.byKey(const ValueKey('auth-submit')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('auth-submit')));
    await tester.pumpAndSettle();

    expect(find.text('Pick your canteen'), findsOneWidget);
  });

  testWidgets('profile shows student details, edits name, and signs out', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await _pumpApp(tester);
    await tester.tap(find.text('Register'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('student-name')),
      'Aanya Sharma',
    );
    await tester.enterText(
      find.byKey(const ValueKey('college-email')),
      'aanya@college.edu',
    );
    await tester.enterText(find.byKey(const ValueKey('password')), 'campus123');
    await tester.enterText(
      find.byKey(const ValueKey('confirm-password')),
      'campus123',
    );
    await tester.ensureVisible(find.byKey(const ValueKey('auth-submit')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('auth-submit')));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('tab-profile')));
    await tester.pumpAndSettle();
    expect(find.text('Aanya Sharma'), findsOneWidget);
    expect(find.text('aanya@college.edu'), findsOneWidget);
    expect(find.text('Orders placed'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('profile-edit')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('profile-name-input')),
      'Aanya Singh',
    );
    await tester.tap(find.byKey(const ValueKey('profile-name-save')));
    await tester.pumpAndSettle();
    expect(find.text('Aanya Singh'), findsOneWidget);

    await tester.ensureVisible(find.byKey(const ValueKey('profile-sign-out')));
    await tester.tap(find.byKey(const ValueKey('profile-sign-out')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('confirm-sign-out')));
    await tester.pumpAndSettle();
    expect(find.text('Welcome back.'), findsOneWidget);
  });
}
