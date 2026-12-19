import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';
import { FulfillmentType } from '../../common/enums/fulfillment-type.enum';
import { MediaKind } from '../../common/enums/media-kind.enum';
import { ProductDiscountType } from '../../common/enums/product-discount-type.enum';
import {
  ChannelStock,
  ChannelStockSchema,
} from '../../common/schemas/channel-stock.schema';
import { resolvePromotionPrice } from '../../common/utils/product-discount';

export type ProductDocument = HydratedDocument<Product> & {
  createdAt: Date;
  updatedAt: Date;
  finalPrice: number;
};

@Schema({ _id: false })
export class ProductMedia {
  @Prop({ required: true, enum: MediaKind })
  kind: MediaKind;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true })
  url: string;

  @Prop({ required: true, default: false })
  isThumbnail: boolean;
}

export const ProductMediaSchema = SchemaFactory.createForClass(ProductMedia);

@Schema({ _id: true })
export class VariantOption {
  _id?: Types.ObjectId;

  @Prop({ required: true, trim: true })
  label: string;

  @Prop({ type: String, default: null, trim: true })
  hexCode: string | null;
}

export const VariantOptionSchema = SchemaFactory.createForClass(VariantOption);

@Schema({ _id: true })
export class VariantGroup {
  _id?: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ type: [VariantOptionSchema], required: true })
  options: VariantOption[];
}

export const VariantGroupSchema = SchemaFactory.createForClass(VariantGroup);

@Schema({
  _id: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class ProductCombination {
  _id?: Types.ObjectId;

  @Prop({ required: false, trim: true, default: null, type: String })
  sku: string | null;

  @Prop({ type: Map, of: String, required: true })
  skuMapping: Map<string, string>;

  @Prop({ required: true, min: 0 })
  price: number;

  @Prop({ required: true, min: 0 })
  costPrice: number;

  @Prop({ required: true, default: true })
  isAvailable: boolean;

  @Prop({ type: ChannelStockSchema, required: true })
  stock: ChannelStock;

  finalPrice?: number;
}

export const ProductCombinationSchema =
  SchemaFactory.createForClass(ProductCombination);

@Schema({
  timestamps: true,
  collection: 'products',
  toJSON: { virtuals: true },
  toObject: { virtuals: true },
})
export class Product {
  /** Canonical English name (sorting / search / legacy clients). */
  @Prop({ required: true, trim: true, minlength: 2, maxlength: 120 })
  name: string;

  @Prop({ default: '', trim: true, maxlength: 120 })
  nameEn: string;

  @Prop({ default: '', trim: true, maxlength: 120 })
  nameAr: string;

  @Prop({ type: Types.ObjectId, ref: 'Category', default: null })
  categoryId: Types.ObjectId | null;

  @Prop({ required: true, min: 0 })
  price: number;

  @Prop({ required: true, min: 0 })
  costPrice: number;

  @Prop({ required: true, default: false })
  isOnSale: boolean;

  @Prop({
    required: true,
    enum: ProductDiscountType,
    default: ProductDiscountType.None,
  })
  saleDiscountType: ProductDiscountType;

  @Prop({ required: true, min: 0, default: 0 })
  saleDiscountValue: number;

  @Prop({ type: Date, default: null })
  saleStartDate: Date | null;

  @Prop({ type: Date, default: null })
  saleEndDate: Date | null;

  @Prop({ required: true, default: false })
  isHotDeal: boolean;

  @Prop({
    required: true,
    enum: ProductDiscountType,
    default: ProductDiscountType.None,
  })
  hotDealDiscountType: ProductDiscountType;

  @Prop({ required: true, min: 0, default: 0 })
  hotDealDiscountValue: number;

  @Prop({ type: Date, default: null })
  hotDealStartDate: Date | null;

  @Prop({ type: Date, default: null })
  hotDealEndDate: Date | null;

  @Prop({ default: '', maxlength: 2000 })
  description: string;

  @Prop({ default: '', maxlength: 2000 })
  descriptionEn: string;

  @Prop({ default: '', maxlength: 2000 })
  descriptionAr: string;

  @Prop({ required: true, default: true })
  isAvailable: boolean;

  @Prop({ required: true, default: false })
  isNewProduct: boolean;

  @Prop({ required: true, default: false })
  isBestSeller: boolean;

  @Prop({
    required: true,
    enum: FulfillmentType,
    default: FulfillmentType.InHouse,
  })
  fulfillmentType: FulfillmentType;

  @Prop({ type: String, default: null, trim: true })
  sku: string | null;

  @Prop({
    type: ChannelStockSchema,
    default: () => ({ yow: 0, amazon: 0, noon: 0, jumia: 0 }),
  })
  baseStock: ChannelStock;

  @Prop({ type: [ProductMediaSchema], default: [] })
  media: ProductMedia[];

  @Prop({ type: [VariantGroupSchema], default: [] })
  variants: VariantGroup[];

  @Prop({ type: [ProductCombinationSchema], default: [] })
  combinations: ProductCombination[];

  @Prop({ required: true, min: 0, max: 5, default: 0 })
  averageRating: number;

  @Prop({ required: true, min: 0, default: 0 })
  reviewsCount: number;

  @Prop({ required: true, min: 0, default: 0 })
  commentsCount: number;
}

export const ProductSchema = SchemaFactory.createForClass(Product);

ProductSchema.virtual('finalPrice').get(function (this: Product) {
  return resolvePromotionPrice(this.price, this).finalPrice;
});

ProductCombinationSchema.virtual('finalPrice').get(function (
  this: ProductCombination & { ownerDocument?: () => Product },
) {
  const product =
    typeof this.ownerDocument === 'function' ? this.ownerDocument() : null;
  if (!product) {
    return this.price;
  }
  return resolvePromotionPrice(this.price, product).finalPrice;
});

ProductSchema.index({ isAvailable: 1, categoryId: 1 });
ProductSchema.index({ nameEn: 1 });
ProductSchema.index({ nameAr: 1 });

ProductSchema.index(
  { sku: 1 },
  {
    unique: true,
    partialFilterExpression: { sku: { $type: 'string' } },
  },
);

// Products with no combinations must not collide on a null index entry.
ProductSchema.index(
  { 'combinations.sku': 1 },
  {
    unique: true,
    partialFilterExpression: { 'combinations.sku': { $type: 'string' } },
  },
);
