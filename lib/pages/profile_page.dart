part of '../main.dart';

class ProfilePage extends StatelessWidget {
  const ProfilePage({
    required this.student,
    required this.orderCount,
    required this.canteenCount,
    required this.onNameChanged,
    required this.onOrdersTap,
    required this.onSignOut,
    super.key,
  });

  final StudentProfile student;
  final int orderCount;
  final int canteenCount;
  final Future<void> Function(String) onNameChanged;
  final VoidCallback onOrdersTap;
  final Future<void> Function() onSignOut;

  @override
  Widget build(BuildContext context) {
    final name = student.name.trim().isEmpty
        ? 'Campus Student'
        : student.name.trim();

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 26),
      children: [
        Text('Your profile', style: Theme.of(context).textTheme.headlineSmall),
        const SizedBox(height: 5),
        const Text('Your campus account, all in one place.'),
        const SizedBox(height: 19),
        _studentCard(name),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: _statCard(
                icon: Icons.receipt_long_rounded,
                value: '$orderCount',
                label: 'Orders placed',
              ),
            ),
            const SizedBox(width: 11),
            Expanded(
              child: _statCard(
                icon: Icons.storefront_rounded,
                value: '$canteenCount',
                label: 'Campus canteens',
              ),
            ),
          ],
        ),
        const SizedBox(height: 23),
        const Text(
          'YOUR CAMPUS ACCOUNT',
          style: TextStyle(
            color: _muted,
            fontSize: 10,
            letterSpacing: 0.8,
            fontWeight: FontWeight.w800,
          ),
        ),
        const SizedBox(height: 10),
        Container(
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: const Color(0xFFECEBE5)),
          ),
          child: Column(
            children: [
              _accountAction(
                key: const ValueKey('profile-edit'),
                icon: Icons.edit_outlined,
                title: 'Edit profile',
                subtitle: 'Change your display name',
                onTap: () => _editProfile(context, name),
              ),
              _divider(),
              _accountAction(
                icon: Icons.receipt_long_rounded,
                title: 'My orders',
                subtitle:
                    '$orderCount ${orderCount == 1 ? 'order' : 'orders'} placed',
                onTap: onOrdersTap,
              ),
              _divider(),
              _accountAction(
                icon: Icons.payments_outlined,
                title: 'Payments & pickup',
                subtitle: 'Choose an option at checkout',
                onTap: () {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text(
                        'Payment and pickup options are selected for each order at checkout.',
                      ),
                      behavior: SnackBarBehavior.floating,
                    ),
                  );
                },
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Container(
          padding: const EdgeInsets.all(15),
          decoration: BoxDecoration(
            color: const Color(0xFFEAF1E9),
            borderRadius: BorderRadius.circular(16),
          ),
          child: const Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.info_outline_rounded, color: _green, size: 19),
              SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Your profile and placed orders are saved to your CampusBite account.',
                  style: TextStyle(color: _green, fontSize: 12, height: 1.4),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        TextButton.icon(
          key: const ValueKey('profile-sign-out'),
          onPressed: () => _confirmSignOut(context),
          icon: const Icon(Icons.logout_rounded, size: 18),
          label: const Text('Sign out'),
          style: TextButton.styleFrom(
            foregroundColor: const Color(0xFFAD4542),
            backgroundColor: const Color(0xFFF9EDEA),
            padding: const EdgeInsets.symmetric(vertical: 14),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
          ),
        ),
      ],
    );
  }

  Widget _studentCard(String name) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: _green,
        borderRadius: BorderRadius.circular(21),
      ),
      child: Row(
        children: [
          Container(
            width: 58,
            height: 58,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: const Color(0xFFFFD88D),
              borderRadius: BorderRadius.circular(20),
            ),
            child: Text(
              _initials(name),
              style: const TextStyle(
                color: _green,
                fontSize: 20,
                fontWeight: FontWeight.w900,
              ),
            ),
          ),
          const SizedBox(width: 13),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 17,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 4),
                const Text(
                  'Campus student',
                  style: TextStyle(
                    color: Color(0xFFDCE9E0),
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 7),
                Text(
                  student.email,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: Color(0xFFE7EEE9),
                    fontSize: 11,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _statCard({
    required IconData icon,
    required String value,
    required String label,
  }) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFECEBE5)),
      ),
      child: Row(
        children: [
          Icon(icon, color: _green, size: 20),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  value,
                  style: const TextStyle(
                    color: _ink,
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: _muted, fontSize: 10),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _accountAction({
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
    Key? key,
  }) {
    return InkWell(
      key: key,
      onTap: onTap,
      borderRadius: BorderRadius.circular(17),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        child: Row(
          children: [
            Container(
              width: 37,
              height: 37,
              decoration: BoxDecoration(
                color: const Color(0xFFEAF1E9),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: _green, size: 19),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      color: _ink,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    subtitle,
                    style: const TextStyle(color: _muted, fontSize: 10),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, color: _muted, size: 19),
          ],
        ),
      ),
    );
  }

  Widget _divider() {
    return const Padding(
      padding: EdgeInsets.symmetric(horizontal: 14),
      child: Divider(height: 1, color: Color(0xFFECEBE5)),
    );
  }

  String _initials(String name) {
    final parts = name.split(RegExp(r'\s+')).where((part) => part.isNotEmpty);
    final words = parts.toList();
    if (words.isEmpty) return 'S';
    if (words.length == 1) return words.first[0].toUpperCase();
    return '${words.first[0]}${words.last[0]}'.toUpperCase();
  }

  Future<void> _editProfile(BuildContext context, String currentName) async {
    final updatedName = await showDialog<String>(
      context: context,
      builder: (context) => _EditProfileDialog(initialName: currentName),
    );
    if (updatedName != null && updatedName.trim().isNotEmpty) {
      await onNameChanged(updatedName.trim());
    }
  }

  Future<void> _confirmSignOut(BuildContext context) async {
    final shouldSignOut = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Sign out?'),
        content: const Text(
          'You can sign in again to continue using CampusBite.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const ValueKey('confirm-sign-out'),
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Sign out'),
          ),
        ],
      ),
    );
    if (shouldSignOut ?? false) {
      try {
        await onSignOut();
      } on ApiException catch (error) {
        if (!context.mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(error.message)),
        );
      }
    }
  }
}

class _EditProfileDialog extends StatefulWidget {
  const _EditProfileDialog({required this.initialName});

  final String initialName;

  @override
  State<_EditProfileDialog> createState() => _EditProfileDialogState();
}

class _EditProfileDialogState extends State<_EditProfileDialog> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.initialName);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Edit profile'),
      content: TextField(
        key: const ValueKey('profile-name-input'),
        controller: _controller,
        autofocus: true,
        maxLength: 40,
        textCapitalization: TextCapitalization.words,
        decoration: const InputDecoration(
          labelText: 'Display name',
          hintText: 'Your name',
        ),
        onChanged: (_) => setState(() {}),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          key: const ValueKey('profile-name-save'),
          onPressed: _controller.text.trim().isEmpty
              ? null
              : () => Navigator.of(context).pop(_controller.text.trim()),
          child: const Text('Save'),
        ),
      ],
    );
  }
}
