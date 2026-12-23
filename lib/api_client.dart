part of 'main.dart';

typedef Authenticator = Future<StudentProfile> Function({
  required bool registering,
  required String name,
  required String email,
  required String password,
});

abstract interface class CampusBiteApi {
  Future<StudentProfile?> restoreSession();
  Future<StudentProfile> authenticate({
    required bool registering,
    required String name,
    required String email,
    required String password,
  });
  Future<void> signOut();
  Future<StudentProfile> updateProfile(String name);
  Future<List<Canteen>> getCanteens();
  Future<List<MenuItem>> getMenu(String canteenSlug);
  Future<List<CampusOrder>> getOrders();
  Future<CampusOrder> createOrder({
    required String canteen,
    required Map<String, int> items,
    required DateTime pickupAt,
    required String paymentMethod,
    required String idempotencyKey,
  });
}

class ApiException implements Exception {
  const ApiException(this.message, {this.statusCode});

  final String message;
  final int? statusCode;

  @override
  String toString() => message;
}

class HttpCampusBiteApi implements CampusBiteApi {
  const HttpCampusBiteApi();

  static const _baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://campusbite-api-wlmj.onrender.com/api/v1',
  );
  static const _storage = FlutterSecureStorage();
  static final _client = http.Client();
  static const _tokenKey = 'campusbite_access_token';
  static const _refreshTokenKey = 'campusbite_refresh_token';

  Uri _uri(String path) => Uri.parse('$_baseUrl$path');

  Future<http.Response> _send({
    required String method,
    required String path,
    required Map<String, String> headers,
    Map<String, Object?>? body,
  }) async {
    try {
      final request = http.Request(method, _uri(path))
        ..headers.addAll(headers);
      if (body != null) request.body = jsonEncode(body);
      final streamed = await _client.send(request).timeout(
        const Duration(seconds: 60),
      );
      return await http.Response.fromStream(streamed);
    } on TimeoutException {
      throw const ApiException('The server took too long to respond. Try again.');
    } on http.ClientException {
      throw const ApiException(
        'Could not reach CampusBite. Check the API address and your connection.',
      );
    }
  }

  Future<bool> _refreshAccessToken() async {
    final refreshToken = await _storage.read(key: _refreshTokenKey);
    if (refreshToken == null) return false;
    try {
      final response = await _send(
        method: 'POST',
        path: '/auth/refresh',
        headers: const {'Content-Type': 'application/json'},
        body: {'refreshToken': refreshToken},
      );
      if (response.statusCode < 200 || response.statusCode >= 300) return false;
      final decoded = jsonDecode(response.body) as Map<String, dynamic>;
      await _storage.write(key: _tokenKey, value: decoded['token'] as String);
      await _storage.write(
        key: _refreshTokenKey,
        value: decoded['refreshToken'] as String,
      );
      return true;
    } on ApiException {
      return false;
    } on FormatException {
      return false;
    }
  }

  Future<Map<String, dynamic>> _request(
    String method,
    String path, {
    Map<String, Object?>? body,
    bool authenticated = false,
    Map<String, String> extraHeaders = const {},
  }) async {
    Future<http.Response> sendWithToken() async {
      final headers = <String, String>{
        'Content-Type': 'application/json',
        ...extraHeaders,
      };
      if (authenticated) {
        final token = await _storage.read(key: _tokenKey);
        if (token == null) {
          throw const ApiException('Your session has expired. Please sign in.');
        }
        headers['Authorization'] = 'Bearer $token';
      }
      return _send(method: method, path: path, headers: headers, body: body);
    }

    var response = await sendWithToken();
    if (authenticated &&
        response.statusCode == 401 &&
        path != '/auth/refresh' &&
        await _refreshAccessToken()) {
      response = await sendWithToken();
    }
    Map<String, dynamic> decoded;
    try {
      decoded = response.body.isEmpty
          ? <String, dynamic>{}
          : jsonDecode(response.body) as Map<String, dynamic>;
    } on FormatException {
      throw const ApiException('The server returned an invalid response.');
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final error = decoded['error'] as Map<String, dynamic>?;
      throw ApiException(
        error?['message'] as String? ?? 'Request failed. Please try again.',
        statusCode: response.statusCode,
      );
    }
    return decoded;
  }

  StudentProfile _profile(Map<String, dynamic> json) => StudentProfile(
    name: json['name'] as String,
    email: json['email'] as String,
  );

  Canteen _canteen(Map<String, dynamic> json) {
    final name = json['name'] as String;
    Canteen? template;
    for (final canteen in _canteens) {
      if (canteen.name == name) {
        template = canteen;
        break;
      }
    }
    return Canteen(
      slug: json['slug'] as String,
      name: name,
      shortName: json['shortName'] as String,
      subtitle: json['subtitle'] as String,
      location: json['location'] as String,
      emoji: json['emoji'] as String,
      wait: json['wait'] as String,
      rating: (json['rating'] as num).toStringAsFixed(1),
      color: template?.color ?? const Color(0xFFE8F0E6),
      icon: template?.icon ?? Icons.storefront_rounded,
      payments: (json['payments'] as List<dynamic>).cast<String>(),
    );
  }

  MenuItem _menuItem(Map<String, dynamic> json) {
    final name = json['name'] as String;
    final category = json['category'] as String;
    MenuItem? template;
    for (final items in _menusByCanteen.values) {
      for (final item in items) {
        if (item.name == name) {
          template = item;
          break;
        }
      }
      if (template != null) break;
    }
    return MenuItem(
      name: name,
      description: json['description'] as String,
      price: (json['price'] as num).round(),
      category: category,
      icon: template?.icon ?? switch (category) {
        'Meals' => Icons.lunch_dining_rounded,
        'Snacks' => Icons.bakery_dining_rounded,
        _ => Icons.local_cafe_rounded,
      },
      color: template?.color ?? const Color(0xFFE8F0E6),
      popular: json['popular'] as bool,
    );
  }

  CampusOrder _order(Map<String, dynamic> json) => CampusOrder(
    id: json['id'] as String,
    canteen: json['canteen'] as String,
    summary: json['summary'] as String,
    total: (json['total'] as num).round(),
    pickup: json['pickup'] as String,
    payment: json['payment'] as String,
    status: json['status'] as String? ?? 'placed',
  );

  @override
  Future<StudentProfile?> restoreSession() async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) return null;
    try {
      final response = await _request('GET', '/auth/me', authenticated: true);
      return _profile(response['user'] as Map<String, dynamic>);
    } on ApiException catch (error) {
      if (error.statusCode == 401) {
        await _storage.delete(key: _tokenKey);
        await _storage.delete(key: _refreshTokenKey);
        return null;
      }
      rethrow;
    }
  }

  @override
  Future<StudentProfile> authenticate({
    required bool registering,
    required String name,
    required String email,
    required String password,
  }) async {
    final response = await _request(
      'POST',
      registering ? '/auth/register' : '/auth/login',
      body: {
        if (registering) 'name': name.trim(),
        'email': email.trim(),
        'password': password,
      },
    );
    await _storage.write(key: _tokenKey, value: response['token'] as String);
    await _storage.write(
      key: _refreshTokenKey,
      value: response['refreshToken'] as String,
    );
    return _profile(response['user'] as Map<String, dynamic>);
  }

  @override
  Future<void> signOut() async {
    final refreshToken = await _storage.read(key: _refreshTokenKey);
    try {
      if (refreshToken != null) {
        await _request(
          'POST',
          '/auth/logout',
          authenticated: true,
          body: {'refreshToken': refreshToken},
        );
      }
    } finally {
      await _storage.delete(key: _tokenKey);
      await _storage.delete(key: _refreshTokenKey);
    }
  }

  @override
  Future<StudentProfile> updateProfile(String name) async {
    final response = await _request(
      'PATCH',
      '/users/me',
      authenticated: true,
      body: {'name': name.trim()},
    );
    return _profile(response['user'] as Map<String, dynamic>);
  }

  @override
  Future<List<Canteen>> getCanteens() async {
    final response = await _request('GET', '/canteens');
    return (response['canteens'] as List<dynamic>)
        .map((canteen) => _canteen(canteen as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<List<MenuItem>> getMenu(String canteenSlug) async {
    final response = await _request('GET', '/canteens/$canteenSlug/menu');
    return (response['items'] as List<dynamic>)
        .map((item) => _menuItem(item as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<List<CampusOrder>> getOrders() async {
    final response = await _request('GET', '/orders', authenticated: true);
    return (response['orders'] as List<dynamic>)
        .map((order) => _order(order as Map<String, dynamic>))
        .toList();
  }

  @override
  Future<CampusOrder> createOrder({
    required String canteen,
    required Map<String, int> items,
    required DateTime pickupAt,
    required String paymentMethod,
    required String idempotencyKey,
  }) async {
    final response = await _request(
      'POST',
      '/orders',
      authenticated: true,
      extraHeaders: {'Idempotency-Key': idempotencyKey},
      body: {
        'canteen': canteen,
        'items': items.entries
            .map((entry) => {'name': entry.key, 'quantity': entry.value})
            .toList(),
        'pickupAt': pickupAt.toUtc().toIso8601String(),
        'paymentMethod': switch (paymentMethod) {
          'UPI' => 'upi',
          'Card' => 'card',
          _ => 'pay_at_pickup',
        },
      },
    );
    return _order(response['order'] as Map<String, dynamic>);
  }
}
