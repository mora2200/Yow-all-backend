import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter, Types } from 'mongoose';
import {
  Category,
  CategoryDocument,
} from '../categories/schemas/category.schema';
import { EMPTY_CHANNEL_STOCK, toChannelStock } from '../common/stock';
import { mapToRecord } from '../common/utils/map-record';
import { parseObjectId } from '../common/utils/object-id';
import { resolveLocalizedPair } from '../common/utils/locale-label';
import { resolvePromotionPrice } from '../common/utils/product-discount';
import {
  Product,
  ProductCombination,
  ProductDocument,
} from '../products/schemas/product.schema';
import {
  StorefrontProductsQueryDto,
  StorefrontProductSort,
} from './dto/storefront-products-query.dto';

@Injectable()
export class StorefrontCatalogService {
  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
  ) {}

  async listCategories() {
    const categories = await this.categoryModel
      .find({ isActive: true })
      .sort({ name: 1 })
      .exec();
    return categories.map((category) => {
      const names = resolveLocalizedPair({
        en: category.nameEn,
        ar: category.nameAr,
        legacy: category.name,
      });
      return {
        id: category.id,
        name: names.primary,
        nameEn: names.en,
        nameAr: names.ar,
        imageUrl: category.imageUrl,
        backgroundImage: category.backgroundImage ?? '',
        slug: slugify(names.en || names.primary),
      };
    });
  }

  async listProducts(query: StorefrontProductsQueryDto) {
    const filter: QueryFilter<Product> = { isAvailable: true };
    const q = query.q?.trim();
    if (q) {
      const regex = new RegExp(escapeRegex(q), 'i');
      const matchedCategories = await this.categoryModel
        .find({
          $or: [
            { name: regex },
            { nameEn: regex },
            { nameAr: regex },
          ],
        })
        .select('_id')
        .lean()
        .exec();
      const categoryIds = matchedCategories.map((category) => category._id);
      filter.$and = [
        {
          $or: [
            { name: regex },
            { nameEn: regex },
            { nameAr: regex },
            { description: regex },
            { descriptionEn: regex },
            { descriptionAr: regex },
            { sku: regex },
            { 'combinations.sku': regex },
            ...(categoryIds.length ? [{ categoryId: { $in: categoryIds } }] : []),
          ],
        },
      ];
    }
    if (query.category) {
      const categoryId = await this.resolveCategoryId(query.category);
      if (categoryId) {
        filter.categoryId = categoryId;
      }
    }
    if (query.promotionsOnly) {
      const now = new Date();
      filter.$or = [
        {
          isHotDeal: true,
          hotDealStartDate: { $lte: now },
          hotDealEndDate: { $gte: now },
        },
        {
          isOnSale: true,
          saleStartDate: { $lte: now },
          saleEndDate: { $gte: now },
        },
      ];
    }

    const limit = query.limit ?? (query.promotionsOnly ? 12 : undefined);
    const priceSort =
      query.sort === 'price_asc' || query.sort === 'price_desc';
    let cursor = this.productModel
      .find(filter)
      .sort(sortSpec(query.sort))
      .populate('categoryId', 'name nameEn nameAr backgroundImage');
    if (limit != null && !priceSort) {
      cursor = cursor.limit(limit);
    }

    const products = await cursor.exec();

    let items = products.map((product) => this.toListItem(product));
    const facets = buildCatalogFacets(items);
    if (query.saleOnly || query.promotionsOnly) {
      items = items.filter(
        (item) => item.isHotDealActive || item.isSaleActive,
      );
    }

    if (query.minRating != null) {
      items = items.filter(
        (item) => (item.averageRating ?? 0) >= query.minRating!,
      );
    }
    if (query.minPrice != null) {
      items = items.filter((item) => item.finalPrice >= query.minPrice!);
    }
    if (query.maxPrice != null) {
      items = items.filter((item) => item.finalPrice <= query.maxPrice!);
    }

    items = sortStorefrontItems(items, query.sort);
    if (query.limit) {
      items = items.slice(0, query.limit);
    }

    return { items, facets };
  }

  async getProduct(id: string) {
    const product = await this.productModel
      .findOne({ _id: parseObjectId(id, 'productId'), isAvailable: true })
      .populate('categoryId', 'name nameEn nameAr backgroundImage')
      .exec();
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return this.toStorefrontDetail(product);
  }

  private async resolveCategoryId(
    value: string,
  ): Promise<Types.ObjectId | null> {
    if (Types.ObjectId.isValid(value)) {
      const objectId = new Types.ObjectId(value);
      if (objectId.toString() === value) {
        const category = await this.categoryModel
          .findOne({ _id: objectId, isActive: true })
          .exec();
        return category?._id ?? null;
      }
    }

    const slug = value.toLowerCase();
    const categories = await this.categoryModel
      .find({ isActive: true })
      .exec();
    const match = categories.find((category) => {
      const names = resolveLocalizedPair({
        en: category.nameEn,
        ar: category.nameAr,
        legacy: category.name,
      });
      return slugify(names.en || names.primary) === slug;
    });
    return match?._id ?? null;
  }

  toListItem(product: ProductDocument) {
    const promotion = resolvePromotionPrice(product.price, product);
    const availableCombinations = product.combinations.filter(
      (entry) => entry.isAvailable,
    );
    const defaultCombination = availableCombinations.find((entry) => entry._id);
    const defaultCombinationId = defaultCombination?._id
      ? String(defaultCombination._id)
      : null;
    const variants = product.variants.map((group) => ({
      id: String(group._id),
      name: group.name,
      options: group.options.map((option) => ({
        id: String(option._id),
        label: option.label,
        name: option.label,
        hexCode: option.hexCode ?? null,
      })),
    }));
    const hasVariants =
      variants.length > 0 || availableCombinations.length > 0;
    const names = resolveLocalizedPair({
      en: product.nameEn,
      ar: product.nameAr,
      legacy: product.name,
    });
    const category = categoryLocalized(product.categoryId);
    return {
      id: product.id,
      name: names.primary,
      nameEn: names.en,
      nameAr: names.ar,
      thumbnail:
        product.media.find((item) => item.isThumbnail)?.url ??
        product.media[0]?.url ??
        '',
      category: category.primary,
      categoryEn: category.en,
      categoryAr: category.ar,
      backgroundImage: categoryBackgroundImage(product.categoryId),
      price: product.price,
      finalPrice: promotion.finalPrice,
      isNewProduct: product.isNewProduct,
      defaultCombinationId,
      hasVariants,
      variants,
      combinations: availableCombinations.map((combination) => ({
        id: String(combination._id),
      })),
      averageRating: product.averageRating ?? 0,
      reviewsCount: product.reviewsCount ?? 0,
      commentsCount: product.commentsCount ?? 0,
      ...storefrontMerchandising(product, promotion),
    };
  }

  private toStorefrontDetail(product: ProductDocument) {
    const hasVariants = product.variants.length > 0;
    const promotion = resolvePromotionPrice(product.price, product);
    const names = resolveLocalizedPair({
      en: product.nameEn,
      ar: product.nameAr,
      legacy: product.name,
    });
    const descriptions = resolveLocalizedPair({
      en: product.descriptionEn,
      ar: product.descriptionAr,
      legacy: product.description,
    });
    const category = categoryLocalized(product.categoryId);
    return {
      id: product.id,
      name: names.primary,
      nameEn: names.en,
      nameAr: names.ar,
      categoryId: product.categoryId ? String(product.categoryId) : null,
      category: category.primary,
      categoryEn: category.en,
      categoryAr: category.ar,
      backgroundImage: categoryBackgroundImage(product.categoryId),
      price: product.price,
      finalPrice: promotion.finalPrice,
      description: descriptions.primary,
      descriptionEn: descriptions.en,
      descriptionAr: descriptions.ar,
      isAvailable: product.isAvailable,
      isNewProduct: product.isNewProduct,
      ...storefrontMerchandising(product, promotion),
      fulfillmentType: product.fulfillmentType,
      sku: hasVariants ? null : product.sku,
      stockDistribution: toChannelStock(product.baseStock ?? EMPTY_CHANNEL_STOCK),
      media: product.media.map((item) => ({
        kind: item.kind,
        name: item.name,
        url: item.url,
        isThumbnail: item.isThumbnail,
      })),
      variants: product.variants.map((group) => ({
        id: String(group._id),
        name: group.name,
        options: group.options.map((option) => ({
          id: String(option._id),
          label: option.label,
          name: option.label,
          hexCode: option.hexCode ?? null,
        })),
      })),
      combinations: product.combinations
        .filter((combination) => combination.isAvailable)
        .map((combination) => this.toStorefrontCombination(product, combination)),
      averageRating: product.averageRating ?? 0,
      reviewsCount: product.reviewsCount ?? 0,
      commentsCount: product.commentsCount ?? 0,
    };
  }

  private toStorefrontCombination(
    product: ProductDocument,
    combination: ProductCombination,
  ) {
    const promotion = resolvePromotionPrice(combination.price, product);
    return {
      id: String(combination._id),
      sku: combination.sku,
      skuMapping: mapToRecord(combination.skuMapping),
      label: this.combinationLabel(product, combination),
      price: combination.price,
      finalPrice: promotion.finalPrice,
      isHotDealActive: promotion.isHotDealActive,
      isSaleActive: promotion.isSaleActive,
      ...(promotion.discountPercentage != null
        ? { discountPercentage: promotion.discountPercentage }
        : {}),
      isAvailable: combination.isAvailable,
      stockDistribution: toChannelStock(combination.stock ?? EMPTY_CHANNEL_STOCK),
    };
  }

  private combinationLabel(
    product: ProductDocument,
    combination: ProductCombination,
  ): string {
    const mapping = mapToRecord(combination.skuMapping);
    return product.variants
      .map((group) => mapping[group.name])
      .filter((label): label is string => Boolean(label))
      .join(' / ');
  }
}

