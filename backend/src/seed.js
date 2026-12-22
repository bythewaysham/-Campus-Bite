import { prisma } from './db.js';

const canteens = [
  {
    slug: 'the-green-fork', name: 'The Green Fork', shortName: 'Green Fork',
    subtitle: 'Fresh bowls & wraps', location: 'Student Centre', emoji: '🥗',
    wait: '8–12 min', rating: 4.8, payments: ['UPI', 'Card', 'Pay at pickup'],
    items: [
      ['Paneer Tikka Wrap', 'Smoky paneer · ready in 8 min', 119, 'Meals', true, 8],
      ['Masala Cheese Toastie', 'Toasted & cheesy · ready in 6 min', 79, 'Snacks', false, 6],
      ['Cold Coffee', 'Freshly blended · ready in 4 min', 89, 'Drinks', false, 4],
      ['Veggie Rice Bowl', 'Herbed rice · ready in 10 min', 139, 'Meals', false, 10],
    ],
  },
  {
    slug: 'chai-and-chapters', name: 'Chai & Chapters', shortName: 'Chai & Chapters',
    subtitle: 'Chai, coffee & comfort', location: 'Library Courtyard', emoji: '☕',
    wait: '5–8 min', rating: 4.7, payments: ['UPI', 'Pay at pickup'],
    items: [
      ['Butter Croissant', 'Flaky, buttery and baked fresh', 69, 'Snacks', true, 7],
      ['Cinnamon Bun', 'Soft, warm bun with a cinnamon swirl', 65, 'Snacks', false, 8],
      ['Adrak Chai', 'Strong Assam tea with fresh ginger', 35, 'Drinks', false, 4],
      ['Cold Coffee', 'Creamy iced coffee, brewed in-house', 95, 'Drinks', false, 5],
    ],
  },
  {
    slug: 'tiffin-express', name: 'Tiffin Express', shortName: 'Tiffin Express',
    subtitle: 'Homestyle Indian meals', location: 'Main Quad', emoji: '🍛',
    wait: '10–15 min', rating: 4.6, payments: ['UPI', 'Card', 'Pay at pickup'],
    items: [
      ['Rajma Chawal', 'Slow-cooked rajma with steamed rice', 129, 'Meals', true, 12],
      ['Paneer Thali', 'Paneer curry, dal, roti, rice & salad', 169, 'Meals', false, 15],
      ['Aloo Paratha', 'Stuffed paratha with curd and pickle', 89, 'Snacks', false, 9],
      ['Sweet Lassi', 'Chilled, creamy and lightly sweet', 49, 'Drinks', false, 3],
    ],
  },
  {
    slug: 'nukkad-bites', name: 'Nukkad Bites', shortName: 'Nukkad Bites',
    subtitle: 'Street food, campus style', location: 'Sports Block', emoji: '🌯',
    wait: '7–10 min', rating: 4.7, payments: ['UPI', 'Pay at pickup'],
    items: [
      ['Mumbai Vada Pav', 'Spiced potato fritter, chutneys, soft pav', 45, 'Snacks', true, 7],
      ['Pav Bhaji', 'Buttery pav with slow-cooked bhaji', 99, 'Meals', false, 10],
      ['Masala Corn', 'Sweet corn, lime and house masala', 59, 'Snacks', false, 6],
      ['Nimbu Soda', 'Fresh lime soda, sweet or salted', 39, 'Drinks', false, 3],
    ],
  },
  {
    slug: 'campus-coffee-co', name: 'Campus Coffee Co.', shortName: 'Coffee Co.',
    subtitle: 'Coffee & quick bites', location: 'Innovation Hub', emoji: '🧋',
    wait: '4–7 min', rating: 4.9, payments: ['UPI', 'Card'],
    items: [
      ['Pesto Veg Sandwich', 'Basil pesto, grilled veggies, sourdough', 129, 'Meals', true, 9],
      ['Classic Americano', 'A double shot, smooth and balanced', 89, 'Drinks', false, 4],
      ['Iced Mocha', 'Espresso, chocolate and cold milk', 119, 'Drinks', false, 5],
      ['Chocolate Brownie', 'Fudgy centre with a crackly top', 69, 'Snacks', false, 4],
    ],
  },
  {
    slug: 'desi-dabba', name: 'Desi Dabba', shortName: 'Desi Dabba',
    subtitle: 'Thalis made with love', location: 'East Wing', emoji: '🍱',
    wait: '12–18 min', rating: 4.5, payments: ['UPI', 'Card', 'Pay at pickup'],
    items: [
      ['Dal Tadka Thali', 'Dal, seasonal sabzi, roti, rice & salad', 149, 'Meals', true, 14],
      ['Chole Kulche', 'Amritsari chole with soft kulche', 119, 'Meals', false, 12],
      ['Gulab Jamun', 'Two warm khoya dumplings in syrup', 39, 'Snacks', false, 3],
      ['Mango Lassi', 'A chilled, creamy seasonal favourite', 59, 'Drinks', false, 4],
    ],
  },
];

const slugify = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

try {
  await prisma.$transaction(async (transaction) => {
    const campus = await transaction.campus.upsert({
      where: { slug: 'main-campus' },
      create: { slug: 'main-campus', name: 'Main Campus', timezone: 'Asia/Kolkata' },
      update: {},
    });
    for (const canteenData of canteens) {
      const { items, payments, ...canteenInput } = canteenData;
      const canteen = await transaction.canteen.upsert({
        where: { slug: canteenInput.slug },
        create: { ...canteenInput, campusId: campus.id, paymentMethods: payments },
        update: { ...canteenInput, campusId: campus.id, paymentMethods: payments },
      });
      for (const [name, description, price, categoryName, popular, prepMinutes] of items) {
        const categorySlug = slugify(categoryName);
        const category = await transaction.category.upsert({
          where: { canteenId_slug: { canteenId: canteen.id, slug: categorySlug } },
          create: { canteenId: canteen.id, name: categoryName, slug: categorySlug },
          update: { name: categoryName, isActive: true },
        });
        await transaction.menuItem.upsert({
          where: { canteenId_slug: { canteenId: canteen.id, slug: slugify(name) } },
          create: {
            canteenId: canteen.id, categoryId: category.id, slug: slugify(name),
            name, description, pricePaise: price * 100, category: categoryName,
            prepMinutes, isPopular: popular, isAvailable: true,
          },
          update: {
            categoryId: category.id, name, description, pricePaise: price * 100,
            category: categoryName, prepMinutes, isPopular: popular,
            isAvailable: true, archivedAt: null,
          },
        });
      }
      await transaction.menuItem.updateMany({
        where: {
          canteenId: canteen.id,
          slug: { notIn: items.map(([name]) => slugify(name)) },
        },
        data: { isAvailable: false },
      });
    }
  });
  console.log(`Seeded ${canteens.length} canteens and ${canteens.reduce((sum, canteen) => sum + canteen.items.length, 0)} menu items.`);
} catch (error) {
  console.error('Database seed failed:', error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
