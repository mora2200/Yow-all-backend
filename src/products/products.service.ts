import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter, Types } from 'mongoose';
import {
  Category,
  CategoryDocument,
} from '../categories/schemas/category.schema';
import {
  PaginationQueryDto,
  resolvePagination,
} from '../common/dto/pagination-query.dto';
import { FulfillmentType } from '../common/enums/fulfillment-type.enum';
import {
  addChannelStock,
  ChannelStockValues,
  EMPTY_CHANNEL_STOCK,
  LOW_STOCK_THRESHOLD,
  sumChannelStock,
  toChannelStock,
} from '../common/stock';
import { ProductDiscountType } from '../common/enums/product-discount-type.enum';
import { isDuplicateKeyError } from '../common/utils/mongo';
import { mapToRecord } from '../common/utils/map-record';
import { parseObjectId } from '../common/utils/object-id';
import { resolveLocalizedPair } from '../common/utils/locale-label';
import {
  normalizeDiscountValue,
  resolvePromotionPrice,
} from '../common/utils/product-discount';
import { CatalogQueryDto } from './dto/catalog-query.dto';
import { UpdateProductStatusDto } from './dto/update-product-status.dto';
import { WriteProductDto } from './dto/write-product.dto';
import {
  Product,
  ProductCombination,
  ProductDocument,
} from './schemas/product.schema';

interface ProductPersistence {
  name: string;
  nameEn: string;
  nameAr: string;
  categoryId: Types.ObjectId | null;
  price: number;
  costPrice: number;
  isOnSale: boolean;
  saleDiscountType: ProductDiscountType;
  saleDiscountValue: number;
  saleStartDate: Date | null;
  saleEndDate: Date | null;
  isHotDeal: boolean;
  hotDealDiscountType: ProductDiscountType;
  hotDealDiscountValue: number;
  hotDealStartDate: Date | null;
  hotDealEndDate: Date | null;
  description: string;
  descriptionEn: string;
  descriptionAr: string;
  isAvailable: boolean;
  isNewProduct: boolean;
  isBestSeller: boolean;
  fulfillmentType: FulfillmentType;
  sku: string | null;
  baseStock: ChannelStockValues;
  media: Array<{
    kind: WriteProductDto['media'][number]['kind'];
    name: string;
    url: string;
    isThumbnail: boolean;
  }>;
  variants: Array<{
    _id: Types.ObjectId;
    name: string;
    options: Array<{
      _id: Types.ObjectId;
      label: string;
      hexCode: string | null;
    }>;
  }>;
  combinations: Array<{
    _id: Types.ObjectId;
    sku: string | null;
    skuMapping: Record<string, string>;
    price: number;
    costPrice: number;
    isAvailable: boolean;
    stock: ChannelStockValues;
  }>;
}

@Injectable()
export class ProductsService {
  constructor(
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
  ) {}

