import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

part 'api_client.dart';
part 'pages/home_page.dart';
part 'pages/orders_page.dart';
part 'pages/checkout_sheet.dart';
part 'pages/auth_page.dart';
part 'pages/profile_page.dart';

void main() {
  runApp(const CampusBiteApp());
}

const _ink = Color(0xFF20251F);
const _green = Color(0xFF215C3B);
const _cream = Color(0xFFF8F7F1);
const _muted = Color(0xFF777D74);

class CampusBiteApp extends StatelessWidget {
  const CampusBiteApp({super.key, this.api = const HttpCampusBiteApi()});

  final CampusBiteApi api;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'CampusBite',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        scaffoldBackgroundColor: _cream,
        colorScheme: ColorScheme.fromSeed(seedColor: _green, surface: _cream),
        textTheme: const TextTheme(
          headlineSmall: TextStyle(
            color: _ink,
            fontSize: 26,
            fontWeight: FontWeight.w800,
            letterSpacing: -0.8,
          ),
          titleLarge: TextStyle(
            color: _ink,
            fontSize: 19,
            fontWeight: FontWeight.w800,
            letterSpacing: -0.3,
          ),
          titleMedium: TextStyle(
            color: _ink,
            fontSize: 15,
            fontWeight: FontWeight.w700,
          ),
          bodyMedium: TextStyle(color: _muted, fontSize: 13),
        ),
      ),
      home: AuthGate(api: api),
    );
  }
}

class AuthGate extends StatefulWidget {
  const AuthGate({required this.api, super.key});

  final CampusBiteApi api;

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  StudentProfile? _student;
  bool _loading = true;
  String? _restoreError;

  @override
  void initState() {
    super.initState();
    _restoreSession();
  }

  Future<void> _restoreSession() async {
    try {
      final student = await widget.api.restoreSession();
      if (!mounted) return;
      setState(() {
        _student = student;
        _loading = false;
        _restoreError = null;
      });
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _restoreError = error.message;
      });
    }
  }

  Future<StudentProfile> _authenticate({
    required bool registering,
    required String name,
    required String email,
    required String password,
  }) async {
    final student = await widget.api.authenticate(
      registering: registering,
      name: name,
      email: email,
      password: password,
    );
    if (mounted) setState(() => _student = student);
    return student;
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (_restoreError != null) {
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(_restoreError!, textAlign: TextAlign.center),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () {
                    setState(() {
                      _loading = true;
                      _restoreError = null;
                    });
                    _restoreSession();
                  },
                  child: const Text('Try again'),
                ),
              ],
            ),
          ),
        ),
      );
    }
    final student = _student;
    if (student != null) {
      return CampusHomePage(
        student: student,
        api: widget.api,
        onSignOut: () async {
          try {
            await widget.api.signOut();
          } finally {
            if (mounted) setState(() => _student = null);
          }
        },
      );
    }
    return AuthPage(
      onContinue: _authenticate,
    );
  }
}

class StudentProfile {
  const StudentProfile({required this.name, required this.email});

  final String name;
  final String email;
}

class Canteen {
  const Canteen({
    required this.slug,
    required this.name,
    required this.shortName,
    required this.subtitle,
    required this.location,
    required this.emoji,
    required this.wait,
    required this.rating,
    required this.color,
    required this.icon,
    required this.payments,
  });

  final String slug;
  final String name;
  final String shortName;
  final String subtitle;
  final String location;
  final String emoji;
  final String wait;
  final String rating;
  final Color color;
  final IconData icon;
  final List<String> payments;
}

class MenuItem {
  const MenuItem({
    required this.name,
    required this.description,
    required this.price,
    required this.category,
    required this.icon,
    required this.color,
    this.popular = false,
  });

  final String name;
  final String description;
  final int price;
  final String category;
  final IconData icon;
  final Color color;
  final bool popular;
}

class CampusOrder {
  const CampusOrder({
    required this.id,
    required this.canteen,
    required this.summary,
    required this.total,
    required this.pickup,
    required this.payment,
    this.status = 'placed',
  });

  final String id;
  final String canteen;
  final String summary;
  final int total;
  final String pickup;
  final String payment;
  final String status;
}

