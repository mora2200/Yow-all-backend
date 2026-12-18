import 'dotenv/config';

import * as bcrypt from 'bcrypt';
import { existsSync, readdirSync } from 'fs';
import { join, relative } from 'path';
import mongoose, { Types } from 'mongoose';
import { FulfillmentType } from '../common/enums/fulfillment-type.enum';
import { MediaKind } from '../common/enums/media-kind.enum';
import {
  OrderChannel,
  OrderSource,
} from '../common/enums/order-channel.enum';
import { OrderPaymentMethod } from '../common/enums/order-payment-method.enum';
import { OrderStatus } from '../common/enums/order-status.enum';
import { ProductDiscountType } from '../common/enums/product-discount-type.enum';
import {
  Banner,
  BannerSchema,
  BannerSection,
  BannerTargetType,
} from '../banners/schemas/banner.schema';
import {
  Category,
  CategorySchema,
} from '../categories/schemas/category.schema';
import {
  Coupon,
  CouponSchema,
  DiscountType,
} from '../coupons/schemas/coupon.schema';
import {
  Customer,
  CustomerSchema,
} from '../customers/schemas/customer.schema';
import { Order, OrderSchema } from '../orders/schemas/order.schema';
import { Product, ProductSchema } from '../products/schemas/product.schema';
import { Review, ReviewSchema } from '../reviews/schemas/review.schema';

const IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i;
const DEMO_MOBILE = '01000000001';
const DEMO_EMAIL = 'demo@yow.com';
const DEMO_PASSWORD = 'Demo1234!';
const DEMO_ORDER_NUMBER = 'YOW-DEMO-SEED-001';
const SEED_ASSETS_ROOT = join(process.cwd(), 'seed-assets');

type ChannelStock = {
  yow: number;
  amazon: number;
  noon: number;
  jumia: number;
};

function stock(
  yow: number,
  amazon = 0,
  noon = 0,
  jumia = 0,
): ChannelStock {
  return { yow, amazon, noon, jumia };
}

function daysFromNow(days: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}

function daysAgo(days: number): Date {
  return daysFromNow(-days);
}

function listSeedImages(subdir: string): string[] {
  const dir = join(SEED_ASSETS_ROOT, subdir);
  if (!existsSync(dir)) {
    return [];
  }

  try {
    return readdirSync(dir)
      .filter((name) => IMAGE_EXT.test(name))
      .sort()
      .map((name) => {
        const abs = join(dir, name);
        const rel = relative(SEED_ASSETS_ROOT, abs).split('\\').join('/');
        return `/seed-assets/${rel}`;
      });
  } catch {
    return [];
  }
}

function placeholder(seed: string, w = 800, h = 600): string {
  return `https://picsum.photos/seed/${encodeURIComponent(seed)}/${w}/${h}`;
}

function pickImage(
  pool: string[],
  index: number,
  fallbackSeed: string,
  w?: number,
  h?: number,
): string {
  if (pool.length > 0) {
    return pool[index % pool.length];
  }
  return placeholder(fallbackSeed, w, h);
}

function pickImages(
  pool: string[],
  count: number,
  fallbackSeeds: string[],
): string[] {
  if (pool.length > 0) {
    const images: string[] = [];
    for (let i = 0; i < count; i += 1) {
      images.push(pool[i % pool.length]);
    }
    return images;
  }
  return fallbackSeeds.map((seed) => placeholder(seed));
}