  async create(dto: WriteProductDto) {
    const payload = await this.normalize(dto);
    try {
      const product = await this.productModel.create(payload);
      return this.toDetail(product);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('SKU already exists');
      }
      throw error;
    }
  }

  async findAll(query: PaginationQueryDto) {
    const { page, pageSize, skip } = resolvePagination(query);
    const [products, total] = await Promise.all([
      this.productModel
        .find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .populate('categoryId', 'name nameEn nameAr')
        .exec(),
      this.productModel.countDocuments().exec(),
    ]);

    return {
      items: products.map((product) => this.toListItem(product)),
      total,
      page,
      pageSize,
    };
  }

  async findOne(id: string) {
    const product = await this.findProduct(id);
    return this.toDetail(product);
  }

  async update(id: string, dto: WriteProductDto) {
    const product = await this.findProduct(id);
    const payload = await this.normalize(dto, product);
    product.set(payload);
    try {
      await product.save();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException('SKU already exists');
      }
      throw error;
    }
    return this.toDetail(product);
  }

  async updateStatus(id: string, dto: UpdateProductStatusDto) {
    const product = await this.productModel
      .findByIdAndUpdate(
        parseObjectId(id, 'productId'),
        { $set: { isAvailable: dto.isAvailable } },
        { new: true },
      )
      .exec();
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return this.toDetail(product);
  }

  async remove(id: string): Promise<{ id: string }> {
    const product = await this.productModel
      .findByIdAndDelete(parseObjectId(id, 'productId'))
      .exec();
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return { id: product.id };
  }

  async lowStockCount(): Promise<{ count: number }> {
    const products = await this.productModel
      .find({ fulfillmentType: FulfillmentType.InHouse })
      .select('variants baseStock combinations.stock fulfillmentType')
      .exec();
    const count = products.filter(
      (product) => this.totalUnits(product) <= LOW_STOCK_THRESHOLD,
    ).length;
    return { count };
  }

  async catalog(query: CatalogQueryDto) {
    const filter: QueryFilter<Product> = {};
    const q = query.q?.trim();
    if (q) {
      const regex = new RegExp(escapeRegex(q), 'i');
      filter.$or = [
        { name: regex },
        { sku: regex },
        { 'combinations.sku': regex },
      ];
    }

    const products = await this.productModel
      .find(filter)
      .sort({ name: 1 })
      .limit(20)
      .exec();

    return products.map((product) => ({
      id: product.id,
      name: product.name,
      fulfillmentType: product.fulfillmentType,
      variants:
        product.combinations.length === 0
          ? [
              {
                combinationId: null,
                sku: product.sku ?? '',
                name: product.name,
                price: resolvePromotionPrice(product.price, product).finalPrice,
              },
            ]
          : product.combinations.map((combination) => ({
              combinationId: String(combination._id),
              sku: combination.sku ?? '',
              name: this.combinationLabel(product, combination),
              price: resolvePromotionPrice(combination.price, product)
                .finalPrice,
            })),
    }));
  }

  private async findProduct(id: string): Promise<ProductDocument> {
    const product = await this.productModel
      .findById(parseObjectId(id, 'productId'))
      .exec();
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  private async normalize(
    dto: WriteProductDto,
    existing?: ProductDocument,
  ): Promise<ProductPersistence> {
    const hasVariants = dto.variants.length > 0;
    if (!hasVariants && dto.combinations.length > 0) {
      throw new BadRequestException(
        'Combinations are only allowed when the product has variants',
      );
    }
    if (hasVariants && dto.combinations.length === 0) {
      throw new BadRequestException(
        'Add at least one combination when the product has variants',
      );
    }

    const simpleSku = dto.sku?.trim() ?? '';
    if (!hasVariants && simpleSku.length === 0) {
      throw new BadRequestException(
        'sku is required when the product has no variants',
      );
    }

    let categoryId: Types.ObjectId | null = null;
    if (dto.categoryId) {
      const category = await this.categoryModel
        .findById(parseObjectId(dto.categoryId, 'categoryId'))
        .exec();
      if (!category) {
        throw new BadRequestException('Category not found');
      }
      categoryId = category._id;
    }

    const variantNames: string[] = [];
    const variants = dto.variants.map((group) => {
      const name = group.name.trim();
      if (variantNames.includes(name)) {
        throw new BadRequestException(`Duplicate variant "${name}"`);
      }
      variantNames.push(name);

      if (group.options.length === 0) {
        throw new BadRequestException(`Variant "${name}" needs an option`);
      }

      const labels = new Set<string>();
      const options = group.options.map((option) => {
        const label = option.label.trim();
        if (labels.has(label)) {
          throw new BadRequestException(
            `Duplicate option "${label}" on variant "${name}"`,
          );
        }
        labels.add(label);
        return {
          _id: this.objectIdOrNew(option.id),
          label,
          hexCode: option.hexCode ?? null,
        };
      });

      return { _id: this.objectIdOrNew(group.id), name, options };
    });

    const optionLabels = new Map(
      variants.map((group) => [
        group.name,
        new Set(group.options.map((option) => option.label)),
      ]),
    );
    const existingCombinationIds = new Map(
      (existing?.combinations ?? []).map((combination) => {
        const mapping = mapToRecord(combination.skuMapping);
        const mappingKey = variantNames
          .map((name) => mapping[name] ?? '')
          .join('\u0000');
        return [mappingKey, combination._id] as const;
      }),
    );
    const seenSkus = new Set<string>();
    const seenMappings = new Set<string>();
    const combinations = dto.combinations.map((combination) => {
      const sku =
        typeof combination.sku === 'string' && combination.sku.trim().length > 0
          ? combination.sku.trim()
          : null;
      if (sku) {
        if (seenSkus.has(sku)) {
          throw new BadRequestException('Combination SKUs must be unique');
        }
        seenSkus.add(sku);
      }

      const skuMapping = this.normalizeMapping(
        combination.skuMapping,
        variantNames,
        optionLabels,
      );
      const mappingKey = variantNames
        .map((name) => skuMapping[name])
        .join('\u0000');
      if (seenMappings.has(mappingKey)) {
        throw new BadRequestException('Duplicate combination');
      }
      seenMappings.add(mappingKey);

      return {
        _id: existingCombinationIds.get(mappingKey) ?? new Types.ObjectId(),
        sku,
        skuMapping,
        price: combination.price,
        costPrice: combination.costPrice,
        isAvailable: combination.isAvailable,
        stock: toChannelStock(combination.stock),
      };
    });

    const sku = hasVariants ? null : simpleSku;
    const skus = (
      sku ? [sku] : combinations.map((combination) => combination.sku)
    ).filter((value): value is string => !!value && value.length > 0);
    await this.assertSkusAvailable(skus, existing?._id);

    const saleDiscountType =
      dto.saleDiscountType ?? ProductDiscountType.None;
    const hotDealDiscountType =
      dto.hotDealDiscountType ?? ProductDiscountType.None;

    const names = resolveLocalizedPair({
      en: dto.nameEn,
      ar: dto.nameAr,
      legacy: dto.name,
    });
    const descriptions = resolveLocalizedPair({
      en: dto.descriptionEn,
      ar: dto.descriptionAr,
      legacy: dto.description,
    });

    return {
      name: names.primary,
      nameEn: names.en,
      nameAr: names.ar,
      categoryId,
      price: dto.price,
      costPrice: dto.costPrice,
      isOnSale: dto.isOnSale ?? false,
      saleDiscountType,
      saleDiscountValue: normalizeDiscountValue(
        saleDiscountType,
        dto.saleDiscountValue,
      ),
      saleStartDate: dto.saleStartDate ?? null,
      saleEndDate: dto.saleEndDate ?? null,
      isHotDeal: dto.isHotDeal ?? false,
      hotDealDiscountType,
      hotDealDiscountValue: normalizeDiscountValue(
        hotDealDiscountType,
        dto.hotDealDiscountValue,
      ),
      hotDealStartDate: dto.hotDealStartDate ?? null,
      hotDealEndDate: dto.hotDealEndDate ?? null,
      description: descriptions.primary,
      descriptionEn: descriptions.en,
      descriptionAr: descriptions.ar,
      isAvailable: dto.isAvailable,
      isNewProduct: dto.isNewProduct,
      isBestSeller: dto.isBestSeller ?? false,
      fulfillmentType: dto.fulfillmentType,
      sku,
      baseStock:
        hasVariants || !dto.baseStock
          ? { ...EMPTY_CHANNEL_STOCK }
          : toChannelStock(dto.baseStock),
      media: dto.media.map((item) => ({
        kind: item.kind,
        name: item.name.trim(),
        url: item.url.trim(),
        isThumbnail: item.isThumbnail ?? false,
      })),
      variants,
      combinations,
    };
  }

  private normalizeMapping(
    mapping: Record<string, string>,
    variantNames: string[],
    optionLabels: Map<string, Set<string>>,
  ): Record<string, string> {
    const normalized: Record<string, string> = {};
    for (const [key, value] of Object.entries(mapping)) {
      normalized[key.trim()] = value.trim();
    }

    const ordered: Record<string, string> = {};
    for (const name of variantNames) {
      const label = normalized[name];
      if (!label) {
        throw new BadRequestException(
          `skuMapping is missing variant "${name}"`,
        );
      }
      if (!optionLabels.get(name)?.has(label)) {
        throw new BadRequestException(`"${label}" is not an option of ${name}`);
      }
      ordered[name] = label;
    }

    const extra = Object.keys(normalized).find(
      (key) => !variantNames.includes(key),
    );
    if (extra) {
      throw new BadRequestException(
        `skuMapping has unknown variant "${extra}"`,
      );
    }

    return ordered;
  }

  private async assertSkusAvailable(
    skus: string[],
    excludeProductId?: Types.ObjectId,
  ): Promise<void> {
    if (skus.length === 0) {
      return;
    }

    const filter: QueryFilter<Product> = {
      $or: [{ sku: { $in: skus } }, { 'combinations.sku': { $in: skus } }],
    };
    if (excludeProductId) {
      filter._id = { $ne: excludeProductId };
    }

    const conflict = await this.productModel.exists(filter).exec();
    if (conflict) {
      throw new ConflictException('SKU already exists');
    }
  }

  private objectIdOrNew(id?: string): Types.ObjectId {
    if (!id || !Types.ObjectId.isValid(id)) {
      return new Types.ObjectId();
    }
    const objectId = new Types.ObjectId(id);
    return objectId.toString() === id ? objectId : new Types.ObjectId();
  }

  private channelBreakdown(product: ProductDocument): ChannelStockValues {
    if (product.combinations.length === 0) {
      return toChannelStock(product.baseStock ?? EMPTY_CHANNEL_STOCK);
    }

    return product.combinations.reduce(
      (totals, combination) =>
        addChannelStock(totals, toChannelStock(combination.stock)),
      { ...EMPTY_CHANNEL_STOCK },
    );
  }

  private totalUnits(product: ProductDocument): number {
    return sumChannelStock(this.channelBreakdown(product));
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

  private toListItem(product: ProductDocument) {
    const channelBreakdown = this.channelBreakdown(product);
    const total = sumChannelStock(channelBreakdown);
    const promotion = resolvePromotionPrice(product.price, product);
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
      thumbnail: product.media[0]?.url ?? '',
      category: category.primary,
      categoryEn: category.en,
      categoryAr: category.ar,
      price: product.price,
      finalPrice: promotion.finalPrice,
      isAvailable: product.isAvailable,
      fulfillmentType: product.fulfillmentType,
      averageRating: product.averageRating ?? 0,
      reviewsCount: product.reviewsCount ?? 0,
      commentsCount: product.commentsCount ?? 0,
      stockSummary: {
        total,
        isLowStock:
          product.fulfillmentType === FulfillmentType.InHouse &&
          total <= LOW_STOCK_THRESHOLD,
        channelBreakdown,
      },
    };
  }

  private toDetail(product: ProductDocument) {
    const hasVariants = product.variants.length > 0;
    const saleDiscountType =
      product.saleDiscountType ?? ProductDiscountType.None;
    const hotDealDiscountType =
      product.hotDealDiscountType ?? ProductDiscountType.None;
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
    return {
      id: product.id,
      name: names.primary,
      nameEn: names.en,
      nameAr: names.ar,
      categoryId: product.categoryId ? String(product.categoryId) : null,
      price: product.price,
      costPrice: product.costPrice,
      isOnSale: product.isOnSale ?? false,
      saleDiscountType,
      saleDiscountValue:
        saleDiscountType === ProductDiscountType.None
          ? null
          : (product.saleDiscountValue ?? 0),
      saleStartDate: product.saleStartDate ?? null,
      saleEndDate: product.saleEndDate ?? null,
      isHotDeal: product.isHotDeal ?? false,
      hotDealDiscountType,
      hotDealDiscountValue:
        hotDealDiscountType === ProductDiscountType.None
          ? null
          : (product.hotDealDiscountValue ?? 0),
      hotDealStartDate: product.hotDealStartDate ?? null,
      hotDealEndDate: product.hotDealEndDate ?? null,
      finalPrice: promotion.finalPrice,
      isHotDealActive: promotion.isHotDealActive,
      isSaleActive: promotion.isSaleActive,
      description: descriptions.primary,
      descriptionEn: descriptions.en,
      descriptionAr: descriptions.ar,
      isAvailable: product.isAvailable,
      isNewProduct: product.isNewProduct,
      isBestSeller: product.isBestSeller ?? false,
      fulfillmentType: product.fulfillmentType,
      sku: hasVariants ? null : product.sku,
      baseStock: hasVariants ? null : toChannelStock(product.baseStock),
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
      combinations: product.combinations.map((combination) => {
        const combinationPromotion = resolvePromotionPrice(
          combination.price,
          product,
        );
        return {
          id: String(combination._id),
          sku: combination.sku,
          skuMapping: mapToRecord(combination.skuMapping),
          price: combination.price,
          costPrice: combination.costPrice,
          finalPrice: combinationPromotion.finalPrice,
          isAvailable: combination.isAvailable,
          stock: toChannelStock(combination.stock),
        };
      }),
      averageRating: product.averageRating ?? 0,
      reviewsCount: product.reviewsCount ?? 0,
      commentsCount: product.commentsCount ?? 0,
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };
  }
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