const _canteens = [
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
  Canteen(
    slug: 'tiffin-express',
    name: 'Tiffin Express',
    shortName: 'Tiffin Express',
    subtitle: 'Homestyle Indian meals',
    location: 'Main Quad',
    emoji: '🍛',
    wait: '10–15 min',
    rating: '4.6',
    color: Color(0xFFF6E8C9),
    icon: Icons.ramen_dining_rounded,
    payments: ['UPI', 'Card', 'Pay at pickup'],
  ),
  Canteen(
    slug: 'nukkad-bites',
    name: 'Nukkad Bites',
    shortName: 'Nukkad Bites',
    subtitle: 'Street food, campus style',
    location: 'Sports Block',
    emoji: '🌯',
    wait: '7–10 min',
    rating: '4.7',
    color: Color(0xFFF5DFD8),
    icon: Icons.local_pizza_rounded,
    payments: ['UPI', 'Pay at pickup'],
  ),
  Canteen(
    slug: 'campus-coffee-co',
    name: 'Campus Coffee Co.',
    shortName: 'Coffee Co.',
    subtitle: 'Coffee & quick bites',
    location: 'Innovation Hub',
    emoji: '🧋',
    wait: '4–7 min',
    rating: '4.9',
    color: Color(0xFFE7E2F3),
    icon: Icons.local_cafe_rounded,
    payments: ['UPI', 'Card'],
  ),
  Canteen(
    slug: 'desi-dabba',
    name: 'Desi Dabba',
    shortName: 'Desi Dabba',
    subtitle: 'Thalis made with love',
    location: 'East Wing',
    emoji: '🍱',
    wait: '12–18 min',
    rating: '4.5',
    color: Color(0xFFF2E5D2),
    icon: Icons.lunch_dining_rounded,
    payments: ['UPI', 'Card', 'Pay at pickup'],
  ),
];