function storefrontMerchandising(
  product: ProductDocument,
  promotion: ReturnType<typeof resolvePromotionPrice>,
): {
  isBestSeller: boolean;
  isHotDealActive: boolean;
  isSaleActive: boolean;
  hotDealEndDate?: Date;
  discountPercentage?: number;
} {
  const fields: {
    isBestSeller: boolean;
    isHotDealActive: boolean;
    isSaleActive: boolean;
    hotDealEndDate?: Date;
    discountPercentage?: number;
  } = {
    isBestSeller: product.isBestSeller ?? false,
    isHotDealActive: promotion.isHotDealActive,
    isSaleActive: promotion.isSaleActive,
  };
  if (promotion.isHotDealActive && promotion.hotDealEndDate) {
    fields.hotDealEndDate = promotion.hotDealEndDate;
  }
  if (promotion.discountPercentage != null) {
    fields.discountPercentage = promotion.discountPercentage;
  }
  return fields;
}

function categoryLocalized(value: unknown): {
  en: string;
  ar: string;
  primary: string;
} {
  if (value && typeof value === 'object') {
    const record = value as {
      name?: unknown;
      nameEn?: unknown;
      nameAr?: unknown;
    };
    return resolveLocalizedPair({
      en: typeof record.nameEn === 'string' ? record.nameEn : '',
      ar: typeof record.nameAr === 'string' ? record.nameAr : '',
      legacy: typeof record.name === 'string' ? record.name : '',
    });
  }
  return { en: '', ar: '', primary: '' };
}