async function recalculateProductRating(
  productModel: mongoose.Model<Product>,
  reviewModel: mongoose.Model<Review>,
  productId: Types.ObjectId,
) {
  const [stats] = await reviewModel
    .aggregate<{
      averageRating: number;
      reviewsCount: number;
      commentsCount: number;
    }>([
      { $match: { product: productId, isVisible: true } },
      {
        $group: {
          _id: null,
          averageRating: { $avg: '$rating' },
          reviewsCount: { $sum: 1 },
          commentsCount: {
            $sum: {
              $cond: [
                {
                  $gt: [
                    {
                      $strLenCP: {
                        $trim: { input: { $ifNull: ['$comment', ''] } },
                      },
                    },
                    0,
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
    ])
    .exec();

  const averageRating = stats
    ? Math.round(stats.averageRating * 10) / 10
    : 0;
  const reviewsCount = stats?.reviewsCount ?? 0;
  const commentsCount = stats?.commentsCount ?? 0;

  await productModel
    .findByIdAndUpdate(productId, {
      $set: { averageRating, reviewsCount, commentsCount },
    })
    .exec();
}

async function main() {
  const reset = process.argv.includes('--reset');
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is required');
    process.exit(1);
  }

  const categoryImages = listSeedImages('categories');
  const productImages = listSeedImages('products');
  const bannerImages = listSeedImages('banners');

  console.log('Connecting to MongoDB...');
  await mongoose.connect(uri);

  const CategoryModel = mongoose.model(Category.name, CategorySchema);
  const ProductModel = mongoose.model(Product.name, ProductSchema);
  const BannerModel = mongoose.model(Banner.name, BannerSchema);
  const CouponModel = mongoose.model(Coupon.name, CouponSchema);
  const CustomerModel = mongoose.model(Customer.name, CustomerSchema);
  const OrderModel = mongoose.model(Order.name, OrderSchema);
  const ReviewModel = mongoose.model(Review.name, ReviewSchema);

  if (reset) {
    console.log('Resetting demo collections (admins kept)...');
    await Promise.all([
      ReviewModel.deleteMany({}),
      OrderModel.deleteMany({}),
      BannerModel.deleteMany({}),
      CouponModel.deleteMany({}),
      ProductModel.deleteMany({}),
      CategoryModel.deleteMany({}),
    ]);
    await CustomerModel.deleteOne({ mobileNumber: DEMO_MOBILE });
  }

  // --- Categories ---
  const categoryDefs = [
    {
      nameEn: 'Home Organization',
      nameAr: 'تنظيم المنزل',
      imageSeed: 'cat-home',
      bgSeed: 'cat-home-bg',
    },
    {
      nameEn: 'Kitchen Gadgets',
      nameAr: 'أدوات المطبخ',
      imageSeed: 'cat-kitchen',
      bgSeed: 'cat-kitchen-bg',
    },
    {
      nameEn: 'Car Accessories',
      nameAr: 'إكسسوارات السيارات',
      imageSeed: 'cat-car',
      bgSeed: 'cat-car-bg',
    },
    {
      nameEn: 'Cleaning Solutions',
      nameAr: 'حلول التنظيف',
      imageSeed: 'cat-clean',
      bgSeed: 'cat-clean-bg',
    },
    {
      nameEn: 'Smart Tools',
      nameAr: 'أدوات ذكية',
      imageSeed: 'cat-smart',
      bgSeed: 'cat-smart-bg',
    },
    {
      nameEn: 'Personal Care',
      nameAr: 'العناية الشخصية',
      imageSeed: 'cat-care',
      bgSeed: 'cat-care-bg',
    },
  ];

  const categories: InstanceType<typeof CategoryModel>[] = [];
  for (let i = 0; i < categoryDefs.length; i += 1) {
    const def = categoryDefs[i];
    const doc = await CategoryModel.findOneAndUpdate(
      {
        $or: [
          { nameEn: def.nameEn },
          { name: def.nameEn },
          { name: `${def.nameEn} | ${def.nameAr}` },
        ],
      },
      {
        $set: {
          name: def.nameEn,
          nameEn: def.nameEn,
          nameAr: def.nameAr,
          imageUrl: pickImage(categoryImages, i, def.imageSeed, 600, 600),
          backgroundImage: pickImage(
            categoryImages,
            i + 3,
            def.bgSeed,
            1200,
            400,
          ),
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).exec();
    categories.push(doc!);
  }

  const [
    catHome,
    catKitchen,
    catCar,
    catClean,
    catSmart,
    catCare,
  ] = categories;

  const now = new Date();
  const saleStart = daysAgo(7);
  const saleEnd = daysFromNow(30);
  const hotStart = daysAgo(2);
  const hotEnd = daysFromNow(14);

  // --- Products ---
  type ProductSeed = Record<string, unknown> & {
    sku?: string | null;
    nameEn: string;
    nameAr: string;
    descriptionEn: string;
    descriptionAr: string;
  };

  const productSeeds: ProductSeed[] = [
    {
      nameEn: 'Modular Storage Cubes',
      nameAr: 'مكعبات تخزين معيارية',
      sku: 'DEMO-HOME-001',
      categoryId: catHome._id,
      price: 349,
      costPrice: 180,
      descriptionEn: 'Stackable organizers for closets and shelves.',
      descriptionAr: 'مكعبات قابلة للتكديس للخزائن والأرفف.',
      isAvailable: true,
      isNewProduct: false,
      isBestSeller: true,
      baseStock: stock(40, 12, 8, 5),
      media: [
        {
          kind: MediaKind.Image,
          name: 'storage-cubes',
          url: pickImage(productImages, 0, 'prod-storage', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    {
      nameEn: 'Under-Sink Expandable Rack',
      nameAr: 'رف قابل للتوسيع تحت الحوض',
      sku: 'DEMO-HOME-002',
      categoryId: catHome._id,
      price: 199,
      costPrice: 90,
      descriptionEn: 'Two-tier expandable rack for cleaning supplies.',
      descriptionAr: 'رف بطابقين للمنظفات.',
      isAvailable: true,
      isNewProduct: true,
      isBestSeller: false,
      baseStock: stock(25, 6, 4, 3),
      media: [
        {
          kind: MediaKind.Image,
          name: 'sink-rack',
          url: pickImage(productImages, 1, 'prod-sink-rack', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    {
      nameEn: 'Silicone Spatula Set',
      nameAr: 'طقم ملاعق سيليكون',
      sku: 'DEMO-KIT-001',
      categoryId: catKitchen._id,
      price: 129,
      costPrice: 45,
      descriptionEn: 'Heat-resistant 5-piece silicone spatula set.',
      descriptionAr: 'طقم 5 قطع مقاوم للحرارة.',
      isAvailable: true,
      isNewProduct: false,
      isBestSeller: false,
      isOnSale: true,
      saleDiscountType: ProductDiscountType.Percentage,
      saleDiscountValue: 20,
      saleStartDate: saleStart,
      saleEndDate: saleEnd,
      baseStock: stock(60, 20, 15, 10),
      media: [
        {
          kind: MediaKind.Image,
          name: 'spatula-set',
          url: pickImage(productImages, 2, 'prod-spatula', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    {
      nameEn: 'Electric Milk Frother',
      nameAr: 'مضرب حليب كهربائي',
      sku: 'DEMO-KIT-002',
      categoryId: catKitchen._id,
      price: 279,
      costPrice: 120,
      descriptionEn: 'USB-rechargeable frother for coffee & matcha.',
      descriptionAr: 'مضرب قابل للشحن للقهوة والماتشا.',
      isAvailable: true,
      isNewProduct: true,
      isBestSeller: false,
      isOnSale: true,
      saleDiscountType: ProductDiscountType.Fixed,
      saleDiscountValue: 50,
      saleStartDate: saleStart,
      saleEndDate: saleEnd,
      baseStock: stock(18, 5, 4, 2),
      media: [
        {
          kind: MediaKind.Image,
          name: 'frother',
          url: pickImage(productImages, 3, 'prod-frother', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    {
      nameEn: 'Magnetic Phone Mount',
      nameAr: 'حامل هاتف مغناطيسي',
      sku: 'DEMO-CAR-001',
      categoryId: catCar._id,
      price: 159,
      costPrice: 55,
      descriptionEn: 'Dashboard magnetic mount for smartphones.',
      descriptionAr: 'حامل مغناطيسي للوحة القيادة.',
      isAvailable: true,
      isNewProduct: false,
      isBestSeller: true,
      isHotDeal: true,
      hotDealDiscountType: ProductDiscountType.Percentage,
      hotDealDiscountValue: 30,
      hotDealStartDate: hotStart,
      hotDealEndDate: hotEnd,
      baseStock: stock(35, 10, 12, 8),
      media: [
        {
          kind: MediaKind.Image,
          name: 'phone-mount',
          url: pickImage(productImages, 4, 'prod-phone-mount', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    {
      nameEn: 'Trunk Organizer Bag',
      nameAr: 'منظم شنطة السيارة',
      sku: 'DEMO-CAR-002',
      categoryId: catCar._id,
      price: 249,
      costPrice: 110,
      descriptionEn: 'Collapsible trunk organizer with cool compartment.',
      descriptionAr: 'منظم قابل للطي مع جزء تبريد.',
      isAvailable: true,
      isNewProduct: false,
      isBestSeller: false,
      isHotDeal: true,
      hotDealDiscountType: ProductDiscountType.Fixed,
      hotDealDiscountValue: 40,
      hotDealStartDate: hotStart,
      hotDealEndDate: hotEnd,
      baseStock: stock(22, 7, 5, 4),
      media: [
        {
          kind: MediaKind.Image,
          name: 'trunk-organizer',
          url: pickImage(productImages, 5, 'prod-trunk', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    {
      nameEn: 'Microfiber Cleaning Kit',
      nameAr: 'طقم تنظيف مايكروفايبر',
      sku: 'DEMO-CLN-001',
      categoryId: catClean._id,
      price: 99,
      costPrice: 35,
      descriptionEn: '12-cloth kit for glass, dust, and polish.',
      descriptionAr: 'طقم 12 قطعة للزجاج والغبار والتلميع.',
      isAvailable: true,
      isNewProduct: false,
      isBestSeller: false,
      baseStock: stock(80, 25, 20, 15),
      media: [
        {
          kind: MediaKind.Image,
          name: 'microfiber',
          url: pickImage(productImages, 6, 'prod-microfiber', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    {
      nameEn: 'Smart Digital Torque Wrench',
      nameAr: 'مفتاح عزم رقمي ذكي',
      sku: 'DEMO-SMT-001',
      categoryId: catSmart._id,
      price: 899,
      costPrice: 420,
      descriptionEn: 'Bluetooth torque wrench with app alerts.',
      descriptionAr: 'مفتاح عزم بلوتوث مع تنبيهات التطبيق.',
      isAvailable: true,
      isNewProduct: true,
      isBestSeller: false,
      baseStock: stock(10, 3, 2, 1),
      media: [
        {
          kind: MediaKind.Image,
          name: 'torque-wrench',
          url: pickImage(productImages, 7, 'prod-torque', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    {
      nameEn: 'LED Makeup Mirror',
      nameAr: 'مرآة مكياج LED',
      sku: 'DEMO-CARE-001',
      categoryId: catCare._id,
      price: 329,
      costPrice: 140,
      descriptionEn: '3-color LED mirror with touch dimmer.',
      descriptionAr: 'مرآة LED بـ 3 ألوان وتعتيم لمس.',
      isAvailable: true,
      isNewProduct: false,
      isBestSeller: true,
      baseStock: stock(28, 9, 6, 5),
      media: [
        {
          kind: MediaKind.Image,
          name: 'makeup-mirror',
          url: pickImage(productImages, 8, 'prod-mirror', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    // Variants: Color + Size with omnichannel stock
    {
      nameEn: 'Yow Everyday Tee',
      nameAr: 'تي شيرت يومي',
      sku: null,
      categoryId: catCare._id,
      price: 199,
      costPrice: 70,
      descriptionEn: 'Soft cotton tee with Color + Size variants.',
      descriptionAr: 'تي شيرت قطن ناعم بألوان ومقاسات.',
      isAvailable: true,
      isNewProduct: true,
      isBestSeller: false,
      baseStock: stock(0, 0, 0, 0),
      media: [
        {
          kind: MediaKind.Image,
          name: 'tee',
          url: pickImage(productImages, 9, 'prod-tee', 800, 800),
          isThumbnail: true,
        },
      ],
      variants: [
        {
          name: 'Color',
          options: [
            { label: 'Black', hexCode: '#111111' },
            { label: 'White', hexCode: '#FFFFFF' },
            { label: 'Navy', hexCode: '#1B3A57' },
          ],
        },
        {
          name: 'Size',
          options: [
            { label: 'S', hexCode: null },
            { label: 'M', hexCode: null },
            { label: 'L', hexCode: null },
          ],
        },
      ],
      combinations: [
        {
          sku: 'DEMO-TEE-BLK-S',
          skuMapping: { Color: 'Black', Size: 'S' },
          price: 199,
          costPrice: 70,
          isAvailable: true,
          stock: stock(8, 3, 2, 1),
        },
        {
          sku: 'DEMO-TEE-BLK-M',
          skuMapping: { Color: 'Black', Size: 'M' },
          price: 199,
          costPrice: 70,
          isAvailable: true,
          stock: stock(14, 5, 4, 2),
        },
        {
          sku: 'DEMO-TEE-WHT-L',
          skuMapping: { Color: 'White', Size: 'L' },
          price: 209,
          costPrice: 72,
          isAvailable: true,
          stock: stock(11, 4, 3, 2),
        },
        {
          sku: 'DEMO-TEE-NVY-M',
          skuMapping: { Color: 'Navy', Size: 'M' },
          price: 209,
          costPrice: 72,
          isAvailable: true,
          stock: stock(9, 2, 3, 1),
        },
      ],
    },
    // Out of stock
    {
      nameEn: 'Travel Steam Iron',
      nameAr: 'مكواة بخار للسفر',
      sku: 'DEMO-OOS-001',
      categoryId: catHome._id,
      price: 459,
      costPrice: 210,
      descriptionEn: 'Compact travel iron — currently out of stock.',
      descriptionAr: 'مكواة سفر مدمجة — غير متوفرة حالياً.',
      isAvailable: true,
      isNewProduct: false,
      isBestSeller: false,
      baseStock: stock(0, 0, 0, 0),
      media: [
        {
          kind: MediaKind.Image,
          name: 'steam-iron',
          url: pickImage(productImages, 10, 'prod-iron', 800, 800),
          isThumbnail: true,
        },
      ],
    },
    // Inactive / draft
    {
      nameEn: 'Draft Bamboo Cutlery Set',
      nameAr: 'طقم معالق خيزران (مسودة)',
      sku: 'DEMO-DRAFT-001',
      categoryId: catKitchen._id,
      price: 89,
      costPrice: 30,
      descriptionEn: 'Draft product hidden from storefront.',
      descriptionAr: 'منتج مسودة مخفي عن المتجر.',
      isAvailable: false,
      isNewProduct: false,
      isBestSeller: false,
      baseStock: stock(5, 0, 0, 0),
      media: [
        {
          kind: MediaKind.Image,
          name: 'bamboo-cutlery',
          url: pickImage(productImages, 11, 'prod-bamboo', 800, 800),
          isThumbnail: true,
        },
      ],
    },
  ];

  const products: InstanceType<typeof ProductModel>[] = [];
  for (const seed of productSeeds) {
    const filter =
      seed.sku != null
        ? { sku: seed.sku }
        : {
            $or: [
              { nameEn: seed.nameEn },
              { name: seed.nameEn },
              { name: `${seed.nameEn} | ${seed.nameAr}` },
            ],
            'combinations.0': { $exists: true },
          };

    const { nameEn, nameAr, descriptionEn, descriptionAr, ...rest } = seed;

    const doc = await ProductModel.findOneAndUpdate(
      filter,
      {
        $set: {
          ...rest,
          name: nameEn,
          nameEn,
          nameAr,
          description: descriptionEn,
          descriptionEn,
          descriptionAr,
          fulfillmentType: FulfillmentType.InHouse,
          isOnSale: seed.isOnSale ?? false,
          saleDiscountType:
            seed.saleDiscountType ?? ProductDiscountType.None,
          saleDiscountValue: seed.saleDiscountValue ?? 0,
          saleStartDate: seed.saleStartDate ?? null,
          saleEndDate: seed.saleEndDate ?? null,
          isHotDeal: seed.isHotDeal ?? false,
          hotDealDiscountType:
            seed.hotDealDiscountType ?? ProductDiscountType.None,
          hotDealDiscountValue: seed.hotDealDiscountValue ?? 0,
          hotDealStartDate: seed.hotDealStartDate ?? null,
          hotDealEndDate: seed.hotDealEndDate ?? null,
          variants: seed.variants ?? [],
          combinations: seed.combinations ?? [],
          averageRating: 0,
          reviewsCount: 0,
          commentsCount: 0,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).exec();
    products.push(doc!);
  }

  const bySku = (sku: string) =>
    products.find((p) => p.sku === sku) ??
    products.find((p) =>
      (p.combinations ?? []).some(
        (c: { sku?: string | null }) => c.sku === sku,
      ),
    );

  const reviewProductA = bySku('DEMO-HOME-001')!;
  const reviewProductB = bySku('DEMO-CAR-001')!;
  const orderProductC = bySku('DEMO-KIT-001')!;
  const heroProduct = bySku('DEMO-SMT-001')!;

  // --- Banners ---
  const heroImages1 = pickImages(bannerImages, 3, [
    'banner-hero-1a',
    'banner-hero-1b',
    'banner-hero-1c',
  ]);
  const heroImages2 = [
    pickImage(bannerImages, 1, 'banner-hero-2', 1400, 600),
  ];
  const midImages1 = pickImages(bannerImages, 2, [
    'banner-mid-1a',
    'banner-mid-1b',
  ]);
  const midImages2 = [pickImage(bannerImages, 2, 'banner-mid-2', 1200, 400)];

  const bannerDefs = [
    {
      key: 'DEMO_HERO_PRODUCT',
      section: BannerSection.Hero,
      titleEn: 'Smart Tools Week',
      titleAr: 'أسبوع الأدوات الذكية',
      descriptionEn: 'Upgrade your toolkit with exclusive deals.',
      descriptionAr: 'طوّر أدواتك بعروض حصرية.',
      images: heroImages1,
      imageUrl: heroImages1[0],
      targetType: BannerTargetType.Product,
      targetId: String(heroProduct._id),
      sortOrder: 1,
    },
    {
      key: 'DEMO_HERO_CATEGORY',
      section: BannerSection.Hero,
      titleEn: 'Organize Your Home',
      titleAr: 'نظّم منزلك',
      descriptionEn: 'Browse our Home Organization collection.',
      descriptionAr: 'تصفح مجموعة تنظيم المنزل.',
      images: heroImages2,
      imageUrl: heroImages2[0],
      targetType: BannerTargetType.Category,
      targetId: String(catHome._id),
      sortOrder: 2,
    },
    {
      key: 'DEMO_MID_MULTI',
      section: BannerSection.MidBanner,
      titleEn: 'Kitchen Essentials',
      titleAr: 'أساسيات المطبخ',
      descriptionEn: 'Cook smarter every day.',
      descriptionAr: 'اطبخ بذكاء كل يوم.',
      images: midImages1,
      imageUrl: midImages1[0],
      targetType: BannerTargetType.Category,
      targetId: String(catKitchen._id),
      sortOrder: 1,
    },
    {
      key: 'DEMO_MID_SINGLE',
      section: BannerSection.MidBanner,
      titleEn: 'Hot Deal Alert',
      titleAr: 'تنبيه صفقة ساخنة',
      descriptionEn: 'Limited-time car accessories.',
      descriptionAr: 'إكسسوارات سيارات لفترة محدودة.',
      images: midImages2,
      imageUrl: midImages2[0],
      targetType: BannerTargetType.Product,
      targetId: String(reviewProductB._id),
      sortOrder: 2,
    },
  ];

  let bannersUpserted = 0;
  for (const def of bannerDefs) {
    await BannerModel.findOneAndUpdate(
      { titleEn: def.titleEn, section: def.section },
      {
        $set: {
          section: def.section,
          titleEn: def.titleEn,
          titleAr: def.titleAr,
          descriptionEn: def.descriptionEn,
          descriptionAr: def.descriptionAr,
          images: def.images,
          imageUrl: def.imageUrl,
          targetType: def.targetType,
          targetId: def.targetId,
          sortOrder: def.sortOrder,
          isActive: true,
          startDate: null,
          endDate: null,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).exec();
    bannersUpserted += 1;
  }

  // --- Coupons ---
  const couponDefs = [
    {
      code: 'YOW10',
      discountType: DiscountType.Percentage,
      discountValue: 10,
      startDate: daysAgo(1),
      endDate: daysFromNow(60),
      usageLimit: 1000,
      usedCount: 0,
      isActive: true,
    },
    {
      code: 'SAVE50',
      discountType: DiscountType.FixedAmount,
      discountValue: 50,
      startDate: daysAgo(1),
      endDate: daysFromNow(45),
      usageLimit: 500,
      usedCount: 0,
      isActive: true,
    },
    {
      code: 'EXPIRED20',
      discountType: DiscountType.Percentage,
      discountValue: 20,
      startDate: daysAgo(60),
      endDate: daysAgo(5),
      usageLimit: 100,
      usedCount: 42,
      isActive: true,
    },
  ];

  let couponsUpserted = 0;
  for (const coupon of couponDefs) {
    await CouponModel.findOneAndUpdate(
      { code: coupon.code },
      { $set: coupon },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).exec();
    couponsUpserted += 1;
  }

  // --- Demo customer ---
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const customer = await CustomerModel.findOneAndUpdate(
    { mobileNumber: DEMO_MOBILE },
    {
      $set: {
        fullName: 'Demo Customer',
        mobileNumber: DEMO_MOBILE,
        passwordHash,
        isBlocked: false,
        addresses: [
          {
            phoneNumber: DEMO_MOBILE,
            city: 'Cairo',
            area: 'Nasr City',
            district: '1st District',
            mainAddress: '12 Abbas El Akkad St',
            additionalDetails: `Seed account email: ${DEMO_EMAIL}`,
            buildingNumber: '12',
            floor: '3',
            apartment: '8',
            postalCode: '11765',
            latitude: 30.0561,
            longitude: 31.3305,
            isDefault: true,
          },
        ],
        cart: [],
        wishlist: [],
        appliedCoupon: null,
        discountAmount: 0,
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  )
    .select('+passwordHash')
    .exec();

  // --- Delivered order with 3 products ---
  const orderItems = [
    {
      productId: reviewProductA._id,
      combinationId: null,
      productName: reviewProductA.name,
      sku: reviewProductA.sku ?? 'DEMO-HOME-001',
      variantName: '',
      quantity: 1,
      unitPrice: reviewProductA.price,
      costPrice: reviewProductA.costPrice,
      total: reviewProductA.price,
      fulfillmentType: FulfillmentType.InHouse,
    },
    {
      productId: reviewProductB._id,
      combinationId: null,
      productName: reviewProductB.name,
      sku: reviewProductB.sku ?? 'DEMO-CAR-001',
      variantName: '',
      quantity: 1,
      unitPrice: reviewProductB.price,
      costPrice: reviewProductB.costPrice,
      total: reviewProductB.price,
      fulfillmentType: FulfillmentType.InHouse,
    },
    {
      productId: orderProductC._id,
      combinationId: null,
      productName: orderProductC.name,
      sku: orderProductC.sku ?? 'DEMO-KIT-001',
      variantName: '',
      quantity: 2,
      unitPrice: orderProductC.price,
      costPrice: orderProductC.costPrice,
      total: orderProductC.price * 2,
      fulfillmentType: FulfillmentType.InHouse,
    },
  ];

  const subtotal = orderItems.reduce((sum, item) => sum + item.total, 0);
  const shippingFee = 40;
  const discountAmount = 0;
  const total = subtotal + shippingFee - discountAmount;

  const order = await OrderModel.findOneAndUpdate(
    { orderNumber: DEMO_ORDER_NUMBER },
    {
      $set: {
        orderNumber: DEMO_ORDER_NUMBER,
        date: daysAgo(10),
        status: OrderStatus.Delivered,
        channel: OrderChannel.Yow,
        source: OrderSource.Yow,
        customerId: customer!._id,
        customer: {
          name: 'Demo Customer',
          phone: DEMO_MOBILE,
          email: DEMO_EMAIL,
          address: '12 Abbas El Akkad St, Nasr City, Cairo',
          latitude: 30.0561,
          longitude: 31.3305,
        },
        items: orderItems,
        hasOnDemandItems: false,
        subtotal,
        appliedCoupon: null,
        discountAmount,
        shippingFee,
        total,
        paymentMethod: OrderPaymentMethod.Cod,
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  ).exec();

  // --- Reviews ---
  const reviewDefs = [
    {
      product: reviewProductA._id as Types.ObjectId,
      rating: 5,
      comment:
        'Excellent quality organizers! / جودة ممتازة لتنظيم المنزل.',
    },
    {
      product: reviewProductB._id as Types.ObjectId,
      rating: 4,
      comment:
        'Strong magnet, easy install. / مغناطيس قوي وسهل التركيب.',
    },
  ];

  let reviewsUpserted = 0;
  for (const review of reviewDefs) {
    await ReviewModel.findOneAndUpdate(
      { product: review.product, customer: customer!._id },
      {
        $set: {
          product: review.product,
          customer: customer!._id,
          order: order!._id,
          rating: review.rating,
          comment: review.comment,
          isVisible: true,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    ).exec();
    await recalculateProductRating(
      ProductModel,
      ReviewModel,
      review.product,
    );
    reviewsUpserted += 1;
  }

  console.log('\n=== Demo seed complete ===');
  console.log(
    [
      ['Categories', categories.length],
      ['Products', products.length],
      ['Banners', bannersUpserted],
      ['Coupons', couponsUpserted],
      ['Customers', 1],
      ['Orders', 1],
      ['Reviews', reviewsUpserted],
    ]
      .map(([label, count]) => `${String(label).padEnd(12)} ${count}`)
      .join('\n'),
  );
  console.log('\nDemo customer login (storefront uses mobile):');
  console.log(`  mobile:   ${DEMO_MOBILE}`);
  console.log(`  password: ${DEMO_PASSWORD}`);
  console.log(`  email:    ${DEMO_EMAIL} (on order profile)`);
  console.log(
    `  assets:   categories=${categoryImages.length} products=${productImages.length} banners=${bannerImages.length}`,
  );
  console.log(`  reset:    ${reset ? 'yes' : 'no'}`);

  await mongoose.disconnect();
  process.exit(0);
}

main().catch(async (error) => {
  console.error('Seed failed:', error);
  try {
    await mongoose.disconnect();
  } catch {
    // ignore
  }
  process.exit(1);
});