const Map<int, List<MenuItem>> _menusByCanteen = {
  0: [
    MenuItem(
      name: 'Paneer Tikka Wrap',
      description: 'Smoky paneer · ready in 8 min',
      price: 119,
      category: 'Meals',
      icon: Icons.breakfast_dining_rounded,
      color: Color(0xFFE7D8BF),
      popular: true,
    ),
    MenuItem(
      name: 'Masala Cheese Toastie',
      description: 'Toasted & cheesy · ready in 6 min',
      price: 79,
      category: 'Snacks',
      icon: Icons.bakery_dining_rounded,
      color: Color(0xFFF3DFC0),
    ),
    MenuItem(
      name: 'Cold Coffee',
      description: 'Freshly blended · ready in 4 min',
      price: 89,
      category: 'Drinks',
      icon: Icons.local_cafe_rounded,
      color: Color(0xFFE2D8D0),
    ),
    MenuItem(
      name: 'Veggie Rice Bowl',
      description: 'Herbed rice · ready in 10 min',
      price: 139,
      category: 'Meals',
      icon: Icons.rice_bowl_rounded,
      color: Color(0xFFDCE9D6),
    ),
  ],
  1: [
    MenuItem(
      name: 'Butter Croissant',
      description: 'Flaky, buttery and baked fresh',
      price: 69,
      category: 'Snacks',
      icon: Icons.bakery_dining_rounded,
      color: Color(0xFFF3DFC0),
      popular: true,
    ),
    MenuItem(
      name: 'Cinnamon Bun',
      description: 'Soft, warm bun with a cinnamon swirl',
      price: 65,
      category: 'Snacks',
      icon: Icons.cookie_rounded,
      color: Color(0xFFEBD8C5),
    ),
    MenuItem(
      name: 'Adrak Chai',
      description: 'Strong Assam tea with fresh ginger',
      price: 35,
      category: 'Drinks',
      icon: Icons.coffee_rounded,
      color: Color(0xFFE8D6C5),
    ),
    MenuItem(
      name: 'Cold Coffee',
      description: 'Creamy iced coffee, brewed in-house',
      price: 95,
      category: 'Drinks',
      icon: Icons.local_cafe_rounded,
      color: Color(0xFFE2D8D0),
    ),
  ],
  2: [
    MenuItem(
      name: 'Rajma Chawal',
      description: 'Slow-cooked rajma with steamed rice',
      price: 129,
      category: 'Meals',
      icon: Icons.rice_bowl_rounded,
      color: Color(0xFFE6D9C6),
      popular: true,
    ),
    MenuItem(
      name: 'Paneer Thali',
      description: 'Paneer curry, dal, roti, rice & salad',
      price: 169,
      category: 'Meals',
      icon: Icons.lunch_dining_rounded,
      color: Color(0xFFF0E1C5),
    ),
    MenuItem(
      name: 'Aloo Paratha',
      description: 'Stuffed paratha with curd and pickle',
      price: 89,
      category: 'Snacks',
      icon: Icons.breakfast_dining_rounded,
      color: Color(0xFFEBD8B8),
    ),
    MenuItem(
      name: 'Sweet Lassi',
      description: 'Chilled, creamy and lightly sweet',
      price: 49,
      category: 'Drinks',
      icon: Icons.local_drink_rounded,
      color: Color(0xFFF2E5B8),
    ),
  ],
  3: [
    MenuItem(
      name: 'Mumbai Vada Pav',
      description: 'Spiced potato fritter, chutneys, soft pav',
      price: 45,
      category: 'Snacks',
      icon: Icons.lunch_dining_rounded,
      color: Color(0xFFF0D7BF),
      popular: true,
    ),
    MenuItem(
      name: 'Pav Bhaji',
      description: 'Buttery pav with slow-cooked bhaji',
      price: 99,
      category: 'Meals',
      icon: Icons.fastfood_rounded,
      color: Color(0xFFF3DFC0),
    ),
    MenuItem(
      name: 'Masala Corn',
      description: 'Sweet corn, lime and house masala',
      price: 59,
      category: 'Snacks',
      icon: Icons.local_dining_rounded,
      color: Color(0xFFF2E5B8),
    ),
    MenuItem(
      name: 'Nimbu Soda',
      description: 'Fresh lime soda, sweet or salted',
      price: 39,
      category: 'Drinks',
      icon: Icons.local_drink_rounded,
      color: Color(0xFFE2E9D1),
    ),
  ],
  4: [
    MenuItem(
      name: 'Pesto Veg Sandwich',
      description: 'Basil pesto, grilled veggies, sourdough',
      price: 129,
      category: 'Meals',
      icon: Icons.bakery_dining_rounded,
      color: Color(0xFFDCE9D6),
      popular: true,
    ),
    MenuItem(
      name: 'Classic Americano',
      description: 'A double shot, smooth and balanced',
      price: 89,
      category: 'Drinks',
      icon: Icons.coffee_rounded,
      color: Color(0xFFE2D8D0),
    ),
    MenuItem(
      name: 'Iced Mocha',
      description: 'Espresso, chocolate and cold milk',
      price: 119,
      category: 'Drinks',
      icon: Icons.local_cafe_rounded,
      color: Color(0xFFE7D8CF),
    ),
    MenuItem(
      name: 'Chocolate Brownie',
      description: 'Fudgy centre with a crackly top',
      price: 69,
      category: 'Snacks',
      icon: Icons.cake_rounded,
      color: Color(0xFFE7D1C8),
    ),
  ],
  5: [
    MenuItem(
      name: 'Dal Tadka Thali',
      description: 'Dal, seasonal sabzi, roti, rice & salad',
      price: 149,
      category: 'Meals',
      icon: Icons.lunch_dining_rounded,
      color: Color(0xFFF0E1C5),
      popular: true,
    ),
    MenuItem(
      name: 'Chole Kulche',
      description: 'Amritsari chole with soft kulche',
      price: 119,
      category: 'Meals',
      icon: Icons.rice_bowl_rounded,
      color: Color(0xFFE7D8BF),
    ),
    MenuItem(
      name: 'Gulab Jamun',
      description: 'Two warm khoya dumplings in syrup',
      price: 39,
      category: 'Snacks',
      icon: Icons.bakery_dining_rounded,
      color: Color(0xFFE8D3C4),
    ),
    MenuItem(
      name: 'Mango Lassi',
      description: 'A chilled, creamy seasonal favourite',
      price: 59,
      category: 'Drinks',
      icon: Icons.local_drink_rounded,
      color: Color(0xFFF2E5B8),
    ),
  ],
};
