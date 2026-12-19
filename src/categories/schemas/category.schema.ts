import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type CategoryDocument = HydratedDocument<Category> & {
  createdAt: Date;
  updatedAt: Date;
};

@Schema({ timestamps: true, collection: 'categories' })
export class Category {
  /** Canonical English name (also used for sorting / slug). */
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ default: '', trim: true })
  nameEn: string;

  @Prop({ default: '', trim: true })
  nameAr: string;

  @Prop({ default: '' })
  imageUrl: string;

  @Prop({ type: String, default: '' })
  backgroundImage: string;

  @Prop({ required: true, default: true })
  isActive: boolean;
}

export const CategorySchema = SchemaFactory.createForClass(Category);

CategorySchema.index({ nameEn: 1 });
CategorySchema.index({ nameAr: 1 });