function categoryBackgroundImage(value: unknown): string {
  if (value && typeof value === 'object' && 'backgroundImage' in value) {
    const backgroundImage = value.backgroundImage;
    return typeof backgroundImage === 'string' ? backgroundImage : '';
  }
  return '';
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const RATING_FILTERS = [4.5, 4, 3, 2, 1] as const;

function buildCatalogFacets(
  items: Array<{ finalPrice: number; averageRating?: number }>,
) {
  const prices = items.map((item) => item.finalPrice);
  return {
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    ratings: RATING_FILTERS.map((min) => ({
      min,
      count: items.filter((item) => (item.averageRating ?? 0) >= min).length,
    })),
  };
}

function sortStorefrontItems<
  T extends { finalPrice: number; averageRating?: number; isBestSeller?: boolean },
>(items: T[], sort?: StorefrontProductSort): T[] {
  const copy = [...items];
  if (sort === 'price_asc') {
    return copy.sort((a, b) => a.finalPrice - b.finalPrice);
  }
  if (sort === 'price_desc') {
    return copy.sort((a, b) => b.finalPrice - a.finalPrice);
  }
  return copy.sort((a, b) => {
    const best = Number(Boolean(b.isBestSeller)) - Number(Boolean(a.isBestSeller));
    if (best !== 0) {
      return best;
    }
    const rating = (b.averageRating ?? 0) - (a.averageRating ?? 0);
    if (rating !== 0) {
      return rating;
    }
    return 0;
  });
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sortSpec(sort?: StorefrontProductSort): Record<string, 1 | -1> {
  if (sort === 'featured') {
    return { isBestSeller: -1, averageRating: -1, createdAt: -1 };
  }
  return { createdAt: -1 };
}
