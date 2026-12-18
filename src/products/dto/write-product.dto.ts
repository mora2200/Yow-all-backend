import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { ChannelStockDto } from '../../common/dto/channel-stock.dto';
import { FulfillmentType } from '../../common/enums/fulfillment-type.enum';
import { MediaKind } from '../../common/enums/media-kind.enum';
import { ProductDiscountType } from '../../common/enums/product-discount-type.enum';

@ValidatorConstraint({ name: 'skuMapping', async: false })
export class SkuMappingConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value == null || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }

    return Object.entries(value as Record<string, unknown>).every(
      ([key, label]) =>
        key.trim().length > 0 &&
        typeof label === 'string' &&
        label.trim().length > 0,
    );
  }

  defaultMessage(args: ValidationArguments): string {
    return `${args.property} must map variant names to option labels`;
  }
}

export class MediaDto {
  @IsEnum(MediaKind)
  kind: MediaKind;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  name: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  url: string;

  @IsOptional()
  @IsBoolean()
  isThumbnail?: boolean;
}

export class VariantOptionDto {
  @IsOptional()
  @IsMongoId()
  id?: string;

  @Transform(({ value, obj }: { value: unknown; obj: { name?: unknown } }) => {
    const raw = value ?? obj.name;
    return typeof raw === 'string' ? raw.trim() : raw;
  })
  @IsString()
  @IsNotEmpty()
  label: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    return typeof value === 'string' ? value.trim() : value;
  })
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsString()
  @Matches(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
  hexCode?: string | null;
}

export class VariantGroupDto {
  @IsOptional()
  @IsMongoId()
  id?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VariantOptionDto)
  options: VariantOptionDto[];
}

export class CombinationDto {
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    return value ?? null;
  })
  @IsOptional()
  @IsString()
  sku?: string | null;

  @Validate(SkuMappingConstraint)
  skuMapping: Record<string, string>;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  price: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  costPrice: number;

  @IsBoolean()
  isAvailable: boolean;

  @ValidateNested()
  @Type(() => ChannelStockDto)
  stock: ChannelStockDto;
}

export class WriteProductDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nameEn: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nameAr: string;

  /** @deprecated Prefer nameEn. Kept for older admin clients. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @Transform(({ value }: { value: unknown }) =>
    value === '' || value === undefined ? null : value,
  )
  @ValidateIf((_object, value) => value !== null)
  @IsMongoId()
  categoryId: string | null;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  price: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  costPrice: number;

  @IsOptional()
  @IsBoolean()
  isOnSale?: boolean;

  @IsOptional()
  @IsEnum(ProductDiscountType)
  saleDiscountType?: ProductDiscountType;

  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    return typeof value === 'number' ? value : Number(value);
  })
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  saleDiscountValue?: number | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseOptionalDate(value))
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsDate()
  saleStartDate?: Date | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseOptionalDate(value))
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsDate()
  saleEndDate?: Date | null;

  @IsOptional()
  @IsBoolean()
  isHotDeal?: boolean;

  @IsOptional()
  @IsEnum(ProductDiscountType)
  hotDealDiscountType?: ProductDiscountType;

  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    return typeof value === 'number' ? value : Number(value);
  })
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  hotDealDiscountValue?: number | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseOptionalDate(value))
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsDate()
  hotDealStartDate?: Date | null;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseOptionalDate(value))
  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @IsDate()
  hotDealEndDate?: Date | null;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value : value == null ? '' : value,
  )
  @IsString()
  @MaxLength(2000)
  descriptionEn: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value : value == null ? '' : value,
  )
  @IsString()
  @MaxLength(2000)
  descriptionAr: string;

  /** @deprecated Prefer descriptionEn. Kept for older admin clients. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value : value == null ? '' : value,
  )
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsBoolean()
  isAvailable: boolean;

  @IsBoolean()
  isNewProduct: boolean;

  @IsOptional()
  @IsBoolean()
  isBestSeller?: boolean;

  @IsEnum(FulfillmentType)
  fulfillmentType: FulfillmentType;

  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    return typeof value === 'string' ? value.trim() : value;
  })
  @ValidateIf((_object, value) => value !== null)
  @IsString()
  @IsNotEmpty()
  sku: string | null;

  @ValidateIf((_object, value) => value !== null && value !== undefined)
  @ValidateNested()
  @Type(() => ChannelStockDto)
  baseStock: ChannelStockDto | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MediaDto)
  media: MediaDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => VariantGroupDto)
  variants: VariantGroupDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CombinationDto)
  combinations: CombinationDto[];
}

function parseOptionalDate(value: unknown): unknown {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date;
  }
  return value;
}
